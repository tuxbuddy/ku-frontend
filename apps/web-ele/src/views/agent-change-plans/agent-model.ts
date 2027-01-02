import type {
  AgentOverview,
  AgentPolicy,
  AgentRule,
} from '#/api/core/agent-governance';

export const writeTools = [
  'scale_workload',
  'restart_workload',
  'rollback_workload',
  'apply_k8s',
  'patch_k8s',
  'delete_k8s',
  'delete_k8s_collection',
  'evict_pod',
  'drain_node',
  'exec_pod_change',
];
export const decisionText = {
  allow: '自动批准',
  deny: '拒绝',
  manual: '人工审批',
};
export function newPolicy(): AgentPolicy {
  return {
    allow: [],
    deny: [],
    mode: 'off',
    toolLanguage: 'zh',
    annotations: false,
    structuredContent: false,
    outputSchema: false,
  };
}
export function parsePolicy(text: string): AgentPolicy {
  const value = JSON.parse(text);
  if (
    !value ||
    !['enforce', 'off', 'shadow'].includes(value.mode) ||
    !Array.isArray(value.allow) ||
    !Array.isArray(value.deny)
  )
    throw new Error('文件应包含 mode、allow 和 deny');
  const allowed = new Set(Object.keys(newPolicy()));
  for (const key of Object.keys(value))
    if (!allowed.has(key)) throw new Error(`不能导入策略之外的字段 ${key}`);
  for (const key of ['annotations', 'structuredContent', 'outputSchema']) {
    if (Object.hasOwn(value, key) && typeof value[key] !== 'boolean')
      throw new Error(`字段 ${key} 必须是布尔值`);
  }
  if (
    Object.hasOwn(value, 'toolLanguage') &&
    !['both', 'en', 'zh'].includes(value.toolLanguage)
  )
    throw new Error('不支持的工具语言');
  if (value.outputSchema && !value.structuredContent)
    throw new Error('发布输出结构前须启用结构化结果');
  if (value.allow.length + value.deny.length > 200)
    throw new Error('最多可配置 200 条规则');
  const ids = new Set<string>();
  for (const r of [...value.allow, ...value.deny]) {
    if (
      !r ||
      typeof r.id !== 'string' ||
      !r.id.trim() ||
      r.id.trim() !== r.id ||
      ids.has(r.id)
    )
      throw new Error('规则 ID 为空或重复');
    ids.add(r.id);
    for (const [key, v] of Object.entries(r)) {
      if (['description', 'id'].includes(key) && typeof v === 'string')
        continue;
      if (['maxReplicas', 'minReplicas'].includes(key) && Number.isInteger(v))
        continue;
      if (key === 'disabled' && typeof v === 'boolean') continue;
      if (
        Object.hasOwn(ruleFields, key) &&
        Array.isArray(v) &&
        v.length <= 100 &&
        v.every(
          (s) =>
            typeof s === 'string' &&
            s !== '' &&
            s === s.trim() &&
            !/[\p{Cc}*]/u.test(s),
        )
      )
        continue;
      throw new Error(`规则 ${r.id} 的字段 ${key} 无效`);
    }
  }
  for (const rule of value.allow as AgentRule[]) {
    if (
      !(rule.users?.length || rule.groups?.length) ||
      !rule.clusters?.length ||
      !rule.namespaces?.length ||
      !rule.resources?.length ||
      !rule.tools?.length
    )
      throw new Error(
        `放行规则 ${rule.id} 缺少用户或组、集群、命名空间、工具或资源范围`,
      );
    if (rule.tools.some((t) => !writeTools.slice(0, 3).includes(t)))
      throw new Error('仅支持自动批准扩缩容、重启和回滚');
    if (
      rule.tools.includes('scale_workload') &&
      (rule.tools.length !== 1 ||
        !rule.minReplicas ||
        rule.minReplicas < 1 ||
        !rule.maxReplicas ||
        rule.maxReplicas < rule.minReplicas)
    )
      throw new Error('自动扩缩容必须指定有效的副本数区间，最小副本数至少为 1');
  }
  return { ...newPolicy(), ...value };
}
export const ruleFields = {
  users: '用户 ID',
  groups: '用户组 ID',
  clusters: '集群 ID',
  namespaces: '命名空间',
  tools: '工具',
  resources: '资源复数名',
  apiGroups: 'API 组',
  names: '对象名称',
  clients: '客户端',
  dangerLevels: '危险级别',
};
export type RuleField = keyof typeof ruleFields;
export function ruleScope(r: AgentRule) {
  const parts = (Object.keys(ruleFields) as RuleField[])
    .filter((k) => k !== 'tools' && r[k]?.length)
    .map((k) => `${ruleFields[k]} ${r[k]?.join('、')}`);
  if (r.minReplicas !== undefined || r.maxReplicas !== undefined)
    parts.push(`副本 ${r.minReplicas ?? 0} 至 ${r.maxReplicas ?? '不限'}`);
  return parts.join('  /  ') || '所有对象';
}
export function kpis(data: AgentOverview) {
  const percent = (n: number, base: number) =>
    base ? `${((100 * n) / base).toFixed(1)}%` : '—';
  const count = (key: string) => data.status[key] ?? 0;
  const executed = count('APPLIED') + count('PARTIAL_APPLIED');
  return [
    {
      label: '治理闭环率',
      value: percent(data.finished, data.total),
      detail: `已结束 ${data.finished} / 全部 ${data.total}`,
    },
    {
      label: '审批超时率',
      value: percent(count('EXPIRED'), data.total),
      detail: `已过期 ${count('EXPIRED')} / 全部 ${data.total}`,
    },
    {
      label: '待批积压',
      value: String(data.pending),
      detail: '全部未过期的待审批计划',
    },
    {
      label: '回滚率',
      value: percent(data.rolledBack, executed),
      detail: `含回滚步骤 ${data.rolledBack} / 已执行 ${executed}`,
    },
  ];
}
export function toolUsage(data: AgentOverview) {
  const totals = new Map<
    string,
    { calls: number; errors: number; name: string }
  >();
  for (const r of data.usage) {
    const item = totals.get(r.tool) ?? { calls: 0, errors: 0, name: r.tool };
    item.calls += r.calls;
    item.errors += r.errors;
    totals.set(r.tool, item);
  }
  return [...totals.values()].toSorted((a, b) => b.calls - a.calls);
}
