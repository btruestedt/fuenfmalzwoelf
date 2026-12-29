// „Meine Spiele“: Liste der Räume und lokalen Spiele, die dieses Gerät kennt. Reine Funktionen ohne DOM.
// Eintrag: { id, kind: 'online' | 'local', pid, updated, info }. Bei Online-Spielen ist id der Raumcode.

import { currentPlayer, seriesDone } from './game.js';

export const HOME_MAX = 3; // so viele Spiele stehen auf der Startseite, der Rest auf einer eigenen Seite
const KEEP = 40; // älteste Einträge darüber hinaus vergessen
const KEEP_SOLO = 5; // von allein gespielten nur die neuesten, damit sie die Liste nicht füllen

/** Was die Liste über einen Spielstand wissen muss. */
export function summarize(s, pid = null) {
  return {
    names: s.players.filter((p) => p.id !== pid).map((p) => p.name),
    count: s.players.length,
    phase: s.phase,
    round: s.round || 0,
    series: s.series || 1,
    done: s.phase === 'over' && seriesDone(s),
    meet: s.phase === 'lobby' ? (s.meet?.at ?? null) : null,
    declined: s.phase === 'lobby' ? (s.declined || []).map((d) => d.name) : [],
    myTurn: !!pid && s.phase === 'play' && currentPlayer(s)?.id === pid,
  };
}

/** Lohnt es sich, dieses lokale Spiel aufzuheben? Eben erst geöffnete nicht. */
export const worthKeeping = (s) =>
  s.players.length > 1 || (s.phase !== 'lobby' && (s.round > 1 || s.players.some((p) => p.turns)));

const isSolo = (g) => g.info?.count === 1 && g.info.phase !== 'lobby';

/** Eintrag anlegen oder ergänzen; liefert eine neue Liste, zuletzt benutzte zuerst. */
export function upsert(list, entry) {
  const old = list.find((g) => g.id === entry.id);
  let solo = 0;
  return [{ ...old, ...entry }, ...list.filter((g) => g !== old)]
    .sort((a, b) => b.updated - a.updated)
    .filter((g) => !isSolo(g) || g.kind === 'online' || ++solo <= KEEP_SOLO)
    .slice(0, KEEP);
}

export const remove = (list, id) => list.filter((g) => g.id !== id);
const GRACE = 3 * 3600e3; // so lange nach der Uhrzeit gilt eine Verabredung noch als aktuell
export const upcoming = (at, now = Date.now()) => !!at && at > now - GRACE;

/** Offene Spiele: anstehende Verabredungen (nächste zuerst), dann Spiele mit anderen, dann Solo-Spiele. */
export const active = (list, now = Date.now()) => {
  const all = list.filter((g) => !g.info?.done);
  const soon = all.filter((g) => upcoming(g.info?.meet, now)).sort((a, b) => a.info.meet - b.info.meet);
  const open = all.filter((g) => !soon.includes(g));
  return [...soon, ...open.filter((g) => !isSolo(g)), ...open.filter(isSolo)];
};
export const finished = (list) => list.filter((g) => g.info?.done);

/** „Anna“, „Anna und Bernd“, „Anna, Bernd und Clara“ */
export const joinNames = (names) =>
  names.length < 2 ? names[0] || '' : `${names.slice(0, -1).join(', ')} und ${names.at(-1)}`;

export function title(g) {
  const i = g.info;
  if (!i) return `Raum ${g.id}`;
  if (g.kind === 'local') return i.count > 1 ? joinNames(i.names) : 'Allein';
  if (i.names.length) return `Mit ${joinNames(i.names)}`;
  return i.phase === 'lobby' ? 'Noch keine Mitspieler' : 'Allein im Raum';
}

/** „heute 19:05“, „gestern“, „24.12.“ */
export function when(time, now = Date.now()) {
  const d = new Date(time);
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (time >= midnight) return `heute ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
  if (time >= new Date(midnight - 12 * 3600e3).setHours(0, 0, 0, 0)) return 'gestern';
  return `${d.getDate()}.${d.getMonth() + 1}.`;
}

const clock = (d) => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const dayStart = (t) => new Date(t).setHours(0, 0, 0, 0);

/** Zeitpunkt einer Verabredung: „heute, 20:00 Uhr“, „morgen, …“, sonst „Mi., 30.12., …“ */
export function meetText(at, now = Date.now()) {
  const d = new Date(at);
  const days = Math.round((dayStart(at) - dayStart(now)) / 864e5);
  const day =
    days === 0 ? 'heute' : days === 1 ? 'morgen' : `${d.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '')}., ${d.getDate()}.${d.getMonth() + 1}.`;
  return `${day}, ${clock(d)} Uhr`;
}

/** Dasselbe für Nachrichten, die erst später gelesen werden: „Mittwoch, 30. Dezember, 20:00 Uhr“ */
export const meetDate = (at) =>
  `${new Date(at).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}, ${clock(new Date(at))} Uhr`;

/** Wert für <input type="datetime-local"> in Ortszeit. */
export function toInput(at) {
  const d = new Date(at);
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Vorschlag: heute 20 Uhr, ab 19 Uhr morgen 20 Uhr. */
export function suggestMeet(now = Date.now()) {
  const d = new Date(now);
  if (d.getHours() >= 19) d.setDate(d.getDate() + 1);
  return d.setHours(20, 0, 0, 0);
}

export function status(g, now = Date.now()) {
  const i = g.info;
  if (!i) return 'Online';
  if (i.meet) return `${upcoming(i.meet, now) ? 'Verabredet' : 'War verabredet'}: ${meetText(i.meet, now)}`;
  const game = i.series > 1 ? `Spiel ${i.round} von ${i.series}` : 'Einzelnes Spiel';
  const stand = i.done
    ? 'Beendet'
    : i.phase === 'lobby'
      ? 'Noch nicht gestartet'
      : i.phase === 'over'
        ? `${game} beendet`
        : game;
  return `${g.kind === 'local' ? 'Dieses Gerät' : 'Online'} · ${stand}`;
}
