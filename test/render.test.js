import { describe, expect, it } from 'vitest';
import { renderMessage } from '../src/render.js';

/** @param {Partial<import('../src/types.js').Message>} fields */
const msg = (fields) => ({ role: 'user', text: '', timestamp: '', kind: 'text', ...fields });

describe('renderMessage: text (script parity, byte-identical)', () => {
  it('renders "[role]\\n" + text + "\\n\\n"', () => {
    expect(renderMessage(msg({ role: 'user', text: 'hello' }))).toBe('[user]\nhello\n\n');
  });

  it('renders assistant text with the assistant header', () => {
    expect(renderMessage(msg({ role: 'assistant', text: 'line one\nline two' }))).toBe('[assistant]\nline one\nline two\n\n');
  });

  it('keeps multi-line text verbatim, including inner blank lines', () => {
    expect(renderMessage(msg({ text: 'a\n\nb' }))).toBe('[user]\na\n\nb\n\n');
  });

  it('renders empty text as jq does: header, empty line, blank line', () => {
    expect(renderMessage(msg({ role: 'user', text: '' }))).toBe('[user]\n\n\n');
  });
});

describe('renderMessage: thinking and tool labels', () => {
  it('thinking uses "[<role>:thinking]"', () => {
    expect(renderMessage(msg({ role: 'assistant', kind: 'thinking', text: 'hmm' }))).toBe('[assistant:thinking]\nhmm\n\n');
  });

  it('a tool call uses "[assistant:tool]"', () => {
    expect(renderMessage(msg({ role: 'assistant', kind: 'tool', text: 'Bash {"command":"ls"}' }))).toBe(
      '[assistant:tool]\nBash {"command":"ls"}\n\n',
    );
  });

  it('a tool result uses "[user:tool]"', () => {
    expect(renderMessage(msg({ role: 'user', kind: 'tool', text: 'file body' }))).toBe('[user:tool]\nfile body\n\n');
  });

  it('every kind uses the same blank-line layout', () => {
    for (const kind of ['text', 'thinking', 'tool']) {
      const out = renderMessage(msg({ role: 'assistant', kind, text: 'x' }));
      expect(out.startsWith('[')).toBe(true);
      expect(out.endsWith('x\n\n')).toBe(true);
      expect(out.split('\n')).toHaveLength(4);
    }
  });
});
