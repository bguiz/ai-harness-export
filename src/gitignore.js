/**
 * Detects whether the export folder is git-ignored, and adds it to the project's .gitignore.
 * Never rewrites or reorders existing lines.
 */

import { execFile } from 'node:child_process';
import { appendFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** The entry added to .gitignore, and checked with git. */
export const AI_CHAT_ENTRY = '.ai-chat/';

/** Spellings of the same entry, any of which counts as already present. */
const EQUIVALENT_LINES = new Set(['.ai-chat/', '.ai-chat', '/.ai-chat/', '/.ai-chat']);

/**
 * Whether `.ai-chat/` under `projectDir` is ignored by git.
 *
 * Runs `git check-ignore -q -- .ai-chat/` with `projectDir` as the working directory, via execFile (no
 * shell). Exit 0 means ignored and exit 1 means not ignored. Any other outcome means there is nothing
 * to ignore: git is not installed, `projectDir` is not in a git work tree (git exits 128), or git
 * fails for another reason. Those all give 'n/a'.
 *
 * @param {string} projectDir
 * @param {{ gitBin?: string }} [opts] `gitBin` overrides the git executable (tests use this)
 * @returns {Promise<'ignored'|'not-ignored'|'n/a'>}
 */
export function isIgnored(projectDir, opts = {}) {
  const gitBin = opts.gitBin ?? 'git';
  return new Promise((resolve) => {
    execFile(gitBin, ['check-ignore', '-q', '--', AI_CHAT_ENTRY], { cwd: projectDir, timeout: 10_000 }, (err) => {
      if (!err) return resolve('ignored');
      if (/** @type {{code?: unknown}} */ (err).code === 1) return resolve('not-ignored');
      resolve('n/a');
    });
  });
}

/**
 * Appends `.ai-chat/` as a new last line of `<projectDir>/.gitignore`, creating the file if needed.
 *
 * If the existing content does not end with a newline, one is added first, so the new entry starts on
 * its own line. The file's own line ending (CRLF or LF) is used for the new line. If a line already
 * spells the entry (`.ai-chat/`, `.ai-chat`, `/.ai-chat/` or `/.ai-chat`), nothing is written.
 *
 * @param {string} projectDir
 * @returns {Promise<'added'|'already-present'>}
 * @throws the filesystem error if .gitignore cannot be read or written
 */
export async function addIgnoreEntry(projectDir) {
  const path = join(projectDir, '.gitignore');
  let content = '';
  try {
    content = await readFile(path, 'utf8');
  } catch (err) {
    if (/** @type {{code?: unknown}} */ (err).code !== 'ENOENT') throw err;
  }

  const present = content.split(/\r?\n/).some((line) => EQUIVALENT_LINES.has(line.trim()));
  if (present) return 'already-present';

  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lead = content === '' || content.endsWith('\n') ? '' : eol;
  await appendFile(path, `${lead}${AI_CHAT_ENTRY}${eol}`, 'utf8');
  return 'added';
}
