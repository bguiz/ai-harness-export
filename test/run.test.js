import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserError } from '../src/errors.js';
import { GITIGNORE_TIP, REPORT_URL, reportNotes, run } from '../src/run.js';
import { makeFixtureHome, messageEntry, sessionDirIn, textBlock, writeSession } from './fixtures/make.js';

const TIP = `${GITIGNORE_TIP}\n`;
/** Injected git status: a git repo where .ai-chat/ is not ignored, so the tip applies. */
const NOT_IGNORED = { checkIgnored: async () => 'not-ignored' };
const UNTESTED_NEWER_NOTE =
  `Note: chat(s) written by Claude Code 2.1.999, newer than tested (2.1.334); ` +
  `output may be incomplete. Please report at ${REPORT_URL}.\n`;

/**
 * One plain user/assistant exchange, stamped with a version.
 * @param {string} version
 * @param {string} [stamp]
 */
const plainEntries = (version, stamp = '2026-11-12T14:21:00.000Z') => [
  messageEntry('user', [textBlock('hello')], { timestamp: stamp, version }),
  messageEntry('assistant', [textBlock('hi there')], { timestamp: stamp.replace(':00.000Z', ':30.000Z'), version }),
];

/** Captures notes written through the injectable stderr writer. */
function capture() {
  /** @type {string[]} */
  const chunks = [];
  return {
    writer: { write: (/** @type {string} */ text) => chunks.push(text) },
    text: () => chunks.join(''),
  };
}

/** @param {string} path */
const sha256 = async (path) => createHash('sha256').update(await readFile(path)).digest('hex');

/**
 * Every file under `root` with its size, mtime and content hash, keyed by relative path.
 * @param {string} root
 * @returns {Promise<Map<string, { size: number, mtimeMs: number, hash: string }>>}
 */
async function snapshot(root) {
  /** @type {Map<string, { size: number, mtimeMs: number, hash: string }>} */
  const out = new Map();
  /** @param {string} dir */
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile()) {
        const info = await stat(full);
        out.set(relative(root, full), { size: info.size, mtimeMs: info.mtimeMs, hash: await sha256(full) });
      }
    }
  };
  await walk(root);
  return out;
}

