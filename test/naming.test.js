import { describe, expect, it } from 'vitest';
import { assignNames, formatFilenameStamp } from '../src/stages/name.js';

/** @param {string} id @param {string} startedAt */
const session = (id, startedAt) => ({
  id,
  startedAt,
  firstUserLine: '',
  lastAssistantLine: '',
  file: `/x/${id}.jsonl`,
  versions: [],
});

/** All non-empty subsets of an array, preserving order. @template T @param {T[]} items @returns {T[][]} */
const subsets = (items) => {
  const out = [];
  for (let mask = 1; mask < 1 << items.length; mask++) {
    out.push(items.filter((_, i) => mask & (1 << i)));
  }
  return out;
};

describe('formatFilenameStamp', () => {
  it('formats a UTC instant in an explicit zone', () => {
    expect(formatFilenameStamp('2026-11-12T14:21:00.000Z', 'UTC')).toBe('20261112-1421');
  });

  it('uses the zone offset (Singapore is UTC+8)', () => {
    expect(formatFilenameStamp('2026-11-12T14:21:00.000Z', 'Asia/Singapore')).toBe('20261112-2221');
  });

  it('rolls the date over across a year boundary in that zone', () => {
    expect(formatFilenameStamp('2026-12-31T23:59:59.000Z', 'Asia/Singapore')).toBe('20270101-0759');
  });

  it('defaults to the process local zone', () => {
    const iso = '2026-06-15T09:05:30.000Z';
    const d = new Date(iso);
    const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
    const expected = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
    expect(formatFilenameStamp(iso)).toBe(expected);
  });

  it('puts local midnight on the new day in Singapore while UTC is still the previous day', () => {
    const iso = '2026-12-08T16:00:00.000Z';
    expect(formatFilenameStamp(iso, 'UTC')).toBe('20261208-1600');
    expect(formatFilenameStamp(iso, 'Asia/Singapore')).toBe('20261209-0000');
  });

  it('keeps 23:59 on the old day just before local midnight', () => {
    expect(formatFilenameStamp('2026-12-08T15:59:59.999Z', 'Asia/Singapore')).toBe('20261208-2359');
  });

  it.each([
    ['an unparseable string', 'not a date'],
    ['an empty string', ''],
    ['undefined', undefined],
    ['null', null],
    ['a number', 1_700_000_000_000],
  ])('returns the undated stem for %s without throwing', (_label, value) => {
    expect(() => formatFilenameStamp(/** @type {any} */ (value), 'UTC')).not.toThrow();
    expect(formatFilenameStamp(/** @type {any} */ (value), 'UTC')).toBe('undated');
  });
});

