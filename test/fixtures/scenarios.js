import { messageEntry, textBlock } from './make.js';

/**
 * Shared scenarios for the parser contract. Each scenario yields raw entries stamped with a version,
 * plus the expected normalised messages under default read options. The shape is the same for
 * every observed Claude Code version (census), so one generator covers them all.
 */

/** Versions used for generated fixtures. The guard test requires NEWEST_TESTED >= the max of these. */
export const FIXTURE_VERSIONS = ['2.1.100', '2.1.289', '2.1.311', '2.1.319', '2.1.325', '2.1.334'];

/** In-range version to stamp each parser's contract fixtures with. */
export const PARSER_FIXTURE_VERSION = { legacy: '2.1.100', v2: '2.1.325' };

/** @param {number} n minute offset, for stable timestamps */
const at = (n) => `2026-11-12T10:${String(n).padStart(2, '0')}:00.000Z`;

/** @param {'user'|'assistant'} role @param {string} text @param {string} timestamp */
const msg = (role, text, timestamp) => ({ role, text, timestamp, kind: 'text' });

/** Scenario name -> generator of { entries, expected } for a given version. */
export const SCENARIOS = {
  /** Plain user/assistant text, the parity baseline. */
  plain(version) {
    return {
      entries: [
        messageEntry('user', [textBlock('hello')], { timestamp: at(1), version }),
        messageEntry('assistant', [textBlock('hi there')], { timestamp: at(2), version }),
      ],
      expected: [msg('user', 'hello', at(1)), msg('assistant', 'hi there', at(2))],
    };
  },

  /** One example of every noise rule and every non-text block type. */
  noisy(version) {
    return {
      entries: [
        messageEntry('user', 'system reminder body', { timestamp: at(1), version, extra: { isMeta: true } }),
        messageEntry('user', [textBlock('peer injection')], { timestamp: at(2), version, extra: { origin: { kind: 'peer' } } }),
        messageEntry('user', 'task finished', { timestamp: at(3), version, extra: { origin: { kind: 'task-notification' } } }),
        messageEntry('user', '<command-name>/clear</command-name>', { timestamp: at(4), version }),
        messageEntry('user', '<local-command-stdout>done</local-command-stdout>', { timestamp: at(5), version }),
        messageEntry('user', '<local-command-caveat>Caveat: generated</local-command-caveat>', { timestamp: at(6), version }),
        messageEntry('user', [textBlock('<system-reminder>context</system-reminder>')], { timestamp: at(7), version }),
        messageEntry('assistant', [textBlock('subagent text')], { timestamp: at(8), version, extra: { isSidechain: true } }),
        { type: 'system', timestamp: at(9), version, content: 'system note' },
        { type: 'attachment', timestamp: at(9), version, attachment: {} },
        { type: 'queue-operation', timestamp: at(9), version, operation: 'enqueue' },
        { type: 'future-thing', timestamp: at(9), version, payload: {} },
        messageEntry('assistant', [{ type: 'tool_use', id: 't1', name: 'Read', input: { path: 'a' } }], { timestamp: at(10), version }),
        messageEntry('user', [{ type: 'tool_result', tool_use_id: 't1', content: 'file body' }], { timestamp: at(11), version }),
        messageEntry('user', 'real prompt', { timestamp: at(12), version, extra: { origin: { kind: 'human' } } }),
        messageEntry('assistant', [{ type: 'thinking', thinking: 'secret reasoning' }, textBlock('visible reply')], {
          timestamp: at(13),
          version,
        }),
      ],
      expected: [msg('user', 'real prompt', at(12)), msg('assistant', 'visible reply', at(13))],
    };
  },

  /** Thinking and tool blocks interleaved with text: only the text blocks are exported. */
  multiblock(version) {
    return {
      entries: [
        messageEntry(
          'assistant',
          [
            textBlock('A'),
            { type: 'thinking', thinking: 'hidden' },
            { type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'ls' } },
            textBlock('B'),
          ],
          { timestamp: at(3), version },
        ),
        messageEntry('user', [{ type: 'tool_result', tool_use_id: 't2', content: 'out' }], { timestamp: at(4), version }),
      ],
      expected: [msg('assistant', 'A', at(3)), msg('assistant', 'B', at(3))],
    };
  },

  /** String content, and the script's top-level `.content` fallback (no `.message`). */
  'string-content'(version) {
    return {
      entries: [
        messageEntry('user', 'string prompt', { timestamp: at(5), version }),
        messageEntry('assistant', 'string reply', { timestamp: at(6), version }),
        { type: 'user', timestamp: at(7), version, content: 'top-level fallback' },
      ],
      expected: [
        msg('user', 'string prompt', at(5)),
        msg('assistant', 'string reply', at(6)),
        msg('user', 'top-level fallback', at(7)),
      ],
    };
  },
};

/** Names of the scenarios every parser must pass. */
export const SCENARIO_NAMES = Object.keys(SCENARIOS);
