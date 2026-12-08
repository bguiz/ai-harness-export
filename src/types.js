/**
 * Shared JSDoc contracts. Frozen in S0: changing these shapes is a cross-slice change.
 * Module has no runtime exports.
 */

/**
 * One normalised message (one text block). `kind` is 'text' in S0; later slices add 'thinking' and 'tool'.
 * @typedef {{ role: 'user'|'assistant', text: string, timestamp: string, kind: 'text'|'thinking'|'tool' }} Message
 */

/**
 * @typedef {{
 *   id: string,
 *   startedAt: string,
 *   firstUserLine: string,
 *   lastAssistantLine: string,
 *   file: string,
 *   versions: string[]
 * }} SessionInfo
 */

/** @typedef {{ includeTools: boolean, includeThinking: boolean }} ReadOptions */

/**
 * Mutable accumulator filled by adapters and printed once by run.js.
 * @typedef {{ unknownEntries: Record<string, number>, untestedVersions: string[], skippedLines: number }} ParseReport
 */

/**
 * @typedef {ReadOptions & { projectDir: string, report: ParseReport }} WriteOptions
 */

/**
 * @typedef {{ mode: 'all'|'latest'|'interactive' }} SelectOptions
 */

/**
 * @typedef {{
 *   name: string,
 *   detect(projectDir: string): Promise<boolean>,
 *   listSessions(projectDir: string): Promise<SessionInfo[]>,
 *   readMessages(session: SessionInfo, opts: ReadOptions, report: ParseReport): AsyncIterable<Message>
 * }} Adapter
 */

export {};
