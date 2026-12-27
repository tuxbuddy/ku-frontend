import { encodePassword } from '#/api/core/auth';
import { requestClient } from '#/api/request';

/** 通过 JSON 请求体修改当前账号的密码。 */
export function updateUserPasswordApi(newPassword: string) {
  return requestClient.post<string>(
    '/api/login.kubuddy.cn/v4/login-update-password',
    { password: encodePassword(newPassword) },
  );
}

/**
 * 重新生成 MFA 恢复码。
 *
 * body `{authCode}`（@NotEmpty）：可以是 6 位 TOTP，也可以是**现有**的 16 位恢复码
 * （后端 `mfaRegenerateRecoveryCodes` 先试 TOTP，再试恢复码）。
 * 成功后返回**新生成的 10 个恢复码**（旧的作废）。
 */
export function regenerateRecoveryCodesApi(authCode: string) {
  return requestClient.post<{ recoveryCodes: string[]; remaining: number }>(
    '/api/login.kubuddy.cn/v4/login-mfa/recovery-codes/regenerate',
    { authCode },
  );
}
