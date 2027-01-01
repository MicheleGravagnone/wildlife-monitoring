const HOUR_MS = 60 * 60 * 1000;

const warsaw = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Warsaw',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  hourCycle: 'h23',
});

function warsawParts(date: Date) {
  return Object.fromEntries(
    warsaw.formatToParts(date).map((p) => [p.type, Number(p.value)]),
  );
}

/** The instant the current day began in Warsaw */
export function warsawMidnight(now: Date): Date {
  const { year, month, day } = warsawParts(now);
  const utcMidnight = Date.UTC(year!, month! - 1, day);
  // Warsaw is 1 or 2 hours ahead, and its clocks change after this moment,
  // so the hour there now is the offset that applied at local midnight
  const offsetHours = warsawParts(new Date(utcMidnight)).hour!;
  return new Date(utcMidnight - offsetHours * HOUR_MS);
}
