import { join, resolve } from 'node:path';
import { pickAdapter } from './adapters/index.js';
import { NEWEST_TESTED, OLDEST_TESTED } from './adapters/claude-code/registry.js';
import { compare } from './adapters/claude-code/version.js';
import { fsUserError, UserError } from './errors.js';
import { addIgnoreEntry, isIgnored } from './gitignore.js';
import { assignNames } from './stages/name.js';
import { select as defaultSelect } from './stages/select.js';
import { write } from './stages/write.js';
import { confirmYes } from './ui/confirm.js';

/** Where drift reports go (IMPL 6.4). */
export const REPORT_URL = 'https://github.com/bguiz/ai-harness-export/issues';

/** One line printed after a successful export (PRD 6.3). Never edits .gitignore. */
export const GITIGNORE_TIP = 'Tip: add .ai-chat/ to your .gitignore; exported chats can contain sensitive text.';

/**
 * @typedef {{ write(text: string): unknown }} Writer
 */

/**
 * Orchestration only: list -> select -> name -> write -> report.
 *
 * `stderr` receives every note and tip (default process.stderr). `select` replaces the select
 * stage and exists so tests can change the selection between listing and writing (for example to
 * remove a file mid-run). Both are optional; the public call is `run({ mode, projectDir })`.
 *
 * Filesystem failures come back as UserError (exit 1) that says what failed and where. Any other
 * error is rethrown unchanged.
 *
 * @param {{
 *   mode: 'all'|'latest'|'interactive',
 *   projectDir: string,
 *   includeTools?: boolean,
 *   includeThinking?: boolean,
 *   stderr?: Writer,
 *   select?: typeof defaultSelect,
 *   confirm?: (message: string) => Promise<boolean>,
 *   checkIgnored?: (projectDir: string) => Promise<'ignored'|'not-ignored'|'n/a'>,
 *   addIgnore?: (projectDir: string) => Promise<'added'|'already-present'>,
 * }} options
 * @returns {Promise<{ paths: string[], report: import('./types.js').ParseReport }>}
 */
export async function run(options) {
  const { projectDir } = options;
  const stderr = options.stderr ?? process.stderr;
  const select = options.select ?? defaultSelect;
  /** @type {import('./types.js').ParseReport} */
  const report = { unknownEntries: {}, untestedVersions: [], skippedLines: 0 };

  const noChats = () => new UserError(`No Claude Code chats found for ${projectDir}`, 1);
  const adapter = await pickAdapter(projectDir);
  if (!adapter) throw noChats();

  const all = await listOrExplain(adapter, projectDir);
  if (all.length === 0) throw noChats();

  const selected = await select(all, { mode: options.mode });
  if (selected.length === 0) return { paths: [], report };

  const names = assignNames(all, undefined);
  const outDir = join(resolve(projectDir), '.ai-chat');
  const paths = await writeOrExplain(selected, names, adapter, outDir, {
    projectDir,
    includeTools: options.includeTools ?? false,
    includeThinking: options.includeThinking ?? false,
    report,
  });

  reportNotes(report, stderr);
  if (paths.length > 0) await offerGitignore(options, projectDir, stderr);
  return { paths, report };
}

/**
 * Lists sessions, translating an unreadable chat folder into a UserError.
 * @param {import('./types.js').Adapter} adapter
 * @param {string} projectDir
 * @returns {Promise<import('./types.js').SessionInfo[]>}
 */
async function listOrExplain(adapter, projectDir) {
  try {
    return await adapter.listSessions(projectDir);
  } catch (err) {
    const path = /** @type {{path?: unknown}} */ (err)?.path;
    throw fsUserError(err, {
      action: 'read the Claude Code chat folder',
      path: typeof path === 'string' ? path : projectDir,
      hint: 'Check its permissions, or run this from the project you used with Claude Code.',
    });
  }
}

