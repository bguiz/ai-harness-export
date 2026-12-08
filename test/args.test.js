import { describe, expect, it } from 'vitest';
import { HELP, parseArgs, readVersion, USAGE } from '../src/args.js';
import { UserError } from '../src/errors.js';

/** Expected export result with defaults. */
const exp = (mode, includeTools = false, includeThinking = false) => ({ mode, includeTools, includeThinking });

const TTY = { isTTY: true };
const NO_TTY = { isTTY: false };

describe('parseArgs: modes', () => {
  it.each([
    [['--all'], NO_TTY, exp('all')],
    [['--latest'], NO_TTY, exp('latest')],
    [[], TTY, exp('interactive')],
    [['--all'], TTY, exp('all')],
    [['--latest'], TTY, exp('latest')],
  ])('argv %j (isTTY %j) gives %j', (argv, env, expected) => {
    expect(parseArgs(argv, env)).toEqual(expected);
  });
});

describe('parseArgs: include flags (alone and combined, with each mode)', () => {
  it.each([
    [['--all', '--include-tools'], exp('all', true, false)],
    [['--all', '--include-thinking'], exp('all', false, true)],
    [['--all', '--include-tools', '--include-thinking'], exp('all', true, true)],
    [['--latest', '--include-tools'], exp('latest', true, false)],
    [['--latest', '--include-thinking'], exp('latest', false, true)],
    [['--latest', '--include-tools', '--include-thinking'], exp('latest', true, true)],
    [['--include-tools', '--include-thinking'], exp('interactive', true, true)],
    [['--include-tools'], exp('interactive', true, false)],
  ])('argv %j gives %j (on a terminal)', (argv, expected) => {
    expect(parseArgs(argv, TTY)).toEqual(expected);
  });

  it('include flags are order-independent', () => {
    expect(parseArgs(['--include-thinking', '--all', '--include-tools'], NO_TTY)).toEqual(exp('all', true, true));
  });

  it('a repeated flag is harmless', () => {
    expect(parseArgs(['--all', '--all', '--include-tools', '--include-tools'], NO_TTY)).toEqual(exp('all', true, false));
  });
});

describe('parseArgs: non-terminal stdin without a mode', () => {
  it.each([[[]], [['--include-tools']], [['--include-thinking', '--include-tools']]])(
    'argv %j is a usage error (exit 2) when not a terminal',
    (argv) => {
      expect(() => parseArgs(argv, NO_TTY)).toThrow(UserError);
      try {
        parseArgs(argv, NO_TTY);
      } catch (err) {
        expect(err.exitCode).toBe(2);
        expect(err.message).toContain('--all or --latest');
        expect(err.message).toContain(USAGE);
      }
    },
  );
});

describe('parseArgs: aliases, help and version', () => {
  it('-h and --help both request help', () => {
    expect(parseArgs(['-h'], NO_TTY)).toEqual({ help: true });
    expect(parseArgs(['--help'], NO_TTY)).toEqual({ help: true });
  });

  it('-v and --version both request the version', () => {
    expect(parseArgs(['-v'], NO_TTY)).toEqual({ version: true });
    expect(parseArgs(['--version'], NO_TTY)).toEqual({ version: true });
  });

  it('help wins over export flags, and does not need a mode on a non-terminal', () => {
    expect(parseArgs(['--all', '--latest', '--help'], NO_TTY)).toEqual({ help: true });
    expect(parseArgs(['--help', '--include-tools'], NO_TTY)).toEqual({ help: true });
  });

  it('version wins over export flags', () => {
    expect(parseArgs(['--version', '--all'], NO_TTY)).toEqual({ version: true });
  });

  it('an unknown flag is still an error alongside help', () => {
    expect(() => parseArgs(['--help', '--bogus'], NO_TTY)).toThrow(/Unknown argument: --bogus/);
  });
});

describe('parseArgs: errors (exit 2, with usage)', () => {
  it.each([
    [['--all', '--latest']],
    [['--latest', '--all', '--include-tools']],
  ])('%j is a conflict', (argv) => {
    try {
      parseArgs(argv, TTY);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(UserError);
      expect(err.exitCode).toBe(2);
      expect(err.message).toMatch(/not both/);
      expect(err.message).toContain(USAGE);
    }
  });

  it.each([['--bogus'], ['--all=true'], ['--include'], ['--tools'], ['extra'], ['-x'], ['--include-tools=yes']])(
    'unknown argument %j is a usage error',
    (arg) => {
      try {
        parseArgs([arg], TTY);
        expect.unreachable('should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(UserError);
        expect(err.exitCode).toBe(2);
        expect(err.message).toContain(`Unknown argument: ${arg}`);
        expect(err.message).toContain(USAGE);
      }
    },
  );
});

describe('help text', () => {
  it.each([
    '--all',
    '--latest',
    '--include-tools',
    '--include-thinking',
    '-h, --help',
    '-v, --version',
    '[<role>:thinking]',
    '[<role>:tool]',
    '.ai-chat/',
    '.gitignore',
    'Exit codes',
  ])('documents %j', (needle) => {
    expect(HELP).toContain(needle);
  });

  it('readVersion returns the version in package.json', () => {
    expect(readVersion()).toMatch(/^\d+\.\d+\.\d+/);
  });
});
