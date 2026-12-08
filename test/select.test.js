import { afterEach, describe, expect, it, vi } from 'vitest';
import { select } from '../src/stages/select.js';

/** @param {string} id */
const session = (id) => ({
  id,
  startedAt: '2026-12-08T07:05:00.000Z',
  firstUserLine: `first ${id}`,
  lastAssistantLine: `last ${id}`,
  file: `/x/${id}.jsonl`,
  versions: [],
});

// Newest first, as listSessions returns them.
const SESSIONS = [session('c'), session('b'), session('a')];

describe('select, all and latest', () => {
  it('all returns every session, in order, as a new array', () => {
    return select(SESSIONS, { mode: 'all' }).then((out) => {
      expect(out.map((s) => s.id)).toEqual(['c', 'b', 'a']);
      expect(out).not.toBe(SESSIONS);
    });
  });

  it('latest returns only the first (newest) session', async () => {
    const out = await select(SESSIONS, { mode: 'latest' });
    expect(out.map((s) => s.id)).toEqual(['c']);
  });

  it('latest on an empty listing returns an empty array', async () => {
    expect(await select([], { mode: 'latest' })).toEqual([]);
  });

  it('throws for an unknown mode', async () => {
    await expect(select(SESSIONS, { mode: /** @type {any} */ ('bogus') })).rejects.toThrow(/bogus/);
  });
});

describe('select, interactive', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns what the picker chose and passes it the full listing', async () => {
    const chosen = [SESSIONS[1]];
    const pick = vi.fn().mockResolvedValue(chosen);
    const out = await select(SESSIONS, { mode: 'interactive' }, { pick });

    expect(pick).toHaveBeenCalledTimes(1);
    expect(pick.mock.calls[0][0]).toEqual(SESSIONS);
    expect(out).toBe(chosen);
  });

  it('returns [] on cancel (null) and stays silent, since the picker already said Cancelled.', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const pick = vi.fn().mockResolvedValue(null);
    const out = await select(SESSIONS, { mode: 'interactive' }, { pick });

    expect(out).toEqual([]);
    expect(stderr).not.toHaveBeenCalled();
  });

  it('returns [] and writes "Nothing selected." to stderr for an empty choice', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const pick = vi.fn().mockResolvedValue([]);
    const out = await select(SESSIONS, { mode: 'interactive' }, { pick });

    expect(out).toEqual([]);
    expect(stderr).toHaveBeenCalledWith('Nothing selected.\n');
  });

  it('does not write to stdout', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const pick = vi.fn().mockResolvedValue([]);
    await select(SESSIONS, { mode: 'interactive' }, { pick });
    expect(stdout).not.toHaveBeenCalled();
    expect(stderr).toHaveBeenCalledTimes(1);
  });
});
