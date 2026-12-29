// Regelseite. Liefert nur HTML; `die` zeichnet einen Würfel mit der angegebenen Augenzahl.

/** Beispielwurf der Regelseite; die Aussagen dazu prüft test/tips.test.js. */
export const EXAMPLE = { dice: [1, 2, 4, 4, 5, 6], target: 6, groups: [[6], [1, 5], [2, 4]], left: [4] };

export function rulesHTML({ die, tips }) {
  const row = (values) => values.map(die).join(' ');
  return `<div class="card" role="dialog" aria-modal="true" aria-label="Spielregeln">
    <h2>Spielregeln</h2>
    <div class="ovwrap" tabindex="0">
      <p class="goal">Sammle jede Zahl von 1 bis 12 fünfmal. Wer das zuerst schafft, gewinnt sofort.</p>

      <h3>Dein Zug</h3>
      <ol>
        <li><b>Würfeln:</b> Du wirfst alle sechs Würfel.</li>
        <li><b>Zahl wählen:</b> Eine Zahl zählt als einzelner Würfel oder als Summe von genau zwei Würfeln. Alle Treffer werden gesammelt.</li>
        <li><b>Weiterwürfeln:</b> Mit den übrigen Würfeln suchst du dieselbe Zahl weiter, so lange, bis sie einmal nicht kommt.</li>
      </ol>

      <h3>Ein Beispiel</h3>
      <p class="dice">${row(EXAMPLE.dice)}</p>
      <p>Du wählst die 6 und bekommst sie gleich dreimal:</p>
      <p class="dice">${EXAMPLE.groups.map((g) => `<span class="grp">${g.map(die).join('+')}</span>`).join('')}</p>
      <p>Übrig bleibt ${row(EXAMPLE.left)}. Mit diesem einen Würfel versuchst du, noch eine 6 zu werfen.</p>

      <h3>So geht dein Zug weiter</h3>
      <ul>
        <li><b>Alle Würfel verbraucht:</b> Du würfelst wieder mit allen sechs.</li>
        <li><b>Zahl voll:</b> Hast du eine Zahl fünfmal, wählst du aus den übrigen Würfeln sofort die nächste, ohne neu zu würfeln. Sind keine übrig, wirfst du alle sechs und wählst frei.</li>
      </ul>

      <h3>Wann ist dein Zug vorbei?</h3>
      <ul>
        <li>Der Wurf enthält nichts Passendes.</li>
        <li>Deine Zahl ist größer als 6 und du hast nur noch einen Würfel.</li>
        <li>Eine Zahl ist voll und in den übrigen Würfeln steckt keine, die du noch brauchst.</li>
      </ul>
      <p>Alles, was du gesammelt hast, behältst du immer.</p>

      <h3>Punkte</h3>
      <p>Wer verliert, zählt zusammen, was noch fehlt: Fehlt die 12 zweimal, sind das 24 Minuspunkte. Wer gewinnt, bekommt die Summe aller Minuspunkte als Plus. Über mehrere Spiele in Folge werden die Punkte addiert.</p>

      <h3>Später dazukommen</h3>
      <p>Solange noch niemand in der zweiten Runde ist, steigst du sofort ein und bist als Nächstes dran. Danach schaust du zu und spielst ab dem nächsten Spiel mit. Die anderen können stattdessen auch gleich mit dir neu beginnen.</p>

      <h3>Tipps beim Spielen</h3>
      <p>Kurze Hinweise erklären dir im Spiel, was gerade zu tun ist. Jeder erscheint nur einmal.</p>
      <div class="seg wide" role="group" aria-label="Tipps beim Spielen">
        <button class="${tips ? 'on' : ''}" data-act="tips" data-on="1">An</button>
        <button class="${tips ? '' : 'on'}" data-act="tips" data-on="">Aus</button>
      </div>
    </div>
    <button class="btn small" data-act="rules-close">Schließen</button>
  </div>`;
}
