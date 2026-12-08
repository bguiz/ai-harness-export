import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Creates a temp HOME and a project dir inside it. Tests point AI_CHAT_EXPORT_HOME at `home`,
 * so the real ~/.claude is never touched.
 * @returns {Promise<{ home: string, projectDir: string, cleanup: () => Promise<void> }>}
 */
export async function makeFixtureHome() {
  const root = await mkdtemp(join(tmpdir(), 'ai-harness-export-'));
  const home = join(root, 'home');
  const projectDir = join(root, 'project');
  await mkdir(home, { recursive: true });
  await mkdir(projectDir, { recursive: true });
  return {
    home,
    projectDir,
    cleanup: () => rm(root, { recursive: true, force: true }),
  };
}

/**
 * Session dir under a fixture HOME, encoded the way Claude Code does (every "/" -> "-").
 * @param {string} home
 * @param {string} projectDir
 * @returns {string}
 */
export function sessionDirIn(home, projectDir) {
  return join(home, '.claude', 'projects', projectDir.replaceAll('/', '-'));
}

/**
 * Builds a user or assistant entry in the shape Claude Code writes.
 * @param {'user'|'assistant'} type
 * @param {string | Array<Record<string, unknown>>} content string content or content blocks
 * @param {{ timestamp?: string, version?: string, extra?: Record<string, unknown> }} [opts]
 * @returns {Record<string, unknown>}
 */
export function messageEntry(type, content, opts = {}) {
  return {
    type,
    timestamp: opts.timestamp ?? '2026-11-12T14:21:00.000Z',
    ...(opts.version ? { version: opts.version } : {}),
    message: { role: type, content },
    ...(opts.extra ?? {}),
  };
}

/** @param {string} text */
export function textBlock(text) {
  return { type: 'text', text };
}

/**
 * Writes a session file (top-level, as Claude Code does). Strings are written raw, so tests can
 * inject malformed lines; objects are JSON-encoded.
 * @param {{ home: string, projectDir: string, id: string, entries: Array<Record<string, unknown> | string> }} args
 * @returns {Promise<string>} absolute path of the written file
 */
export async function writeSession({ home, projectDir, id, entries }) {
  const dir = sessionDirIn(home, projectDir);
  await mkdir(dir, { recursive: true });
  const file = join(dir, `${id}.jsonl`);
  const body = entries.map((entry) => (typeof entry === 'string' ? entry : JSON.stringify(entry))).join('\n') + '\n';
  await writeFile(file, body, 'utf8');
  return file;
}