describe('run, notes and tips', () => {
  /** @type {Awaited<ReturnType<typeof makeFixtureHome>>} */
  let fx;
  let previousHome;

  beforeEach(async () => {
    fx = await makeFixtureHome();
    previousHome = process.env.AI_CHAT_EXPORT_HOME;
    process.env.AI_CHAT_EXPORT_HOME = fx.home;
  });

  afterEach(async () => {
    if (previousHome === undefined) delete process.env.AI_CHAT_EXPORT_HOME;
    else process.env.AI_CHAT_EXPORT_HOME = previousHome;
    await fx.cleanup();
  });

  it('a non-interactive export into a not-ignored folder prints only the tip', async () => {
    await writeSession({ home: fx.home, projectDir: fx.projectDir, id: 'clean', entries: plainEntries('2.1.325') });
    const out = capture();

    const { paths } = await run({ mode: 'all', projectDir: fx.projectDir, stderr: out.writer, ...NOT_IGNORED });

    expect(paths).toHaveLength(1);
    expect(out.text()).toBe(TIP);
    const body = await readFile(paths[0], 'utf8');
    expect(body).toBe('[user]\nhello\n\n[assistant]\nhi there\n\n');
  });

  it('a newer-than-tested version prints the drift note', async () => {
    await writeSession({ home: fx.home, projectDir: fx.projectDir, id: 'new', entries: plainEntries('2.1.999') });
    const out = capture();

    await run({ mode: 'all', projectDir: fx.projectDir, stderr: out.writer, ...NOT_IGNORED });

    expect(out.text()).toBe(UNTESTED_NEWER_NOTE + TIP);
  });

  it('an older-than-tested version prints the not-covered note', async () => {
    await writeSession({ home: fx.home, projectDir: fx.projectDir, id: 'old', entries: plainEntries('2.1.200') });
    const out = capture();

    await run({ mode: 'all', projectDir: fx.projectDir, stderr: out.writer, ...NOT_IGNORED });

    expect(out.text()).toBe(
      `Note: chat(s) written by Claude Code 2.1.200, not covered by tested versions (2.1.289 to 2.1.334); ` +
        `output may be incomplete. Please report at ${REPORT_URL}.\n` +
        TIP,
    );
  });

  it('an unknown entry type prints the ignored-entries note with its count', async () => {
    await writeSession({
      home: fx.home,
      projectDir: fx.projectDir,
      id: 'unknown',
      entries: [
        ...plainEntries('2.1.325'),
        { type: 'mystery-type', version: '2.1.325', timestamp: '2026-11-12T14:22:00.000Z' },
        { type: 'mystery-type', version: '2.1.325', timestamp: '2026-11-12T14:23:00.000Z' },
      ],
    });
    const out = capture();

    const { paths, report } = await run({ mode: 'all', projectDir: fx.projectDir, stderr: out.writer, ...NOT_IGNORED });

    expect(report.unknownEntries).toEqual({ 'mystery-type': 2 });
    expect(out.text()).toBe('Note: ignored 2 entries of unrecognised types: mystery-type x2\n' + TIP);
    const body = await readFile(paths[0], 'utf8');
    expect(body).not.toContain('mystery');
  });

  it('a malformed line prints the skipped-lines note and the good messages still export', async () => {
    await writeSession({
      home: fx.home,
      projectDir: fx.projectDir,
      id: 'malformed',
      entries: [...plainEntries('2.1.325'), '{not json at all'],
    });
    const out = capture();

    const { paths } = await run({ mode: 'all', projectDir: fx.projectDir, stderr: out.writer, ...NOT_IGNORED });

    expect(out.text()).toBe('Note: skipped 1 unreadable line(s) in the exported chats.\n' + TIP);
    expect(await readFile(paths[0], 'utf8')).toContain('[assistant]\nhi there');
  });

  it('an empty selection prints no notes and returns no paths', async () => {
    await writeSession({ home: fx.home, projectDir: fx.projectDir, id: 'new', entries: plainEntries('2.1.999') });
    const out = capture();

    const result = await run({
      mode: 'all',
      projectDir: fx.projectDir,
      stderr: out.writer,
      select: async () => [],
    });

    expect(result.paths).toEqual([]);
    expect(out.text()).toBe('');
  });

  it('reportNotes prints nothing for an empty report', () => {
    const out = capture();
    reportNotes({ unknownEntries: {}, untestedVersions: [], skippedLines: 0 }, out.writer);
    expect(out.text()).toBe('');
  });
});

describe('run, safety', () => {
  /** @type {Awaited<ReturnType<typeof makeFixtureHome>>} */
  let fx;
  let previousHome;

  beforeEach(async () => {
    fx = await makeFixtureHome();
    previousHome = process.env.AI_CHAT_EXPORT_HOME;
    process.env.AI_CHAT_EXPORT_HOME = fx.home;
  });

  afterEach(async () => {
    if (previousHome === undefined) delete process.env.AI_CHAT_EXPORT_HOME;
    else process.env.AI_CHAT_EXPORT_HOME = previousHome;
    await fx.cleanup();
  });

  it('never modifies source jsonl and writes only under <projectDir>/.ai-chat/', async () => {
    const first = await writeSession({ home: fx.home, projectDir: fx.projectDir, id: 'one', entries: plainEntries('2.1.325') });
    await writeSession({
      home: fx.home,
      projectDir: fx.projectDir,
      id: 'two',
      entries: plainEntries('2.1.999', '2026-11-13T09:00:00.000Z'),
    });
    // Make the source's mtime distinct and in the past, so an accidental write would show.
    const past = new Date('2020-01-01T00:00:00.000Z');
    await utimes(first, past, past);

    const homeBefore = await snapshot(fx.home);
    const projectBefore = await snapshot(fx.projectDir);

    const out = capture();
    const { paths } = await run({ mode: 'all', projectDir: fx.projectDir, stderr: out.writer, ...NOT_IGNORED });
    expect(paths).toHaveLength(2);

    const homeAfter = await snapshot(fx.home);
    // Source chats are untouched: same keys, sizes, mtimes and hashes.
    expect(homeAfter).toEqual(homeBefore);

    const projectAfter = await snapshot(fx.projectDir);
    const added = [...projectAfter.keys()].filter((key) => !projectBefore.has(key));
    expect(added.sort()).toEqual(paths.map((p) => relative(fx.projectDir, p)).sort());
    for (const key of added) expect(key.startsWith('.ai-chat/')).toBe(true);
    // Nothing else in the project changed.
    for (const [key, value] of projectBefore) expect(projectAfter.get(key)).toEqual(value);

    // The source directory itself has no new files.
    expect([...(await snapshot(sessionDirIn(fx.home, fx.projectDir))).keys()].sort()).toEqual(['one.jsonl', 'two.jsonl']);
  });
});

