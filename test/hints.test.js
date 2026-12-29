import test from 'node:test';
import assert from 'node:assert/strict';
import { CHANCE, RECORD, TEMPO, explainHits, explainNumber, rateHits, rateNumber } from '../src/hints.js';

const sheet = (have = {}, rest = 0) => Array.from({ length: 13 }, (_, n) => (n ? have[n] ?? rest : 0));
const { hit, full, free, same } = TEMPO;
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} statt ${b}`);

test('Trefferwahrscheinlichkeiten sind exakt', () => {
  near(CHANCE[12][6], 0.263);
  near(CHANCE[6][6], 0.979);
  near(CHANCE[9][4], 0.448);
  near(CHANCE[8][2], 5 / 36);
  assert.equal(CHANCE[7][1], 0);
});

test('Seltene Zahlen und aufgebrauchte Würfel zählen mehr', () => {
  const v = [6, 6, 1, 1, 1, 4];
  near(rateNumber(sheet(), 12, v), hit[12] * (1 + CHANCE[12][4]));
  assert.ok(rateNumber(sheet(), 12, v) > rateNumber(sheet(), 1, v));
  const w = [1, 2, 3, 4, 5, 6];
  near(rateNumber(sheet(), 7, w), hit[7] * (3 + CHANCE[7][6]) + same);
  assert.ok(rateNumber(sheet(), 7, w) > rateNumber(sheet(), 11, w));
});

test('Schon gesammelte Zahlen: voll machen kostet, verwertbare Reste zählen mit', () => {
  // Rest 4, 5, 1 ergibt zwei 5er (4+1 und 5), alle Würfel verbraucht
  near(rateNumber(sheet({ 3: 2 }), 3, [3, 3, 3, 4, 5, 1]), 3 * hit[3] - full * CHANCE[3][6] + hit[5] * (2 + CHANCE[5][6]) + same);
  // 3, 3, 1+2 machen die 3 voll, 3+6 gibt die 9, alle Würfel verbraucht
  near(rateNumber(sheet({ 3: 2 }), 3, [3, 3, 3, 6, 1, 2]), 3 * hit[3] - full * CHANCE[3][6] + hit[9] * (1 + CHANCE[9][6]) + same);
  // 7 oder 8, die 8 würde voll: Es kommt darauf an, ob die übrigen 2, 2 noch etwas bringen.
  const v = [5, 5, 2, 2, 3, 3];
  const stuck = sheet({ 8: 3, 2: 5, 4: 5 });
  assert.ok(rateNumber(stuck, 7, v) > rateNumber(stuck, 8, v));
  assert.ok(rateNumber(sheet({ 8: 3 }), 8, v) > rateNumber(sheet({ 8: 3 }), 7, v));
  assert.equal(rateNumber(sheet({ 7: 5 }), 7, v), null);
});

test('Je weniger Zahlen offen sind, desto weniger kostet das Vollmachen; Sieg schlägt alles', () => {
  const s = sheet({ 6: 4, 12: 0 }, 5); // nur noch eine andere Zahl offen: ein Sechstel des Abzugs
  near(rateNumber(s, 6, [6, 1, 1, 1, 1, 1]), hit[6] - (full / 6) * CHANCE[6][6]);
  assert.equal(rateNumber(sheet({ 6: 4 }, 5), 6, [6, 1, 1, 1, 1, 1]), Infinity);
});

test('Erst die 6 voll machen, dann die 2 nehmen: besser als mit einem Würfel auf die 2 zu hoffen', () => {
  // Exakt berechnet: im Schnitt noch 5,85 Runden mit der 6, 5,96 mit der 2
  const s = sheet({ 2: 0, 6: 4, 7: 2, 9: 0, 11: 4 }, 5);
  for (const w of [TEMPO, RECORD]) assert.ok(rateNumber(s, 6, [6, 2], w) > rateNumber(s, 2, [6, 2], w) + 1);
});

test('Trefferauswahl: bewertet wird, was mit den übrigen Würfeln noch geht', () => {
  const s = sheet({ 3: 4 });
  const v = [3, 1, 2, 6];
  near(rateHits(s, 3, v, [[1, 2]]), hit[3] - full * CHANCE[3][6] + hit[9] * (1 + CHANCE[9][6]) + same); // 3+6 bleibt für die 9
  assert.ok(rateHits(s, 3, v, [[1, 2]]) > rateHits(s, 3, v, [[3]]));
});

test('Was sich auf mehr Arten würfeln lässt, zählt weniger: eine 3 mehr als eine 4', () => {
  const v = [3, 4, 5, 5, 6, 6];
  for (const w of [TEMPO, RECORD]) assert.ok(rateNumber(sheet(), 3, v, w) > rateNumber(sheet(), 4, v, w));
});

test('Tempo und Rekordjagd empfehlen manchmal Verschiedenes', () => {
  const v = [6, 6, 4, 4, 2, 2]; // eine 12, oder drei 8er und mit allen Würfeln weiter
  const best = (w) => [...Array(12)].map((_, i) => i + 1).reduce((a, n) => ((rateNumber(sheet(), n, v, w) ?? -99) > (rateNumber(sheet(), a, v, w) ?? -99) ? n : a));
  assert.equal(best(TEMPO), 12);
  assert.equal(best(RECORD), 8);
});

test('Rechenweg: Schritte ergeben zusammen die Punktzahl', () => {
  const s = sheet({ 1: 5, 5: 4, 6: 4, 8: 5, 9: 2, 10: 5, 11: 2 });
  const r = explainNumber(s, 6, [2, 1, 3, 3, 5, 1]);
  assert.deepEqual(r.steps.map((x) => x.kind), ['hit', 'full', 'hit', 'again', 'same']);
  assert.deepEqual(r.steps[0].groups, [[1, 5]]); // danach bleiben 1, 2, 3, 3 für drei 3er
  assert.deepEqual(r.steps[2].groups, [[3], [3], [1, 2]]);
  near(r.steps.reduce((sum, x) => sum + x.points, 0), 3.8);
  near(r.score, rateNumber(s, 6, [2, 1, 3, 3, 5, 1]));
  // 11 mit einem Restwürfel: Zug vorbei; letzte Zahl voll: Sieg
  assert.deepEqual(explainNumber(sheet(), 11, [5, 6, 2]).steps.map((x) => x.kind), ['hit', 'end']);
  assert.deepEqual(explainHits(sheet({ 6: 4 }, 5), 6, [6, 1], [[6]]).steps.map((x) => x.kind), ['hit', 'win']);
});
