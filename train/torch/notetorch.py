"""The note fly's net and its training on a GPU (PyTorch). The same net as train/notesnn.mjs and fly/notes.js:
leaky neurons that spike, delays, a loop, one copy per note with shared weights, hard spikes forward and a steep sigmoid backward.
Every note channel is its own sequence, so a batch is just many channels side by side; time is the only loop (about 300 frames).

  python notetorch.py selftest fixture.json            the port gives the same curves and gradient as notesnn.mjs (fixture.json from fixture.mjs)
  python notetorch.py bench --A 384 --W 384 --batch 384   milliseconds for one training step
  python notetorch.py train --init start.json --pool POOLDIR --out OUTDIR --steps 2000 --lr 0.0015 [--batch 384] [--resume]
                                                       trains on the shards that noteexport.mjs makes (it may still be writing; new shards are picked up) and
                                                       writes OUTDIR/latest.json (+ ckpt-NNNN.json) in the same format as the JavaScript trainer's files.
"""
import argparse, glob, json, math, os, sys, time
import numpy as np
import torch

THETA, SLOPE = 0.5, 6.0
KEYS = ['WA', 'bA', 'aA', 'WU', 'bW', 'aW', 'loop', 'oW', 'oA', 'bo']
DECAY = {'WA', 'WU', 'loop', 'oW', 'oA'}


def load_net(path, device, dtype):
    j = json.load(open(path))
    w = {k: torch.tensor(j['weights'][k]['data'], dtype=dtype, device=device).requires_grad_() for k in KEYS}
    return j['info'], w


def views(w, info):
    A, W, F, O, D = info['A'], info['W'], info['F'], info['O'], len(info['delays'])
    return {'WA': w['WA'].view(A, F), 'bA': w['bA'], 'aA': w['aA'], 'WU': w['WU'].view(D, W, A), 'bW': w['bW'], 'aW': w['aW'],
            'loop': w['loop'].view(W, W), 'oW': w['oW'].view(O, W), 'oA': w['oA'].view(O, A), 'bo': w['bo']}


def spike(v, hard):
    soft = torch.sigmoid(SLOPE * 2 * (v - THETA))
    if not hard:
        return soft
    return (v > THETA).to(v.dtype) + (soft - soft.detach())          # forward: a step; backward: the slope of the steep sigmoid


def forward(w, info, u, hard=True):
    """u: (B, n, F) inputs of B channels. Returns the curves (B, n, O)."""
    P = views(w, info)
    B, n, _ = u.shape
    A, W, delays, D = info['A'], info['W'], info['delays'], len(info['delays'])
    aA, aW = torch.sigmoid(P['aA']), torch.sigmoid(P['aW'])
    IA = u @ P['WA'].T + P['bA']                                      # (B, n, A): the first layer's input does not depend on time order
    Wcat = torch.cat([P['WU'].permute(0, 2, 1).reshape(D * A, W), P['loop'].T], 0)      # rows: [delay 0 spikes of A, delay 1, ... | spikes of the hidden layer one step ago]
    zero = u.new_zeros(B, A)
    vA, sA = u.new_zeros(B, A), u.new_zeros(B, A)
    vW, sW = u.new_zeros(B, W), u.new_zeros(B, W)
    SA, out = [], []
    for t in range(n):
        vA = aA * vA * (1 - sA) + (1 - aA) * IA[:, t]
        sA = spike(vA, hard)
        SA.append(sA)
        hist = torch.cat([SA[t - d] if t - d >= 0 else zero for d in delays] + [sW], 1)
        vW = aW * vW * (1 - sW) + (1 - aW) * (P['bW'] + hist @ Wcat)
        sW = spike(vW, hard)
        out.append(torch.sigmoid(P['bo'] + sW @ P['oW'].T + sA @ P['oA'].T))
    return torch.stack(out, 1)


def bce(p, y, wt):
    e = 1e-9
    return (wt * -(y * torch.log(p + e) + (1 - y) * torch.log(1 - p + e))).sum()


def to_json(w, info, extra=None):
    ws = {k: {'shape': [w[k].numel()], 'data': [round(float(x), 5) for x in w[k].detach().cpu().double().flatten().tolist()]} for k in KEYS}
    return {'info': {**info, **(extra or {})}, 'weights': ws}


