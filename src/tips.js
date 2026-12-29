// Spielhinweise für Neulinge: Jeder erscheint nur beim ersten Mal, wenn er zur Lage passt. Ohne DOM.

import { activeDice, currentPlayer } from './game.js';

export const TIPS = {
  goal: 'Sammle jede Zahl von 1 bis 12 fünfmal. Was du schon hast, zeigen die Punkte unter den Zahlen oben.',
  choose: 'Es zählen einzelne Würfel und Summen von zwei Würfeln. ×2: Diese Zahl bekommst du zweimal.',
  more: 'Alle Treffer sind gesammelt. Mit den übrigen Würfeln suchst du dieselbe Zahl weiter. Kommt sie nicht, endet dein Zug, das Gesammelte bleibt dir.',
  hits: 'Du brauchst weniger Treffer, als da liegen. Mit den Würfeln, die du nicht nimmst, spielst du weiter.',
  rest: 'Eine Zahl ist voll! Wähle aus den übrigen Würfeln gleich die nächste, ohne neu zu würfeln.',
  all: 'Alle Würfel sind verbraucht: Du darfst wieder mit allen sechs würfeln.',
};

/** Welcher Hinweis passt jetzt für den Spieler am Zug? `seen`: schon gezeigte. Ergebnis: Schlüssel oder null. */
export function tipFor(s, seen = []) {
  if (s.phase !== 'play') return null;
  const t = s.turn;
  const dice = activeDice(t).length;
  let key = null;
  if (t.step === 'chooseHits') key = 'hits';
  else if (t.step === 'chooseNumber') key = dice < t.dice.length ? 'rest' : 'choose';
  else if (t.step === 'roll') {
    if (!t.counted) key = currentPlayer(s).sheet.some((c) => c > 0) ? null : 'goal';
    else key = dice === t.dice.length ? 'all' : 'more';
  }
  return key && !seen.includes(key) ? key : null;
}
