import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Root under which `.claude/` lives. Overridable with AI_CHAT_EXPORT_HOME (used by tests).
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {string}
 */
export function resolveHome(env = process.env) {
  return env.AI_CHAT_EXPORT_HOME || homedir();
}

/**
 * Claude Code's directory encoding: every "/" becomes "-" (same as bash `${PWD//\//-}`).
 * @param {string} projectDir
 * @returns {string}
 */
export function encodeProjectDir(projectDir) {
  return projectDir.replaceAll('/', '-');
}

/**
 * Directory holding the top-level session jsonl files for a project.
 * @param {string} projectDir absolute project path
 * @param {string} [home=resolveHome()]
 * @returns {string}
 */
export function sessionDirFor(projectDir, home = resolveHome()) {
  return join(home, '.claude', 'projects', encodeProjectDir(projectDir));
}