# ---------------------------------------------------------------- selftest
def selftest(path):
    j = json.load(open(path))
    torch.set_default_dtype(torch.float64)
    info, w = load_net(path, 'cpu', torch.float64)
    u = torch.tensor(j['u'], dtype=torch.float64).view(j['B'], j['n'], info['F'])
    y = torch.tensor(j['y'], dtype=torch.float64).view(j['B'], j['n'], info['O'])
    wt = torch.tensor(j['wt'], dtype=torch.float64).view(j['B'], j['n'], info['O'])
    p = forward(w, info, u, hard=True)
    ref = torch.tensor(j['p'], dtype=torch.float64).view(j['B'], j['n'], info['O'])
    dp = (p - ref).abs().max().item()
    loss = bce(p, y, wt)
    loss.backward()
    worst = 0.0
    for k in KEYS:
        g, r = w[k].grad, torch.tensor(j['G'][k]['data'], dtype=torch.float64)
        rel = ((g - r).abs().max() / (r.abs().max() + 1e-12)).item()
        worst = max(worst, rel)
        print(f'  gradient {k:5s} max difference / max size = {rel:.2e}')
    print(f'curves differ by at most {dp:.2e}; loss {loss.item():.6f} against {j["loss"]:.6f}; worst gradient {worst:.2e}')
    ok = dp < 1e-9 and abs(loss.item() - j['loss']) < 1e-6 * abs(j['loss']) and worst < 1e-6
    print('SELFTEST', 'PASSED' if ok else 'FAILED')
    sys.exit(0 if ok else 1)


# ---------------------------------------------------------------- data pool
class Pool:
    """The shards noteexport.mjs wrote. New shards are picked up whenever refresh() runs."""
    def __init__(self, d):
        self.d, self.shards, self.total = d, {}, 0
        self.refresh()

    def refresh(self):
        for f in sorted(glob.glob(os.path.join(self.d, 'shard-*.json'))):
            if f in self.shards:
                continue
            m = json.load(open(f))
            if m['channels'] == 0:
                self.shards[f] = None
                continue
            n, F, O = m['n'], m['NF'], m['O']
            dt = np.dtype([('u', '<f4', (n, F)), ('y', 'u1', (n, O)), ('wt', 'u1', (n, O))])
            self.shards[f] = np.memmap(f[:-5] + '.bin', dtype=dt, mode='r')
        live = [v for v in self.shards.values() if v is not None]
        self.live, self.total = live, sum(len(v) for v in live)

    def batch(self, B, rng, device):
        sizes = np.array([len(v) for v in self.live], dtype=np.float64)
        pick = rng.choice(len(self.live), size=B, p=sizes / sizes.sum())
        us, ys, ws = [], [], []
        for s in np.unique(pick):
            idx = np.sort(rng.integers(0, len(self.live[s]), size=int((pick == s).sum())))
            rec = self.live[s][idx]
            us.append(rec['u']); ys.append(rec['y']); ws.append(rec['wt'])
        t = lambda a: torch.from_numpy(np.concatenate(a)).to(device)
        return t(us).float(), t(ys).float(), t(ws).float()


# ---------------------------------------------------------------- train / bench
def bench(a):
    dev = 'cuda' if torch.cuda.is_available() else 'cpu'
    A, W, F, O = a.A, a.W, 19, 2
    info = {'A': A, 'W': W, 'F': F, 'O': O, 'delays': [0, 1, 2, 4]}
    g = torch.Generator().manual_seed(1)
    w = {'WA': torch.randn(A * F, generator=g) * 0.5, 'bA': torch.zeros(A) - 0.1, 'aA': torch.zeros(A) - 0.3, 'WU': torch.randn(4 * W * A, generator=g) * 0.5 * math.sqrt(24 / A),
         'bW': torch.zeros(W) - 0.1, 'aW': torch.zeros(W) - 0.3, 'loop': torch.randn(W * W, generator=g) * 0.15, 'oW': torch.randn(O * W, generator=g) * 0.5, 'oA': torch.randn(O * A, generator=g) * 0.3, 'bo': torch.zeros(O) - 2}
    w = {k: v.to(dev).requires_grad_() for k, v in w.items()}
    u = torch.rand(a.batch, a.n, F, device=dev); y = (torch.rand(a.batch, a.n, O, device=dev) < 0.1).float(); wt = torch.ones_like(y)
    for i in range(a.reps + 1):
        if dev == 'cuda':
            torch.cuda.synchronize()
        t0 = time.time()
        loss = bce(forward(w, info, u), y, wt)
        loss.backward()
        if dev == 'cuda':
            torch.cuda.synchronize()
        dt = (time.time() - t0) * 1000
        if i:
            print(f'step {i}: {dt:.0f} ms   (A={A} W={W} batch={a.batch} frames={a.n}, device {dev})' + (f'   peak GPU memory {torch.cuda.max_memory_allocated() / 2**30:.1f} GB' if dev == 'cuda' else ''))


