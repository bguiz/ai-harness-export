import { describe, expect, it } from 'vitest';
import { compare, entryVersion, newFileState, parseVersion, UNVERSIONED } from '../src/adapters/claude-code/version.js';

describe('parseVersion (strict x.y.z)', () => {
  it.each([
    ['2.1.325', '2.1.325'],
    [' 2.1.325 ', '2.1.325'],
    ['2.1.325-beta.1', '2.1.325'],
    ['2.1.325+build.7', null],
  ])('parses %j to %j', (input, expected) => {
    expect(parseVersion(input)).toBe(expected);
  });

  it.each(['2.1', 'v2.1.3', '2.1.x', '', 'garbage', 42, null, undefined, {}])('rejects %j', (input) => {
    expect(parseVersion(input)).toBe(null);
  });
});

describe('compare (numeric, not lexical)', () => {
  it('orders numerically per component', () => {
    expect(compare('2.1.9', '2.1.10')).toBe(-1);
    expect(compare('2.1.334', '2.1.325')).toBe(1);
    expect(compare('2.1.289', '2.1.289')).toBe(0);
    expect(compare('2.0.99', '2.1.0')).toBe(-1);
    expect(compare('3.0.0', '2.99.99')).toBe(1);
  });
});

describe('entryVersion', () => {
  it('uses the entry version and remembers it', () => {
    const state = newFileState();
    expect(entryVersion({ version: '2.1.325' }, state)).toBe('2.1.325');
    expect(state.lastSeen).toBe('2.1.325');
  });

  it('inherits the last version seen in the same file for entries without one', () => {
    const state = newFileState();
    entryVersion({ version: '2.1.319' }, state);
    expect(entryVersion({ type: 'queue-operation' }, state)).toBe('2.1.319');
  });

  it('is unversioned before any version has been seen', () => {
    expect(entryVersion({ type: 'user' }, newFileState())).toBe(UNVERSIONED);
  });

  it('treats an unparseable version as missing (inherits, else unversioned)', () => {
    const state = newFileState();
    expect(entryVersion({ version: 'nope' }, state)).toBe(UNVERSIONED);
    entryVersion({ version: '2.1.311' }, state);
    expect(entryVersion({ version: 'nope' }, state)).toBe('2.1.311');
  });

  it('keeps per-file state separate (a new file starts unversioned)', () => {
    const a = newFileState();
    entryVersion({ version: '2.1.334' }, a);
    expect(entryVersion({}, newFileState())).toBe(UNVERSIONED);
  });
});
