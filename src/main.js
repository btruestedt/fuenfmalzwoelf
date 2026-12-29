import './style.css';
import * as G from './game.js';
import { FULL_COST_OPEN, RECORD, TEMPO, explainHits, explainNumber } from './hints.js';
import { DiceView } from './dice3d.js';
import * as sound from './sound.js';
import { enableShake, setShakeHandler } from './shake.js';
import { Net, peek } from './net.js';
import * as Games from './games.js';
import { homeHTML, meetField } from './home.js';
import { TIPS, tipFor } from './tips.js';
import { rulesHTML } from './rules.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const store = {
  get: (k) => {
    try {
      return localStorage.getItem(`wuerfel.${k}`);
    } catch {
      return null;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(`wuerfel.${k}`, v);
    } catch {}
  },
  remove: (k) => {
    try {
      localStorage.removeItem(`wuerfel.${k}`);
    } catch {}
  },
};
const randomId = () => Math.random().toString(36).slice(2, 10);
const randomCode = () =>
  Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
function rollDie() {
  const buf = new Uint8Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= 252); // 252 = 6 * 42: ohne Verzerrung
  return (buf[0] % 6) + 1;
}

const app = {
  mode: null, // 'local' | 'online'
  state: null,
  myId: store.get('pid') || randomId(),
  name: store.get('name') || '', // zuletzt benutzter Name, '' = keiner eingegeben
  room: null,
  net: null,
  connected: false,
  peers: [],
  pending: null, // zuletzt gesendete, noch nicht bestätigte Aktion
  viewPid: null, // angetippter Spieler, dessen Blatt gezeigt wird
  shake: false,
  hints: store.get('hints') === '1', // Solo: Wahlmöglichkeiten mit Punkten bewerten
  overview: false, // Spiele-Übersicht eingeblendet
  page: 'home', // Unterseite der Startseite, siehe home.js
  error: '', // Fehlermeldung auf der Startseite
  meetOn: false, // neuer Raum: verabreden statt gleich spielen
  meetAt: Games.suggestMeet(), // ausgewählter Zeitpunkt
  meetEdit: false, // in der Lobby wird gerade der Termin geändert
  declining: false, // Raum nur betreten, um abzusagen
  localId: null, // Kennung des laufenden lokalen Spiels
  games: [], // „Meine Spiele“, siehe games.js
  explain: null, // Solo: Nummer der Wahlmöglichkeit, deren Rechenweg gezeigt wird
  tips: store.get('tips') !== 'off', // Hinweise für Neulinge
  tipsSeen: (store.get('tipsSeen') || '').split(',').filter(Boolean),
  tip: null, // gerade angezeigter Hinweis, siehe tips.js
  ended: null, // gerade beendeter Zug, der vor dem Spielerwechsel noch kurz angezeigt wird
};
if (app.name === 'Spieler') app.name = ''; // ältere Versionen speicherten den Platzhalter mit
store.set('pid', app.myId);

/** Punkte mit Vorzeichen (echtes Minuszeichen). */
const pts = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

// ---------- Zwischenspeichern im Browser ----------
// Lokale Spiele leben nur hier; Online-Spiele liegen zusätzlich auf dem Server.

const saveGames = () => store.set('games', JSON.stringify(app.games));

function persist() {
  const s = app.state;
  const updated = Date.now();
  if (app.mode === 'local') {
    if (!Games.worthKeeping(s)) return;
    store.set(`local.${app.localId}`, JSON.stringify(s));
    remember({ id: app.localId, kind: 'local', updated, info: Games.summarize(s) });
  } else if (app.mode === 'online') {
    store.set('online', JSON.stringify({ room: app.room, state: s }));
    remember({ id: app.room, kind: 'online', pid: app.myId, updated, info: Games.summarize(s, app.myId) });
  }
}

function remember(entry) {
  const before = app.games;
  app.games = Games.upsert(before, entry);
  for (const g of before) if (g.kind === 'local' && !app.games.some((x) => x.id === g.id)) store.remove(`local.${g.id}`);
  saveGames();
}

function forget(id) {
  app.games = Games.remove(app.games, id);
  store.remove(`local.${id}`);
  saveGames();
}

/** Liste laden; beim ersten Mal die Spiele aus älteren Versionen übernehmen (je eines online und lokal). */
function loadGames() {
  const parse = (k) => {
    try {
      return JSON.parse(store.get(k));
    } catch {
      return null;
    }
  };
  const list = parse('games');
  if (Array.isArray(list)) return void (app.games = list);
  const updated = Date.now();
  const room = store.get('room');
  if (room) {
    const state = savedOnline(room);
    remember({ id: room, kind: 'online', pid: app.myId, updated, info: state && Games.summarize(state, app.myId) });
  }
  const local = parse('local');
  if (local?.players) {
    const id = randomId();
    store.set(`local.${id}`, JSON.stringify(local));
    remember({ id, kind: 'local', updated: updated - 1, info: Games.summarize(local) });
  }
  saveGames();
  store.remove('local');
  store.remove('room');
}

function savedOnline(code) {
  try {
    const o = JSON.parse(store.get('online'));
    return o?.room === code ? o.state : null;
  } catch {
    return null;
  }
}

let invite = null; // Einladung: { code, loading, missing, names, member, phase }
let present = {}; // je Raum die Namen der Mitspieler, die gerade da sind
const devicePid = app.myId; // Kennung dieses Geräts; ein übernommener Platz gilt nur in seinem Raum
let view = null;
let viewFresh = true;

// ---------- Zustandsänderungen ----------

/** Wendet eine Spielaktion an, schickt das Ergebnis ggf. an die Mitspieler und zeigt es an. */
function dispatch(fn, anim = null) {
  if (app.mode === 'online' && !app.connected) return;
  const next = structuredClone(app.state);
  if (fn(next) === false) return;
  next.v = app.state.v + 1;
  if (app.mode === 'online') {
    app.pending = { fn };
    app.net.send({ t: 'state', state: next, anim });
  }
  enqueue({ state: next, anim });
}

// Eingehende Stände werden nacheinander abgearbeitet, damit Wurf-Animationen
// vollständig laufen, bevor das Ergebnis im Blatt erscheint.
const queue = [];
let pumping = false;
let session = 0; // zählt beim Verlassen hoch: Was danach noch wartet, gilt nicht mehr

const TURN_PAUSE = 2000; // ms, die ein beendeter Zug vor dem Spielerwechsel stehen bleibt

/** Der Stand, wie er direkt vor dem Spielerwechsel aussah – oder null, wenn keiner gewechselt hat. */
function endedTurn(s) {
  const e = s.events?.find((x) => x.kind === 'end');
  const current = s.players.findIndex((p) => p.id === e?.pid);
  if (!e?.turn || current < 0 || s.players.length < 2) return null;
  return { ...s, current, turn: { ...e.turn, step: 'ended' } };
}

function enqueue(item) {
  queue.push(item);
  pump();
}

