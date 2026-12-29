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
export const FULL_COST_OPEN = 6;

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

/** Alle erlaubten Arten, `take` Treffer auf n zu nehmen; visit bekommt die übrigen Würfel und die Treffer als Augen. */
function eachTake(c, n, take, visit, i = 0, used = []) {
  if (take === 0) return visit(c, used);
  if (i >= TYPES[n].length) return;
  const [a, b] = TYPES[n][i];
  for (let x = Math.min(take, available(c, TYPES[n][i])); x >= 0; x--) {
    const rest = c.slice();
    rest[a] -= x;
    if (b) rest[b] -= x;
    eachTake(rest, n, take - x, visit, i + 1, [...used, ...Array(x).fill(b ? [a, b] : [a])]);
  }
}

/**
 * Bewertet, `take` Treffer auf n zu nehmen, wenn danach die Würfel `rest` übrig sind. Wird n voll, zählt die
 * beste direkt anschließende Wahl aus den Restwürfeln mit. `w` = Gewichte der Strategie.
 * Ergebnis: { score, steps }. score ist die Summe der points aller Schritte, Infinity = Sieg.
 */
function explainTake(sheet, n, take, rest, w, groups) {
  const k = countDice(rest);
  const done = sheet[n] + take >= NEED;
  const steps = [{ kind: 'hit', n, take, groups, value: w.hit[n], points: take * w.hit[n] }];
  const result = () => ({ score: steps.reduce((sum, s) => sum + s.points, 0), steps });
  if (!done) {
    // Ein einzelner Würfel reicht für Zahlen über 6 nicht: Zug vorbei.
    if (k === 1 && n > 6) steps.push({ kind: 'end', n, points: 0 });
    else {
      const chance = CHANCE[n][k || NDICE];
      steps.push({ kind: 'again', n, dice: k || NDICE, chance, value: w.hit[n], points: chance * w.hit[n] });
      if (!k) steps.push({ kind: 'same', n, points: w.same });
    }
    return result();
  }
  const next = sheet.slice();
  next[n] = NEED;
  if (next.slice(1).every((x) => x >= NEED)) {
    steps.push({ kind: 'win', points: Infinity });
    return result();
  }
  const chance = CHANCE[n][NDICE];
  steps.push({ kind: 'full', n, chance, full: w.full, others: w.others, share: w.share, points: -w.full * w.share * chance });
  if (!k) {
    steps.push({ kind: 'free', points: w.free });
    return result();
  }
  let best = null;
  for (let m = 1; m <= MAXN; m++) {
    const r = explain(next, m, rest, w);
    if (r && (!best || r.score > best.score)) best = r;
  }
  steps.push(...(best?.steps ?? [{ kind: 'end', points: 0 }]));
  return result();
}

function explain(sheet, n, counts, w) {
  if (sheet[n] >= NEED) return null;
  const take = Math.min(countHits(counts, n), NEED - sheet[n]);
  if (!take) return null;
  let best = null;
  eachTake(counts, n, take, (rest, groups) => {
    const r = explainTake(sheet, n, take, rest, w, groups);
    if (!best || r.score > best.score) best = r;
  });
  return best;
}

/** Je weniger andere Zahlen noch offen sind, desto weniger kostet das Vollmachen; bei der letzten nichts mehr. */
function weights(sheet, strategy) {
  const others = sheet.slice(1).filter((x) => x < NEED).length - 1;
  return { ...strategy, others, share: Math.min(1, others / FULL_COST_OPEN) };
}

/** Bewertung mit Rechenschritten für die Wahl der Zahl n mit den gewürfelten Augen `values` (null = nicht wählbar). */
export const explainNumber = (sheet, n, values, strategy = TEMPO) =>
  explain(sheet, n, toCounts(values), weights(sheet, strategy));

/** Bewertung mit Rechenschritten dafür, von den Augen `values` genau die Treffer `groups` (je [a] oder [a, b]) zu nehmen. */
export function explainHits(sheet, n, values, groups, strategy = TEMPO) {
  const rest = toCounts(values);
  for (const v of groups.flat()) rest[v]--;
  return explainTake(sheet, n, groups.length, rest, weights(sheet, strategy), groups);
}

/** Nur die Punkte. */
export const rateNumber = (...args) => explainNumber(...args)?.score ?? null;
export const rateHits = (...args) => explainHits(...args).score;
