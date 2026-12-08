import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const CANCEL = Symbol('cancel');
  return {
    CANCEL,
    confirm: vi.fn(),
    isCancel: vi.fn((/** @type {unknown} */ v) => v === CANCEL),
  };
});

vi.mock('@clack/prompts', () => ({
  confirm: mocks.confirm,
  isCancel: mocks.isCancel,
}));

import { confirmYes } from '../src/ui/confirm.js';

describe('confirmYes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isCancel.mockImplementation((v) => v === mocks.CANCEL);
  });

  it('asks on stderr with stdin, defaulting to Yes', async () => {
    mocks.confirm.mockResolvedValue(true);
    await confirmYes('Add .ai-chat/ to .gitignore?');

    const args = mocks.confirm.mock.calls[0][0];
    expect(args.message).toBe('Add .ai-chat/ to .gitignore?');
    expect(args.initialValue).toBe(true);
    expect(args.output).toBe(process.stderr);
    expect(args.input).toBe(process.stdin);
  });

  it('Yes returns true', async () => {
    mocks.confirm.mockResolvedValue(true);
    expect(await confirmYes('?')).toBe(true);
  });

  it('No returns false', async () => {
    mocks.confirm.mockResolvedValue(false);
    expect(await confirmYes('?')).toBe(false);
  });

  it('cancel counts as No, and does not write a cancel message', async () => {
    mocks.confirm.mockResolvedValue(mocks.CANCEL);
    expect(await confirmYes('?')).toBe(false);
  });
});
