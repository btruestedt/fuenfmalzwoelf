import test from 'node:test';
import assert from 'node:assert/strict';
import { CHANCE, rateHits, rateNumber } from '../src/hints.js';

const sheet = (have = {}, rest = 0) => Array.from({ length: 13 }, (_, n) => (n ? have[n] ?? rest : 0));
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
  near(rateNumber(sheet(), 12, v), 12 + CHANCE[12][4] * 12);
  assert.ok(rateNumber(sheet(), 12, v) > rateNumber(sheet(), 1, v));
  const w = [1, 2, 3, 4, 5, 6];
  near(rateNumber(sheet(), 7, w), 6 + 3 + CHANCE[7][6] * 2);
  assert.ok(rateNumber(sheet(), 7, w) > rateNumber(sheet(), 11, w));
});

test('Schon gesammelte Zahlen: voll machen kostet, verwertbare Reste zählen mit', () => {
  // Rest 4, 5, 1 ergibt zwei 5er (4+1 und 5), alle Würfel verbraucht
  near(rateNumber(sheet({ 3: 2 }), 3, [3, 3, 3, 4, 5, 1]), 3 - 4 + 2 + 3 + CHANCE[5][6]);
  // 3, 3, 1+2 machen die 3 voll, 3+6 gibt die 9, alle Würfel verbraucht
  near(rateNumber(sheet({ 3: 2 }), 3, [3, 3, 3, 6, 1, 2]), 3 - 4 + 3 + 3 + CHANCE[9][6] * 3);
  // 7 oder 8, die 8 würde voll: Es kommt darauf an, ob die übrigen 2, 2 noch etwas bringen.
  const v = [5, 5, 2, 2, 3, 3];
  const stuck = sheet({ 8: 3, 2: 5, 4: 5 });
  assert.ok(rateNumber(stuck, 7, v) > rateNumber(stuck, 8, v));
  assert.ok(rateNumber(sheet({ 8: 3 }), 8, v) > rateNumber(sheet({ 8: 3 }), 7, v));
  assert.equal(rateNumber(sheet({ 7: 5 }), 7, v), null);
});

test('Gegen Ende kostet das Vollmachen nichts mehr; Sieg schlägt alles', () => {
  const s = sheet({ 6: 4, 12: 0 }, 5);
  near(rateNumber(s, 6, [6, 1, 1, 1, 1, 1]), 1);
  assert.equal(rateNumber(sheet({ 6: 4 }, 5), 6, [6, 1, 1, 1, 1, 1]), Infinity);
});

test('Trefferauswahl: bewertet wird, was mit den übrigen Würfeln noch geht', () => {
  const s = sheet({ 3: 4 });
  const v = [3, 1, 2, 6];
  near(rateHits(s, 3, 1, v, [1, 2]), 1 - 4 + 3 + 3 + CHANCE[9][6] * 3); // 3+6 bleibt für die 9
  assert.ok(rateHits(s, 3, 1, v, [1, 2]) > rateHits(s, 3, 1, v, [3]));
});
