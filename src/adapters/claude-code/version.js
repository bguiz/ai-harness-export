/**
 * Per-entry Claude Code version detection and a tiny semver-core compare (no semver dependency).
 */

/** Version label for entries seen before any usable version in their file. */
export const UNVERSIONED = 'unversioned';

// x.y.z with an optional pre-release/build suffix; the suffix is tolerated and dropped.
const STRICT = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/;

/**
 * Core `x.y.z` of a version string, or null when it is not a usable version.
 * @param {unknown} value
 * @returns {string|null}
 */
export function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const match = STRICT.exec(value.trim());
  return match ? `${match[1]}.${match[2]}.${match[3]}` : null;
}

/**
 * Compares two `x.y.z` cores. Returns -1, 0 or 1.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function compare(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

/**
 * Per-file dispatch state: the last explicit version seen, used by entries that carry none.
 * @returns {{ lastSeen: string|null }}
 */
export function newFileState() {
  return { lastSeen: null };
}

/**
 * The version an entry is dispatched with. An entry with a usable `version` uses it. An entry
 * without one (or with an unparseable one) inherits the last version seen in the same file, and is
 * UNVERSIONED when no version has been seen yet.
 * @param {Record<string, unknown>} entry
 * @param {{ lastSeen: string|null }} state mutated when the entry carries a usable version
 * @returns {string} an `x.y.z` core or UNVERSIONED
 */
export function entryVersion(entry, state) {
  const explicit = parseVersion(entry.version);
  if (explicit) {
    state.lastSeen = explicit;
    return explicit;
  }
  return state.lastSeen ?? UNVERSIONED;
}
