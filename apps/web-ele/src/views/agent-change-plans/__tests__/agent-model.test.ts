import { describe, expect, it } from 'vitest';

import { newPolicy, parsePolicy, ruleScope } from '../agent-model';

describe('agent 审批策略导入', () => {
  const rule = {
    id: 'dev',
    users: ['alice'],
    clusters: ['id'],
    namespaces: ['qa'],
    tools: ['scale_workload'],
    resources: ['deployments'],
    minReplicas: 1,
    maxReplicas: 4,
  };
  const read = (patch: Record<string, unknown>) =>
    parsePolicy(JSON.stringify({ ...newPolicy(), ...patch }));
  it('默认保留人工审批，接受有限的扩缩容规则', () => {
    expect(newPolicy().mode).toBe('off');
    expect(read({ mode: 'shadow', allow: [rule] }).allow).toEqual([rule]);
    expect(ruleScope(rule)).toContain('qa');
  });
  it('拒绝无边界自动放行、无效协议或混入非策略配置', () => {
    for (const patch of [
      { enabled: true },
      { outputSchema: true, structuredContent: false },
      { toolLanguage: 'unknown' },
      { structuredContent: 'true' },
      { allow: [{ id: 'a' }] },
      { allow: [rule], deny: [rule] },
      { allow: [{ ...rule, minReplicas: 0 }] },
      { allow: [{ ...rule, tools: ['delete_k8s'] }] },
      { deny: [{ id: 'b', users: ['*'] }] },
      { deny: [{ id: 'b', constructor: ['field'] }] },
    ])
      expect(() => read(patch)).toThrow(
        /规则|不支持|字段|结构化|放行|自动批准|自动扩缩容/i,
      );
  });
});