/**
 * Writes the selection. Translates a removed source file and an unwritable `.ai-chat/` into UserErrors.
 * @param {import('./types.js').SessionInfo[]} selected
 * @param {Map<string, string>} names
 * @param {import('./types.js').Adapter} adapter
 * @param {string} outDir absolute `<projectDir>/.ai-chat`
 * @param {import('./types.js').WriteOptions} writeOptions
 * @returns {Promise<string[]>}
 */
async function writeOrExplain(selected, names, adapter, outDir, writeOptions) {
  try {
    return await write(selected, names, adapter, writeOptions);
  } catch (err) {
    const path = /** @type {{path?: unknown}} */ (err)?.path;
    const code = /** @type {{code?: unknown}} */ (err)?.code;
    if (code === 'ENOENT' && typeof path === 'string' && selected.some((s) => s.file === path)) {
      throw new UserError(
        `The chat ${path} was removed while it was being exported. Run again to refresh the chat list.`,
        1,
      );
    }
    throw fsUserError(err, {
      action: 'write to',
      path: typeof path === 'string' ? path : outDir,
      hint: `Check that ${outDir} can be created and written to.`,
    });
  }
}

/**
 * Prints adapter notes (IMPL 6.4) to `stderr`, only the ones that apply.
 * @param {import('./types.js').ParseReport} report
 * @param {Writer} stderr
 */
export function reportNotes(report, stderr) {
  if (report.skippedLines > 0) {
    stderr.write(`Note: skipped ${report.skippedLines} unreadable line(s) in the exported chats.\n`);
  }

  const newer = report.untestedVersions.filter((v) => compare(v, NEWEST_TESTED) > 0).sort(compare);
  const older = report.untestedVersions.filter((v) => compare(v, OLDEST_TESTED) < 0).sort(compare);
  if (newer.length > 0) {
    stderr.write(
      `Note: chat(s) written by Claude Code ${newer.join(', ')}, newer than tested (${NEWEST_TESTED}); ` +
        `output may be incomplete. Please report at ${REPORT_URL}.\n`,
    );
  }
  if (older.length > 0) {
    stderr.write(
      `Note: chat(s) written by Claude Code ${older.join(', ')}, not covered by tested versions ` +
        `(${OLDEST_TESTED} to ${NEWEST_TESTED}); output may be incomplete. Please report at ${REPORT_URL}.\n`,
    );
  }

  const unknown = Object.entries(report.unknownEntries);
  if (unknown.length > 0) {
    const total = unknown.reduce((sum, [, count]) => sum + count, 0);
    const list = unknown.map(([type, count]) => `${type} x${count}`).join(', ');
    stderr.write(`Note: ignored ${total} entries of unrecognised types: ${list}\n`);
  }
}

/**
 * After a successful export, deals with git-ignoring `.ai-chat/` (see src/gitignore.js).
 *
 * Only a git work tree where `.ai-chat/` is not ignored needs anything. There, in interactive mode, the
 * user is asked (default Yes). Yes appends the entry to .gitignore. No or cancel changes nothing. In
 * non-interactive modes nothing is asked and .gitignore is never changed; the tip line is printed.
 * Outside a git repository, or when already ignored, nothing is printed.
 *
 * @param {Parameters<typeof run>[0]} options
 * @param {string} projectDir
 * @param {Writer} stderr
 */
async function offerGitignore(options, projectDir, stderr) {
  const checkIgnored = options.checkIgnored ?? isIgnored;
  const status = await checkIgnored(projectDir);
  if (status !== 'not-ignored') return;

  if (options.mode !== 'interactive') {
    stderr.write(`${GITIGNORE_TIP}\n`);
    return;
  }

  const ask = options.confirm ?? confirmYes;
  if (!(await ask('Add .ai-chat/ to .gitignore?'))) return;

  const addIgnore = options.addIgnore ?? addIgnoreEntry;
  try {
    if ((await addIgnore(projectDir)) === 'added') stderr.write('Added .ai-chat/ to .gitignore\n');
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    stderr.write(`Could not update .gitignore (${reason}). Add .ai-chat/ to it yourself.\n`);
  }
}
