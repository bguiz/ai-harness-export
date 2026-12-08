import { legacy } from './parsers/legacy.js';
import { v2 } from './parsers/v2.js';
import { isDrop, UNKNOWN } from './noise.js';
import { compare, entryVersion, UNVERSIONED } from './version.js';

/**
 * @typedef {{
 *   id: string,
 *   range: [string|null, string|null],
 *   parse(entry: Record<string, unknown>, opts: import('../../types.js').ReadOptions):
 *     import('../../types.js').Message[] | import('./noise.js').Drop | typeof UNKNOWN
 * }} Parser
 * A parser covers the half-open version range [min, max): min inclusive, max exclusive, null = open.
 */

/** Oldest Claude Code version the parsers have been tested against (fixtures and census). */
export const OLDEST_TESTED = '2.1.289';

/** Newest Claude Code version the parsers have been tested against. Bump with each new fixture. */
export const NEWEST_TESTED = '2.1.334';

/**
 * Ordered, contiguous parser ranges: the first starts open (legacy), the last is the newest parser.
 * @type {Parser[]}
 */
export const PARSERS = [legacy, v2];

/**
 * @param {string} version an x.y.z core
 * @param {[string|null, string|null]} range
 * @returns {boolean}
 */
function inRange(version, [min, max]) {
  return (min === null || compare(version, min) >= 0) && (max === null || compare(version, max) < 0);
}

/**
 * Chooses the parser for a dispatch version (see version.js) and whether that version is tested.
 * Newer than NEWEST_TESTED: newest parser, untested. Older than OLDEST_TESTED: legacy, untested.
 * Unversioned: legacy shape sniffing, not reported as untested.
 * @param {string} version an x.y.z core or UNVERSIONED
 * @returns {{ parser: Parser, status: 'tested'|'untested'|'unversioned' }}
 */
export function resolve(version) {
  const newest = PARSERS[PARSERS.length - 1];
  if (version === UNVERSIONED) return { parser: PARSERS[0], status: 'unversioned' };
  if (compare(version, NEWEST_TESTED) > 0) return { parser: newest, status: 'untested' };
  const parser = PARSERS.find((candidate) => inRange(version, candidate.range)) ?? newest;
  const status = compare(version, OLDEST_TESTED) < 0 ? 'untested' : 'tested';
  return { parser, status };
}

/**
 * Parses one raw entry through the parser for its version. Records untested versions and unknown
 * entry types in `report`. Returns only the messages to export (possibly none).
 * @param {Record<string, unknown>} entry
 * @param {{ lastSeen: string|null }} state per-file version state
 * @param {import('../../types.js').ReadOptions} opts
 * @param {import('../../types.js').ParseReport} report
 * @returns {import('../../types.js').Message[]}
 */
export function dispatchEntry(entry, state, opts, report) {
  const version = entryVersion(entry, state);
  const { parser, status } = resolve(version);
  if (status === 'untested' && !report.untestedVersions.includes(version)) {
    report.untestedVersions.push(version);
  }

  const result = parser.parse(entry, opts);
  if (result === UNKNOWN) {
    const type = typeof entry.type === 'string' ? entry.type : '(none)';
    report.unknownEntries[type] = (report.unknownEntries[type] ?? 0) + 1;
    return [];
  }
  if (isDrop(result)) return [];
  return result;
}