describe('run, filesystem errors', () => {
  /** @type {Awaited<ReturnType<typeof makeFixtureHome>>} */
  let fx;
  let previousHome;
  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

  beforeEach(async () => {
    fx = await makeFixtureHome();
    previousHome = process.env.AI_CHAT_EXPORT_HOME;
    process.env.AI_CHAT_EXPORT_HOME = fx.home;
  });

  afterEach(async () => {
    if (previousHome === undefined) delete process.env.AI_CHAT_EXPORT_HOME;
    else process.env.AI_CHAT_EXPORT_HOME = previousHome;
    await fx.cleanup();
  });

  it('a chat folder that cannot be read gives a UserError naming the folder, exit 1', async () => {
    await writeSession({ home: fx.home, projectDir: fx.projectDir, id: 'one', entries: plainEntries('2.1.325') });
    const dir = sessionDirIn(fx.home, fx.projectDir);
    await chmod(dir, 0o000);
    try {
      const err = await run({ mode: 'all', projectDir: fx.projectDir, stderr: capture().writer }).catch((e) => e);
      expect(err).toBeInstanceOf(UserError);
      expect(err.exitCode).toBe(1);
      expect(err.message).toContain('Cannot read the Claude Code chat folder');
      expect(err.message).toContain(dir);
    } finally {
      await chmod(dir, 0o700);
    }
  });

  it.skipIf(isRoot)('an unwritable project folder gives a UserError naming the .ai-chat path', async () => {
    await writeSession({ home: fx.home, projectDir: fx.projectDir, id: 'one', entries: plainEntries('2.1.325') });
    await chmod(fx.projectDir, 0o500);
    try {
      const err = await run({ mode: 'all', projectDir: fx.projectDir, stderr: capture().writer }).catch((e) => e);
      expect(err).toBeInstanceOf(UserError);
      expect(err.exitCode).toBe(1);
      expect(err.message).toContain('Cannot write to');
      expect(err.message).toContain(join(fx.projectDir, '.ai-chat'));
      expect(err.message).toContain('permission denied');
    } finally {
      await chmod(fx.projectDir, 0o700);
    }
  });

  it('an .ai-chat that is a file, not a folder, gives a UserError naming it', async () => {
    await writeSession({ home: fx.home, projectDir: fx.projectDir, id: 'one', entries: plainEntries('2.1.325') });
    await writeFile(join(fx.projectDir, '.ai-chat'), 'not a folder');

    const err = await run({ mode: 'all', projectDir: fx.projectDir, stderr: capture().writer }).catch((e) => e);

    expect(err).toBeInstanceOf(UserError);
    expect(err.exitCode).toBe(1);
    expect(err.message).toContain(join(fx.projectDir, '.ai-chat'));
    expect(err.message).toContain('Check that');
  });

  it('a source file removed between listing and writing gives a UserError, not a crash', async () => {
    const file = await writeSession({ home: fx.home, projectDir: fx.projectDir, id: 'gone', entries: plainEntries('2.1.325') });

    const err = await run({
      mode: 'all',
      projectDir: fx.projectDir,
      stderr: capture().writer,
      select: async (sessions) => {
        await rm(file);
        return sessions;
      },
    }).catch((e) => e);

    expect(err).toBeInstanceOf(UserError);
    expect(err.exitCode).toBe(1);
    expect(err.message).toContain(`The chat ${file} was removed while it was being exported`);
  });

  it('keeps the no-chats error for a project with no session folder', async () => {
    const err = await run({ mode: 'all', projectDir: fx.projectDir, stderr: capture().writer }).catch((e) => e);
    expect(err).toBeInstanceOf(UserError);
    expect(err.message).toBe(`No Claude Code chats found for ${fx.projectDir}`);
  });

});

