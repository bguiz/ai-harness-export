import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addIgnoreEntry, isIgnored } from '../src/gitignore.js';

const HAS_GIT = spawnSync('git', ['--version']).status === 0;

/** @type {string} */
let dir;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ai-chat-gitignore-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** @param {string} path */
const read = (path) => readFile(join(dir, path), 'utf8');

describe('isIgnored', () => {
  it('returns n/a for a directory that is not in a git work tree', async () => {
    // The temp dir is outside any repository, so git exits 128.
    expect(await isIgnored(dir)).toBe('n/a');
  });

  it('returns n/a when the git executable does not exist', async () => {
    expect(await isIgnored(dir, { gitBin: join(dir, 'no-such-git') })).toBe('n/a');
  });

  describe.skipIf(!HAS_GIT)('inside a git repository', () => {
    /** @param {string} path */
    const git = (path) => spawnSync('git', ['init', '-q'], { cwd: path });

    it('returns not-ignored when .ai-chat/ is not in .gitignore', async () => {
      git(dir);
      expect(await isIgnored(dir)).toBe('not-ignored');
    });

    it('returns ignored when .gitignore lists .ai-chat/', async () => {
      git(dir);
      await writeFile(join(dir, '.gitignore'), '.ai-chat/\n');
      await mkdir(join(dir, '.ai-chat'));
      expect(await isIgnored(dir)).toBe('ignored');
    });

    it('returns ignored for the .ai-chat spelling too', async () => {
      git(dir);
      await writeFile(join(dir, '.gitignore'), '.ai-chat\n');
      expect(await isIgnored(dir)).toBe('ignored');
    });
  });
});

describe('addIgnoreEntry', () => {
  it('creates .gitignore when it is missing', async () => {
    expect(await addIgnoreEntry(dir)).toBe('added');
    expect(await read('.gitignore')).toBe('.ai-chat/\n');
  });

  it('appends after existing lines and keeps them in order', async () => {
    await writeFile(join(dir, '.gitignore'), 'node_modules/\n# local\n*.log\n');
    expect(await addIgnoreEntry(dir)).toBe('added');
    expect(await read('.gitignore')).toBe('node_modules/\n# local\n*.log\n.ai-chat/\n');
  });

  it('adds a newline first when the file does not end with one', async () => {
    await writeFile(join(dir, '.gitignore'), 'node_modules');
    expect(await addIgnoreEntry(dir)).toBe('added');
    expect(await read('.gitignore')).toBe('node_modules\n.ai-chat/\n');
  });

  it('uses CRLF line endings when the file already uses them', async () => {
    await writeFile(join(dir, '.gitignore'), 'node_modules\r\n*.log\r\n');
    expect(await addIgnoreEntry(dir)).toBe('added');
    expect(await read('.gitignore')).toBe('node_modules\r\n*.log\r\n.ai-chat/\r\n');
  });

  it.each(['.ai-chat/', '.ai-chat', '/.ai-chat/', '/.ai-chat', '  .ai-chat/  '])(
    'does not duplicate an existing %j line',
    async (line) => {
      const original = `node_modules\n${line}\n`;
      await writeFile(join(dir, '.gitignore'), original);
      expect(await addIgnoreEntry(dir)).toBe('already-present');
      expect(await read('.gitignore')).toBe(original);
    },
  );

  it('does not treat a longer name as the entry', async () => {
    await writeFile(join(dir, '.gitignore'), '.ai-chat-archive/\n');
    expect(await addIgnoreEntry(dir)).toBe('added');
    expect(await read('.gitignore')).toBe('.ai-chat-archive/\n.ai-chat/\n');
  });

  it('propagates errors other than a missing file', async () => {
    // A directory where the file should be makes readFile fail with EISDIR.
    await mkdir(join(dir, '.gitignore'));
    await expect(addIgnoreEntry(dir)).rejects.toThrow();
  });
});
