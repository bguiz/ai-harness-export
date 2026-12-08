/**
 * Filename assignment (pure). Names depend only on the full listed session set,
 * never on which subset is later selected, so re-exports overwrite the same file.
 */

/**
 * Stem used when a timestamp cannot be parsed (missing, non-string, or not a date).
 * It contains no digit-only `YYYYMMDD-HHMM` pattern, so it can never collide with a real stamp.
 */
export const UNDATED_STEM = 'undated';

/** Number of id characters used in a collision suffix. */
const SUFFIX_LENGTH = 8;

/**
 * Local-time stem `YYYYMMDD-HHMM` for an ISO timestamp.
 *
 * An unparseable timestamp (not a string, or `Date` cannot read it) does not throw;
 * it returns {@link UNDATED_STEM} so such a session still gets a deterministic name.
 * An invalid `tz` name is a programmer error and throws `RangeError` from `Intl`.
 *
 * @param {string} iso
 * @param {string} [tz] IANA zone name; omit for the process's local zone
 * @returns {string} e.g. `20261112-1421`, or `undated` for an unparseable timestamp
 */
export function formatFilenameStamp(iso, tz) {
  const date = typeof iso === 'string' ? new Date(iso) : new Date(Number.NaN);
  if (Number.isNaN(date.getTime())) return UNDATED_STEM;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  /** @param {string} type */
  const part = (type) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}${part('month')}${part('day')}-${part('hour')}${part('minute')}`;
}

/**
 * Epoch milliseconds used for ordering. Unparseable timestamps sort after all valid ones.
 * @param {unknown} startedAt
 * @returns {number}
 */
function sortKey(startedAt) {
  const ms = typeof startedAt === 'string' ? Date.parse(startedAt) : Number.NaN;
  return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
}

/**
 * Order within a minute group: startedAt (epoch), then raw startedAt string, then id.
 * Plain code-unit comparison, so the order does not depend on the host locale.
 * @param {import('../types.js').SessionInfo} a
 * @param {import('../types.js').SessionInfo} b
 * @returns {number}
 */
function compareSessions(a, b) {
  const ka = sortKey(a.startedAt);
  const kb = sortKey(b.startedAt);
  if (ka !== kb) return ka < kb ? -1 : 1;
  const sa = String(a.startedAt);
  const sb = String(b.startedAt);
  if (sa !== sb) return sa < sb ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Filename for every listed session.
 *
 * Rules:
 * 1. Base = local `YYYYMMDD-HHMM` of `startedAt` (see {@link formatFilenameStamp}).
 * 2. All listed sessions are grouped by base (the caller passes the full list, not a selection).
 * 3. Within a group, sort by `startedAt` then `id`. The first keeps `<base>.txt`.
 *    Every other member gets `<base>-<first 8 chars of id>.txt`. An id shorter than 8 characters
 *    is used whole.
 * 4. Collision guard: if two non-first members of a group share the same 8-character prefix,
 *    each of them uses its full id instead. Full ids are unique, so the result is unique.
 *
 * Unparseable `startedAt` values are grouped under {@link UNDATED_STEM} and ordered after valid
 * timestamps, then by id, so the output is deterministic regardless of input order.
 *
 * @param {import('../types.js').SessionInfo[]} allSessions every listed session (not just the selected ones)
 * @param {string} [tz] IANA zone for the base stamp; omit for the process's local zone
 * @returns {Map<string, string>} session id -> filename
 * @throws {TypeError} if two sessions share an id (ids must identify a session uniquely)
 */
export function assignNames(allSessions, tz) {
  /** @type {Map<string, import('../types.js').SessionInfo[]>} */
  const groups = new Map();
  const ids = new Set();
  for (const session of allSessions) {
    if (ids.has(session.id)) throw new TypeError(`duplicate session id: ${session.id}`);
    ids.add(session.id);
    const base = formatFilenameStamp(session.startedAt, tz);
    const group = groups.get(base);
    if (group) group.push(session);
    else groups.set(base, [session]);
  }

  /** @type {Map<string, string>} */
  const names = new Map();
  for (const [base, group] of groups) {
    group.sort(compareSessions);
    const rest = group.slice(1);
    /** @type {Map<string, number>} */
    const prefixCounts = new Map();
    for (const s of rest) {
      const prefix = s.id.slice(0, SUFFIX_LENGTH);
      prefixCounts.set(prefix, (prefixCounts.get(prefix) ?? 0) + 1);
    }
    names.set(group[0].id, `${base}.txt`);
    for (const s of rest) {
      const prefix = s.id.slice(0, SUFFIX_LENGTH);
      const suffix = (prefixCounts.get(prefix) ?? 0) > 1 ? s.id : prefix;
      names.set(s.id, `${base}-${suffix}.txt`);
    }
  }
  return names;
}
