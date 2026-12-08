import {
  blocksOf,
  classifyNonMessage,
  drop,
  entryNoise,
  makeMessage,
  MESSAGE_TYPES,
  timestampOf,
  toolResultText,
  toolUseText,
  wrapperPrefix,
} from '../noise.js';

/**
 * Shape sniffing for unversioned entries and versions older than the oldest tested one. Text is
 * kept even when blank, matching original_script.sh (jq), so this path stays script-equivalent.
 * @type {import('../registry.js').Parser}
 */
export const legacy = {
  id: 'legacy',
  range: [null, '2.1.289'],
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
        } else {
          out.push(makeMessage(role, 'text', block.text, timestamp));
        }
      } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
        if (opts.includeThinking) out.push(makeMessage(role, 'thinking', block.thinking, timestamp));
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
