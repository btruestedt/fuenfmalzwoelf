// Startseite und ihre Unterseiten. Liefert nur HTML; die Aktionen (data-act) stehen in main.js.

import { HOME_MAX, active, finished, joinNames, meetText, status, title, toInput, upcoming, when } from './games.js';

const nameField = (c, label = 'Dein Name') => `<label class="field">
    <span>${label}</span>
    <input id="name" maxlength="14" autocomplete="nickname" placeholder="So sehen dich die anderen" value="${c.esc(c.name)}" />
  </label>`;
/** Auswahl von Tag und Uhrzeit. */
export const meetField = (at) => `<label class="field">
    <span>Tag und Uhrzeit</span>
    <input id="meet" type="datetime-local" value="${toInput(at)}" min="${toInput(Date.now())}" />
  </label>`;
const errorLine = (c) => (c.error ? `<p class="error" role="alert">${c.esc(c.error)}</p>` : '');
const rules = (label) => `<button class="link" data-act="rules">${label}</button>`;
const back = '<button class="btn ghost small" data-act="go" data-page="home">Zurück</button>';

function gameItem(c, g, removable = false) {
  const here = (c.present[g.id] || []).length ? `${joinNames(c.present[g.id])} ${c.present[g.id].length > 1 ? 'sind' : 'ist'} gerade da` : '';
  const no = g.info?.declined || [];
  const notes = [g.info?.myTurn ? 'Du bist dran' : '', here, no.length ? `${joinNames(no)} ${no.length > 1 ? 'können' : 'kann'} nicht` : '']
    .filter(Boolean)
    .join(' · ');
  return `<li>
      <button class="game" data-act="open" data-id="${c.esc(g.id)}">
        <b>${c.esc(title(g))}</b>
        <small>${c.esc(status(g))}${g.info?.meet ? '' : ` · ${when(g.updated)}`}</small>
        ${notes ? `<small class="note">${c.esc(notes)}</small>` : ''}
      </button>
      ${removable ? `<button class="icon" data-act="forget" data-id="${c.esc(g.id)}" aria-label="Entfernen">×</button>` : ''}
    </li>`;
}

const list = (c, games, removable) => `<ul class="games">${games.map((g) => gameItem(c, g, removable)).join('')}</ul>`;

function home(c) {
  const open = active(c.games);
  const shown = open.slice(0, HOME_MAX);
  const choice = (act, label, sub, ghost = true) =>
    `<button class="btn choice ${ghost ? 'ghost' : ''}" ${act}>${label}<small>${sub}</small></button>`;
  return `<p class="eyebrow">Ein Würfelspiel für Freunde</p>
    <h1>Fünf mal Zwölf</h1>
    ${
      c.name
        ? `<p class="hello">Hallo ${c.esc(c.name)} · <button class="link" data-act="go" data-page="name">Name ändern</button></p>`
        : '<p class="lead">Sammle jede Zahl von 1 bis 12 fünfmal – mit sechs Würfeln, einzeln oder als Paar.</p>'
    }
    ${errorLine(c)}
    ${
      c.games.length
        ? `<section class="mine">
            <h3>Meine Spiele</h3>
            ${shown.length ? list(c, shown) : ''}
            <button class="link" data-act="go" data-page="games">${
              open.length > shown.length ? `Alle ${c.games.length} Spiele anzeigen` : 'Spiele verwalten'
            }</button>
          </section>
          <h3>Neues Spiel</h3>`
        : ''
    }
    ${choice('data-act="go" data-page="friends"', 'Mit Freunden spielen', 'Jeder am eigenen Handy', false)}
    ${choice('data-act="local"', 'An einem Gerät spielen', 'Das Handy wird reihum weitergegeben')}
    ${choice('data-act="solo"', 'Allein üben', 'Sofort loswürfeln')}
    <button class="link" data-act="go" data-page="code">Ich habe einen Raumcode</button>
    ${rules('Spielregeln')}
    <p class="version">Version ${c.build}</p>`;
}