/** True when a git binary is available to the unit tests. */
const HAS_GIT = spawnSync('git', ['--version']).status === 0;

/** @param {string} dir */
const gitInit = (dir) => {
  const result = spawnSync('git', ['init', '-q'], { cwd: dir });
  if (result.status !== 0) throw new Error(`git init failed: ${result.stderr}`);
};

describe('run, .gitignore offer', () => {
  /** @type {Awaited<ReturnType<typeof makeFixtureHome>>} */
  let fx;
  let previousHome;

  beforeEach(async () => {
    fx = await makeFixtureHome();
    previousHome = process.env.AI_CHAT_EXPORT_HOME;
    process.env.AI_CHAT_EXPORT_HOME = fx.home;
    await writeSession({ home: fx.home, projectDir: fx.projectDir, id: 'one', entries: plainEntries('2.1.325') });
  });

  afterEach(async () => {
    if (previousHome === undefined) delete process.env.AI_CHAT_EXPORT_HOME;
    else process.env.AI_CHAT_EXPORT_HOME = previousHome;
    await fx.cleanup();
  });

  const gitignorePath = () => join(fx.projectDir, '.gitignore');
  const exists = (/** @type {string} */ path) => stat(path).then(() => true, () => false);

  it('not a git repository: no output, no prompt, no .gitignore created (interactive)', async () => {
    const out = capture();
    const confirm = vi.fn(async () => true);

    const { paths } = await run({ mode: 'interactive', projectDir: fx.projectDir, stderr: out.writer, confirm, select: async (s) => s });

    expect(paths).toHaveLength(1);
    expect(out.text()).toBe('');
    expect(confirm).not.toHaveBeenCalled();
    expect(await exists(gitignorePath())).toBe(false);
  });

  it('not a git repository: no output, no prompt, no change (non-interactive)', async () => {
    const out = capture();
    const confirm = vi.fn(async () => true);

    await run({ mode: 'all', projectDir: fx.projectDir, stderr: out.writer, confirm });

    expect(out.text()).toBe('');
    expect(confirm).not.toHaveBeenCalled();
    expect(await exists(gitignorePath())).toBe(false);
  });

  it('an empty selection performs no gitignore checks at all', async () => {
    const out = capture();
    const checkIgnored = vi.fn(async () => 'not-ignored');
    const confirm = vi.fn(async () => true);

    const result = await run({
      mode: 'interactive',
      projectDir: fx.projectDir,
      stderr: out.writer,
      select: async () => [],
      checkIgnored,
      confirm,
    });

    expect(result.paths).toEqual([]);
    expect(checkIgnored).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(out.text()).toBe('');
  });

  it('an already-ignored folder: nothing printed, no prompt (non-interactive)', async () => {
    const out = capture();
    const confirm = vi.fn(async () => true);
    await run({ mode: 'all', projectDir: fx.projectDir, stderr: out.writer, confirm, checkIgnored: async () => 'ignored' });
    expect(out.text()).toBe('');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('non-interactive with a not-ignored folder prints the tip and never modifies .gitignore', async () => {
    await writeFile(gitignorePath(), 'node_modules\n');
    const out = capture();
    const confirm = vi.fn(async () => true);

    await run({ mode: 'latest', projectDir: fx.projectDir, stderr: out.writer, confirm, checkIgnored: async () => 'not-ignored' });

    expect(out.text()).toBe(TIP);
    expect(confirm).not.toHaveBeenCalled();
    expect(await readFile(gitignorePath(), 'utf8')).toBe('node_modules\n');
  });

  it('interactive, not ignored, Yes: creates .gitignore and says so', async () => {
    const out = capture();
    const confirm = vi.fn(async () => true);

    await run({ mode: 'interactive', projectDir: fx.projectDir, stderr: out.writer, confirm, select: async (s) => s, checkIgnored: async () => 'not-ignored' });

    expect(confirm).toHaveBeenCalledWith('Add .ai-chat/ to .gitignore?');
    expect(await readFile(gitignorePath(), 'utf8')).toBe('.ai-chat/\n');
    expect(out.text()).toBe('Added .ai-chat/ to .gitignore\n');
  });

  it('interactive, Yes, existing file without a trailing newline: appends on its own line', async () => {
    await writeFile(gitignorePath(), 'node_modules');
    const out = capture();

    await run({ mode: 'interactive', projectDir: fx.projectDir, stderr: out.writer, confirm: async () => true, select: async (s) => s, checkIgnored: async () => 'not-ignored' });

    expect(await readFile(gitignorePath(), 'utf8')).toBe('node_modules\n.ai-chat/\n');
  });

  it('interactive, Yes, entry already spelled .ai-chat: file untouched, nothing announced', async () => {
    await writeFile(gitignorePath(), 'node_modules\n.ai-chat\n');
    const out = capture();

    await run({ mode: 'interactive', projectDir: fx.projectDir, stderr: out.writer, confirm: async () => true, select: async (s) => s, checkIgnored: async () => 'not-ignored' });

    expect(await readFile(gitignorePath(), 'utf8')).toBe('node_modules\n.ai-chat\n');
    expect(out.text()).toBe('');
  });

  it('interactive, No: .gitignore untouched and nothing printed', async () => {
    await writeFile(gitignorePath(), 'node_modules\n');
    const out = capture();

    await run({ mode: 'interactive', projectDir: fx.projectDir, stderr: out.writer, confirm: async () => false, select: async (s) => s, checkIgnored: async () => 'not-ignored' });

    expect(await readFile(gitignorePath(), 'utf8')).toBe('node_modules\n');
    expect(out.text()).toBe('');
  });

  it('interactive, cancelled (confirmYes maps cancel to false): .gitignore untouched', async () => {
    const out = capture();

    await run({ mode: 'interactive', projectDir: fx.projectDir, stderr: out.writer, confirm: async () => false, select: async (s) => s, checkIgnored: async () => 'not-ignored' });

    expect(await exists(gitignorePath())).toBe(false);
    expect(out.text()).toBe('');
  });

  it('a failure to write .gitignore is reported and the export still succeeds', async () => {
    const out = capture();
    const { paths } = await run({
      mode: 'interactive',
      projectDir: fx.projectDir,
      stderr: out.writer,
      confirm: async () => true,
      select: async (s) => s,
      checkIgnored: async () => 'not-ignored',
      addIgnore: async () => {
        throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
      },
    });
    expect(paths).toHaveLength(1);
    expect(out.text()).toContain('Could not update .gitignore');
  });

  describe.skipIf(!HAS_GIT)('with real git', () => {
    it('a git repository where .ai-chat/ is already ignored: silent, no prompt', async () => {
      gitInit(fx.projectDir);
      await writeFile(gitignorePath(), '.ai-chat/\n');
      const out = capture();
      const confirm = vi.fn(async () => true);

      await run({ mode: 'interactive', projectDir: fx.projectDir, stderr: out.writer, confirm, select: async (s) => s });

      expect(out.text()).toBe('');
      expect(confirm).not.toHaveBeenCalled();
    });

    it('a git repository where .ai-chat/ is not ignored: interactive Yes writes the entry', async () => {
      gitInit(fx.projectDir);
      const out = capture();
      const confirm = vi.fn(async () => true);

      await run({ mode: 'interactive', projectDir: fx.projectDir, stderr: out.writer, confirm, select: async (s) => s });

      expect(confirm).toHaveBeenCalledTimes(1);
      expect(await readFile(gitignorePath(), 'utf8')).toBe('.ai-chat/\n');
      expect(out.text()).toBe('Added .ai-chat/ to .gitignore\n');
    });

    it('a git repository where .ai-chat/ is not ignored: non-interactive prints the tip and changes nothing', async () => {
      gitInit(fx.projectDir);
      const out = capture();
      const confirm = vi.fn(async () => true);

      await run({ mode: 'all', projectDir: fx.projectDir, stderr: out.writer, confirm });

      expect(out.text()).toBe(TIP);
      expect(confirm).not.toHaveBeenCalled();
      expect(await exists(gitignorePath())).toBe(false);
    });
  });
});
