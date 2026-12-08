import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { write } from '../src/stages/write.js';

/** @type {string} */
let root;
/** @type {string} */
let projectDir;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'write-test-'));
  projectDir = join(root, 'project');
  await mkdir(projectDir, { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** @param {string} id */
const session = (id) => ({ id, startedAt: '2026-11-12T10:00:00.000Z', firstUserLine: '', lastAssistantLine: '', file: `/x/${id}.jsonl`, versions: [] });

/** @param {Array<import('../src/types.js').Message>} messages */
function fakeAdapter(messages, { failAfter } = {}) {
  const readMessages = vi.fn(async function* (_session, _opts, _report) {
    let n = 0;
    for (const m of messages) {
      if (failAfter !== undefined && n === failAfter) throw new Error('disk on fire');
      yield m;
      n += 1;
    }
  });
  return { adapter: { name: 'fake', detect: async () => true, listSessions: async () => [], readMessages }, readMessages };
}

const report = () => ({ unknownEntries: {}, untestedVersions: [], skippedLines: 0 });
const TEXT = [
  { role: 'user', text: 'hello', timestamp: '', kind: 'text' },
  { role: 'assistant', text: 'hi', timestamp: '', kind: 'text' },
];

describe('write (fake adapter)', () => {
  it('writes <projectDir>/.ai-chat/<name> with rendered text and returns absolute paths', async () => {
    const { adapter } = fakeAdapter(TEXT);
    const names = new Map([['a', '20261112-1000.txt']]);
    const paths = await write([session('a')], names, adapter, { projectDir, includeTools: false, includeThinking: false, report: report() });

    const expected = join(projectDir, '.ai-chat', '20261112-1000.txt');
    expect(paths).toEqual([expected]);
    expect(paths[0].startsWith('/')).toBe(true);
    expect(await readFile(expected, 'utf8')).toBe('[user]\nhello\n\n[assistant]\nhi\n\n');
  });

  it('passes default read options (no tools, no thinking) to the adapter by default', async () => {
    const { adapter, readMessages } = fakeAdapter(TEXT);
    await write([session('a')], new Map([['a', 'x.txt']]), adapter, { projectDir, includeTools: false, includeThinking: false, report: report() });
    expect(readMessages.mock.calls[0][1]).toEqual({ includeTools: false, includeThinking: false });
  });

  it('passes include flags through to the adapter', async () => {
    const { adapter, readMessages } = fakeAdapter(TEXT);
    const r = report();
    await write([session('a')], new Map([['a', 'x.txt']]), adapter, { projectDir, includeTools: true, includeThinking: true, report: r });
    expect(readMessages.mock.calls[0][1]).toEqual({ includeTools: true, includeThinking: true });
    expect(readMessages.mock.calls[0][2]).toBe(r);
  });

  it('renders tool and thinking kinds with their labels', async () => {
    const { adapter } = fakeAdapter([
      { role: 'assistant', text: 'pondering', timestamp: '', kind: 'thinking' },
      { role: 'assistant', text: 'Bash {}', timestamp: '', kind: 'tool' },
      { role: 'user', text: 'out', timestamp: '', kind: 'tool' },
    ]);
    const paths = await write([session('a')], new Map([['a', 'x.txt']]), adapter, { projectDir, includeTools: true, includeThinking: true, report: report() });
    expect(await readFile(paths[0], 'utf8')).toBe(
      '[assistant:thinking]\npondering\n\n[assistant:tool]\nBash {}\n\n[user:tool]\nout\n\n',
    );
  });

  it('writes one file per selected session, in selection order', async () => {
    const { adapter } = fakeAdapter(TEXT);
    const names = new Map([['a', 'a.txt'], ['b', 'b.txt']]);
    const paths = await write([session('b'), session('a')], names, adapter, { projectDir, includeTools: false, includeThinking: false, report: report() });
    expect(paths.map((p) => p.split('/').pop())).toEqual(['b.txt', 'a.txt']);
  });

  it('overwrites an existing export of the same chat', async () => {
    await mkdir(join(projectDir, '.ai-chat'), { recursive: true });
    await writeFile(join(projectDir, '.ai-chat', 'x.txt'), 'OLD');
    const { adapter } = fakeAdapter(TEXT);
    const [path] = await write([session('a')], new Map([['a', 'x.txt']]), adapter, { projectDir, includeTools: false, includeThinking: false, report: report() });
    expect(await readFile(path, 'utf8')).toBe('[user]\nhello\n\n[assistant]\nhi\n\n');
  });

  it('throws when a selected session has no assigned name', async () => {
    const { adapter } = fakeAdapter(TEXT);
    await expect(write([session('zzz')], new Map(), adapter, { projectDir, includeTools: false, includeThinking: false, report: report() })).rejects.toThrow(/No filename assigned/);
  });
});

describe('write failure cleanup', () => {
  it('a read error mid-stream leaves no file under the final name and no temp file', async () => {
    const { adapter } = fakeAdapter(TEXT, { failAfter: 1 });
    await expect(
      write([session('a')], new Map([['a', 'x.txt']]), adapter, { projectDir, includeTools: false, includeThinking: false, report: report() }),
    ).rejects.toThrow('disk on fire');

    const files = await readdir(join(projectDir, '.ai-chat'));
    expect(files).toEqual([]);
  });

  it('a failure leaves an existing export of that chat untouched', async () => {
    await mkdir(join(projectDir, '.ai-chat'), { recursive: true });
    await writeFile(join(projectDir, '.ai-chat', 'x.txt'), 'PREVIOUS GOOD EXPORT');
    const { adapter } = fakeAdapter(TEXT, { failAfter: 1 });
    await expect(
      write([session('a')], new Map([['a', 'x.txt']]), adapter, { projectDir, includeTools: false, includeThinking: false, report: report() }),
    ).rejects.toThrow();

    expect(await readFile(join(projectDir, '.ai-chat', 'x.txt'), 'utf8')).toBe('PREVIOUS GOOD EXPORT');
    expect(await readdir(join(projectDir, '.ai-chat'))).toEqual(['x.txt']);
  });

  it('a failure in the second session keeps the first session\'s finished file', async () => {
    let call = 0;
    const adapter = {
      name: 'fake',
      detect: async () => true,
      listSessions: async () => [],
      readMessages: async function* () {
        call += 1;
        yield TEXT[0];
        if (call === 2) throw new Error('second fails');
      },
    };
    await expect(
      write([session('a'), session('b')], new Map([['a', 'a.txt'], ['b', 'b.txt']]), adapter, { projectDir, includeTools: false, includeThinking: false, report: report() }),
    ).rejects.toThrow('second fails');

    expect(await readdir(join(projectDir, '.ai-chat'))).toEqual(['a.txt']);
  });
});
