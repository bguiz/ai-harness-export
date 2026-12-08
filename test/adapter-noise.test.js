import { describe, expect, it } from 'vitest';
import {
  classifyNonMessage,
  drop,
  emptyAfterFilter,
  entryNoise,
  isBlank,
  isDrop,
  isKnownIgnoredType,
  isMeta,
  nonHumanOrigin,
  nonMessageType,
  sidechain,
  toolOrThinking,
  UNKNOWN,
  wrapperPrefix,
} from '../src/adapters/claude-code/noise.js';

describe('noise predicates', () => {
  it('isMeta is true only for isMeta === true', () => {
    expect(isMeta({ isMeta: true })).toBe(true);
    expect(isMeta({ isMeta: false })).toBe(false);
    expect(isMeta({})).toBe(false);
  });

  it('sidechain is true only for isSidechain === true', () => {
    expect(sidechain({ isSidechain: true })).toBe(true);
    expect(sidechain({ isSidechain: false })).toBe(false);
    expect(sidechain({})).toBe(false);
  });

  it('nonHumanOrigin: origin.kind present and not human', () => {
    expect(nonHumanOrigin({ origin: { kind: 'peer' } })).toBe(true);
    expect(nonHumanOrigin({ origin: { kind: 'task-notification' } })).toBe(true);
    expect(nonHumanOrigin({ origin: { kind: 'human' } })).toBe(false);
    expect(nonHumanOrigin({ origin: {} })).toBe(false);
    expect(nonHumanOrigin({})).toBe(false);
  });

  it.each([
    '<command-name>/clear</command-name>',
    '<local-command-stdout>ok</local-command-stdout>',
    '<local-command-caveat>Caveat</local-command-caveat>',
    '<system-reminder>x</system-reminder>',
    '<task-notification>x</task-notification>',
    '   \n  <system-reminder>leading whitespace</system-reminder>',
  ])('wrapperPrefix matches %j', (text) => {
    expect(wrapperPrefix(text)).toBe(true);
  });

  it.each(['a real prompt', 'mentions <system-reminder> mid-sentence', ''])('wrapperPrefix ignores %j', (text) => {
    expect(wrapperPrefix(text)).toBe(false);
  });

  it('isBlank treats whitespace-only text as blank', () => {
    expect(isBlank('')).toBe(true);
    expect(isBlank(' \n\t')).toBe(true);
    expect(isBlank(' x ')).toBe(false);
  });

  it('emptyAfterFilter is true only when every message is blank (and true for no messages)', () => {
    const m = (text) => ({ role: 'user', text, timestamp: '', kind: 'text' });
    expect(emptyAfterFilter([])).toBe(true);
    expect(emptyAfterFilter([m(' '), m('')])).toBe(true);
    expect(emptyAfterFilter([m(' '), m('x')])).toBe(false);
  });

  it('nonMessageType is true for anything other than user and assistant', () => {
    expect(nonMessageType({ type: 'user' })).toBe(false);
    expect(nonMessageType({ type: 'assistant' })).toBe(false);
    expect(nonMessageType({ type: 'system' })).toBe(true);
    expect(nonMessageType({})).toBe(true);
  });

  it('toolOrThinking covers tool_use, tool_result and thinking only', () => {
    expect(toolOrThinking({ type: 'tool_use' })).toBe(true);
    expect(toolOrThinking({ type: 'tool_result' })).toBe(true);
    expect(toolOrThinking({ type: 'thinking' })).toBe(true);
    expect(toolOrThinking({ type: 'text' })).toBe(false);
    expect(toolOrThinking({ type: 'image' })).toBe(false);
  });

  it('entryNoise reports the first matching entry-level rule, else null', () => {
    expect(entryNoise({ isSidechain: true, isMeta: true })).toBe('sidechain');
    expect(entryNoise({ isMeta: true })).toBe('isMeta');
    expect(entryNoise({ origin: { kind: 'peer' } })).toBe('nonHumanOrigin');
    expect(entryNoise({ origin: { kind: 'human' } })).toBe(null);
    expect(entryNoise({})).toBe(null);
  });

  it('isKnownIgnoredType covers the allowlist and the api-request prefix', () => {
    expect(isKnownIgnoredType('queue-operation')).toBe(true);
    expect(isKnownIgnoredType('api-request-blob')).toBe(true);
    expect(isKnownIgnoredType('api-request-shape')).toBe(true);
    expect(isKnownIgnoredType('brand-new-type')).toBe(false);
  });

  it('classifyNonMessage: known metadata is a drop, unknown types are UNKNOWN', () => {
    expect(classifyNonMessage({ type: 'attachment' })).toEqual(drop('known-ignored'));
    expect(classifyNonMessage({ type: 'brand-new-type' })).toBe(UNKNOWN);
    expect(classifyNonMessage({})).toBe(UNKNOWN);
  });

  it('isDrop recognises only drop results', () => {
    expect(isDrop(drop('x'))).toBe(true);
    expect(isDrop([])).toBe(false);
    expect(isDrop(UNKNOWN)).toBe(false);
    expect(isDrop(null)).toBe(false);
  });
});
