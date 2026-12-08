import { readdir, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { isBlank } from './noise.js';
import { sessionDirFor } from './paths.js';
import { readEntries } from './read.js';
import { dispatchEntry } from './registry.js';
import { newFileState, parseVersion } from './version.js';

/** Bounded concurrency for the per-file listing pass. */
const CONCURRENCY = 8;

/** Listing always uses the default filter: text only, no tools or thinking. */
const DEFAULT_OPTIONS = { includeTools: false, includeThinking: false };

/**
 * @returns {import('../../types.js').ParseReport}
 */
function newReport() {
  return { unknownEntries: {}, untestedVersions: [], skippedLines: 0 };
}

/**
 * First non-empty line of a text, trimmed.
 * @param {string} text
 * @returns {string}
 */
function firstLine(text) {
  return text.split('\n').map((line) => line.trim()).find((line) => line !== '') ?? '';
}

/**
 * Epoch millis for sorting; unparseable values sort as oldest.
 * @param {string} iso
 * @returns {number}
 */
function toMillis(iso) {
  const millis = Date.parse(iso);
  return Number.isNaN(millis) ? 0 : millis;
}

/**
 * Runs `fn` over `items` with at most `limit` in flight. Results keep input order.
 * @template T, R
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T) => Promise<R>} fn
 * @returns {Promise<R[]>}
 */
async function mapLimit(items, limit, fn) {
  /** @type {R[]} */
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * One streaming pass over a session file. Returns null when it has no kept message (blank-only
 * text counts as nothing).
 * @param {string} file
 * @returns {Promise<import('../../types.js').SessionInfo | null>}
 */
async function summarise(file) {
  const report = newReport();
  const state = newFileState();
  /** @type {Set<string>} */
  const versions = new Set();
  /** @type {string|null} */
  let startedAt = null;
  let firstUserLine = '';
  let seenFirstUser = false;
  let lastAssistantLine = '';

  for await (const entry of readEntries(file, report)) {
    const explicit = parseVersion(entry.version);
    if (explicit) versions.add(explicit);

    const messages = dispatchEntry(entry, state, DEFAULT_OPTIONS, report).filter((m) => !isBlank(m.text));
    for (const message of messages) {
      if (startedAt === null) startedAt = message.timestamp;
      if (message.role === 'user' && !seenFirstUser) {
        seenFirstUser = true;
        firstUserLine = firstLine(message.text);
      } else if (message.role === 'assistant') {
        lastAssistantLine = firstLine(message.text);
      }
    }
  }

  if (startedAt === null) return null;
  if (startedAt === '') {
    // A kept message without a timestamp: fall back to file mtime so sorting and naming still work.
    startedAt = (await stat(file)).mtime.toISOString();
  }
  return {
    id: basename(file, '.jsonl'),
    startedAt,
    firstUserLine,
    lastAssistantLine,
    file: resolve(file),
    versions: [...versions],
  };
}

/**
 * True when the session dir for this project exists.
 * @param {string} projectDir
 * @returns {Promise<boolean>}
 */
async function detect(projectDir) {
  try {
    return (await stat(sessionDirFor(projectDir))).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Lists top-level *.jsonl sessions (subagent subdirectories ignored) that have at least one kept
 * message, newest first by startedAt.
 * @param {string} projectDir
 * @returns {Promise<import('../../types.js').SessionInfo[]>}
 */
async function listSessions(projectDir) {
  const dir = sessionDirFor(projectDir);
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') return [];
    throw err;
  }

  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
    .map((entry) => join(dir, entry.name));
  const summaries = await mapLimit(files, CONCURRENCY, summarise);

  /** @type {import('../../types.js').SessionInfo[]} */
  const sessions = summaries.filter((info) => info !== null);
  sessions.sort((a, b) => toMillis(b.startedAt) - toMillis(a.startedAt) || (a.id < b.id ? -1 : 1));
  return sessions;
}

/**
 * Streams the messages of one session, one Message per text block (plus tool and thinking blocks
 * when the options ask for them). Each entry is dispatched to the parser for its version.
 * @param {import('../../types.js').SessionInfo} session
 * @param {import('../../types.js').ReadOptions} opts
 * @param {import('../../types.js').ParseReport} report
 * @returns {AsyncGenerator<import('../../types.js').Message>}
 */
async function* readMessages(session, opts, report) {
  const state = newFileState();
  for await (const entry of readEntries(session.file, report)) {
    for (const message of dispatchEntry(entry, state, opts, report)) {
      yield message;
    }
  }
}

/** @type {import('../../types.js').Adapter} */
export const claudeCode = {
  name: 'claude-code',
  detect,
  listSessions,
  readMessages,
};
