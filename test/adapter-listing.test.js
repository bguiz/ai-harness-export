import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claudeCode } from '../src/adapters/claude-code/index.js';
import { renderMessage } from '../src/render.js';
import { makeFixtureHome, messageEntry, sessionDirIn, textBlock, writeSession } from './fixtures/make.js';

const saved = process.env.AI_CHAT_EXPORT_HOME;
const OFF = { includeTools: false, includeThinking: false };

/** @returns {import('../src/types.js').ParseReport} */
const newReport = () => ({ unknownEntries: {}, untestedVersions: [], skippedLines: 0 });

/** @template T @param {AsyncIterable<T>} iterable @returns {Promise<T[]>} */
async function collect(iterable) {
  const out = [];
  for await (const item of iterable) out.push(item);
  return out;
}

const hasJq = (() => {
  try {
    execFileSync('jq', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe('claudeCode listing and reading', () => {
  /** @type {{ home: string, projectDir: string, cleanup: () => Promise<void> }} */
  let fx;

  beforeEach(async () => {
    fx = await makeFixtureHome();
    process.env.AI_CHAT_EXPORT_HOME = fx.home;
  });

  afterEach(async () => {
    if (saved === undefined) delete process.env.AI_CHAT_EXPORT_HOME;
    else process.env.AI_CHAT_EXPORT_HOME = saved;
    await fx.cleanup();
  });

  const write = (id, entries) => writeSession({ home: fx.home, projectDir: fx.projectDir, id, entries });

  it('detect is false without a session dir, true once it exists', async () => {
    expect(await claudeCode.detect(fx.projectDir)).toBe(false);
    await mkdir(sessionDirIn(fx.home, fx.projectDir), { recursive: true });
    expect(await claudeCode.detect(fx.projectDir)).toBe(true);
  });

  it('returns no sessions when the session dir is missing', async () => {
    expect(await claudeCode.listSessions(fx.projectDir)).toEqual([]);
  });

  it('lists newest first with full SessionInfo, ignoring subagent subdirectories', async () => {
    await write('older', [
      messageEntry('user', 'Old first prompt\nsecond line', { timestamp: '2026-11-01T10:00:00.000Z', version: '2.1.289' }),
      messageEntry('assistant', [textBlock('Old answer A'), textBlock('Old answer B')], {
        timestamp: '2026-11-01T10:00:05.000Z',
        version: '2.1.289',
      }),
    ]);
    await write('newer', [
      { type: 'queue-operation', operation: 'enqueue', timestamp: '2026-11-20T00:00:00.000Z' },
      messageEntry('user', [textBlock('New prompt')], { timestamp: '2026-11-20T09:00:00.000Z', version: '2.1.325' }),
      messageEntry('assistant', [textBlock('Final reply\nmore')], { timestamp: '2026-11-20T09:00:09.000Z', version: '2.1.325' }),
    ]);
    const sub = join(sessionDirIn(fx.home, fx.projectDir), 'newer', 'subagents');
    await mkdir(sub, { recursive: true });
    await writeFile(join(sub, 'agent.jsonl'), `${JSON.stringify(messageEntry('user', 'sub'))}\n`);

    const sessions = await claudeCode.listSessions(fx.projectDir);

    expect(sessions.map((s) => s.id)).toEqual(['newer', 'older']);
    expect(sessions[0]).toEqual({
      id: 'newer',
      startedAt: '2026-11-20T09:00:00.000Z',
      firstUserLine: 'New prompt',
      lastAssistantLine: 'Final reply',
      file: join(sessionDirIn(fx.home, fx.projectDir), 'newer.jsonl'),
      versions: ['2.1.325'],
    });
    expect(sessions[1].firstUserLine).toBe('Old first prompt');
    expect(sessions[1].lastAssistantLine).toBe('Old answer B');
    expect(sessions[1].versions).toEqual(['2.1.289']);
  });

  it('excludes sessions with no kept message: metadata only, noise only, or blank-only text', async () => {
    await write('metadata', [{ type: 'system', timestamp: '2026-12-01T00:00:00.000Z', version: '9.9.9', content: 'x' }]);
    await write('noise', [messageEntry('user', 'reminder', { timestamp: '2026-12-02T00:00:00.000Z', extra: { isMeta: true } })]);
    await write('blank', [messageEntry('user', [textBlock('  \n'), textBlock('')], { timestamp: '2026-12-03T00:00:00.000Z' })]);
    await write('real', [messageEntry('user', 'kept', { timestamp: '2026-11-01T00:00:00.000Z' })]);

    expect((await claudeCode.listSessions(fx.projectDir)).map((s) => s.id)).toEqual(['real']);
  });

  it('startedAt is the first kept message, not an earlier noise entry', async () => {
    await write('s', [
      messageEntry('user', 'system reminder', { timestamp: '2026-11-01T00:00:00.000Z', extra: { isMeta: true } }),
      messageEntry('user', 'real', { timestamp: '2026-11-02T00:00:00.000Z' }),
    ]);
    expect((await claudeCode.listSessions(fx.projectDir))[0].startedAt).toBe('2026-11-02T00:00:00.000Z');
  });

  it('collects every distinct version in a mixed-version file', async () => {
    await write('mixed', [
      messageEntry('user', 'a', { timestamp: '2026-11-01T00:00:00.000Z', version: '2.1.319' }),
      { type: 'queue-operation', timestamp: '2026-11-01T00:00:01.000Z' },
      messageEntry('assistant', 'b', { timestamp: '2026-11-01T00:00:02.000Z', version: '2.1.334' }),
    ]);
    const [info] = await claudeCode.listSessions(fx.projectDir);
    expect(info.versions.sort()).toEqual(['2.1.319', '2.1.334']);
  });

  it('counts malformed lines and still yields the valid messages', async () => {
    await write('broken', [messageEntry('user', 'before', { timestamp: ts() }), '{not json', messageEntry('assistant', 'after', { timestamp: ts() })]);
    const [info] = await claudeCode.listSessions(fx.projectDir);
    const report = newReport();
    const texts = (await collect(claudeCode.readMessages(info, OFF, report))).map((m) => m.text);
    expect(texts).toEqual(['before', 'after']);
    expect(report.skippedLines).toBe(1);
  });

  it('readMessages reports untested versions and unknown types found while exporting', async () => {
    await write('future', [
      messageEntry('user', 'hi', { timestamp: ts(), version: '2.4.0' }),
      { type: 'future-thing', timestamp: ts(), version: '2.4.0' },
    ]);
    const [info] = await claudeCode.listSessions(fx.projectDir);
    const report = newReport();
    const texts = (await collect(claudeCode.readMessages(info, OFF, report))).map((m) => m.text);
    expect(texts).toEqual(['hi']);
    expect(report.untestedVersions).toEqual(['2.4.0']);
    expect(report.unknownEntries).toEqual({ 'future-thing': 1 });
  });

  it('readMessages honours includeTools and includeThinking, and listing does not change', async () => {
    await write('rich', [
      messageEntry('assistant', [{ type: 'thinking', thinking: 'hm' }, textBlock('ok'), { type: 'tool_use', name: 'Bash', input: {} }], {
        timestamp: ts(),
        version: '2.1.325',
      }),
    ]);
    const before = await claudeCode.listSessions(fx.projectDir);
    const [info] = before;
    const kinds = (await collect(claudeCode.readMessages(info, { includeTools: true, includeThinking: true }, newReport()))).map((m) => m.kind);
    expect(kinds).toEqual(['thinking', 'text', 'tool']);
    expect(await claudeCode.listSessions(fx.projectDir)).toEqual(before);
  });

  it('lists many sessions newest first', async () => {
    for (let i = 0; i < 20; i += 1) {
      const day = String(i + 1).padStart(2, '0');
      await write(`s${day}`, [messageEntry('user', `p${day}`, { timestamp: `2026-11-${day}T00:00:00.000Z` })]);
    }
    const sessions = await claudeCode.listSessions(fx.projectDir);
    expect(sessions.length).toBe(20);
    expect(sessions[0].id).toBe('s20');
    expect(sessions[19].id).toBe('s01');
  });

  describe.skipIf(!hasJq)('parity with original_script.sh (jq)', () => {
    const JQ = `select(.type=="user" or .type=="assistant") | "[" + .type + "]\\n" + (.message.content // .content | if type=="string" then . else .[]? | select(.type=="text") | .text end) + "\\n"`;

    it.each([
      ['plain', [messageEntry('user', [textBlock('hello')], { timestamp: ts(), version: '2.1.325' }), messageEntry('assistant', [textBlock('hi')], { timestamp: ts(), version: '2.1.325' })]],
      ['multiblock', [messageEntry('assistant', [textBlock('A'), { type: 'thinking', thinking: 'x' }, { type: 'tool_use', name: 'Bash', input: {} }, textBlock('B\nline2')], { timestamp: ts(), version: '2.1.325' })]],
      ['string-content', [messageEntry('user', 'prompt', { timestamp: ts(), version: '2.1.325' }), messageEntry('assistant', 'reply', { timestamp: ts(), version: '2.1.325' }), { type: 'user', timestamp: ts(), content: 'fallback' }]],
    ])('%s output is byte-identical to jq', async (_name, entries) => {
      const file = await write(`parity-${_name}`, entries);
      const [info] = (await claudeCode.listSessions(fx.projectDir)).filter((s) => s.file === file);
      const ours = (await collect(claudeCode.readMessages(info, OFF, newReport()))).map(renderMessage).join('');
      const jq = execFileSync('jq', ['-r', JQ, file], { encoding: 'utf8' });
      expect(ours).toBe(jq);
    });
  });
});

/** Stable timestamp for helper-built entries. */
function ts() {
  return '2026-11-12T10:00:00.000Z';
}
