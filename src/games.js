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
/** Offene Spiele, die mit anderen zuerst. */
export const active = (list) => {
  const open = list.filter((g) => !g.info?.done);
  return [...open.filter((g) => !isSolo(g)), ...open.filter(isSolo)];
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

export function status(g) {
  const i = g.info;
  if (!i) return 'Online';
  const game = i.series > 1 ? `Spiel ${i.round} von ${i.series}` : 'Einzelnes Spiel';
  const now = i.done
    ? 'Beendet'
    : i.phase === 'lobby'
      ? 'Noch nicht gestartet'
      : i.phase === 'over'
        ? `${game} beendet`
        : game;
  return `${g.kind === 'local' ? 'Dieses Gerät' : 'Online'} · ${now}`;
}