async function pump() {
  if (pumping) return;
  pumping = true;
  document.body.classList.add('busy');
  while (queue.length) {
    const it = queue.shift();
    const mine = session;
    if (!it.force && app.state && it.state.v <= app.state.v) continue;
    if (it.anim && view) {
      if (it.anim.solo) view.showOnly(it.anim.ids);
      await view.roll(it.anim.ids, it.anim.values);
      if (mine !== session) continue;
    }
    if (app.state?.current !== it.state.current) app.viewPid = null;
    app.state = it.state;
    persist();
    // Wartet schon der nächste Stand, hinkt dieses Gerät hinterher: dann ohne Pause aufholen.
    app.ended = it.force || queue.length ? null : endedTurn(it.state);
    render();
    if (!it.force) announce(it.state);
    if (app.ended) {
      await new Promise((done) => setTimeout(done, TURN_PAUSE));
      if (mine !== session) continue;
      app.ended = null;
      app.viewPid = null;
      render();
    }
    it.then?.();
    maybeJoin();
  }
  pumping = false;
  document.body.classList.remove('busy');
}

const nameError = () => `Den Namen „${app.name}“ verwendet in diesem Raum schon jemand. Bitte gib einen anderen ein.`;

/** Online: Wer den Raum betritt, trägt sich selbst in die Spielerliste ein. */
function maybeJoin() {
  const s = app.state;
  if (app.mode !== 'online' || app.pending || !app.connected) return;
  if (app.declining) {
    // Die Absage ist erst sicher, wenn der Server sie bestätigt hat (siehe 'ok').
    dispatch((st) => G.decline(st, app.myId, app.name));
    if (!app.pending) leaveDeclined();
    return;
  }
  const mine = [...s.players, ...(s.waiting || [])].find((p) => p.id === app.myId);
  if (mine) {
    // Wer mit geändertem Namen zurückkommt, heißt ab jetzt auch im Spiel so.
    if (!app.checkName) return;
    app.checkName = false;
    if (!app.name || app.name === mine.name) return;
    if (G.nameTaken(s, app.name, app.myId)) {
      return leave(nameError(), app.room);
    }
    return dispatch((st) => G.rename(st, app.myId, app.name));
  }
  app.checkName = false;
  if (s.phase !== 'lobby') return;
  if (G.nameTaken(s, app.name)) return leave(nameError(), app.room);
  dispatch((st) => G.join(st, app.myId, app.name));
}

// ---------- Netzwerk ----------

function startOnline(code, create) {
  app.mode = 'online';
  app.room = code;
  app.myId = app.games.find((g) => g.id === code)?.pid || devicePid;
  app.checkName = true;
  history.replaceState(null, '', `#${code}`);
  app.net = new Net({
    room: code,
    pid: app.myId,
    create,
    getState: () => app.state ?? savedOnline(code),
    onStatus: (up) => {
      app.connected = up;
      if (up) checkVersion(); // nach einem Server-Neustart liegt oft eine neue Version bereit
      render();
    },
    on: onNet,
  });
  render();
}

function onNet(m) {
  switch (m.t) {
    case 'joined':
      app.pending = null; // eine unbestätigte Aktion ging mit der alten Verbindung verloren
      if (!m.state) {
        const s = G.newGame();
        G.addPlayer(s, app.myId, app.name);
        if (app.meetOn) G.setMeet(s, app.meetAt);
        s.v = 1;
        app.net.send({ t: 'state', state: s });
        enqueue({ state: s, force: true });
      } else {
        // Der Server hat recht, auch wenn hier schon ein nie angekommener Stand angezeigt wird.
        enqueue({ state: m.state, force: true });
      }
      break;
    case 'state':
      enqueue({ state: m.state, anim: m.anim });
      break;
    case 'ok':
      app.pending = null;
      if (app.declining) leaveDeclined();
      break;
    case 'reject': {
      // Jemand war schneller (z. B. beim gleichzeitigen Startwurf): auf dessen Stand aufsetzen.
      const p = app.pending;
      app.pending = null;
      enqueue({ state: m.state, force: true, then: () => p && dispatch(p.fn) });
      break;
    }
    case 'peers':
      app.peers = m.pids;
      render();
      break;
    case 'error':
      if (m.code === 'exists') {
        app.net.close();
        startOnline(randomCode(), true);
      } else {
        if (m.code === 'noroom') forget(app.room);
        leave(m.code === 'noroom' ? `Raum ${app.room} gibt es nicht (mehr).` : 'Beitritt nicht möglich.');
      }
      break;
  }
}

function leaveDeclined() {
  const code = app.room;
  leave();
  forget(code);
  app.page = 'declined';
  render();
}

/** @param {string} again Raumcode, dessen Einladungsseite danach erscheint (z. B. um den Namen zu ändern) */
function leave(error = '', again = '') {
  app.net?.close();
  session++;
  Object.assign(app, { mode: null, ended: null, state: null, room: null, net: null, connected: false, peers: [], pending: null });
  queue.length = 0;
  app.overview = false;
  app.explain = null;
  app.declining = app.meetEdit = app.meetOn = false;
  app.meetAt = Games.suggestMeet();
  invite = null;
  history.replaceState(null, '', location.pathname);
  app.page = 'home';
  app.error = error;
  if (again) openInvite(again);
  else {
    render();
    refreshGames();
  }
  if (again) $('#name')?.select();
}

// ---------- Wer darf gerade handeln? ----------

const isLocal = () => app.mode === 'local';
const playerName = (pid) => app.state.players.find((p) => p.id === pid)?.name ?? '?';
const isMe = (pid) => !isLocal() && pid === app.myId;

/** ID des Spielers, für den dieses Gerät jetzt handeln darf – oder null. */
function actor() {
  const s = app.state;
  if (!s) return null;
  if (s.phase === 'start') {
    const waiting = s.start.contenders.filter((id) => s.start.rolls[id] == null);
    return isLocal() ? waiting[0] ?? null : waiting.includes(app.myId) ? app.myId : null;
  }
  if (s.phase === 'play') {
    const cur = G.currentPlayer(s).id;
    return isLocal() || cur === app.myId ? cur : null;
  }
  return null;
}

function doRoll() {
  const s = app.state;
  const pid = actor();
  if (!pid || pumping || !$('#rules').hidden) return; // beim Lesen der Regeln nicht aus Versehen schütteln
  if (s.phase === 'start') {
    const v = rollDie();
    dispatch((st) => G.startRoll(st, pid, v), { ids: [0], values: [v], solo: true });
  } else if (s.turn.step === 'roll') {
    const ids = G.activeDice(s.turn).map((d) => d.id);
    const values = ids.map(rollDie);
    tipDone();
    dispatch((st) => G.roll(st, values), { ids, values });
  }
}

// ---------- Meldungen und Klänge ----------

