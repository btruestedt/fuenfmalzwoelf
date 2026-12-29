// Kalendereintrag (iCalendar) für eine Verabredung. UID und SEQUENCE sorgen dafür, dass ein erneutes
// Hinzufügen nach einer Verschiebung den alten Eintrag ersetzt, soweit der Kalender das unterstützt.

const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');

export function meetingIcs({ code, at, rev = 0, url, now = Date.now() }) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Fuenf mal Zwoelf//DE',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:raum-${code}@fuenfmalzwoelf`,
    `SEQUENCE:${rev}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(at)}`,
    `DTEND:${stamp(at + 60 * 60 * 1000)}`,
    'SUMMARY:Fünf mal Zwölf würfeln',
    `DESCRIPTION:Zum Raum ${code}: ${url}`,
    `URL:${url}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Gleich wird gewürfelt',
    'TRIGGER:-PT10M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
