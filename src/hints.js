// Bewertung der Wahlmöglichkeiten für den Solo-Modus, nach zwei Zielen:
//   TEMPO  – im Schnitt möglichst schnell fertig (Ø 21,8 Runden; 12 Runden in 1 von rund 4.300 Partien)
//   RECORD – Rekordjagd: im Schnitt langsamer (Ø 22,3), aber öfter extrem schnell (1 von rund 3.300)
// Die Gewichte sind in Simulationen für jede Zahl einzeln abgestimmt. Rund 10 Punkte entsprechen einer Runde.

import { MAXN, NDICE, NEED } from './game.js';

/**
 * hit:  Wert eines Treffers je Zahl. Je seltener eine Zahl fällt, desto mehr spart ein Treffer; die 4 geht
 *       auf mehr Arten als die 3 und ist deshalb weniger wert.
 * full: Abzug, wenn eine Zahl voll wird, mal Trefferchance: Häufige Zahlen halten Züge am Leben.
 *       Gilt voll bei mindestens FULL_COST_OPEN anderen offenen Zahlen, darunter anteilig.
 * free: alle Würfel verbraucht, neuer Wurf mit freier Wahl. same: neuer Wurf auf dieselbe Zahl.
 */
export const TEMPO = { hit: [0, 1.8, 1.4, 1.3, 0.8, 0.7, 0.5, 1.7, 2.2, 3, 3.9, 6, 12], full: 5.2, free: 7, same: 3.4 };
export const RECORD = { hit: [0, 2, 1.5, 1.4, 0.7, 0.9, 0.6, 1.8, 2.4, 3.2, 4.2, 5.6, 8], full: 5, free: 6.3, same: 3.6 };
const FULL_COST_OPEN = 6;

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
 * Infinity = Sieg. `w` = Gewichte der Strategie.
 */
function rateTake(sheet, n, take, rest, w) {
  const k = countDice(rest);
  const done = sheet[n] + take >= NEED;
  let score = take * w.hit[n];
  if (!done) {
    if (k === 1 && n > 6) return score; // ein Würfel reicht nicht: Zug vorbei
    return score + CHANCE[n][k || NDICE] * w.hit[n] + (k ? 0 : w.same);
  }
  const next = sheet.slice();
  next[n] = NEED;
  if (next.slice(1).every((x) => x >= NEED)) return Infinity;
  score -= w.full * CHANCE[n][NDICE];
  if (!k) return score + w.free;
  let best = null;
  for (let m = 1; m <= MAXN; m++) {
    const r = rate(next, m, rest, w);
    if (r != null && (best == null || r > best)) best = r;
  }
  return score + (best ?? 0);
}

function rate(sheet, n, counts, w) {
  if (sheet[n] >= NEED) return null;
  const take = Math.min(countHits(counts, n), NEED - sheet[n]);
  if (!take) return null;
  let best = -Infinity;
  eachTake(counts, n, take, (rest) => (best = Math.max(best, rateTake(sheet, n, take, rest, w))));
  return best;
}

/** Je weniger andere Zahlen noch offen sind, desto weniger kostet das Vollmachen; bei der letzten nichts mehr. */
function weights(sheet, strategy) {
  const others = sheet.slice(1).filter((x) => x < NEED).length - 1;
  return { ...strategy, full: strategy.full * Math.min(1, others / FULL_COST_OPEN) };
}

/** Punkte für die Wahl der Zahl n mit den gewürfelten Augen `values` (null = nicht wählbar). */
export const rateNumber = (sheet, n, values, strategy = TEMPO) =>
  rate(sheet, n, toCounts(values), weights(sheet, strategy));

/** Punkte dafür, von den Augen `values` genau die Treffer `used` (Augen) als `take` × n zu nehmen. */
export function rateHits(sheet, n, take, values, used, strategy = TEMPO) {
  const rest = toCounts(values);
  for (const v of used) rest[v]--;
  return rateTake(sheet, n, take, rest, weights(sheet, strategy));
}
