export interface PasswordPolicy {
  minLength: number;
  maxLength: number;
  requireUpperCase?: boolean;
  requireLowerCase?: boolean;
  requireNumber?: boolean;
  requireSpecialChar?: boolean;
  passwordHistoryCount?: number;
}
export function passwordChecks(password: string, policy: PasswordPolicy) {
  const clean = !/[\n\r\u0085\u2028\u2029]/.test(password);
  const rules = [
    {
      label: `${policy.minLength} 至 ${policy.maxLength} 个字符`,
      met:
        password.length >= policy.minLength &&
        password.length <= policy.maxLength,
    },
  ];
  if (policy.requireUpperCase)
    rules.push({ label: '大写字母', met: clean && /[A-Z]/.test(password) });
  if (policy.requireLowerCase)
    rules.push({ label: '小写字母', met: clean && /[a-z]/.test(password) });
  if (policy.requireNumber)
    rules.push({ label: '数字', met: clean && /[0-9]/.test(password) });
  if (policy.requireSpecialChar)
    rules.push({
      label: '特殊字符（不含下划线）',
      met: clean && /[^a-z0-9_]/i.test(password),
    });
  return rules;
}
