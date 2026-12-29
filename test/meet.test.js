import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/game.js';
import { active, meetDate, meetText, status, suggestMeet, summarize, toInput } from '../src/games.js';
import { meetingIcs } from '../server/ics.js';

const room = (...names) => {
  const s = G.newGame();
  names.forEach((n, i) => G.addPlayer(s, `p${i}`, n));
  return s;
};
const at = (...a) => new Date(...a).getTime();

test('Zu- und absagen, auch umentschieden', () => {
  const s = room('Ben', 'Anna');
  assert.equal(G.setMeet(s, 1000), true);
  assert.equal(G.setMeet(s, 1000), false);
  G.setMeet(s, 2000);
  assert.deepEqual(s.meet, { at: 2000, rev: 1 });
  assert.equal(G.decline(s, 'p1', 'Anna'), true);
  assert.equal(G.decline(s, 'p1', 'Anna'), false);
  assert.deepEqual([s.players.length, s.declined], [1, [{ id: 'p1', name: 'Anna' }]]);
  G.addPlayer(s, 'p1', 'Anna');
  assert.deepEqual([s.players.length, s.declined.length], [2, 0]);
});

test('Start nur mit den Anwesenden; wer später kommt, steigt ein', () => {
  const s = room('Ben', 'Anna', 'Clara');
  G.setMeet(s, 1000);
  assert.equal(G.begin(s, []), false);
  assert.equal(G.begin(s, ['p0', 'p1', 'fremd']), true);
  assert.deepEqual(s.players.map((p) => p.name), ['Ben', 'Anna']);
  assert.equal(s.meet, null);
  assert.equal(G.joinMode(s, 'p2'), 'now');
});

test('Nächste Verabredung steht oben', () => {
  const now = at(2026, 11, 29, 12);
  const g = (id, meet) => {
    const s = room('Ben', 'Anna');
    G.setMeet(s, meet);
    return { id, kind: 'online', updated: 1, info: summarize(s, 'p0') };
  };
  const list = [g('ohne', null), g('spaet', now + 9e7), g('frueh', now + 1e6), g('vorbei', now - 9e7)];
  assert.deepEqual(active(list, now).map((x) => x.id), ['frueh', 'spaet', 'ohne', 'vorbei']);
  assert.match(status(list[1], now), /^Verabredet: morgen/);
  assert.match(status(list[3], now), /^War verabredet/);
});

test('Zeitangaben in Ortszeit', () => {
  const now = at(2026, 11, 29, 12);
  assert.equal(meetText(at(2026, 11, 29, 20), now), 'heute, 20:00 Uhr');
  assert.equal(meetText(at(2026, 11, 30, 9, 5), now), 'morgen, 09:05 Uhr');
  assert.equal(meetText(at(2027, 0, 2, 20), now), 'Sa., 2.1., 20:00 Uhr');
  assert.equal(meetDate(at(2026, 11, 30, 20)), 'Mittwoch, 30. Dezember, 20:00 Uhr');
  assert.equal(new Date(toInput(now)).getTime(), now);
  assert.equal(suggestMeet(now), at(2026, 11, 29, 20));
  assert.equal(suggestMeet(at(2026, 11, 31, 19, 30)), at(2027, 0, 1, 20));
});

test('Kalendereintrag', () => {
  const ics = meetingIcs({ code: 'ABCD', at: Date.UTC(2026, 11, 30, 19), rev: 2, url: 'https://x.de/#ABCD', now: 0 });
  assert.match(ics, /DTSTART:20261230T190000Z\r\nDTEND:20261230T200000Z/);
  assert.match(ics, /UID:raum-ABCD@.*\r\nSEQUENCE:2/);
  assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
  assert.ok(!/[^\r]\n/.test(ics));
});