let toastTimer = null;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function announce(s) {
  const msgs = [];
  for (const e of s.events || []) {
    if (e.kind === 'take') {
      msgs.push(e.done ? `${e.count} × ${e.n} – die ${e.n} ist komplett!` : `${e.count} × ${e.n}`);
      e.done ? sound.complete() : sound.hit(e.count);
    } else if (e.kind === 'allUsed') {
      msgs.push('Alle Würfel verbraucht – wieder mit sechs');
    } else if (e.kind === 'end') {
      msgs.push(
        e.reason === 'bust'
          ? 'Kein Treffer'
          : e.reason === 'hopeless'
            ? `Ein Würfel reicht nicht für die ${e.n}`
            : 'Keine offene Zahl in den Restwürfeln',
      );
      if (s.players.length > 1 && !app.ended) msgs.push(`${G.currentPlayer(s).name} ist dran`);
      sound.bust();
    } else if (e.kind === 'starter') {
      msgs.push(`${playerName(e.pid)} beginnt`);
    } else if (e.kind === 'tie') {
      msgs.push('Gleichstand – Stechen!');
    } else if (e.kind === 'win') {
      sound.win();
    }
  }
  if (msgs.length) toast(msgs.join(' · '));
}

// ---------- Darstellung ----------

function miniDie(v) {
  const on = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }[v];
  return `<span class="md">${Array.from({ length: 9 }, (_, i) => `<i${on.includes(i) ? ' class="on"' : ''}></i>`).join('')}</span>`;
}

function render() {
  const s = app.ended ?? app.state;
  const screen = !app.mode ? 'home' : !s ? 'wait' : s.phase === 'lobby' ? 'lobby' : 'game';
  for (const id of ['home', 'wait', 'lobby', 'game']) $(`#${id}`).hidden = id !== screen;
  if (screen === 'wait') $('#wait-title').textContent = `Verbinde mit Raum ${app.room} …`;
  if (screen === 'home') renderHome();
  if (screen === 'lobby') renderLobby(s);
  if (screen === 'game') renderGame(s);
  renderOverview(screen === 'game' ? s : null);
  renderExplain(screen === 'game' ? s : null);
}

const rounds = (n) => (n === 1 ? 'einer Runde' : `${n} Runden`);

/** Spiele-Übersicht: je Spiel die Punkte, die Runden des Gewinners und wer wann die 12 voll hatte. */
function renderOverview(s) {
  const el = $('#overview');
  el.hidden = !s || !app.overview;
  if (el.hidden) return;
  const scrolled = el.querySelector('.ovwrap')?.scrollTop || 0;
  const games = s.history || [];
  const head = s.players.map((p) => `<th>${esc(p.name)}</th>`).join('');
  const body = games
    .map((h) => {
      const cells = s.players
        .map((p) => {
          const at = h.at12?.[p.id];
          if (h.scores[p.id] == null) return '<td>–</td>'; // war in diesem Spiel noch nicht dabei
          return `<td class="${p.id === h.winner ? 'win' : ''}">
              <b>${pts(h.scores[p.id])}</b>
              <small>${at ? `12 in R. ${at}` : '12 offen'}</small>
            </td>`;
        })
        .join('');
      return `<tr><td>${h.round}</td><td>${h.turns || '–'}</td>${cells}</tr>`;
    })
    .join('');
  const sum = s.players.map((p) => `<td><b>${pts(p.total || 0)}</b></td>`).join('');
  el.innerHTML = `<div class="card">
      <h2>Spiele-Übersicht</h2>
      ${
        games.length
          ? `<div class="ovwrap"><table class="ov">
              <tr><th>Spiel</th><th>Runden</th>${head}</tr>
              ${body}
              <tr class="sum"><td colspan="2">Gesamt</td>${sum}</tr>
            </table></div>
            <p class="hint">Runden: so oft war der Gewinner an der Reihe. Klein darunter steht, in welcher eigenen Runde ein Spieler die 12 voll hatte.</p>`
          : '<p class="hint">Noch ist kein Spiel dieser Folge beendet.</p>'
      }
      <button class="btn ghost small" data-act="overview">Schließen</button>
    </div>`;
  const wrap = el.querySelector('.ovwrap');
  if (wrap) wrap.scrollTop = scrolled;
}

function renderHome() {
  const el = $('#home');
  // Trifft eine Antwort vom Server ein, während jemand tippt, bleiben Feld und Cursor erhalten.
  if (document.activeElement?.id === 'meet' && el.contains(document.activeElement)) return; // Auswahl nicht zuklappen
  const typing = el.contains(document.activeElement) && document.activeElement.matches('input') ? document.activeElement : null;
  const { id, value, selectionStart, selectionEnd } = typing || {};
  el.innerHTML = homeHTML({ page: app.page, name: app.name, error: app.error, games: app.games, meetOn: app.meetOn, meetAt: app.meetAt, present, invite, esc, build: BUILD });
  const again = id && el.querySelector(`#${id}`);
  if (again) {
    again.value = value;
    again.focus();
    again.setSelectionRange(selectionStart, selectionEnd);
  }
}

/** Aktuellen Stand der eigenen Online-Spiele holen: Wer ist da, wer ist dran? */
async function refreshGames() {
  const codes = app.games.filter((g) => g.kind === 'online').map((g) => g.id);
  if (app.mode || !codes.length) return;
  const rooms = await peek(codes);
  if (app.mode || !rooms) return;
  present = {};
  for (const [code, r] of Object.entries(rooms)) {
    const g = app.games.find((x) => x.id === code);
    if (!r || !g) continue;
    remember({ ...g, updated: Math.max(g.updated, r.updated), info: Games.summarize(r.state, g.pid) });
    present[code] = r.state.players.filter((p) => p.id !== g.pid && r.pids.includes(p.id)).map((p) => p.name);
  }
  render();
}

/** Einladungsseite für einen Raum zeigen und nachsehen, wer dort schon ist. */
async function openInvite(code) {
  const known = app.games.find((g) => g.id === code);
  const mine = (invite = {
    code,
    member: !!known,
    names: known?.info?.names || [],
    phase: known?.info?.phase,
  });
  app.page = 'invite';
  render();
  const rooms = await peek([code]);
  if (app.mode || invite !== mine || !rooms) return;
  const r = rooms[code];
  const pid = known?.pid || devicePid;
  if (r) {
    Object.assign(mine, Games.summarize(r.state, pid));
    mine.member = [...r.state.players, ...(r.state.waiting || [])].some((p) => p.id === pid);
  } else mine.missing = !savedOnline(code); // den Stand hier im Browser kann der Server wieder übernehmen
  render();
}

const COUNT = ['', '', 'zweit', 'dritt', 'viert', 'fünft', 'sechst', 'siebt', 'acht'];

