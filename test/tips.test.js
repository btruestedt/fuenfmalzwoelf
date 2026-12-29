import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/game.js';
import { TIPS, tipFor } from '../src/tips.js';
import { EXAMPLE, rulesHTML } from '../src/rules.js';

const solo = () => {
  const s = G.newGame();
  G.addPlayer(s, 'a', 'Anna');
  G.begin(s);
  return s;
};

test('Tipps folgen der Lage im ersten Zug', () => {
  const s = solo();
  assert.equal(tipFor(s), 'goal');
  G.roll(s, [6, 6, 1, 2, 2, 3]);
  assert.equal(tipFor(s), 'choose');
  assert.equal(tipFor(s, ['choose']), null);
  G.chooseNumber(s, 6);
  assert.equal(tipFor(s), 'more');
  G.roll(s, [1, 1, 1, 1]); // kein Treffer
  assert.equal(tipFor(s), null); // zweiter Zug: das Ziel ist bekannt
});

test('Tipps: Auswahl der Würfel, Zahl voll, alle Würfel verbraucht', () => {
  const s = solo();
  s.players[0].sheet[6] = 4;
  G.roll(s, [6, 1, 5, 4, 4, 3]);
  G.chooseNumber(s, 6);
  assert.equal(tipFor(s), 'hits');
  G.chooseHits(s, 0);
  assert.equal(tipFor(s), 'rest');

  const t = solo();
  G.roll(t, [1, 5, 2, 4, 3, 3]);
  G.chooseNumber(t, 6);
  assert.equal(tipFor(t), 'all');

  // Zahl voll ohne Restwürfel: Nach dem neuen Wurf wird frei gewählt, das ist keine Wahl aus Resten.
  const u = solo();
  u.players[0].sheet[6] = 2;
  G.roll(u, [1, 5, 2, 4, 3, 3]);
  G.chooseNumber(u, 6);
  assert.equal(tipFor(u), 'all');
  G.roll(u, [1, 2, 3, 4, 5, 5]);
  assert.equal(tipFor(u), 'choose');
});

test('Zu jedem Schlüssel gibt es einen Text, außerhalb des Zugs keinen Tipp', () => {
  assert.deepEqual(Object.keys(TIPS), ['goal', 'choose', 'more', 'hits', 'rest', 'all']);
  assert.equal(tipFor(G.newGame()), null);
});

test('Das Beispiel der Regelseite stimmt', () => {
  const dice = EXAMPLE.dice.map((v, id) => ({ id, v }));
  const groups = G.hitGroups(dice, EXAMPLE.target);
  const values = groups.map((g) => g.ids.map((id) => dice[id].v));
  assert.deepEqual(values, EXAMPLE.groups);
  const used = new Set(groups.flatMap((g) => g.ids));
  assert.deepEqual(dice.filter((d) => !used.has(d.id)).map((d) => d.v), EXAMPLE.left);
  assert.match(rulesHTML({ die: String, tips: true }), /Spielregeln/);
});
