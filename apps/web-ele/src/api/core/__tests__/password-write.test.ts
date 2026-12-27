import { beforeEach, describe, expect, it, vi } from 'vitest';

import { updateUserPasswordApi } from '../account';
import { encodePassword, resetUserPassword } from '../auth';

const { post } = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock('#/api/request', () => ({ requestClient: { post } }));

describe('KuBuddy password writes', () => {
  beforeEach(() => post.mockReset());

  it('sends the new password in the JSON body for self-service', async () => {
    const value = '测试Pass+9';
    await updateUserPasswordApi(value);
    expect(post).toHaveBeenCalledExactlyOnceWith(
      '/api/login.kubuddy.cn/v4/login-update-password',
      { password: encodePassword(value) },
    );
  });

  it('sends an explicit password and escapes the user ID for resets', async () => {
    const value = 'ResetPass+9';
    await resetUserPassword('alice/test', value);
    expect(post).toHaveBeenCalledExactlyOnceWith(
      '/api/auth.kubuddy.cn/v4/users/alice%2Ftest/reset-password',
      { password: encodePassword(value) },
    );
  });
});
