// "Practice pairs" in the Mix lab: the Auto-DJ plans a pair, you say it is good, make it right, or skip it. Every answer is kept in this browser
// (on your own computer also in feedback/mix-feedback.jsonl) and all of them can be sent at any moment, finished or not.
import { PRACTICE } from './practice.js';
import { read, write } from './mixedit.js';
import { esc } from './util.js';

/** lab = { track(id), current(), show(A, B), record(), same(), keepMine(), post(record), local(), say(text, ok) } */
export function createPractice(lab) {
  const $ = (s) => document.querySelector(s);
  const box = $('#practice');
  let list = [], at = 0;
  const state = () => read('practice') || { answers: {} };
  const keyOf = (p) => p[0] + '>' + p[1];
  const answer = (p) => state().answers[keyOf(p)] || null;
  const counts = () => { const a = list.map(answer); return { done: a.filter((r) => r && r.verdict !== 'skip').length, skipped: a.filter((r) => r?.verdict === 'skip').length }; };

  function paint() {
    if (box.hidden) return;
    const p = list[at], r = answer(p), c = counts();
    $('#pTitle').textContent = `Pair ${at + 1} of ${list.length}`;
    $('#pWhy').textContent = p[2];
    $('#pState').textContent = !r ? '' : r.verdict === 'skip' ? 'skipped' : r.verdict === 'good' ? 'you said: good' : 'your version is saved';
    $('#pDots').innerHTML = list.map((q, i) => { const a = answer(q); return `<button data-i="${i}" class="${a ? (a.verdict === 'skip' ? 'skip' : 'done') : ''}${i === at ? ' here' : ''}" title="${esc(lab.track(q[0]).title)} → ${esc(lab.track(q[1]).title)}" aria-label="Pair ${i + 1}"></button>`; }).join('');
    $('#pSend').textContent = `Send results (${c.done})`;
    $('#pSend').disabled = !c.done && !c.skipped;
  }

  function go(i) {
    at = (i + list.length) % list.length;
    const [a, b] = list[at];
    write('practice', { ...state(), at });
    $('#pText').hidden = true;
    lab.show(lab.track(a), lab.track(b));
    paint();
  }
  /** the next pair without an answer, after this one */
  function onward() {
    for (let k = 1; k <= list.length; k++) { const i = (at + k) % list.length; if (!answer(list[i])) { go(i); return true; } }
    paint();
    lab.say('That was the last one. Press “Send results”.', true);
    return false;
  }
  /** are we still looking at the practice pair? Otherwise go back to it first */
  function onPair() {
    const [a, b] = list[at], [A, B] = lab.current();
    if (A === a && B === b) return true;
    go(at);
    lab.say('Back on the practice pair. Answer it now.', false);
    return false;
  }

  async function put(verdict) {
    if (!onPair()) return;
    let record;
    if (verdict === 'skip') record = { kind: 'practice', verdict, when: new Date().toISOString(), A: { id: list[at][0] }, B: { id: list[at][1] } };
    else {
      if (verdict === 'mine' && lab.same()) { lab.say('This is still the Auto-DJ’s mix. Change it first (or write a comment), or press “Good as it is”.', false); return; }
      if (verdict === 'mine' && !lab.keepMine()) return;
      record = { ...lab.record(), kind: 'practice', verdict };
    }
    const s = state();
    s.answers[keyOf(list[at])] = record;
    write('practice', s);
    if (await lab.post(record)) { record.posted = true; write('practice', s); }
    if (!onward()) return;                                    // (the next pair first: loading it clears the message line)
    lab.say(verdict === 'skip' ? 'Skipped.' : verdict === 'good' ? 'Noted: good as it is.' : 'Saved: the Auto-DJ plays that pair your way now.', true);
  }

  async function send() {
    const s = state(), all = list.map((p) => s.answers[keyOf(p)]).filter(Boolean), c = counts();
    if (lab.local()) {
      let ok = true;
      for (const r of all) if (!r.posted) { if (await lab.post(r)) r.posted = true; else ok = false; }
      write('practice', s);
      if (ok) { lab.say(`${c.done} answered, ${c.skipped} skipped: they are in feedback/mix-feedback.jsonl. Tell Claude “read my practice results”.`, true); return; }
    }
    const text = 'WaveCloud practice results\n' + JSON.stringify(all.map((r) => ({ ...r, posted: undefined })));
    const out = $('#pText');
    try { await navigator.clipboard.writeText(text); out.hidden = true; lab.say(`Copied ${c.done} answers (${c.skipped} skipped). Paste them into the chat.`, true); } catch {
      out.hidden = false; out.value = text; out.focus(); out.select(); lab.say('Select all of the text below the practice pairs and copy it into the chat.', true);
    }
  }

  function open(on) {
    box.hidden = !on;
    $('#practiceBtn').classList.toggle('on', on);
    write('practice', { ...state(), open: on });
    if (!on) return;
    list = PRACTICE.filter(([a, b]) => lab.track(a) && lab.track(b));
    if (!list.length) { box.hidden = true; lab.say('None of the practice songs are in this library.', false); return; }
    const first = list.findIndex((p) => !answer(p)), was = state().at;
    go(was != null && list[was] && !answer(list[was]) ? was : Math.max(0, first));
  }

  $('#practiceBtn').addEventListener('click', () => open(box.hidden));
  $('#pClose').addEventListener('click', () => open(false));
  $('#pGood').addEventListener('click', () => put('good'));
  $('#pMine').addEventListener('click', () => put('mine'));
  $('#pSkip').addEventListener('click', () => put('skip'));
  $('#pPrev').addEventListener('click', () => go(at - 1));
  $('#pNext').addEventListener('click', () => go(at + 1));
  $('#pSend').addEventListener('click', send);
  $('#pDots').addEventListener('click', (e) => { const i = e.target.dataset.i; if (i != null) go(+i); });
  return { open, resume: () => { if (state().open) open(true); return !box.hidden; } };
}