function renderLobby(s) {
  if (document.activeElement?.id === 'meet') return; // Auswahl von Tag und Uhrzeit nicht zuklappen
  const online = app.mode === 'online';
  const meet = online && s.meet?.at;
  const absent = online ? s.players.filter((p) => p.id !== app.myId && !app.peers.includes(p.id)) : [];
  const there = s.players.length - absent.length;
  const list = s.players
    .map(
      (p) => `<li>
        <span class="dot ${online && !app.peers.includes(p.id) ? 'off' : ''}"></span>
        <span class="nm">${esc(p.name)}</span>
        ${isMe(p.id) ? '<span class="tag">du</span>' : meet ? `<span class="tag">${absent.includes(p) ? 'dabei' : 'ist da'}</span>` : ''}
        ${!online && s.players.length > 1 ? `<button class="icon" data-act="remove" data-pid="${esc(p.id)}" aria-label="Entfernen">×</button>` : ''}
      </li>`,
    )
    .join('');
  const refused = online
    ? (s.declined || []).map((d) => `<li class="no"><span class="nm">${esc(d.name)}</span><span class="tag">kann nicht</span></li>`).join('')
    : '';
  const mayEdit = online && s.players[0]?.id === app.myId; // wer eingeladen hat, bestimmt die Zeit
  const time = app.meetEdit
    ? `${meetField(app.meetAt)}
       <p id="meet-error" class="error" hidden></p>
       <div class="row">
         <button class="btn small" data-act="meet-save">Speichern</button>
         <button class="btn ghost small" data-act="meet-edit">Abbrechen</button>
       </div>`
    : mayEdit
      ? `<button class="link" data-act="meet-edit">${meet ? 'Zeit ändern' : 'Lieber zu einer Uhrzeit verabreden'}</button>`
      : '';
  const head = online
    ? `${
         meet
           ? `<p class="eyebrow">Verabredet · Raum ${esc(app.room)}</p>
              <p class="date">${Games.meetText(s.meet.at)}</p>`
           : `<p class="eyebrow">Raumcode</p>
              <div class="roomcode">${esc(app.room)}</div>`
       }
       ${time}
       <button class="btn ${s.players.length > 1 ? 'ghost small' : ''}" data-act="share">Freunde einladen</button>
       ${meet ? `<a class="btn ghost small" href="/termin/${esc(app.room)}.ics" target="_blank" rel="noopener">In den Kalender</a>` : ''}`
    : `<h2>Wer spielt mit?</h2>`;
  const add =
    !online && s.players.length < G.MAX_PLAYERS
      ? `<div class="join">
           <input id="add-name" maxlength="14" placeholder="Weiterer Name" />
           <button class="btn ghost small" data-act="add">Hinzufügen</button>
         </div>
         <p id="add-error" class="error" hidden></p>`
      : '';
  $('#lobby').innerHTML = `<div class="card">
      ${head}
      <ul class="plist">${list}${refused}</ul>
      ${add}
      <div class="seg" role="group" aria-label="Anzahl Spiele">
        <span class="lbl">Spiele in Folge</span>
        ${[1, 5, 10, 20]
          .map((n) => `<button class="${(s.series || 1) === n ? 'on' : ''}" data-act="series" data-n="${n}">${n}</button>`)
          .join('')}
      </div>
      ${
        absent.length && there > 1
          ? `<button class="btn" data-act="start" data-there="1">Zu ${COUNT[there]} starten</button>
             <p class="hint">Ohne ${esc(Games.joinNames(absent.map((p) => p.name)))}. Wer später kommt, kann noch einsteigen.</p>`
          : ''
      }
      <button class="btn ${online && there === 1 ? 'ghost small' : absent.length ? 'ghost small' : ''}" data-act="start">${
        online && s.players.length === 1
          ? 'Allein starten'
          : absent.length
            ? 'Trotzdem mit allen starten'
            : s.players.length > 1
              ? `Zu ${COUNT[s.players.length]} starten`
              : 'Spiel starten'
      }</button>
      <p class="hint">${
        online
          ? meet
            ? 'Du musst nicht warten: Die Verabredung steht auf der Startseite unter „Meine Spiele“. Komm zur vereinbarten Zeit einfach wieder hierher. Starten kann dann jeder.'
            : 'Bis zu acht Spieler. Wartet am besten, bis alle in der Liste stehen; dann kann jeder das Spiel starten. Du kannst den Raum jederzeit verlassen: Er steht auf der Startseite unter „Meine Spiele“.'
          : 'Das Gerät wird reihum weitergegeben. Auch alleine spielbar. Der Stand bleibt auf diesem Gerät gespeichert.'
      }</p>
      ${meet && s.players.some((p) => p.id === app.myId) ? '<button class="link" data-act="withdraw">Ich kann doch nicht</button>' : ''}
      <button class="btn ghost small" data-act="leave">${online ? 'Zur Startseite' : 'Zurück'}</button>
    </div>`;
}

function renderGame(s) {
  const online = app.mode === 'online';
  const cur = s.phase === 'start' ? null : s.phase === 'over' ? s.winner : G.currentPlayer(s).id;
  const viewed =
    s.players.find((p) => p.id === app.viewPid) ||
    s.players.find((p) => p.id === (cur ?? app.myId)) ||
    s.players[0];
  const target = s.phase === 'play' && viewed.id === cur ? s.turn.target : null;

  const multi = (s.series || 1) > 1;
  const showTotals = multi && (s.round > 1 || s.phase === 'over');
  const chips = s.players
    .map((p) => {
      const got = p.sheet.slice(1).reduce((a, c) => a + Math.min(c, G.NEED), 0);
      const cls = [
        'chip',
        p.id === cur ? 'turn' : '',
        p.id === viewed.id ? 'viewed' : '',
        online && !app.peers.includes(p.id) ? 'off' : '',
      ].join(' ');
      return `<button class="${cls}" data-act="view" data-pid="${esc(p.id)}">
          <span class="nm">${esc(p.name)}${showTotals ? ` <em>${pts(p.total || 0)}</em>` : ''}</span>
          <span class="pg"><i style="width:${(got / (G.MAXN * G.NEED)) * 100}%"></i></span>
        </button>`;
    })
    .join('');
  const cells = Array.from({ length: G.MAXN }, (_, i) => {
    const n = i + 1;
    const c = Math.min(viewed.sheet[n], G.NEED);
    return `<div class="cell ${c >= G.NEED ? 'done' : ''} ${n === target ? 'target' : ''}">
        <b>${n}</b>
        <span class="pips">${'<i class="on"></i>'.repeat(c)}${'<i></i>'.repeat(G.NEED - c)}</span>
      </div>`;
  }).join('');
  $('#score').innerHTML = `<div class="bar">
      <div class="chips">${chips}</div>
      ${multi ? `<button class="round" data-act="overview" aria-label="Spiele-Übersicht">${s.round}/${s.series}</button>` : ''}
      <button class="icon" data-act="rules" aria-label="Spielregeln">?</button>
      <button class="icon ${sound.isMuted() ? 'off' : ''}" data-act="mute" aria-label="Ton">♪</button>
      <button class="icon" data-act="leave" aria-label="Spiel verlassen">×</button>
    </div>
    <div class="sheet">${cells}</div>`;
  // Passen nicht alle Spieler in die Leiste, wird sie geschoben: der Spieler am Zug bleibt sichtbar.
  const chipsEl = $('#score .chips');
  const turnChip = chipsEl.querySelector('.chip.turn');
  if (turnChip) chipsEl.scrollLeft = Math.max(0, turnChip.offsetLeft + turnChip.offsetWidth - chipsEl.clientWidth + 2);

  $('#controls').innerHTML = controlsHTML(s);
  $('#offline').hidden = !online || app.connected;

  if (!view && $('#table').clientWidth) {
    view = new DiceView($('#table'), { onImpact: sound.impact });
    viewFresh = true;
  }
  if (view) {
    if (s.phase === 'start') view.showOnly([0]);
    else {
      view.showAll();
      view.layout(s.turn, !viewFresh);
    }
    viewFresh = false;
  }
}

