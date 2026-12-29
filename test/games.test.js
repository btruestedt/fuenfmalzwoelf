import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/game.js';
import { active, finished, joinNames, remove, status, summarize, title, upsert, when, worthKeeping } from '../src/games.js';
import { homeHTML } from '../src/home.js';

const state = (...names) => {
  const s = G.newGame();
  names.forEach((n, i) => G.addPlayer(s, `p${i}`, n));
  return s;
};
const online = (s, pid, id = 'ABCD', updated = 1) => ({ id, kind: 'online', pid, updated, info: summarize(s, pid) });
const page = (o) => homeHTML({ page: 'home', name: 'Ben', error: '', games: [], present: {}, invite: null, esc: String, build: 'x', ...o });

test('Zusammenfassung: Mitspieler, Stand und wer dran ist', () => {
  const s = state('Ben', 'Anna', 'Clara');
  assert.equal(title(online(s, 'p0')), 'Mit Anna und Clara');
  assert.equal(status(online(s, 'p0')), 'Online · Noch nicht gestartet');
  G.begin(s);
  G.startRoll(s, 'p0', 6);
  G.startRoll(s, 'p1', 2);
  G.startRoll(s, 'p2', 1);
  assert.equal(status(online(s, 'p0')), 'Online · Spiel 1 von 5');
  assert.equal(summarize(s, 'p0').myTurn, true);
  assert.equal(summarize(s, 'p1').myTurn, false);
  assert.equal(title({ kind: 'local', info: summarize(s) }), 'Ben, Anna und Clara');
  assert.equal(joinNames([]), '');
});

test('Liste: zuletzt benutzte zuerst, je Spiel ein Eintrag, übernommener Platz bleibt', () => {
  let l = upsert([], { id: 'A', updated: 1, pid: 'x' });
  l = upsert(l, { id: 'B', updated: 2 });
  l = upsert(l, { id: 'A', updated: 3 });
  assert.deepEqual(l.map((g) => g.id), ['A', 'B']);
  assert.equal(l[0].pid, 'x');
  assert.deepEqual(remove(l, 'A').map((g) => g.id), ['B']);
  l = [{ id: '1', info: { done: true } }, { id: '2', info: { done: false } }, { id: '3', info: null }];
  assert.deepEqual([active(l).length, finished(l).length], [2, 1]);
});

test('Solo-Spiele verdrängen Spiele mit anderen nicht', () => {
  const solo = state('Ben');
  G.begin(solo);
  let l = upsert([], online(state('Ben', 'Anna'), 'p0', 'RAUM', 1));
  for (let i = 0; i < 9; i++) l = upsert(l, { id: `s${i}`, kind: 'local', updated: 10 + i, info: summarize(solo) });
  assert.equal(l.length, 6); // fünf neueste und der Raum
  assert.equal(active(l)[0].id, 'RAUM');
});

test('Zeitangabe', () => {
  const now = new Date(2026, 11, 29, 20, 0).getTime();
  assert.equal(when(new Date(2026, 11, 29, 9, 5).getTime(), now), 'heute 09:05');
  assert.equal(when(new Date(2026, 11, 28, 23, 0).getTime(), now), 'gestern');
  assert.equal(when(new Date(2026, 11, 27, 23, 59).getTime(), now), '27.12.');
});

test('Nur geöffnete, nie gespielte lokale Spiele werden nicht aufgehoben', () => {
  const s = state('Ben');
  assert.equal(worthKeeping(s), false);
  G.begin(s);
  assert.equal(worthKeeping(s), false);
  G.roll(s, [1, 2, 3, 4, 5, 6]);
  assert.equal(worthKeeping(s), true);
});

test('Startseite zeigt höchstens drei Spiele, der Rest steht auf der eigenen Seite', () => {
  const games = [1, 2, 3, 4, 5].map((i) => online(state('Ben', `Gast${i}`), 'p0', `RAUM${i}`, 10 - i));
  const count = (html) => html.split('data-act="open"').length - 1;
  assert.equal(count(page({ games })), 3);
  assert.match(page({ games }), /Alle 5 Spiele anzeigen/);
  assert.equal(count(page({ page: 'games', games })), 5);
  assert.equal(count(page()), 0);
});

test('Einladung nennt, wer einlädt', () => {
  const invite = { code: 'ABCD', names: ['Ben'], phase: 'lobby' };
  assert.match(page({ page: 'invite', name: '', invite }), /Ben lädt dich ein/);
  assert.match(page({ page: 'invite', invite: { ...invite, names: ['Ben', 'Anna'] } }), /Ben und Anna laden dich ein/);
  assert.match(page({ page: 'invite', invite: { code: 'ABCD', missing: true } }), /gibt es nicht/);
});
