import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const CANCEL = Symbol('cancel');
  return {
    CANCEL,
    multiselect: vi.fn(),
    cancel: vi.fn(),
    isCancel: vi.fn((/** @type {unknown} */ v) => v === CANCEL),
  };
});

vi.mock('@clack/prompts', () => ({
  multiselect: mocks.multiselect,
  cancel: mocks.cancel,
  isCancel: mocks.isCancel,
}));

import { dimension, pick, PICKER_MESSAGE } from '../src/ui/picker.js';
import { toOptions } from '../src/ui/options.js';

const NOW = new Date('2026-12-08T10:00:00.000Z');
const TZ = 'Asia/Singapore';

/** @param {string} id */
const session = (id) => ({
  id,
  startedAt: '2026-12-08T07:05:00.000Z',
  firstUserLine: `first ${id}`,
  lastAssistantLine: `last ${id}`,
  file: `/x/${id}.jsonl`,
  versions: [],
});

const SESSIONS = [session('a'), session('b'), session('c')];

describe('pick', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isCancel.mockImplementation((v) => v === mocks.CANCEL);
  });

  it('opens the multiselect on stderr, with stdin, not required, and a message about space and enter', async () => {
    mocks.multiselect.mockResolvedValue([]);
    await pick(SESSIONS, { now: NOW, tz: TZ, columns: 80, rows: 30 });

    expect(mocks.multiselect).toHaveBeenCalledTimes(1);
    const args = mocks.multiselect.mock.calls[0][0];
    expect(args.output).toBe(process.stderr);
    expect(args.input).toBe(process.stdin);
    expect(args.required).toBe(false);
    expect(args.message).toBe(PICKER_MESSAGE);
    expect(PICKER_MESSAGE).toMatch(/space/i);
    expect(PICKER_MESSAGE).toMatch(/enter/i);
  });

  it('passes one option per session, keyed by id, with its label', async () => {
    mocks.multiselect.mockResolvedValue([]);
    await pick(SESSIONS, { now: NOW, tz: TZ, columns: 80, rows: 30 });

    const { options } = mocks.multiselect.mock.calls[0][0];
    expect(options.map((/** @type {{value: string}} */ o) => o.value)).toEqual(['a', 'b', 'c']);
    expect(options[0].label).toBe('Today 3:05pm GMT+8  first a');
    expect(options[0]).not.toHaveProperty('hint');
  });

  it('derives maxItems from rows with a floor of 3', async () => {
    mocks.multiselect.mockResolvedValue([]);
    await pick(SESSIONS, { now: NOW, tz: TZ, columns: 80, rows: 30 });
    expect(mocks.multiselect.mock.calls[0][0].maxItems).toBe(22);

    await pick(SESSIONS, { now: NOW, tz: TZ, columns: 80, rows: 5 });
    expect(mocks.multiselect.mock.calls[1][0].maxItems).toBe(3);
  });

  it('returns the chosen sessions in listed order, not in the order clack reports them', async () => {
    mocks.multiselect.mockResolvedValue(['c', 'a']);
    const chosen = await pick(SESSIONS, { now: NOW, tz: TZ, columns: 80, rows: 30 });
    expect(chosen?.map((s) => s.id)).toEqual(['a', 'c']);
    expect(chosen?.[0]).toBe(SESSIONS[0]);
  });

  it('returns an empty array when nothing is selected, without calling cancel', async () => {
    mocks.multiselect.mockResolvedValue([]);
    const chosen = await pick(SESSIONS, { now: NOW, tz: TZ, columns: 80, rows: 30 });
    expect(chosen).toEqual([]);
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it('on cancel, calls clack cancel("Cancelled.") with stderr and returns null', async () => {
    mocks.multiselect.mockResolvedValue(mocks.CANCEL);
    const chosen = await pick(SESSIONS, { now: NOW, tz: TZ, columns: 80, rows: 30 });

    expect(chosen).toBeNull();
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
    expect(mocks.cancel).toHaveBeenCalledWith('Cancelled.', { output: process.stderr });
  });

  it('never writes to stdout', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      mocks.multiselect.mockResolvedValue(['a']);
      await pick(SESSIONS, { now: NOW, tz: TZ, columns: 80, rows: 30 });
      mocks.multiselect.mockResolvedValue(mocks.CANCEL);
      await pick(SESSIONS, { now: NOW, tz: TZ, columns: 80, rows: 30 });
      expect(stdout).not.toHaveBeenCalled();
    } finally {
      stdout.mockRestore();
    }
  });
});

describe('dimension', () => {
  it.each([
    [0, 80],
    [-5, 80],
    [0.5, 80],
    [Number.NaN, 80],
    [Number.POSITIVE_INFINITY, 80],
    [undefined, 80],
    [null, 80],
    ['100', 80],
    [100.9, 100],
    [80, 80],
  ])('dimension(%s, 80) is %i', (value, expected) => {
    expect(dimension(value, 80)).toBe(expected);
  });
});

describe('pick, zero or missing terminal size', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isCancel.mockImplementation((v) => v === mocks.CANCEL);
    mocks.multiselect.mockResolvedValue([]);
  });

  it('falls back to 80 columns and 24 rows when the options are 0 or NaN', async () => {
    await pick(SESSIONS, { now: NOW, tz: TZ, columns: 0, rows: Number.NaN });
    const { options, maxItems } = mocks.multiselect.mock.calls[0][0];
    expect(options).toEqual(toOptions(SESSIONS, { now: NOW, tz: TZ, columns: 80 }));
    expect(maxItems).toBe(24 - 8);
  });

  it('uses stderr size when the option is missing, and falls back when stderr reports 0', async () => {
    const desc = Object.getOwnPropertyDescriptor(process.stderr, 'columns');
    const rowsDesc = Object.getOwnPropertyDescriptor(process.stderr, 'rows');
    Object.defineProperty(process.stderr, 'columns', { value: 0, configurable: true });
    Object.defineProperty(process.stderr, 'rows', { value: 0, configurable: true });
    try {
      await pick(SESSIONS, { now: NOW, tz: TZ });
      const { options, maxItems } = mocks.multiselect.mock.calls[0][0];
      expect(options).toEqual(toOptions(SESSIONS, { now: NOW, tz: TZ, columns: 80 }));
      expect(maxItems).toBe(24 - 8);
    } finally {
      if (desc) Object.defineProperty(process.stderr, 'columns', desc);
      else delete process.stderr.columns;
      if (rowsDesc) Object.defineProperty(process.stderr, 'rows', rowsDesc);
      else delete process.stderr.rows;
    }
  });

  it('keeps a positive explicit size', async () => {
    await pick(SESSIONS, { now: NOW, tz: TZ, columns: 100, rows: 40 });
    const { options, maxItems } = mocks.multiselect.mock.calls[0][0];
    expect(options).toEqual(toOptions(SESSIONS, { now: NOW, tz: TZ, columns: 100 }));
    expect(maxItems).toBe(40 - 8);
  });
});