const ratingText = (r) =>
  r === Infinity ? 'Sieg' : (Math.round(r * 10) / 10 || 0).toFixed(1).replace('.', ',').replace('-', '−');

const STRATEGIES = [
  { key: 'tempo', name: 'im Schnitt schnell', weights: TEMPO },
  { key: 'record', name: 'Rekordjagd', weights: RECORD },
];

/** Bewertung einer angebotenen Wahlmöglichkeit samt Rechenschritten. */
function rateOption(s, o, weights) {
  const t = s.turn;
  const sheet = G.currentPlayer(s).sheet;
  const values = G.activeDice(t).map((d) => d.v);
  return t.step === 'chooseNumber'
    ? explainNumber(sheet, o.n, values, weights)
    : explainHits(sheet, t.target, values, o.groups.map((ids) => ids.map((id) => t.dice[id].v)), weights);
}

/** Beide Bewertungen aller Möglichkeiten: je Strategie die Ergebnisse, angezeigten Punkte und der Bestwert. */
const rateAll = (s) =>
  STRATEGIES.map((strategy) => {
    const results = s.turn.options.map((o) => rateOption(s, o, strategy.weights));
    // Verglichen wird, was angezeigt wird: Gleiche Zahlen gelten als gleich gut.
    return {
      ...strategy,
      results,
      texts: results.map((r) => ratingText(r.score)),
      top: ratingText(Math.max(...results.map((r) => r.score))),
    };
  });

/**
 * Solo-Modus: Bewertung der angebotenen Wahlmöglichkeiten nach beiden Zielen (Tempo und Rekordjagd).
 * Ergebnis: je Möglichkeit { cls, html } und die Fußzeile.
 */
function hintsFor(s) {
  const none = { of: () => ({ cls: '', html: '' }), foot: '' };
  if (s.players.length !== 1) return none;
  const link = (act, label) => `<button class="link" data-act="${act}">${label}</button>`;
  if (!app.hints && app.tip) return none; // erst der Tipp, dann die Feinheiten
  if (!app.hints) return { ...none, foot: link('hints', 'Bewertung anzeigen') };
  const rated = rateAll(s);
  return {
    of: (i) => ({
      cls: ['rated', ...rated.filter((r) => r.texts[i] === r.top).map((r) => `best-${r.key}`)].join(' '),
      html: `<span class="rates">${rated
        .map((r) => `<em class="${r.key} ${r.texts[i] === r.top ? 'top' : ''}">${r.texts[i]}</em>`)
        .join('')}</span>`,
    }),
    foot: `<p class="sub legend">${rated.map((r) => `<span class="${r.key}">${r.name}</span>`).join('')}</p>
      <p class="sub links">${link('explain', 'Rechenweg')}${link('hints', 'ausblenden')}</p>`,
  };
}

// ---------- Rechenweg der Bewertung (Solo) ----------

const num = (x, digits = 1) => x.toFixed(digits).replace('.', ',');
const signed = (x) => (Math.abs(x) < 0.005 ? '0' : `${x < 0 ? '−' : '+'}${num(Math.abs(x), 2)}`);
const percent = (p) => `${Math.round(p * 100)} %`;
const diceCount = (n) => (n === 1 ? 'einem Würfel' : `${n} Würfeln`);

/** Ein Rechenschritt in Worten: [was, wie gerechnet]. */
function stepText(x) {
  switch (x.kind) {
    case 'hit':
      return [`${x.take} × die ${x.n} nehmen (${x.groups.map((g) => g.join('+')).join(', ')})`, `${x.take} × Wert ${num(x.value)}`];
    case 'again':
      return [`Aussicht auf eine weitere ${x.n}`, `${percent(x.chance)} mit ${diceCount(x.dice)} × Wert ${num(x.value)}`];
    case 'same':
      return ['Alle Würfel verbraucht', `Bonus: neuer Wurf auf die ${x.n}`];
    case 'free':
      return ['Alle Würfel verbraucht', 'Bonus: neuer Wurf mit freier Wahl'];
    case 'full': {
      const part = x.share < 1 ? ` × ${x.others}/${FULL_COST_OPEN} (vor der Wahl nur ${x.others} andere offen)` : '';
      return [`Die ${x.n} ist voll, als Joker verbraucht`, `${percent(x.chance)} mit 6 Würfeln × ${num(x.full)}${part}`];
    }
    case 'end':
      return ['Zug vorbei', x.n ? `Ein Würfel reicht nicht für die ${x.n}` : 'Keine offene Zahl in den Restwürfeln'];
    case 'win':
      return ['Alles voll', 'Sieg'];
  }
}

function renderExplain(s) {
  const el = $('#explain');
  const choosing = s?.phase === 'play' && s.players.length === 1 && app.hints && s.turn.options?.length && actor();
  if (!choosing || !s.turn.options[app.explain]) app.explain = null;
  el.hidden = app.explain == null;
  if (el.hidden) return;
  const i = app.explain;
  const rated = rateAll(s);
  const tabs = s.turn.options
    .map(
      (o, j) => `<button class="${o.groups ? 'opt' : 'num'} ${i === j ? 'on' : ''}" data-act="explain" data-i="${j}">${
        o.groups ? groupsHTML(s.turn, o) : o.n
      }</button>`,
    )
    .join('');
  const blocks = rated
    .map((r) => {
      const rows = r.results[i].steps
        .map((x) => {
          const [what, how] = stepText(x);
          return `<tr><td>${what}<small>${how}</small></td><td>${x.kind === 'win' ? '' : signed(x.points)}</td></tr>`;
        })
        .join('');
      const best = r.texts[i] === r.top ? ' · beste Wahl' : ` · beste Wahl hat ${r.top}`;
      const total = r.results[i].score;
      return `<table class="calc ${r.key}">
          <tr><th colspan="2">${r.name}${best}</th></tr>
          ${rows}
          <tr class="sum"><td>Summe</td><td>${total === Infinity ? 'Sieg' : num(total, 2).replace('-', '−')}</td></tr>
        </table>`;
    })
    .join('');
  el.innerHTML = `<div class="card">
      <h2>Rechenweg</h2>
      <div class="choices">${tabs}</div>
      <div class="ovwrap">${blocks}
        <p class="hint">Rund 10 Punkte entsprechen einer gesparten Runde. Wird eine Zahl voll, zählt die beste nächste Wahl aus den Restwürfeln gleich mit. Wenige Zehntel Unterschied heißen: etwa gleich gut.</p>
      </div>
      <button class="btn ghost small" data-act="explain-close">Schließen</button>
    </div>`;
}

