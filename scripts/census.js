#!/usr/bin/env node
/**
 * Version x entry type x content-block census over ~/.claude/projects/**\/*.jsonl (read-only).
 * Flags combinations that no registered parser claims. Usage: node scripts/census.js
 * (AI_CHAT_EXPORT_HOME overrides the home dir, as in the CLI).
 */
import { createReadStream } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { resolveHome } from '../src/adapters/claude-code/paths.js';
import { KNOWN_IGNORED_BLOCKS, MESSAGE_TYPES, isKnownIgnoredType } from '../src/adapters/claude-code/noise.js';
import { NEWEST_TESTED, OLDEST_TESTED, resolve } from '../src/adapters/claude-code/registry.js';
import { entryVersion, newFileState } from '../src/adapters/claude-code/version.js';

/** Block types a parser claims: read (text, thinking, tool) or deliberately ignored. */
const CLAIMED_BLOCKS = new Set(['text', 'thinking', 'tool_use', 'tool_result', ...KNOWN_IGNORED_BLOCKS]);

/**
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
async function findJsonl(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') return [];
    throw err;
  }
  const found = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await findJsonl(path)));
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) found.push(path);
  }
  return found;
}

/**
 * Content shape of a user/assistant entry: 'string' or the sorted distinct block types.
 * @param {Record<string, unknown>} entry
 * @returns {string}
 */
function blockShape(entry) {
  if (!MESSAGE_TYPES.has(String(entry.type))) return '-';
  const message = /** @type {any} */ (entry.message);
  const content = message && typeof message === 'object' ? message.content : undefined;
  const value = content ?? entry.content;
  if (typeof value === 'string') return 'string';
  if (!Array.isArray(value)) return 'none';
  const types = [...new Set(value.map((block) => (block && typeof block === 'object' ? String(block.type) : '?')))];
  return types.sort().join('+') || 'empty';
}

/**
 * Whether an entry type is claimed by a parser (messages, or known metadata).
 * @param {string} type
 * @returns {boolean}
 */
function typeClaimed(type) {
  return MESSAGE_TYPES.has(type) || isKnownIgnoredType(type);
}

async function main() {
  const root = join(resolveHome(), '.claude', 'projects');
  const files = await findJsonl(root);

  let lines = 0;
  let malformed = 0;
  /** @type {Map<string, number>} */
  const rows = new Map();
  /** @type {Map<string, number>} */
  const byStatus = new Map();

  for (const file of files) {
    const state = newFileState();
    const reader = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const line of reader) {
      if (line.trim() === '') continue;
      lines += 1;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        malformed += 1;
        continue;
      }
      if (!entry || typeof entry !== 'object') {
        malformed += 1;
        continue;
      }
      const version = entryVersion(entry, state);
      const { status } = resolve(version);
      byStatus.set(status, (byStatus.get(status) ?? 0) + 1);
      const type = typeof entry.type === 'string' ? entry.type : '(none)';
      const key = `${version}\t${type}\t${blockShape(entry)}`;
      rows.set(key, (rows.get(key) ?? 0) + 1);
    }
  }

  console.log(`Root: ${root}`);
  console.log(`Files: ${files.length}  Lines: ${lines}  Malformed: ${malformed}`);
  console.log(`Dispatch status: ${[...byStatus].map(([s, n]) => `${s}=${n}`).join('  ')}`);
  console.log(`Tested span: ${OLDEST_TESTED} .. ${NEWEST_TESTED}`);
  console.log('');
  console.log('version\ttype\tblocks\tcount\tflag');

  /** @type {string[]} */
  const flags = [];
  for (const [key, count] of [...rows].sort()) {
    const [version, type, shape] = key.split('\t');
    const problems = [];
    if (resolve(version).status === 'untested') problems.push('untested-version');
    if (!typeClaimed(type)) problems.push('unknown-entry-type');
    if (shape !== '-' && shape !== 'string' && shape !== 'none' && shape !== 'empty') {
      const unclaimed = shape.split('+').filter((block) => !CLAIMED_BLOCKS.has(block));
      if (unclaimed.length > 0) problems.push(`unclaimed-block:${unclaimed.join(',')}`);
    }
    const flag = problems.join(' ');
    console.log(`${version}\t${type}\t${shape}\t${count}\t${flag}`);
    if (flag) flags.push(`${key.replaceAll('\t', ' | ')} x${count}: ${flag}`);
  }

  console.log('');
  console.log(flags.length === 0 ? 'Flags: none (every combination is claimed).' : `Flags: ${flags.length} combination(s) not claimed:`);
  for (const flag of flags) console.log(`  ${flag}`);
}

main().catch((err) => {
  process.stderr.write(`census failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
