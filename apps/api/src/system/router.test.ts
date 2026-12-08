import { describe, expect, it } from 'vitest';
import { createSystemRouter } from './router.js';

describe('GET /system/version', () => {
  it('sem sessão a rota é negada', async () => {
    const router = createSystemRouter({
      warnings: [],
      version: { version: '1.2.3', build: { commit: 'abc', builtAt: null } },
    });
    const res = await router.request('/system/version');
    expect([401, 403]).toContain(res.status);
  });
});
