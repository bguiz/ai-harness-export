/**
 * Human-readable times for the picker (pure: `now` and `tz` are injectable).
 */

const DAY_MS = 86_400_000;

/**
 * Calendar parts of an instant in a zone (local zone when `tz` is undefined).
 * @param {Date} date
 * @param {string} [tz]
 * @returns {{ year: number, month: number, day: number, weekday: string, hour: number, minute: number, dayPeriod: string, zoneName: string }}
 */
function zonedParts(date, tz) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  }).formatToParts(date);
  /** @param {string} type */
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    weekday: get('weekday'),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    dayPeriod: get('dayPeriod'),
    zoneName: get('timeZoneName'),
  };
}

/**
 * Day number of a calendar date, for comparing dates without zone arithmetic.
 * @param {number} year
 * @param {number} month 1-12
 * @param {number} day
 */
const dayNumber = (year, month, day) => Math.round(Date.UTC(year, month - 1, day) / DAY_MS);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Describes a past instant relative to `now`, with the time of day and zone name.
 *
 * - same calendar day in `tz`: `Today 3:05pm GMT+8`
 * - the day before: `Yesterday 10:21pm GMT+8`
 * - 2 to 6 days before: weekday name, e.g. `Mon 10:21am GMT+8`
 * - otherwise: `12 Nov 10:21pm GMT+8`, with the year added when it differs from `now`'s year
 *
 * Calendar days are compared in `tz`, so an instant just after local midnight is "Today"
 * there even when UTC is still the previous day. An unparseable `date` gives `unknown time`.
 *
 * @param {Date | string} date
 * @param {Date} now
 * @param {string} [tz] IANA zone; omit for the process's local zone
 * @returns {string}
 */
export function humanTime(date, now, tz) {
  const when = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(when.getTime()) || Number.isNaN(now.getTime())) return 'unknown time';

  const w = zonedParts(when, tz);
  const n = zonedParts(now, tz);
  const ageDays = dayNumber(n.year, n.month, n.day) - dayNumber(w.year, w.month, w.day);

  let dayLabel;
  if (ageDays === 0) dayLabel = 'Today';
  else if (ageDays === 1) dayLabel = 'Yesterday';
  else if (ageDays >= 2 && ageDays <= 6) dayLabel = w.weekday;
  else {
    dayLabel = `${w.day} ${MONTHS[w.month - 1]}`;
    if (w.year !== n.year) dayLabel += ` ${w.year}`;
  }

  const clock = `${w.hour}:${String(w.minute).padStart(2, '0')}${w.dayPeriod.toLowerCase()}`;
  return `${dayLabel} ${clock} ${w.zoneName}`;
}
