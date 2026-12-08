// A request typed in plain words ("mix in 8 bars earlier and make it longer") turned into what the Mix lab can do. A small set of rules, not a
// language model: it knows the words of this page. DOM-free.
//
// parse(text) -> { actions: [{ op, ... }], unknown: [the parts that meant nothing] }
//   shift   { bars }            the whole mix, + = later                 swap    { bars }
//   shiftB  { bars }            + = further into the new song            bAt     { part: 'drop' | 'start', at: 'swap' | 'start' }
//   track   { side, what, bars }  one song (all | knobs | song) against the other
//   length  { bars } | { add } | { factor }                              knob    { id, bars }
//   level   { db }              the new song                             style   { id }
//   play    { from: 'cursor' | 'start' | 'swap' }                        stop, undo, redo, reset

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, sixteen: 16, 'twenty four': 24, 'thirty two': 32 };

function clean(text) {
  let s = ' ' + String(text).toLowerCase().replace(/[’']/g, '').replace(/[-–]/g, ' ').replace(/[!?.](?!\d)/g, ' ') + ' ';
  s = s.replace(/ half a (bar|beat) /g, ' 0.5 $1 ').replace(/ a (bar|beat|phrase) /g, ' 1 $1 ').replace(/ (a )?couple( of)? /g, ' 2 ').replace(/ (a )?few /g, ' 2 ').replace(/ a bit | a little | slightly /g, ' ~ ');
  for (const [w, n] of Object.entries(WORDS)) s = s.replace(new RegExp(`\\b${w}\\b`, 'g'), String(n));
  return s.replace(/\s+/g, ' ');
}

/** the amount named in a clause, in bars (null when there is none) */
function amount(s) {
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*(bars?|beats?|phrases?)?/);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  return m[2]?.startsWith('beat') ? n / 4 : m[2]?.startsWith('phrase') ? n * 8 : n;
}

/** -1 = earlier, +1 = later, 0 = no direction named */
function direction(s) {
  if (/push(ed)? (it |the mix |everything )?back|\bdelay|\blater\b|\bafter\b|\bright\b|\blate\b/.test(s)) return 1;
  if (/bring (it |the mix |everything |that )?forward|\bearlier\b|\bsooner\b|\bbefore\b|\bleft\b|\bearly\b/.test(s)) return -1;
  if (/\bback(wards?)?\b/.test(s)) return -1;
  if (/\bforwards?\b|\bahead\b/.test(s)) return 1;
  return 0;
}

const B_SONG = /\bb\b|\bbs\b|new (song|track|one)|next (song|track|one)|incoming|second (song|track)/;
const A_SONG = /\bas\b|\bthe a\b|(?:^| )a(?= (fade|leave|go|out|bass|volume|quiet|loud|gone|song|track|should|earlier|sooner|later|faster|slower|to ))|old (song|track|one)|first (song|track)|outgoing|current (song|track)/;

function one(raw) {
  const s = ' ' + raw.trim() + ' ', n = amount(s), dir = direction(s), little = s.includes('~');
  const isB = B_SONG.test(s), isA = A_SONG.test(s);
  const has = (re) => re.test(s);

  if (has(/\bundo\b|go back one step|take that back/)) return { op: 'undo' };
  if (has(/\bredo\b/)) return { op: 'redo' };
  if (has(/\breset\b|start over|plan (it )?again|replan|as (it was|planned)|original|forget (my )?changes/)) return { op: 'reset' };
  if (has(/\bstop\b|\bpause\b|be quiet|shut up/)) return { op: 'stop' };
  if (has(/\bplay\b|\bhear\b|\blisten\b|preview/)) return { op: 'play', from: has(/swap|switch|drop/) ? 'swap' : has(/start|beginning|top|whole|all|mix/) ? 'start' : 'cursor' };

  // one of the two songs against the other: "move B 2 bars later", "nudge A's knobs a beat earlier"
  const t = s.match(/ (?:move|shift|slide|nudge|push|pull|drag) (?:all (?:of )?|only )?(?:the )?(?:(?:track|song|deck) )?(a|b)s?\b/) || s.match(/^ (?:only )?(?:track|deck) (a|b)s?\b/);
  if (t && dir && !has(/bass|\blows?\b|volume|filter|fade|swap/)) {
    const what = has(/knobs?|automation|curves?|envelopes?|elements?|lanes?/) ? 'knobs' : has(/\baudio\b|waveform|only the (song|track|clip)|(song|track|clip) only/) ? 'song' : 'all';
    return { op: 'track', side: t[1].toUpperCase(), what, bars: dir * (n ?? 1) };
  }

  // how loud
  if (has(/louder|turn (it |b |a )?up|more volume|quieter|softer|turn (it |b |a )?down|less volume|too loud|too quiet/)) {
    let up = has(/louder|turn \S* ?up|more volume|too quiet/);
    if (isA && !isB) up = !up;                                                 // only B has a level of its own: a louder A is a quieter B
    return { op: 'level', db: (up ? 1 : -1) * (little ? 1 : n || 2) };
  }

  // which part of the new song
  if (has(/\bdrop\b/) && has(/(from|at|on) (the|its) drop|\bb (from|at|on)\b.*drop|drop on the (swap|switch)|use the drop|start .*drop/)) return { op: 'bAt', part: 'drop', at: 'swap' };
  if (isB && has(/from (the )?(very )?(start|beginning|top|intro)/)) return { op: 'bAt', part: 'start', at: 'start' };
  if (has(/skip (b ?s |the )?intro|further into|deeper into|later (part|in) (of )?(b|the (new|next))|less intro|more intro|earlier (part|in) (of )?(b|the (new|next))|into b\b/) && (isB || has(/intro/))) {
    const back = has(/more intro|earlier (part|in)/);
    return { op: 'shiftB', bars: (back ? -1 : 1) * (n || 8) };
  }

  // the style
  if (has(/hand ?over|staged|recipe/)) return { op: 'style', id: 'handover' };
  if (has(/stab|jerk|stutter|chop/)) return { op: 'style', id: 'stabs' };
  if (has(/echo/)) return { op: 'style', id: 'echo' };
  if (has(/smooth|cross ?fade|gentle|softly/)) return { op: 'style', id: 'smooth' };
  if (has(/\bblend\b/)) return { op: 'style', id: 'blend' };
  if (has(/\b(hard |clean |quick )?cut\b/) && !has(/cut (the |a ?s |b ?s )?bass|cut a\b/)) return { op: 'style', id: 'cut' };

  // the bass swap and single knobs
  if (has(/swap|switch|take ?over|hand the bass/)) return { op: 'swap', bars: (dir || (has(/faster|quicker/) ? -1 : 1)) * (n ?? 1) };
  if (has(/\bbass\b|\blows?\b/)) {
    if (!dir && !has(/faster|slower|quicker/)) return null;
    return { op: 'knob', id: isA && !isB ? 'loA' : 'loB', bars: (dir || (has(/slower/) ? 1 : -1)) * (n ?? 1) };
  }
  if (has(/filter|open up|opens?\b/)) return dir ? { op: 'knob', id: 'hpB', bars: dir * (n ?? 1) } : null;
  if (has(/fade|\bleaves?\b|\bgone\b|get rid|\bout\b/) && isA) {
    const d = dir || (has(/faster|quicker/) ? -1 : has(/slower|longer/) ? 1 : -1);
    return { op: 'knob', id: 'volA', bars: d * (n ?? 1) };
  }
  if (isB && has(/volume/)) return dir ? { op: 'knob', id: 'volB', bars: dir * (n ?? 1) } : null;

  // how long
  if (has(/twice as long|double|2x|x2/)) return { op: 'length', factor: 2 };
  if (has(/half as long|halve|half the length/)) return { op: 'length', factor: 0.5 };
  if (has(/longer|stretch|extend|more time|too short|too fast|too quick|slower mix|take (its|your|more) time/)) return { op: 'length', add: n ?? (little ? 4 : 8) };
  if (has(/shorter|shrink|tighter|too long|too slow|quicker|faster/)) return { op: 'length', add: -(n ?? (little ? 4 : 8)) };
  if (n != null && has(/bars? (long|mix)|mix of \d+|length (of )?\d+|make it \d+ bars?\s*$|\d+ bars? total/) && !dir) return { op: 'length', bars: n };

  // the whole mix
  if (dir) return { op: 'shift', bars: dir * (n ?? (little ? 2 : 4)) };
  return null;
}

export function parse(text) {
  const out = { actions: [], unknown: [] };
  const parts = clean(text).split(/,|;| and then | then | and | also | plus /).map((p) => p.trim()).filter(Boolean);
  for (const p of parts) {
    const a = one(p);
    if (a) out.actions.push(a); else out.unknown.push(p);
  }
  return out;
}

export const EXAMPLES = ['mix in earlier', '8 bars later', 'make it longer', 'swap 2 bars sooner', 'B from the drop', 'bass of B later', 'move B 2 bars later', 'B quieter', 'clean cut', 'play the swap'];
