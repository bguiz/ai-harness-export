/**
 * Version-independent noise predicates (PRD 6.2) and shared result sentinels. Parsers may import
 * this file; parsers never import each other.
 */

/** @typedef {{ drop: string }} Drop A recognised entry intentionally not exported; `drop` is the reason code. */

/** Sentinel: an entry type that no parser recognises. Counted in the report, never exported. */
export const UNKNOWN = Symbol('UNKNOWN');

/**
 * @param {string} reason
 * @returns {Drop}
 */
export function drop(reason) {
  return { drop: reason };
}

/**
 * @param {unknown} result
 * @returns {result is Drop}
 */
export function isDrop(result) {
  return typeof result === 'object' && result !== null && typeof (/** @type {any} */ (result)).drop === 'string';
}

/** Routine metadata entry types. They carry no conversation and are dropped silently. */
export const KNOWN_IGNORED = new Set([
  'ai-title',
  'agent-name',
  'artifact-autoreact-ledger',
  'artifact-comment-monitor',
  'atis-latch',
  'attachment',
  'cost-state',
  'custom-title',
  'file-history-delta',
  'file-history-snapshot',
  'frame-link',
  'last-prompt',
  'mode',
  'permission-mode',
  'pr-link',
  'queue-operation',
  'relocated',
  'session-owner',
  'system',
  'tools-used',
]);

/** Prefixes of routine metadata entry types (for example api-request, api-request-blob). */
export const KNOWN_IGNORED_PREFIXES = ['api-request'];

/**
 * @param {string} type
 * @returns {boolean}
 */
export function isKnownIgnoredType(type) {
  return KNOWN_IGNORED.has(type) || KNOWN_IGNORED_PREFIXES.some((prefix) => type.startsWith(prefix));
}

/** Content block types that carry no text and are ignored without being reported. */
export const KNOWN_IGNORED_BLOCKS = new Set(['advisor_tool_result', 'server_tool_use', 'image']);

/** Entry types that carry conversation messages. */
export const MESSAGE_TYPES = new Set(['user', 'assistant']);

/**
 * @param {Record<string, unknown>} entry
 * @returns {boolean} true when the entry is not a user or assistant message
 */
export function nonMessageType(entry) {
  return !MESSAGE_TYPES.has(String(entry.type));
}

/**
 * @param {Record<string, unknown>} entry
 * @returns {boolean} synthetic (system reminders, caveats, peer injections, image placeholders)
 */
export function isMeta(entry) {
  return entry.isMeta === true;
}

/**
 * @param {Record<string, unknown>} entry
 * @returns {boolean} subagent transcript entry
 */
export function sidechain(entry) {
  return entry.isSidechain === true;
}

/**
 * @param {Record<string, unknown>} entry
 * @returns {boolean} origin.kind is present and is not 'human'
 */
export function nonHumanOrigin(entry) {
  const origin = /** @type {any} */ (entry.origin);
  return typeof origin?.kind === 'string' && origin.kind !== 'human';
}

/** Text prefixes of injected wrapper content that is not a real prompt. */
export const WRAPPER_PREFIXES = [
  '<command-name>',
  '<local-command-stdout>',
  '<local-command-caveat>',
  '<system-reminder>',
  '<task-notification',
];

/**
 * @param {string} text
 * @returns {boolean} the trimmed text starts with a wrapper prefix
 */
export function wrapperPrefix(text) {
  const trimmed = text.trimStart();
  return WRAPPER_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
}

/**
 * @param {string} text
 * @returns {boolean} no text once whitespace is removed
 */
export function isBlank(text) {
  return text.trim() === '';
}

/**
 * @param {import('../../types.js').Message[]} messages
 * @returns {boolean} every message is blank, so the entry carries no text after filtering
 */
export function emptyAfterFilter(messages) {
  return messages.every((message) => isBlank(message.text));
}

/**
 * @param {Record<string, unknown>} block
 * @returns {boolean} a tool call, tool result or thinking block
 */
export function toolOrThinking(block) {
  return block.type === 'tool_use' || block.type === 'tool_result' || block.type === 'thinking';
}

/**
 * Entry-level noise (applies before any content is looked at).
 * @param {Record<string, unknown>} entry
 * @returns {string|null} reason code, or null when the entry is not noise
 */
export function entryNoise(entry) {
  if (sidechain(entry)) return 'sidechain';
  if (isMeta(entry)) return 'isMeta';
  if (nonHumanOrigin(entry)) return 'nonHumanOrigin';
  return null;
}

/**
 * Result for a non-message entry: a known metadata type is dropped, anything else is UNKNOWN.
 * @param {Record<string, unknown>} entry
 * @returns {Drop|typeof UNKNOWN}
 */
export function classifyNonMessage(entry) {
  const type = typeof entry.type === 'string' ? entry.type : '(none)';
  return isKnownIgnoredType(type) ? drop('known-ignored') : UNKNOWN;
}

/**
 * The entry's content blocks. A string content is one text block.
 * @param {Record<string, unknown>} entry
 * @returns {Array<Record<string, unknown>|null>}
 */
export function blocksOf(entry) {
  const message = /** @type {any} */ (entry.message);
  const content = message && typeof message === 'object' ? message.content : undefined;
  const value = content ?? entry.content;
  if (typeof value === 'string') return [{ type: 'text', text: value }];
  if (Array.isArray(value)) return value;
  return [];
}

/**
 * @param {Record<string, unknown>} entry
 * @returns {string} ISO timestamp, or '' when absent
 */
export function timestampOf(entry) {
  return typeof entry.timestamp === 'string' ? entry.timestamp : '';
}

/**
 * @param {'user'|'assistant'} role
 * @param {'text'|'thinking'|'tool'} kind
 * @param {string} text
 * @param {string} timestamp
 * @returns {import('../../types.js').Message}
 */
export function makeMessage(role, kind, text, timestamp) {
  return { role, text, timestamp, kind };
}

/**
 * Readable one-line summary of a tool call.
 * @param {Record<string, unknown>} block
 * @returns {string}
 */
export function toolUseText(block) {
  const input = block.input === undefined ? {} : block.input;
  return `${String(block.name ?? 'tool')} ${JSON.stringify(input)}`;
}

/**
 * Text of a tool result: string content as is, text blocks joined by newlines, else JSON.
 * @param {Record<string, unknown>} block
 * @returns {string}
 */
export function toolResultText(block) {
  const content = block.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((item) => item && typeof item === 'object' && item.type === 'text' && typeof item.text === 'string')
      .map((item) => item.text)
      .join('\n');
  }
  return content === undefined ? '' : JSON.stringify(content);
}
