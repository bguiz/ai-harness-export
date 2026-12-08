import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UserError } from './errors.js';

/**
 * @typedef {{ mode: 'interactive'|'all'|'latest', includeTools: boolean, includeThinking: boolean }} ExportArgs
 * @typedef {{ help: true }} HelpArgs
 * @typedef {{ version: true }} VersionArgs
 */

/** One-line usage hint, used on usage errors. */
export const USAGE = [
  'Usage: ai-harness-export [--all | --latest] [--include-tools] [--include-thinking]',
  'Try "ai-harness-export --help" for details.',
].join('\n');

/** Full help text printed by --help (stdout). */
export const HELP = `ai-harness-export: export prior Claude Code chats for this directory as plain text.

Usage:
  ai-harness-export               pick chats interactively (needs a terminal)
  ai-harness-export --latest      export the most recent chat, no picker
  ai-harness-export --all         export every chat, no picker

Options:
  --latest             export only the most recent chat
  --all                export every chat
  --include-tools      also include tool calls and tool results
  --include-thinking   also include assistant thinking blocks
  -h, --help           show this help and exit
  -v, --version        print the version and exit

Output:
  Files are written to <dir>/.ai-chat/<YYYYMMDD-HHMM>.txt, named from the chat's first
  message in local time. The absolute path of every written file is printed on stdout.
  Consider adding .ai-chat/ to your .gitignore (this tool does not edit it).

Output labels (each message is "[label]", a newline, the text, then a blank line):
  [user], [assistant]          text blocks (always)
  [<role>:thinking]            thinking blocks, with --include-thinking
  [<role>:tool]                tool calls and tool results, with --include-tools
                               (<role> is user or assistant, the entry that carries the block)

Exit codes: 0 success or nothing selected, 1 runtime error (for example, no chats found),
2 usage error.
`;

/** Every flag the CLI accepts. Anything else is a usage error. */
const KNOWN_FLAGS = new Set(['--all', '--latest', '--include-tools', '--include-thinking', '--help', '-h', '--version', '-v']);

/**
 * Parses argv (without node and script). Pure except that it reads nothing from the environment.
 * Help and version win over the export flags. Without --all or --latest, a terminal on stdin
 * means the interactive picker and a non-terminal is a usage error.
 * @param {string[]} argv
 * @param {{ isTTY: boolean }} env
 * @returns {ExportArgs | HelpArgs | VersionArgs}
 * @throws {UserError} exit code 2 for unknown flags, conflicting flags, or no mode without a terminal
 */
export function parseArgs(argv, { isTTY }) {
  const unknown = argv.find((arg) => !KNOWN_FLAGS.has(arg));
  if (unknown !== undefined) {
    throw new UserError(`Unknown argument: ${unknown}\n${USAGE}`, 2);
  }

  const has = (...names) => names.some((name) => argv.includes(name));
  if (has('--help', '-h')) return { help: true };
  if (has('--version', '-v')) return { version: true };

  const all = has('--all');
  const latest = has('--latest');
  if (all && latest) {
    throw new UserError(`Use either --all or --latest, not both\n${USAGE}`, 2);
  }

  /** @type {'interactive'|'all'|'latest'} */
  let mode;
  if (all) {
    mode = 'all';
  } else if (latest) {
    mode = 'latest';
  } else if (isTTY) {
    mode = 'interactive';
  } else {
    throw new UserError(`No chats selected: pass --all or --latest when not running in a terminal\n${USAGE}`, 2);
  }

  return {
    mode,
    includeTools: has('--include-tools'),
    includeThinking: has('--include-thinking'),
  };
}

/**
 * Version from the package.json next to src/ (read at runtime, not imported).
 * @returns {string}
 */
export function readVersion() {
  const packagePath = join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
  const pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
  return String(pkg.version);
}
