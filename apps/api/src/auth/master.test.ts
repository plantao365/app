import { describe, expect, it } from 'vitest';
import { createLoginLimiter, verifyMasterCredentials } from './master.js';

const master = { username: 'root', password: 'correct-horse-battery' };

describe('verifyMasterCredentials', () => {
  it('accepts only the exact username and password', () => {
    expect(verifyMasterCredentials(master, 'root', 'correct-horse-battery')).toBe(true);
    expect(verifyMasterCredentials(master, 'root', 'correct-horse-batter')).toBe(false);
    expect(verifyMasterCredentials(master, 'Root', 'correct-horse-battery')).toBe(false);
    expect(verifyMasterCredentials(master, '', '')).toBe(false);
  });
});

describe('createLoginLimiter', () => {
  it('blocks after maxFailures within the window and recovers when it passes', async () => {
    let now = 0;
    const limiter = createLoginLimiter({ maxFailures: 3, windowMs: 1000, now: () => now });
    await limiter.fail('1.1.1.1');
    await limiter.fail('1.1.1.1');
    expect(await limiter.blocked('1.1.1.1')).toBe(false);
    await limiter.fail('1.1.1.1');
    expect(await limiter.blocked('1.1.1.1')).toBe(true);
    expect(await limiter.blocked('2.2.2.2')).toBe(false); // outro IP não é afetado
    now = 1001;
    expect(await limiter.blocked('1.1.1.1')).toBe(false);
  });

  it('reset clears the failures', async () => {
    const limiter = createLoginLimiter({ maxFailures: 1 });
    await limiter.fail('9.9.9.9');
    expect(await limiter.blocked('9.9.9.9')).toBe(true);
    await limiter.reset('9.9.9.9');
    expect(await limiter.blocked('9.9.9.9')).toBe(false);
  });
});
