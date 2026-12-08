import { afterEach, describe, expect, it, vi } from 'vitest';
import { KNOWN_IGNORED } from '../src/adapters/claude-code/noise.js';
import { NEWEST_TESTED, OLDEST_TESTED, PARSERS, dispatchEntry, resolve } from '../src/adapters/claude-code/registry.js';
import { UNVERSIONED, compare, newFileState } from '../src/adapters/claude-code/version.js';
import { FIXTURE_VERSIONS, PARSER_FIXTURE_VERSION, SCENARIO_NAMES, SCENARIOS } from './fixtures/scenarios.js';
import { messageEntry, textBlock } from './fixtures/make.js';

/** @returns {import('../src/types.js').ParseReport} */
const newReport = () => ({ unknownEntries: {}, untestedVersions: [], skippedLines: 0 });
const OPTS = { includeTools: false, includeThinking: false };

describe('registry invariants', () => {
  it('ranges are contiguous: each max is the next min, no overlaps and no gaps', () => {
    for (let i = 0; i < PARSERS.length - 1; i += 1) {
      const [, max] = PARSERS[i].range;
      const [nextMin] = PARSERS[i + 1].range;
      expect(max).not.toBe(null);
      expect(nextMin).toBe(max);
    }
  });

  it('the first range is open below and the last is bounded above by a version past NEWEST_TESTED', () => {
    expect(PARSERS[0].range[0]).toBe(null);
    const last = PARSERS[PARSERS.length - 1].range[1];
    expect(last).not.toBe(null);
    expect(compare(last, NEWEST_TESTED)).toBeGreaterThan(0);
  });

  it('every ranged min is strictly below its max (no empty ranges)', () => {
    for (const { range: [min, max] } of PARSERS) {
      if (min !== null && max !== null) expect(compare(min, max)).toBeLessThan(0);
    }
  });

  it('the legacy range ends exactly at OLDEST_TESTED', () => {
    expect(PARSERS[0].range[1]).toBe(OLDEST_TESTED);
    expect(PARSERS[1].range[0]).toBe(OLDEST_TESTED);
  });

  it('every parser has a contract fixture version inside its own range', () => {
    for (const parser of PARSERS) {
      const version = PARSER_FIXTURE_VERSION[parser.id];
      expect(version, `missing fixture version for ${parser.id}`).toBeDefined();
      const [min, max] = parser.range;
      expect(min === null || compare(version, min) >= 0).toBe(true);
      expect(max === null || compare(version, max) < 0).toBe(true);
    }
  });

  it('every parser passes every shared scenario (adding a parser needs fixtures)', () => {
    expect(SCENARIO_NAMES.length).toBeGreaterThan(0);
    for (const parser of PARSERS) expect(PARSER_FIXTURE_VERSION[parser.id]).toBeTruthy();
  });
});

describe('NEWEST_TESTED guard', () => {
  it('is >= the max of every fixture version', () => {
    const max = FIXTURE_VERSIONS.reduce((a, b) => (compare(a, b) >= 0 ? a : b));
    expect(compare(NEWEST_TESTED, max)).toBeGreaterThanOrEqual(0);
  });
});

describe('resolve boundaries', () => {
  it('min is inclusive: OLDEST_TESTED goes to v2, tested', () => {
    expect(resolve(OLDEST_TESTED)).toEqual({ parser: PARSERS[1], status: 'tested' });
  });

  it('max is exclusive: the version just below OLDEST_TESTED goes to legacy, untested', () => {
    expect(resolve('2.1.288')).toEqual({ parser: PARSERS[0], status: 'untested' });
  });

  it('the newest tested version resolves to v2, tested', () => {
    expect(resolve(NEWEST_TESTED)).toEqual({ parser: PARSERS[1], status: 'tested' });
  });

  it('one past NEWEST_TESTED is untested and uses the newest parser', () => {
    expect(resolve('2.1.335')).toEqual({ parser: PARSERS[1], status: 'untested' });
  });

  it('versions at or past the v2 max are untested and use the newest parser', () => {
    expect(resolve('2.2.0')).toEqual({ parser: PARSERS[1], status: 'untested' });
    expect(resolve('3.0.0').status).toBe('untested');
  });

  it('unversioned uses legacy and is not reported as untested', () => {
    expect(resolve(UNVERSIONED)).toEqual({ parser: PARSERS[0], status: 'unversioned' });
  });
});

