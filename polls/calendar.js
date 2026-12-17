const stamp = (date) => new Date(date).toISOString().replace(/[-:]|\.\d{3}/g, '');
const escapeText = (text) => text.replace(/\\/g, '\\\\').replace(/\r\n|\n|\r/g, '\\n').replace(/([,;])/g, '\\$1');

function foldLine(line) {
  const encoder = new TextEncoder();
  let bytes = 0;
  let folded = '';
  for (const character of line) {
    const width = encoder.encode(character).length;
    if (bytes + width > 75) {
      folded += '\r\n ';
      bytes = 1;
    }
    folded += character;
    bytes += width;
  }
  return folded;
}

export function calendarEvent(poll, now = Date.now()) {
  const { id, title, description, selectedSlot, duration } = poll;
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Meeting Polls//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', `UID:${id}@josh-r-foster.github.io`, `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(selectedSlot)}`, `DTEND:${stamp(selectedSlot + duration * 60000)}`,
    `SUMMARY:${escapeText(title)}`, `DESCRIPTION:${escapeText(description)}`,
    'END:VEVENT', 'END:VCALENDAR', '',
  ].map(foldLine).join('\r\n');
}