def train(a):
    dev = 'cuda' if torch.cuda.is_available() else 'cpu'
    os.makedirs(a.out, exist_ok=True)
    info, w = load_net(a.init, dev, torch.float32)
    extra = {k: v for k, v in json.load(open(a.init))['info'].items() if k not in ('A', 'W', 'F', 'O', 'delays')}
    groups = [{'params': [w[k] for k in KEYS if k in DECAY], 'weight_decay': 1e-4}, {'params': [w[k] for k in KEYS if k not in DECAY], 'weight_decay': 0.0}]
    opt = torch.optim.AdamW(groups, lr=a.lr, betas=(0.9, 0.999), eps=1e-8)
    step0 = 0
    state = os.path.join(a.out, 'state.pt')
    if a.resume and os.path.exists(state):
        s = torch.load(state, map_location=dev)
        with torch.no_grad():
            for k in KEYS:
                w[k].copy_(s['w'][k])
        opt.load_state_dict(s['opt']); step0 = s['step']
        print(f'resumed at step {step0}')
    pool, rng = Pool(a.pool), np.random.default_rng(a.seed + step0)
    while pool.total < a.batch:
        print(f'waiting for clips ({pool.total} channels so far)'); time.sleep(10); pool.refresh()
    t0, tsum, lsum, fsum = time.time(), 0.0, 0.0, 0
    for s in range(step0, a.steps):
        if s % 20 == 0:
            pool.refresh()
        lr = a.lr * (0.1 + 0.9 * 0.5 * (1 + math.cos(math.pi * s / a.steps)))
        for g in opt.param_groups:
            g['lr'] = lr
        u, y, wt = pool.batch(a.batch, rng, dev)
        p = forward(w, info, u, hard=bool(a.hard))
        loss = bce(p, y, wt)
        opt.zero_grad(set_to_none=True)
        (loss * (30.0 / (u.shape[0] * u.shape[1]))).backward()         # the same scale as the JavaScript trainer
        bad = not all(torch.isfinite(w[k].grad).all() for k in KEYS) or not torch.isfinite(loss)
        if bad:
            print('a bad gradient was left out'); continue
        opt.step()
        lsum += loss.item(); fsum += u.shape[0] * u.shape[1]
        if (s + 1) % a.log == 0:
            print(f'step {s + 1}/{a.steps}  loss/frame {lsum / fsum:.4f}  lr {lr:.5f}  {(time.time() - t0) / 60:.1f} min   pool {pool.total} channels', flush=True)
            lsum, fsum = 0.0, 0
        stop = a.minutes and (time.time() - t0) / 60 > a.minutes
        if (s + 1) % a.save == 0 or s + 1 == a.steps or stop:
            j = to_json(w, info, {**extra, 'stage': a.stage, 'torchStep': s + 1})
            json.dump(j, open(os.path.join(a.out, 'latest.json.tmp'), 'w')); os.replace(os.path.join(a.out, 'latest.json.tmp'), os.path.join(a.out, 'latest.json'))
            torch.save({'w': {k: w[k].detach() for k in KEYS}, 'opt': opt.state_dict(), 'step': s + 1}, state)
            print(f'saved at step {s + 1}', flush=True)
        if stop:
            print(f'stopped after {a.minutes} minutes at step {s + 1}; run again with --resume'); break
    if s + 1 == a.steps:
        json.dump(to_json(w, info, {**extra, 'stage': a.stage, 'torchStep': a.steps}), open(os.path.join(a.out, 'final.json'), 'w'))
        print('done: final.json')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    s = sub.add_parser('selftest'); s.add_argument('fixture')
    b = sub.add_parser('bench'); b.add_argument('--A', type=int, default=384); b.add_argument('--W', type=int, default=384); b.add_argument('--batch', type=int, default=384); b.add_argument('--n', type=int, default=301); b.add_argument('--reps', type=int, default=3)
    t = sub.add_parser('train')
    t.add_argument('--init', required=True); t.add_argument('--pool', required=True); t.add_argument('--out', required=True)
    t.add_argument('--steps', type=int, default=1000); t.add_argument('--lr', type=float, default=0.0015); t.add_argument('--batch', type=int, default=384)
    t.add_argument('--hard', type=int, default=1); t.add_argument('--save', type=int, default=50); t.add_argument('--log', type=int, default=10)
    t.add_argument('--resume', action='store_true'); t.add_argument('--minutes', type=float, default=0); t.add_argument('--seed', type=int, default=1); t.add_argument('--stage', default='poly')
    a = ap.parse_args()
    if a.cmd == 'selftest':
        selftest(a.fixture)
    elif a.cmd == 'bench':
        bench(a)
    else:
        train(a)