const pages = {
  home,
  friends: (c) => `<h2>Mit Freunden spielen</h2>
    <div class="seg wide" role="group" aria-label="Wann?">
      <button class="${c.meetOn ? '' : 'on'}" data-act="when" data-later="">Jetzt gleich</button>
      <button class="${c.meetOn ? 'on' : ''}" data-act="when" data-later="1">Verabreden</button>
    </div>
    <p class="lead">${
      c.meetOn
        ? 'Du verschickst den Einladungslink mit der Uhrzeit. Deine Freunde können zu- oder absagen.'
        : 'Du eröffnest einen Raum und verschickst den Einladungslink. Wer ihn antippt, ist dabei.'
    }</p>
    ${c.meetOn ? meetField(c.meetAt) : ''}
    ${nameField(c)}
    ${errorLine(c)}
    <button class="btn" data-act="create" data-primary>${c.meetOn ? 'Verabredung anlegen' : 'Raum eröffnen'}</button>
    ${back}`,
  code: (c) => `<h2>Raumcode eingeben</h2>
    <p class="lead">Den Code sieht, wer den Raum eröffnet hat.</p>
    <input id="code" maxlength="8" autocapitalize="characters" autocomplete="off" placeholder="Code" aria-label="Raumcode" />
    ${errorLine(c)}
    <button class="btn" data-act="lookup" data-primary>Weiter</button>
    ${back}`,
  name: (c) => `<h2>Dein Name</h2>
    ${nameField(c, 'So sehen dich die anderen')}
    ${errorLine(c)}
    <button class="btn" data-act="go" data-page="home" data-primary>Fertig</button>`,
  games: (c) => {
    const open = active(c.games);
    const done = finished(c.games);
    return `<h2>Meine Spiele</h2>
      ${open.length ? list(c, open, true) : ''}
      ${done.length ? `<h3>Beendet</h3>${list(c, done, true)}` : ''}
      ${c.games.length ? '' : '<p class="lead">Hier ist noch nichts.</p>'}
      ${back}`;
  },
  declined: () => `<h2>Schade!</h2>
    <p class="lead">Deine Absage steht jetzt im Raum. Falls es doch noch klappt, tippe einfach wieder auf den Einladungslink.</p>
    <button class="btn" data-act="go" data-page="home">Zur Startseite</button>`,
  /** Über einen Einladungslink oder Raumcode gekommen: nur diese eine Sache anbieten. */
  invite: (c) => {
    const i = c.invite; // { code, loading, missing, names, member, phase }
    const home = '<button class="link" data-act="decline">Zur Startseite</button>';
    if (i.missing) {
      return `<h2>Diesen Raum gibt es nicht</h2>
        <p class="lead">Den Raum ${c.esc(i.code)} gibt es nicht oder nicht mehr. Lass dir am besten einen neuen Link schicken.</p>
        <button class="btn" data-act="decline">Zur Startseite</button>`;
    }
    if (i.member) {
      return `<p class="eyebrow">Raum ${c.esc(i.code)}</p>
        <h2>Willkommen zurück!</h2>
        <p class="lead">Du bist in diesem Raum schon dabei${i.names.length ? `, zusammen mit ${c.esc(joinNames(i.names))}` : ''}.</p>
        ${i.meet ? `<p class="date">${meetText(i.meet)}</p>` : ''}
        ${c.error ? nameField(c) : ''}
        ${errorLine(c)}
        <button class="btn" data-act="accept" data-primary>${i.phase === 'lobby' ? 'Zum Raum' : 'Weiterspielen'}</button>
        ${home}`;
    }
    const who = i.names?.length
      ? `${c.esc(joinNames(i.names))} ${i.names.length > 1 ? 'laden' : 'lädt'} dich ein`
      : 'Du bist eingeladen';
    if (i.meet) {
      const [host, ...others] = i.names;
      return `<p class="eyebrow">Fünf mal Zwölf · Würfelspiel</p>
        <h2>${host ? `${c.esc(host)} lädt dich ein` : 'Du bist eingeladen'}</h2>
        <p class="date">${meetText(i.meet)}</p>
        ${upcoming(i.meet) ? '' : '<p class="hint">Dieser Termin ist schon vorbei.</p>'}
        ${others.length ? `<p class="lead">Schon dabei: ${c.esc(joinNames(others))}</p>` : ''}
        ${nameField(c)}
        ${errorLine(c)}
        <button class="btn" data-act="accept" data-primary>Bin dabei</button>
        <button class="btn ghost small" data-act="refuse">Kann nicht</button>
        ${rules('Wie geht das Spiel?')}
        ${home}`;
    }
    const running = i.phase && i.phase !== 'lobby';
    return `<p class="eyebrow">Fünf mal Zwölf · Würfelspiel</p>
      <h2>${who}</h2>
      <p class="lead">${
        running ? 'Das Spiel läuft schon. Im Raum siehst du, ab wann du mitspielen kannst.' : 'Gib deinen Namen ein, dann kann es losgehen.'
      }</p>
      ${nameField(c)}
      ${errorLine(c)}
      <button class="btn" data-act="accept" data-primary>${running ? 'Zum Spiel' : 'Mitspielen'}</button>
      ${rules('Wie geht das Spiel?')}
      ${home}`;
  },
};

export const homeHTML = (c) => `<div class="card">${(pages[c.page] || home)(c)}</div>`;