/** Trefferauswahl als kleine Würfelbilder. */
const groupsHTML = (t, o) => o.groups.map((ids) => ids.map((id) => miniDie(t.dice[id].v)).join('+')).join(' &nbsp; ');

/** Hinweis für Neulinge, wenn an diesem Gerät gerade jemand am Zug ist. */
function tipHTML(s) {
  app.tip = app.tips && actor() ? tipFor(s, app.tipsSeen) : null;
  return app.tip
    ? `<p class="tip"><span>${TIPS[app.tip]}</span><button class="link" data-act="tips" data-on="">Keine Tipps</button></p>`
    : '';
}

/** Der Hinweis hat seinen Dienst getan, sobald der Spieler weiterspielt. */
function tipDone() {
  if (!app.tip) return;
  app.tipsSeen.push(app.tip);
  app.tip = null;
  store.set('tipsSeen', app.tipsSeen.join(','));
}

let rulesFrom = null; // Knopf, der die Regeln geöffnet hat
function showRules(open) {
  const el = $('#rules');
  const scroll = el.querySelector('.ovwrap')?.scrollTop || 0;
  const wasOpen = !el.hidden;
  el.hidden = !open;
  el.innerHTML = open ? rulesHTML({ die: miniDie, tips: app.tips }) : '';
  if (open && wasOpen) el.querySelector('.ovwrap').scrollTop = scroll;
  else if (open) el.querySelector('.ovwrap').focus({ preventScroll: true });
  else if (rulesFrom?.isConnected) rulesFrom.focus();
}

function controlsHTML(s) {
  const main = tipHTML(s) + turnControlsHTML(s);
  const waiting = s.waiting || [];
  if (!waiting.length || !s.players.some((p) => isLocal() || p.id === app.myId)) return main;
  const names = waiting.map((w) => esc(w.name)).join(', ');
  const verb = waiting.length > 1 ? 'warten' : 'wartet';
  return s.phase === 'over'
    ? `${main}<p class="sub">Neu dabei im nächsten Spiel: ${names}</p>`
    : `${main}<p class="sub">${names} ${verb} auf das nächste Spiel · <button class="link" data-act="restart">jetzt neu beginnen</button></p>`;
}

function turnControlsHTML(s) {
  const me = actor();
  const shakeHint = app.shake ? '<p class="sub">oder Handy schütteln</p>' : '';

  // Online im laufenden Spiel, aber kein Mitspieler: zuschauen oder einen verwaisten Platz übernehmen.
  if (app.mode === 'online' && !s.players.some((p) => p.id === app.myId)) {
    const mode = G.joinMode(s, app.myId);
    if ((s.waiting || []).some((w) => w.id === app.myId)) {
      return '<p class="status">Du bist ab dem nächsten Spiel dabei</p><p class="sub">Bis dahin schaust du zu.</p>';
    }
    const free = s.players.filter((p) => !app.peers.includes(p.id));
    const seats = free
      .map((p) => `<button class="opt" data-act="seat" data-pid="${esc(p.id)}">${esc(p.name)}</button>`)
      .join('');
    const joinBtn = mode
      ? `<button class="btn" data-act="enter">${mode === 'now' ? 'Mitspielen' : 'Ab dem nächsten Spiel mitspielen'}</button>`
      : '';
    return `<p class="status">Das Spiel läuft schon</p>${joinBtn}${
      free.length ? `<p class="sub">Warst du schon dabei? Dann übernimm deinen Platz:</p><div class="choices">${seats}</div>` : ''
    }`;
  }

  if (s.phase === 'start') {
    const st = s.start;
    const rows = s.players
      .map((p) => {
        const need = st.contenders.includes(p.id) && st.rolls[p.id] == null;
        const shown = st.shown[p.id];
        return `<span class="${need ? 'need' : ''}">${esc(p.name)} ${shown ? miniDie(shown) : '–'}</span>`;
      })
      .join('');
    const action = me
      ? `<button class="btn" data-act="roll">${isLocal() ? `${esc(playerName(me))} würfelt` : 'Würfeln'}</button>${shakeHint}`
      : '<p class="sub">Warte auf die anderen …</p>';
    return `<p class="status">Wer beginnt? Die höchste Zahl fängt an.</p>
      <div class="start-list">${rows}</div>${action}`;
  }

  if (s.phase === 'over') {
    const mine = isMe(s.winner);
    const multi = (s.series || 1) > 1;
    const done = G.seriesDone(s);
    const showTotal = multi;
    const rank = (p) => (done && multi ? p.total || 0 : s.scores[p.id]);
    const rows = s.scores
      ? [...s.players]
          .sort((a, b) => rank(b) - rank(a))
          .map(
            (p) => `<tr class="${p.id === s.winner ? 'win' : ''}">
              <td>${esc(p.name)}</td>
              <td>${pts(s.scores[p.id])}</td>
              ${showTotal ? `<td>${pts(p.total || 0)}</td>` : ''}
              <td>${p.at12 ? `R. ${p.at12}` : '–'}</td>
            </tr>`,
          )
          .join('')
      : '';
    const table =
      rows && s.players.length > 1
        ? `<table class="scores">
            <tr><th></th><th>${showTotal ? 'Spiel' : 'Punkte'}</th>${showTotal ? '<th>Gesamt</th>' : ''}<th>12 voll</th></tr>
            ${rows}
          </table>`
        : '';
    const turns = s.players.find((p) => p.id === s.winner)?.turns;
    const inRounds = turns ? ` in ${rounds(turns)}` : '';
    const gameLine = `${mine ? 'Du hast' : `${esc(playerName(s.winner))} hat`}${inRounds} gewonnen`;
    let headline = `${gameLine}!`;
    let extra = '';
    if (done && multi && s.players.length > 1) {
      const best = Math.max(...s.players.map((p) => p.total || 0));
      const champs = s.players.filter((p) => (p.total || 0) === best);
      headline =
        champs.length > 1
          ? 'Die Spielfolge endet unentschieden!'
          : isMe(champs[0].id)
            ? 'Du gewinnst die Spielfolge!'
            : `${esc(champs[0].name)} gewinnt die Spielfolge!`;
      extra = `<p class="sub">Letztes Spiel: ${gameLine}</p>`;
    }
    return `${multi ? `<p class="sub">Spiel ${s.round} von ${s.series}${done ? ' – Folge beendet' : ''}</p>` : ''}
      <p class="status"><b>${headline}</b></p>
      ${extra}
      ${table}
      ${multi ? '<button class="link" data-act="overview">Spiele-Übersicht</button>' : ''}
      <div class="row">
        <button class="btn" data-act="again">${done ? (multi ? 'Neue Spielfolge' : 'Neues Spiel') : 'Nächstes Spiel'}</button>
        <button class="btn ghost" data-act="leave">${done ? 'Beenden' : 'Pause'}</button>
      </div>`;
  }

  const t = s.turn;
  const cur = G.currentPlayer(s);
  const series = (s.series || 1) > 1 ? `Spiel ${s.round} von ${s.series} · ` : '';
  const info = `<p class="sub">${series}<b class="rnd">Runde ${G.currentRound(s)}</b></p>`;
  const who = isMe(cur.id) ? 'Du' : esc(cur.name);
  const verb = (du, er) => (isMe(cur.id) ? du : er);
  if (t.step === 'ended') {
    const next = G.currentPlayer(app.state);
    return `${info}<p class="status">Zug beendet</p>
      <p class="sub">${isMe(next.id) ? 'Gleich bist du dran' : `Gleich ist ${esc(next.name)} dran`} …</p>`;
  }
  if (t.step === 'roll') {
    const n = G.activeDice(t).length;
    const status =
      t.target != null
        ? `${who} ${verb('sammelst', 'sammelt')} die <b>${t.target}</b>`
        : `${who} ${verb('bist', 'ist')} dran – freie Wahl nach dem Wurf`;
    const action = me
      ? `<button class="btn" data-act="roll">${n === 6 ? 'Würfeln' : `Mit ${n === 1 ? 'einem Würfel' : `${n} Würfeln`} würfeln`}</button>${shakeHint}`
      : `<p class="sub">${who} würfelt mit ${n === 1 ? 'einem Würfel' : `${n} Würfeln`} …</p>`;
    return `${info}<p class="status">${status}</p>${action}`;
  }
  if (t.step === 'chooseNumber') {
    if (!me) return `${info}<p class="status">${who} wählt eine Zahl …</p>`;
    const hints = hintsFor(s);
    const btns = t.options
      .map((o, i) => {
        const h = hints.of(i);
        return `<button class="num ${h.cls}" data-act="num" data-n="${o.n}">${o.n}${h.html}<small>×${o.hits}</small></button>`;
      })
      .join('');
    return `${info}<p class="status">Welche Zahl sammeln?</p><div class="choices">${btns}</div>${hints.foot}`;
  }
  if (t.step === 'chooseHits') {
    if (!me) return `${info}<p class="status">${who} wählt die Würfel …</p>`;
    const hints = hintsFor(s);
    const btns = t.options
      .map((o, i) => {
        const h = hints.of(i);
        return `<button class="opt ${h.cls}" data-act="hits" data-i="${i}">${groupsHTML(t, o)}${h.html}</button>`;
      })
      .join('');
    return `${info}<p class="status">Mehr Treffer als nötig – welche Würfel nehmen?</p><div class="choices">${btns}</div>${hints.foot}`;
  }
  return '';
}

