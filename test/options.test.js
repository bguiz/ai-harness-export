import { describe, expect, it } from 'vitest';
import { CLACK_GUIDE_PADDING, displayWidth, NO_TEXT, sanitizeLine, toOptions, truncate } from '../src/ui/options.js';

const NOW = new Date('2026-12-08T10:00:00.000Z');
const TZ = 'Asia/Singapore';

/**
 * @param {string} id
 * @param {Partial<import('../src/types.js').SessionInfo>} [over]
 * @returns {import('../src/types.js').SessionInfo}
 */
const session = (id, over = {}) => ({
  id,
  startedAt: '2026-12-08T07:05:00.000Z', // Today 3:05pm GMT+8 in TZ
  firstUserLine: 'hello there',
  lastAssistantLine: 'hi, how can I help',
  file: `/x/${id}.jsonl`,
  versions: [],
  ...over,
});

const CONTROL = new RegExp("[\x00-\x1f\x7f-\x9f\u2028\u2029]");

/** Columns a row occupies in clack's wrap check: the 2-column marker plus the label. */
const wrapWidth = (/** @type {{label: string}} */ opt) => 2 + displayWidth(opt.label);

describe('sanitizeLine', () => {
  it('strips SGR colour codes', () => {
    expect(sanitizeLine('\u001b[31mred\u001b[0m text')).toBe('red text');
  });

  it('strips OSC hyperlinks, keeping the visible text', () => {
    expect(sanitizeLine('\u001b]8;;https://example.com\u0007link\u001b]8;;\u0007')).toBe('link');
  });

  it('turns tabs, newlines and carriage returns into single spaces', () => {
    expect(sanitizeLine('a\tb\r\nc\n\nd')).toBe('a b c d');
  });

  it('removes other control characters and bell', () => {
    expect(sanitizeLine('a\u0007b\u0000c\u007fd')).toBe('a b c d');
  });

  it('collapses runs of whitespace and trims the ends', () => {
    expect(sanitizeLine('   lots   of    space   ')).toBe('lots of space');
  });

  it('handles empty and non-string input without throwing', () => {
    expect(sanitizeLine('')).toBe('');
    expect(sanitizeLine(/** @type {any} */ (undefined))).toBe('');
  });
});

describe('displayWidth', () => {
  it('counts ASCII as one column each', () => {
    expect(displayWidth('abc')).toBe(3);
  });

  it('counts combining marks as zero', () => {
    expect(displayWidth('é')).toBe(1);
  });

  it('counts CJK ideographs as two columns', () => {
    expect(displayWidth('漢字')).toBe(4);
  });
});

describe('truncate', () => {
  it('returns text unchanged when it fits', () => {
    expect(truncate('hello', 5)).toBe('hello');
  });

  it('cuts with an ellipsis and never exceeds the width', () => {
    const out = truncate('hello world', 6);
    expect(out).toBe('hello…');
    expect(displayWidth(out)).toBeLessThanOrEqual(6);
  });

  it('does not split wide characters and stays within the width', () => {
    // Budget for text is width - 1 = 4 columns, so two CJK characters (4 columns) fit.
    const out = truncate('漢字漢字', 5);
    expect(out).toBe('漢字…');
    expect(displayWidth(out)).toBeLessThanOrEqual(5);
  });

  it('returns an empty string for zero or negative width', () => {
    expect(truncate('abc', 0)).toBe('');
    expect(truncate('abc', -3)).toBe('');
  });

  it('returns just the ellipsis for width 1 when cutting', () => {
    expect(truncate('abc', 1)).toBe('…');
  });
});

