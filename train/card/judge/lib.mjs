// what the judge's trainer and scorer share
import { conditions } from '../clips.mjs'; import { matchNotes, add, prf } from '../../notescore.mjs'; export { matchNotes, add, prf };
export const T = conditions().length - 2;
export const recall = (cs, f) => { let hit = 0, ref = 0, ch = 0, est = 0; for (const c of cs) { const ns = f(c); est += ns.length; hit += matchNotes(c.notes, ns, 0.05, 16, 135).hit; ref += c.notes.length; for (const d of [1.13, 2.27, 3.41, 4.61]) ch += matchNotes(c.notes.map((n) => ({ ...n, on: (n.on + d) % 6, off: (n.on + d) % 6 + 0.1 })), ns, 0.05, 16, 135).hit / 4; } return { r: hit / ref, chance: ch / ref, perSec: est / cs.length / 6 }; };
export const pc = (x) => (100 * x).toFixed(1);