// ---------- Bedienung ----------

/** Alles, was eine Nutzergeste braucht: Ton, Bewegungssensor, Bildschirm wach halten. */
async function arm() {
  sound.unlock();
  navigator.wakeLock?.request('screen').catch(() => {});
  navigator.storage?.persist?.().catch(() => {}); // Name und Spielstände nicht automatisch löschen
  app.shake = await enableShake();
}

const cleanName = (v) => v.trim().replace(/\s+/g, ' ');

function readName() {
  const el = $('#name');
  if (!el) return;
  app.name = cleanName(el.value);
  store.set('name', app.name);
}

/** Online braucht jeder einen Namen, sonst weiß niemand, wer da mitspielt. */
function needName() {
  readName();
  app.error = app.name ? '' : 'Bitte gib zuerst deinen Namen ein.';
  if (app.name) return true;
  render();
  $('#name')?.focus();
  return false;
}

function startLocal(solo) {
  app.mode = 'local';
  app.localId = randomId();
  const s = G.newGame();
  G.addPlayer(s, randomId(), app.name);
  if (solo) G.begin(s);
  enqueue({ state: s, force: true });
}

const actions = {
  go(el) {
    if (el.dataset.page === 'home') readName();
    app.page = el.dataset.page;
    app.error = '';
    render();
    if (!app.name) $('#name')?.focus();
    $('#code')?.focus();
  },
  when(el) {
    readName();
    app.meetOn = !!el.dataset.later;
    app.error = '';
    render();
  },
  async create() {
    document.activeElement?.blur();
    if (!needName()) return;
    if (app.meetOn && !(app.meetAt > Date.now())) {
      app.error = 'Bitte wähle einen Zeitpunkt, der noch kommt.';
      return render();
    }
    await arm();
    startOnline(randomCode(), true);
  },
  /** Eingetippter Raumcode: weiter wie mit einem Einladungslink. */
  lookup() {
    const code = $('#code').value.trim().toUpperCase();
    const ok = /^[A-Z0-9]{4,8}$/.test(code);
    app.error = ok ? '' : 'Ein Raumcode hat mindestens vier Buchstaben oder Ziffern.';
    if (ok) return openInvite(code);
    render();
    $('#code').focus();
  },
  async accept() {
    if (!needName()) return;
    const { code } = invite;
    await arm();
    startOnline(code, false);
  },
  decline: () => leave(),
  /** Einladung absagen: Raum kurz betreten, Absage hinterlassen, wieder gehen. */
  refuse() {
    if (!needName()) return;
    app.declining = true;
    startOnline(invite.code, false);
  },
  withdraw() {
    if (!app.connected || !confirm('Den anderen absagen?')) return;
    app.declining = true;
    maybeJoin();
  },
  'meet-edit'() {
    app.meetEdit = !app.meetEdit;
    app.meetAt = app.state.meet?.at > Date.now() ? app.state.meet.at : Games.suggestMeet();
    document.activeElement?.blur();
    render();
  },
  'meet-save'() {
    document.activeElement?.blur();
    if (!(app.meetAt > Date.now())) {
      $('#meet-error').textContent = 'Bitte wähle einen Zeitpunkt, der noch kommt.';
      $('#meet-error').hidden = false;
      return;
    }
    app.meetEdit = false;
    render();
    dispatch((s) => G.setMeet(s, app.meetAt));
  },
  async local() {
    await arm();
    startLocal(false);
  },
  async solo() {
    await arm();
    startLocal(true);
  },
  /** Spiel aus der eigenen Liste fortsetzen. */
  async open(el) {
    const g = app.games.find((x) => x.id === el.dataset.id);
    if (!g) return;
    await arm();
    app.error = '';
    if (g.kind === 'online') return startOnline(g.id, false);
    try {
      const s = JSON.parse(store.get(`local.${g.id}`));
      if (!s?.players) throw new Error('leer');
      app.mode = 'local';
      app.localId = g.id;
      enqueue({ state: s, force: true });
    } catch {
      forget(g.id);
      app.error = 'Dieses Spiel ließ sich nicht mehr öffnen.';
      render();
    }
  },
  forget(el) {
    const g = app.games.find((x) => x.id === el.dataset.id);
    const ask =
      g?.kind === 'online'
        ? 'Dieses Spiel aus deiner Liste entfernen? Der Raum bleibt für die anderen bestehen.'
        : 'Dieses Spiel endgültig löschen?';
    if (!g || !confirm(ask)) return;
    forget(g.id);
    render();
  },
  add() {
    const name = cleanName($('#add-name').value);
    if (G.nameTaken(app.state, name)) {
      $('#add-error').textContent = `„${name}“ spielt schon mit. Bitte gib einen anderen Namen ein.`;
      $('#add-error').hidden = false;
      return $('#add-name').select();
    }
    if (name) dispatch((s) => G.addPlayer(s, randomId(), name));
    $('#add-name')?.focus();
  },
  remove: (el) => dispatch((s) => G.removePlayer(s, el.dataset.pid)),
  start(el) {
    const there = el.dataset.there ? [app.myId, ...app.peers] : null;
    dispatch((s) => G.begin(s, there));
  },
  /** Als Zuschauer ins laufende Spiel einsteigen. */
  enter: () =>
    G.nameTaken(app.state, app.name) ? leave(nameError(), app.room) : dispatch((s) => G.join(s, app.myId, app.name)),
  restart() {
    if (confirm('Das laufende Spiel verwerfen und mit allen neu beginnen?')) dispatch((s) => G.restart(s));
  },
  again: () => dispatch((s) => (G.seriesDone(s) ? G.newSeries(s) : G.begin(s))),
  roll: doRoll,
  num(el) {
    if (!actor()) return;
    tipDone();
    dispatch((s) => G.chooseNumber(s, Number(el.dataset.n)));
  },
  hits(el) {
    if (!actor()) return;
    tipDone();
    dispatch((s) => G.chooseHits(s, Number(el.dataset.i)));
  },
  rules(el) {
    rulesFrom = el;
    showRules(true);
  },
  'rules-close': () => showRules(false),
  /** Tipps ein- oder ausschalten; beim Einschalten erscheinen alle noch einmal. */
  tips(el) {
    app.tips = !!el.dataset.on;
    store.set('tips', app.tips ? 'on' : 'off');
    if (app.tips) {
      app.tipsSeen = [];
      store.remove('tipsSeen');
    }
    if (!$('#rules').hidden) showRules(true);
    render();
  },
  view(el) {
    app.viewPid = el.dataset.pid;
    render();
  },
  update: applyUpdate,
  hints() {
    app.hints = !app.hints;
    store.set('hints', app.hints ? '1' : '0');
    render();
  },
  explain(el) {
    app.explain = Number(el.dataset.i ?? 0);
    render();
  },
  'explain-close'() {
    app.explain = null;
    render();
  },
  overview() {
    app.overview = !app.overview;
    render();
  },
  mute() {
    sound.setMuted(!sound.isMuted());
    render();
  },
  async share(el) {
    const url = `${location.origin}${location.pathname}#${app.room}`;
    const at = app.state.meet?.at;
    const who = app.name ? `${app.name} lädt` : 'Ich lade';
    const text = at
      ? `${who} dich zum Würfeln ein: ${Games.meetDate(at)}. Hier kannst du zu- oder absagen:`
      : `${who} dich zum Würfeln ein (Raum ${app.room}):`;
    try {
      if (navigator.share) await navigator.share({ title: 'Fünf mal Zwölf', text, url });
      else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        el.textContent = 'Einladung kopiert';
      }
    } catch {}
  },
  // Verlassen ist immer nur eine Pause: Der Stand bleibt gespeichert und lässt sich fortsetzen.
  leave: () => leave(),
  series: (el) => dispatch((s) => G.setSeries(s, Number(el.dataset.n))),
  /** Platz eines abwesenden Spielers übernehmen (neues Gerät, gelöschte Browserdaten). */
  seat(el) {
    dispatch((s) => G.leaveWaiting(s, app.myId));
    app.name = playerName(el.dataset.pid); // mit dem Platz auch dessen Namen übernehmen
    store.set('name', app.name);
    app.myId = el.dataset.pid;
    persist(); // der übernommene Platz gilt ab jetzt für diesen Raum
    app.net.pid = app.myId;
    app.net.ws?.close(); // verbindet sich sofort unter der neuen Kennung wieder
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  sound.unlock();
  if (pumping && el.closest('#controls')) return;
  sound.tap();
  actions[el.dataset.act]?.(el);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#rules').hidden) showRules(false);
  if (e.key !== 'Enter') return;
  if (e.target.id === 'add-name') actions.add();
  if (e.target.closest('#home')) $('#home [data-primary]')?.click();
});

