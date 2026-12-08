import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encodeProjectDir, resolveHome, sessionDirFor } from '../src/adapters/claude-code/paths.js';

describe('encodeProjectDir', () => {
  it('replaces every slash with a dash, like ${PWD//\\//-}', () => {
    expect(encodeProjectDir('/Users/someone/code/my-project')).toBe('-Users-someone-code-my-project');
  });

  it('leaves dots and underscores untouched (dotted-path encoding is unverified)', () => {
    expect(encodeProjectDir('/a/b.c/d_e')).toBe('-a-b.c-d_e');
  });
});

describe('resolveHome / sessionDirFor', () => {
  const saved = process.env.AI_CHAT_EXPORT_HOME;

  beforeEach(() => {
    process.env.AI_CHAT_EXPORT_HOME = '/tmp/fake-home';
  });

  afterEach(() => {
    if (saved === undefined) delete process.env.AI_CHAT_EXPORT_HOME;
    else process.env.AI_CHAT_EXPORT_HOME = saved;
  });

  it('honours AI_CHAT_EXPORT_HOME', () => {
    expect(resolveHome()).toBe('/tmp/fake-home');
  });

  it('falls back to the OS home when the override is empty', () => {
    expect(resolveHome({ AI_CHAT_EXPORT_HOME: '' })).not.toBe('');
  });

  it('builds ~/.claude/projects/<encoded PWD> under the overridden home', () => {
    expect(sessionDirFor('/work/my-app')).toBe('/tmp/fake-home/.claude/projects/-work-my-app');
  });
});