describe('assignNames', () => {
  it('names each session in a different minute <YYYYMMDD-HHMM>.txt in the given zone', () => {
    const names = assignNames(
      [session('a', '2026-11-12T14:21:00.000Z'), session('b', '2026-11-01T00:00:00.000Z')],
      'UTC',
    );
    expect(names.get('a')).toBe('20261112-1421.txt');
    expect(names.get('b')).toBe('20261101-0000.txt');
  });

  it('gives different minutes bare names regardless of how close they are', () => {
    const names = assignNames(
      [session('a', '2026-11-12T14:21:59.000Z'), session('b', '2026-11-12T14:22:00.000Z')],
      'UTC',
    );
    expect(names.get('a')).toBe('20261112-1421.txt');
    expect(names.get('b')).toBe('20261112-1422.txt');
  });

  it('same-minute collision: earliest gets the bare name, the other gets an id8 suffix', () => {
    const names = assignNames(
      [
        session('bbbbbbbb-2222-2222-2222-222222222222', '2026-11-12T14:21:45.000Z'),
        session('aaaaaaaa-1111-1111-1111-111111111111', '2026-11-12T14:21:10.000Z'),
      ],
      'UTC',
    );
    expect(names.get('aaaaaaaa-1111-1111-1111-111111111111')).toBe('20261112-1421.txt');
    expect(names.get('bbbbbbbb-2222-2222-2222-222222222222')).toBe('20261112-1421-bbbbbbbb.txt');
  });

  it('three in a minute: one bare name and two suffixed, ordered by startedAt then id', () => {
    const names = assignNames(
      [
        session('cccccccc-3', '2026-11-12T14:21:30.000Z'),
        session('aaaaaaaa-1', '2026-11-12T14:21:50.000Z'),
        session('bbbbbbbb-2', '2026-11-12T14:21:40.000Z'),
      ],
      'UTC',
    );
    expect(names.get('cccccccc-3')).toBe('20261112-1421.txt');
    expect(names.get('bbbbbbbb-2')).toBe('20261112-1421-bbbbbbbb.txt');
    expect(names.get('aaaaaaaa-1')).toBe('20261112-1421-aaaaaaaa.txt');
  });

  it('breaks identical startedAt ties by id', () => {
    const at = '2026-11-12T14:21:00.000Z';
    const names = assignNames([session('zzzzzzzz-z', at), session('aaaaaaaa-a', at)], 'UTC');
    expect(names.get('aaaaaaaa-a')).toBe('20261112-1421.txt');
    expect(names.get('zzzzzzzz-z')).toBe('20261112-1421-zzzzzzzz.txt');
  });

  it('is stable across subsets: names come from the full list, whichever subset is picked', () => {
    const all = [
      session('aaaaaaaa-1111', '2026-11-12T14:21:10.000Z'),
      session('bbbbbbbb-2222', '2026-11-12T14:21:20.000Z'),
      session('cccccccc-3333', '2026-11-12T14:21:30.000Z'),
      session('dddddddd-4444', '2026-11-12T16:00:00.000Z'),
    ];
    const full = assignNames(all, 'UTC');
    const expected = new Map([
      ['aaaaaaaa-1111', '20261112-1421.txt'],
      ['bbbbbbbb-2222', '20261112-1421-bbbbbbbb.txt'],
      ['cccccccc-3333', '20261112-1421-cccccccc.txt'],
      ['dddddddd-4444', '20261112-1600.txt'],
    ]);
    expect(full).toEqual(expected);

    // Every subset, as a selection, picks up the same names as the full assignment.
    for (const picked of subsets(all)) {
      for (const s of picked) {
        expect(full.get(s.id)).toBe(expected.get(s.id));
      }
    }
  });

  it('re-exporting only the second chat, then both, then only the second again yields the same name', () => {
    const first = session('aaaaaaaa-1111', '2026-11-12T14:21:10.000Z');
    const second = session('bbbbbbbb-2222', '2026-11-12T14:21:20.000Z');
    const listed = [first, second];

    const onlySecond = assignNames(listed, 'UTC').get(second.id);
    const both = assignNames(listed, 'UTC');
    const onlySecondAgain = assignNames(listed, 'UTC').get(second.id);

    expect(onlySecond).toBe('20261112-1421-bbbbbbbb.txt');
    expect(both.get(second.id)).toBe(onlySecond);
    expect(onlySecondAgain).toBe(onlySecond);
  });

  it('gives the same names whatever order the listing arrives in', () => {
    const list = [
      session('cccccccc-3', '2026-11-12T14:21:30.000Z'),
      session('aaaaaaaa-1', '2026-11-12T14:21:10.000Z'),
      session('bbbbbbbb-2', '2026-11-12T14:21:20.000Z'),
    ];
    const forward = assignNames(list, 'UTC');
    const reversed = assignNames([...list].reverse(), 'UTC');
    expect(reversed).toEqual(forward);
  });

  it('keeps the same-minute grouping in the given zone: two zones, two bases', () => {
    // 15:59:30Z and 16:00:10Z are different UTC minutes, so they never share a group in UTC.
    // In Singapore (UTC+8) they are 23:59 and 00:00 on different days, so they do not share a group either.
    const list = [
      session('aaaaaaaa-1', '2026-12-08T15:59:30.000Z'),
      session('bbbbbbbb-2', '2026-12-08T16:00:10.000Z'),
    ];
    const utc = assignNames(list, 'UTC');
    expect(utc.get('aaaaaaaa-1')).toBe('20261208-1559.txt');
    expect(utc.get('bbbbbbbb-2')).toBe('20261208-1600.txt');

    const sg = assignNames(list, 'Asia/Singapore');
    expect(sg.get('aaaaaaaa-1')).toBe('20261208-2359.txt');
    expect(sg.get('bbbbbbbb-2')).toBe('20261209-0000.txt');
  });

  it('groups by the local minute of the zone, so two chats in one SG minute collide there', () => {
    // 2026-12-08T16:00:10Z and 2026-12-08T16:00:50Z are the same UTC minute; both zones agree on that.
    // The same instants shifted by 8h collide in Singapore (00:00) but the bases differ from UTC.
    const list = [
      session('aaaaaaaa-1', '2026-12-08T16:00:10.000Z'),
      session('bbbbbbbb-2', '2026-12-08T16:00:50.000Z'),
    ];
    const sg = assignNames(list, 'Asia/Singapore');
    expect(sg.get('aaaaaaaa-1')).toBe('20261209-0000.txt');
    expect(sg.get('bbbbbbbb-2')).toBe('20261209-0000-bbbbbbbb.txt');

    const utc = assignNames(list, 'UTC');
    expect(utc.get('aaaaaaaa-1')).toBe('20261208-1600.txt');
    expect(utc.get('bbbbbbbb-2')).toBe('20261208-1600-bbbbbbbb.txt');
  });

  it('midnight boundary: chats either side of local midnight never share a group', () => {
    const list = [
      session('aaaaaaaa-1', '2026-12-08T15:59:50.000Z'), // SG 23:59:50 on Dec 8
      session('bbbbbbbb-2', '2026-12-08T16:00:10.000Z'), // SG 00:00:10 on Dec 9
    ];
    const names = assignNames(list, 'Asia/Singapore');
    expect(names.get('aaaaaaaa-1')).toBe('20261208-2359.txt');
    expect(names.get('bbbbbbbb-2')).toBe('20261209-0000.txt');
  });

  it('does not throw on bad timestamps; they group under undated, after valid ones, deterministically', () => {
    const list = [
      session('zzzzzzzz-9', 'not a date'),
      session('aaaaaaaa-1', '2026-11-12T14:21:00.000Z'),
      session('bbbbbbbb-2', ''),
    ];
    const names = assignNames(list, 'UTC');
    expect(names.get('aaaaaaaa-1')).toBe('20261112-1421.txt');
    // Both undated: ordered by raw string ('' < 'not a date'), so the empty one is first.
    expect(names.get('bbbbbbbb-2')).toBe('undated.txt');
    expect(names.get('zzzzzzzz-9')).toBe('undated-zzzzzzzz.txt');

    const reversed = assignNames([...list].reverse(), 'UTC');
    expect(reversed).toEqual(names);
  });

  it('treats a missing (undefined) startedAt as undated without throwing', () => {
    const list = [session('aaaaaaaa-1', /** @type {any} */ (undefined))];
    expect(() => assignNames(list, 'UTC')).not.toThrow();
    expect(assignNames(list, 'UTC').get('aaaaaaaa-1')).toBe('undated.txt');
  });

  it('uses the whole id as the suffix when the id is shorter than 8 characters', () => {
    const names = assignNames(
      [session('x2', '2026-11-12T14:21:20.000Z'), session('x1', '2026-11-12T14:21:10.000Z')],
      'UTC',
    );
    expect(names.get('x1')).toBe('20261112-1421.txt');
    expect(names.get('x2')).toBe('20261112-1421-x2.txt');
  });

  it('falls back to the full id when two non-first members share the same 8-char prefix', () => {
    const names = assignNames(
      [
        session('ffffffff-first', '2026-11-12T14:21:00.000Z'),
        session('abcdefgh-1', '2026-11-12T14:21:10.000Z'),
        session('abcdefgh-2', '2026-11-12T14:21:20.000Z'),
        session('zzzzzzzz-9', '2026-11-12T14:21:30.000Z'),
      ],
      'UTC',
    );
    expect(names.get('ffffffff-first')).toBe('20261112-1421.txt');
    expect(names.get('abcdefgh-1')).toBe('20261112-1421-abcdefgh-1.txt');
    expect(names.get('abcdefgh-2')).toBe('20261112-1421-abcdefgh-2.txt');
    expect(names.get('zzzzzzzz-9')).toBe('20261112-1421-zzzzzzzz.txt');
  });

  it('an 8-char id equal to another id prefix still stays unique', () => {
    const names = assignNames(
      [
        session('first000', '2026-11-12T14:21:00.000Z'),
        session('abcdefgh', '2026-11-12T14:21:10.000Z'),
        session('abcdefghXYZ', '2026-11-12T14:21:20.000Z'),
      ],
      'UTC',
    );
    const values = [...names.values()];
    expect(new Set(values).size).toBe(values.length);
    expect(names.get('abcdefgh')).toBe('20261112-1421-abcdefgh.txt');
    expect(names.get('abcdefghXYZ')).toBe('20261112-1421-abcdefghXYZ.txt');
  });

  it('returns unique filenames with one entry per session', () => {
    const list = [
      session('aaaaaaaa-1', '2026-11-12T14:21:00.000Z'),
      session('aaaaaaaa-2', '2026-11-12T14:21:00.000Z'),
      session('aaaaaaaa-3', '2026-11-12T14:21:00.000Z'),
      session('bbbbbbbb-1', '2026-11-12T14:22:00.000Z'),
    ];
    const names = assignNames(list, 'UTC');
    expect(names.size).toBe(list.length);
    expect(new Set(names.values()).size).toBe(list.length);
  });

  it('throws on duplicate session ids rather than silently overwriting a name', () => {
    expect(() =>
      assignNames(
        [session('dup', '2026-11-12T14:21:00.000Z'), session('dup', '2026-11-12T14:22:00.000Z')],
        'UTC',
      ),
    ).toThrow(TypeError);
  });

  it('returns an empty map for an empty listing', () => {
    expect(assignNames([], 'UTC').size).toBe(0);
  });
});