setShakeHandler(doRoll);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (app.mode) navigator.wakeLock?.request('screen').catch(() => {});
  checkVersion();
  refreshGames();
});

// ---------- Hinweis auf eine neue Version ----------
// Beim Bauen wird eine Kennung in den Code und in /version.json geschrieben. Weicht die Datei
// auf dem Server von der laufenden App ab, gibt es eine neuere Version.

const BUILD = __BUILD__;
let updateShown = false;

async function checkVersion() {
  if (import.meta.env.DEV || updateShown) return;
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    const { build } = await res.json();
    if (!build || build === BUILD) return;
  } catch {
    return; // offline: später erneut versuchen
  }
  // Auf der Startseite geht nichts verloren: einmal still neu laden. Im Spiel nur hinweisen.
  let tried = null;
  try {
    tried = sessionStorage.getItem('wuerfel.reloaded');
    sessionStorage.setItem('wuerfel.reloaded', BUILD);
  } catch {}
  if (!app.mode && tried !== BUILD) return void applyUpdate();
  updateShown = true;
  $('#update').hidden = false;
}

async function applyUpdate() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
  } catch {}
  location.reload();
}

setInterval(checkVersion, 10 * 60 * 1000);
checkVersion();

// Start: eigene Spiele laden; mit Einladungslink gleich zur Einladung.
document.addEventListener('input', (e) => {
  if (e.target.id === 'name') readName(); // sofort merken
  if (e.target.id === 'meet') app.meetAt = new Date(e.target.value).getTime(); // leer = NaN, wird beim Speichern geprüft
});
loadGames();
// Wer schon gespielt hat, bevor es die Tipps gab, braucht sie nicht.
if (store.get('tips') === null) {
  app.tips = !app.games.some((g) => g.info && g.info.phase !== 'lobby');
  store.set('tips', app.tips ? 'on' : 'off');
}
function readInvite() {
  const code = location.hash.slice(1).toUpperCase();
  if (/^[A-Z0-9]{4,8}$/.test(code)) return openInvite(code);
  render();
  refreshGames();
}
window.addEventListener('hashchange', () => !app.mode && readInvite());
readInvite();

// Nur im Entwicklungsmodus: Zugriff auf den Zustand, um Spielsituationen gezielt herzustellen.
if (import.meta.env.DEV) window.__dbg = { app, G, dispatch };

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
