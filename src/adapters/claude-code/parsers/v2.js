import {
  blocksOf,
  classifyNonMessage,
  drop,
  entryNoise,
  isBlank,
  makeMessage,
  MESSAGE_TYPES,
  timestampOf,
  toolResultText,
  toolUseText,
  wrapperPrefix,
} from '../noise.js';

/**
 * Modern shape, observed in every Claude Code version from 2.1.289 to 2.1.334 (census). Blank text
 * is dropped (emptyAfterFilter).
 * @type {import('../registry.js').Parser}
 */
export const v2 = {
  id: 'v2',
  range: ['2.1.289', '2.2.0'],
  parse(entry, opts) {
    if (!MESSAGE_TYPES.has(String(entry.type))) return classifyNonMessage(entry);
    const reason = entryNoise(entry);
    if (reason) return drop(reason);

    const role = /** @type {'user'|'assistant'} */ (entry.type);
    const timestamp = timestampOf(entry);
    /** @type {import('../../../types.js').Message[]} */
    const out = [];
    let wrapped = false;

    for (const block of blocksOf(entry)) {
      if (!block || typeof block !== 'object') continue;
      if (block.type === 'text' && typeof block.text === 'string') {
        if (role === 'user' && wrapperPrefix(block.text)) {
          wrapped = true;
        } else if (!isBlank(block.text)) {
          out.push(makeMessage(role, 'text', block.text, timestamp));
        }
      } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
        if (opts.includeThinking && !isBlank(block.thinking)) {
          out.push(makeMessage(role, 'thinking', block.thinking, timestamp));
        }
      } else if (block.type === 'tool_use' && opts.includeTools) {
        out.push(makeMessage(role, 'tool', toolUseText(block), timestamp));
      } else if (block.type === 'tool_result' && opts.includeTools) {
        out.push(makeMessage(role, 'tool', toolResultText(block), timestamp));
      }
    }

    if (out.length === 0 && wrapped) return drop('wrapperPrefix');
    return out;
  },
};
