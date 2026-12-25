// Bewertung der Wahlmöglichkeiten für den Solo-Modus: Wie viel bringt eine Wahl auf dem Weg zum Sieg?
// Die Gewichte stammen aus Simulationen; wer immer die höchste Punktzahl nimmt, braucht im Schnitt
// rund 22,0 Runden, die beste berechnete Strategie etwa 21,9. Rund 10 Punkte entsprechen einer Runde.

import { MAXN, NDICE, NEED } from './game.js';

/** Wert eines Treffers je Zahl: Je seltener eine Zahl fällt, desto mehr spart ein Treffer. */
export const HIT_VALUE = [0, 2, 1, 1, 1, 1, 1, 2, 2, 3, 4, 6, 12];
const FULL_COST = 4; // eine volle Zahl bringt später keine Treffer mehr
const FULL_COST_UNTIL = 10; // ... das ist egal, wenn insgesamt nur noch so viele Treffer fehlen
const FREE_ROLL = 5; // alle Würfel verbraucht, neuer Wurf mit freier Wahl
const SAME_ROLL = 3; // alle Würfel verbraucht, neuer Wurf auf dieselbe Zahl

/** Trefferarten je Zahl: [a, 0] = einzelner Würfel, [a, b] = Paar. */
const TYPES = Array.from({ length: MAXN + 1 }, (_, n) => {
  const out = n >= 1 && n <= 6 ? [[n, 0]] : [];
  for (let a = 1; a <= n / 2; a++) if (n - a <= 6) out.push([a, n - a]);
  return out;
});

const available = (c, [a, b]) => (!b ? c[a] : a === b ? c[a] >> 1 : Math.min(c[a], c[b]));
const countHits = (c, n) => TYPES[n].reduce((sum, t) => sum + available(c, t), 0);
const countDice = (c) => c.reduce((a, b) => a + b, 0);

export function toCounts(values) {
  const c = Array(7).fill(0);
  for (const v of values) c[v]++;
  return c;
}

/** CHANCE[n][k]: Wahrscheinlichkeit für mindestens einen Treffer auf n mit k Würfeln (exakt). */
export const CHANCE = (() => {
  const out = Array.from({ length: MAXN + 1 }, () => Array(NDICE + 1).fill(0));
  const fact = [1, 1, 2, 6, 24, 120, 720];
  const c = Array(7).fill(0);
  const walk = (face, left, k, ways) => {
    if (face === 6) {
      c[6] = left;
      const p = ways / fact[left] / 6 ** k;
      for (let n = 1; n <= MAXN; n++) if (countHits(c, n)) out[n][k] += p;
      return;
    }
    for (c[face] = 0; c[face] <= left; c[face]++) walk(face + 1, left - c[face], k, ways / fact[c[face]]);
    c[face] = 0;
  };
  for (let k = 1; k <= NDICE; k++) walk(1, k, k, fact[k]);
  return out;
})();

/** Alle erlaubten Arten, `take` Treffer auf n zu nehmen; visit bekommt die übrigen Würfel. */
function eachTake(c, n, take, visit, i = 0) {
  if (take === 0) return visit(c);
  if (i >= TYPES[n].length) return;
  const [a, b] = TYPES[n][i];
  for (let x = Math.min(take, available(c, TYPES[n][i])); x >= 0; x--) {
    const rest = c.slice();
    rest[a] -= x;
    if (b) rest[b] -= x;
    eachTake(rest, n, take - x, visit, i + 1);
  }
}

/**
 * Punkte dafür, `take` Treffer auf n zu nehmen, wenn danach die Würfel `rest` übrig sind.
 * Wird n voll, zählt die beste direkt anschließende Wahl aus den Restwürfeln mit.
 * Infinity = Sieg. `full` = Abzug für volle Zahlen in diesem Griff.
 */
function rateTake(sheet, n, take, rest, full) {
  const k = countDice(rest);
  const done = sheet[n] + take >= NEED;
  let score = take * HIT_VALUE[n];
  if (!done) {
    if (k === 1 && n > 6) return score; // ein Würfel reicht nicht: Zug vorbei
    return score + CHANCE[n][k || NDICE] * HIT_VALUE[n] + (k ? 0 : SAME_ROLL);
  }
  const next = sheet.slice();
  next[n] = NEED;
  if (next.slice(1).every((x) => x >= NEED)) return Infinity;
  score -= full;
  if (!k) return score + FREE_ROLL;
  let best = null;
  for (let m = 1; m <= MAXN; m++) {
    const r = rate(next, m, rest, full);
    if (r != null && (best == null || r > best)) best = r;
  }
  return score + (best ?? 0);
}

function rate(sheet, n, counts, full) {
  if (sheet[n] >= NEED) return null;
  const take = Math.min(countHits(counts, n), NEED - sheet[n]);
  if (!take) return null;
  let best = -Infinity;
  eachTake(counts, n, take, (rest) => (best = Math.max(best, rateTake(sheet, n, take, rest, full))));
  return best;
}

const fullCost = (sheet) =>
  sheet.slice(1).reduce((sum, x) => sum + Math.max(0, NEED - x), 0) > FULL_COST_UNTIL ? FULL_COST : 0;

/** Punkte für die Wahl der Zahl n mit den gewürfelten Augen `values` (null = nicht wählbar). */
export const rateNumber = (sheet, n, values) => rate(sheet, n, toCounts(values), fullCost(sheet));

/** Punkte dafür, von den Augen `values` genau die Treffer `used` (Augen) als `take` × n zu nehmen. */
export function rateHits(sheet, n, take, values, used) {
  const rest = toCounts(values);
  for (const v of used) rest[v]--;
  return rateTake(sheet, n, take, rest, fullCost(sheet));
}