describe('toOptions', () => {
  it('maps each session to {value: id, label} in the given order, with no hint', () => {
    const options = toOptions([session('b'), session('a')], { now: NOW, tz: TZ, columns: 120 });
    expect(options.map((o) => o.value)).toEqual(['b', 'a']);
    expect(options[0]).toEqual({ value: 'b', label: 'Today 3:05pm GMT+8  hello there' });
    expect(options[0]).not.toHaveProperty('hint');
  });

  it('does not show the last assistant line anywhere in the option', () => {
    const [opt] = toOptions([session('a', { lastAssistantLine: 'SECRET-SUMMARY-TEXT' })], {
      now: NOW,
      tz: TZ,
      columns: 200,
    });
    expect(JSON.stringify(opt)).not.toContain('SECRET-SUMMARY-TEXT');
  });

  it('shows (no text) for an empty first user line', () => {
    const [opt] = toOptions([session('a', { firstUserLine: '  ' })], { now: NOW, tz: TZ, columns: 120 });
    expect(opt.label).toBe(`Today 3:05pm GMT+8  ${NO_TEXT}`);
  });

  it('strips ANSI and control characters from the first user line', () => {
    const [opt] = toOptions([session('a', { firstUserLine: '\u001b[1mbold\u001b[0m\tfirst\nline' })], {
      now: NOW,
      tz: TZ,
      columns: 120,
    });
    expect(opt.label).toBe('Today 3:05pm GMT+8  bold first line');
  });

  it('keeps every label on one line', () => {
    const long = `first line\nsecond line ${'x'.repeat(300)}\r\nthird`;
    const options = toOptions([session('a', { firstUserLine: long })], { now: NOW, tz: TZ, columns: 60 });
    for (const opt of options) expect(opt.label).not.toMatch(CONTROL);
  });

  it('keeps a whole label that fits the row', () => {
    const [opt] = toOptions([session('a', { firstUserLine: 'short' })], { now: NOW, tz: TZ, columns: 80 });
    expect(opt.label).toBe('Today 3:05pm GMT+8  short');
  });

  it.each([20, 30, 40, 60, 80, 100, 120])(
    'keeps the marker and label within clack wrap width (columns - 13) at %i columns',
    (columns) => {
      const options = toOptions(
        [
          session('a', { firstUserLine: 'word '.repeat(200) }),
          session('b', { firstUserLine: 'short' }),
          session('c', { firstUserLine: '漢字'.repeat(60) }),
        ],
        { now: NOW, tz: TZ, columns },
      );
      for (const opt of options) {
        expect(wrapWidth(opt)).toBeLessThanOrEqual(columns - CLACK_GUIDE_PADDING);
      }
    },
  );

  it('the long real-world label is cut with an ellipsis at 100 columns', () => {
    const LONG = [
      session('long', {
        // SG 07:08 on 9 Nov, read against a 'now' a month later, so the date form is used.
        startedAt: '2026-11-08T23:08:00.000Z',
        firstUserLine: 'prev session: /Users/someone/code/my-project/claude_chat_20261109-0706.txt',
      }),
    ];
    const FULL = '9 Nov 7:08am GMT+8  prev session: /Users/someone/code/my-project/claude_chat_20261109-0706.txt';
    expect(displayWidth(FULL)).toBeGreaterThan(100 - CLACK_GUIDE_PADDING - 2);

    const [opt] = toOptions(LONG, { now: NOW, tz: TZ, columns: 100 });

    expect(opt.label.endsWith('…')).toBe(true);
    expect(FULL.startsWith(opt.label.slice(0, -1))).toBe(true);
    // Marker (2) plus label must fit clack's wrap width: 100 - 13 = 87.
    expect(wrapWidth(opt)).toBeLessThanOrEqual(100 - CLACK_GUIDE_PADDING);
  });

  it('the long real-world label is cut with an ellipsis at 80 columns', () => {
    const [opt] = toOptions(
      [session('long', { startedAt: '2026-11-08T23:08:00.000Z', firstUserLine: 'prev session: /Users/someone/code/my-project/claude_chat_20261109-0706.txt' })],
      { now: NOW, tz: TZ, columns: 80 },
    );
    expect(opt.label.endsWith('…')).toBe(true);
    expect(wrapWidth(opt)).toBeLessThanOrEqual(80 - CLACK_GUIDE_PADDING);
  });

  it('truncates a long label with an ellipsis', () => {
    const [opt] = toOptions([session('a', { firstUserLine: 'y'.repeat(200) })], {
      now: NOW,
      tz: TZ,
      columns: 40,
    });
    expect(opt.label.endsWith('…')).toBe(true);
  });

  it('does not throw for tiny or non-finite column counts', () => {
    for (const columns of [1, 2, 5, Number.NaN, 0, -4]) {
      expect(() =>
        toOptions([session('a', { firstUserLine: 'hello' })], { now: NOW, tz: TZ, columns }),
      ).not.toThrow();
    }
  });

  it('treats 0, negative and NaN columns as 80', () => {
    const expected = toOptions([session('a', { firstUserLine: 'w'.repeat(300) })], { now: NOW, tz: TZ, columns: 80 });
    for (const columns of [0, -4, Number.NaN]) {
      expect(toOptions([session('a', { firstUserLine: 'w'.repeat(300) })], { now: NOW, tz: TZ, columns })).toEqual(expected);
    }
  });

  it('defaults to 80 columns when none is given', () => {
    const [opt] = toOptions([session('a', { firstUserLine: 'w'.repeat(300) })], { now: NOW, tz: TZ });
    expect(wrapWidth(opt)).toBeLessThanOrEqual(80 - CLACK_GUIDE_PADDING);
  });

  it('returns an empty array for an empty listing', () => {
    expect(toOptions([], { now: NOW, tz: TZ, columns: 80 })).toEqual([]);
  });

  it('pins the clack padding constant the budget relies on', () => {
    // styleText('cyan', '│') + two spaces, with colour on: 5 + 1 + 5 + 2.
    expect(CLACK_GUIDE_PADDING).toBe(13);
  });
});
