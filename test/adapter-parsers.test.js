import { describe, expect, it } from 'vitest';
import { legacy } from '../src/adapters/claude-code/parsers/legacy.js';
import { v2 } from '../src/adapters/claude-code/parsers/v2.js';
import { drop, UNKNOWN } from '../src/adapters/claude-code/noise.js';
import { messageEntry, textBlock } from './fixtures/make.js';

const OFF = { includeTools: false, includeThinking: false };
const ON = { includeTools: true, includeThinking: true };
const ts = '2026-11-12T10:00:00.000Z';

describe('tools and thinking are opt-in (default output is unchanged)', () => {
  const entry = messageEntry(
    'assistant',
    [
      { type: 'thinking', thinking: 'why' },
      textBlock('answer'),
      { type: 'tool_use', name: 'Bash', input: { command: 'ls' } },
    ],
    { timestamp: ts, version: '2.1.325' },
  );

  it('default options yield only the text block', () => {
    expect(v2.parse(entry, OFF)).toEqual([{ role: 'assistant', text: 'answer', timestamp: ts, kind: 'text' }]);
  });

  it('includeThinking and includeTools yield thinking and tool kinds in block order', () => {
    expect(v2.parse(entry, ON)).toEqual([
      { role: 'assistant', text: 'why', timestamp: ts, kind: 'thinking' },
      { role: 'assistant', text: 'answer', timestamp: ts, kind: 'text' },
      { role: 'assistant', text: 'Bash {"command":"ls"}', timestamp: ts, kind: 'tool' },
    ]);
  });

  it('tool_result text: string content, and text blocks joined by newlines', () => {
    const str = messageEntry('user', [{ type: 'tool_result', content: 'plain output' }], { timestamp: ts });
    const blocks = messageEntry(
      'user',
      [{ type: 'tool_result', content: [{ type: 'text', text: 'a' }, { type: 'image' }, { type: 'text', text: 'b' }] }],
      { timestamp: ts },
    );
    expect(v2.parse(str, ON)).toEqual([{ role: 'user', text: 'plain output', timestamp: ts, kind: 'tool' }]);
    expect(v2.parse(blocks, ON)).toEqual([{ role: 'user', text: 'a\nb', timestamp: ts, kind: 'tool' }]);
  });
});

describe('v2 drops blank text (emptyAfterFilter)', () => {
  it('blank blocks are dropped and a blank-only entry yields no messages', () => {
    const entry = messageEntry('user', [textBlock(''), textBlock('  \n'), textBlock('kept')], { timestamp: ts });
    expect(v2.parse(entry, OFF).map((m) => m.text)).toEqual(['kept']);
    expect(v2.parse(messageEntry('user', '   ', { timestamp: ts }), OFF)).toEqual([]);
  });
});

describe('legacy keeps blank text (script parity for unversioned entries)', () => {
  it('blank blocks and blank string content are kept, like jq', () => {
    const entry = messageEntry('user', [textBlock(''), textBlock('kept')], { timestamp: ts });
    expect(legacy.parse(entry, OFF).map((m) => m.text)).toEqual(['', 'kept']);
    expect(legacy.parse(messageEntry('user', '', { timestamp: ts }), OFF).map((m) => m.text)).toEqual(['']);
  });
});

describe('noise drops are reason-coded in both parsers', () => {
  for (const parser of [legacy, v2]) {
    it(`${parser.id}: sidechain, isMeta, nonHumanOrigin, wrapperPrefix`, () => {
      expect(parser.parse(messageEntry('assistant', 'x', { extra: { isSidechain: true } }), OFF)).toEqual(drop('sidechain'));
      expect(parser.parse(messageEntry('user', 'x', { extra: { isMeta: true } }), OFF)).toEqual(drop('isMeta'));
      expect(parser.parse(messageEntry('user', 'x', { extra: { origin: { kind: 'peer' } } }), OFF)).toEqual(
        drop('nonHumanOrigin'),
      );
      expect(parser.parse(messageEntry('user', '<system-reminder>x'), OFF)).toEqual(drop('wrapperPrefix'));
    });

    it(`${parser.id}: wrapper text is only noise for user messages`, () => {
      const assistant = messageEntry('assistant', '<system-reminder>quoted', { timestamp: ts });
      expect(parser.parse(assistant, OFF).map((m) => m.text)).toEqual(['<system-reminder>quoted']);
    });

    it(`${parser.id}: a human-origin prompt is kept`, () => {
      const entry = messageEntry('user', 'real', { timestamp: ts, extra: { origin: { kind: 'human' } } });
      expect(parser.parse(entry, OFF).map((m) => m.text)).toEqual(['real']);
    });

    it(`${parser.id}: non-message types are known-ignored (drop) or UNKNOWN`, () => {
      expect(parser.parse({ type: 'queue-operation' }, OFF)).toEqual(drop('known-ignored'));
      expect(parser.parse({ type: 'brand-new' }, OFF)).toBe(UNKNOWN);
    });

    it(`${parser.id}: tool-only and image-only entries yield no text messages, not noise`, () => {
      const toolOnly = messageEntry('assistant', [{ type: 'tool_use', name: 'Read', input: {} }], { timestamp: ts });
      const image = messageEntry('user', [{ type: 'image', source: {} }], { timestamp: ts });
      expect(parser.parse(toolOnly, OFF)).toEqual([]);
      expect(parser.parse(image, OFF)).toEqual([]);
    });
  }
});