describe('dispatchEntry fallbacks (IMPL 6.3)', () => {
  it('a newer-than-tested version is parsed with the newest parser and recorded', () => {
    const report = newReport();
    const entry = messageEntry('user', [textBlock('from the future')], { version: '2.3.0' });
    const out = dispatchEntry(entry, newFileState(), OPTS, report);
    expect(out.map((m) => m.text)).toEqual(['from the future']);
    expect(report.untestedVersions).toEqual(['2.3.0']);
  });

  it('an older-than-tested version is parsed with legacy and recorded', () => {
    const report = newReport();
    const entry = messageEntry('assistant', [textBlock('old shape')], { version: '2.0.5' });
    const out = dispatchEntry(entry, newFileState(), OPTS, report);
    expect(out.map((m) => m.text)).toEqual(['old shape']);
    expect(report.untestedVersions).toEqual(['2.0.5']);
  });

  it('records each untested version once', () => {
    const report = newReport();
    const state = newFileState();
    dispatchEntry(messageEntry('user', 'a', { version: '2.3.0' }), state, OPTS, report);
    dispatchEntry(messageEntry('user', 'b', { version: '2.3.0' }), state, OPTS, report);
    expect(report.untestedVersions).toEqual(['2.3.0']);
  });

  it('an unversioned entry before any version uses legacy shape sniffing and is not reported', () => {
    const report = newReport();
    const out = dispatchEntry(messageEntry('user', 'no version yet'), newFileState(), OPTS, report);
    expect(out.map((m) => m.text)).toEqual(['no version yet']);
    expect(report.untestedVersions).toEqual([]);
  });

  it('an unknown entry type is dropped from output and counted by type', () => {
    const report = newReport();
    const state = newFileState();
    const out = [
      ...dispatchEntry({ type: 'future-thing', version: '2.1.325' }, state, OPTS, report),
      ...dispatchEntry({ type: 'future-thing' }, state, OPTS, report),
      ...dispatchEntry({ type: 'future-other' }, state, OPTS, report),
    ];
    expect(out).toEqual([]);
    expect(report.unknownEntries).toEqual({ 'future-thing': 2, 'future-other': 1 });
  });

  it('a known metadata type is dropped silently, not counted as unknown', () => {
    const report = newReport();
    for (const type of KNOWN_IGNORED) {
      dispatchEntry({ type, version: '2.1.325' }, newFileState(), OPTS, report);
    }
    expect(report.unknownEntries).toEqual({});
  });
});

describe('dispatchEntry per-entry version dispatch (mixed-version file)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('each entry goes to the parser for its own version, inheriting when it has none', () => {
    const spies = PARSERS.map((parser) => vi.spyOn(parser, 'parse'));
    const state = newFileState();
    const report = newReport();
    const legacyVersionEntry = messageEntry('user', 'old', { version: '2.1.100' });
    const v2Entry = messageEntry('user', 'new', { version: '2.1.325' });
    const inherits = { type: 'user', message: { role: 'user', content: 'inherits' } };

    dispatchEntry(legacyVersionEntry, state, OPTS, report);
    dispatchEntry(v2Entry, state, OPTS, report);
    dispatchEntry(inherits, state, OPTS, report);

    expect(spies[0].mock.calls.length).toBe(1);
    expect(spies[1].mock.calls.length).toBe(2);
    expect(spies[1].mock.calls[1][0]).toBe(inherits);
  });
});

describe('scenario contract (every parser, every shared scenario)', () => {
  for (const parser of PARSERS) {
    for (const name of SCENARIO_NAMES) {
      it(`${parser.id} yields the expected messages for "${name}"`, () => {
        const { entries, expected } = SCENARIOS[name](PARSER_FIXTURE_VERSION[parser.id]);
        const messages = entries.flatMap((entry) => {
          const result = parser.parse(entry, OPTS);
          return Array.isArray(result) ? result : [];
        });
        expect(messages).toEqual(expected);
      });
    }
  }
});
