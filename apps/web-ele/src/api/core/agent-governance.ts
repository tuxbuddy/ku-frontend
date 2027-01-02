import { requestClient } from '#/api/request';

const base = '/api/mcp.kubuddy.cn/v4/agent-governance';

export interface AgentRule {
  id: string;
  description?: string;
  disabled?: boolean;
  users?: string[];
  groups?: string[];
  tools?: string[];
  clients?: string[];
  clusters?: string[];
  namespaces?: string[];
  apiGroups?: string[];
  resources?: string[];
  names?: string[];
  dangerLevels?: string[];
  minReplicas?: number;
  maxReplicas?: number;
}
export interface AgentPolicy {
  mode: 'enforce' | 'off' | 'shadow';
  allow: AgentRule[];
  deny: AgentRule[];
  annotations?: boolean;
  structuredContent?: boolean;
  outputSchema?: boolean;
  toolLanguage?: 'both' | 'en' | 'zh';
}
export interface AgentTarget {
  tool: string;
  cluster: string;
  namespace: string;
  resource: string;
  name: string;
  apiGroup: string;
  replicas?: number;
  danger?: string;
}
export interface AgentDecision {
  decision: 'allow' | 'deny' | 'manual';
  mode: AgentPolicy['mode'];
  would: 'allow' | 'deny' | 'manual';
  ruleIds: string[];
  reason: string;
}
export interface AgentImpact {
  summary: string;
  changed: boolean;
  automated: boolean;
  extensions: number;
  rows: (AgentTarget & {
    currentPods?: number;
    reason?: string;
    seq: number;
    state: string;
    stepId: string;
  })[];
  decision: AgentDecision;
  similar: {
    common: number;
    createdAt: string;
    description: string;
    id: string;
    sameTask: boolean;
    status: string;
  }[];
}
export interface AgentOverview {
  user: string;
  since: string;
  total: number;
  finished: number;
  pending: number;
  rolledBack: number;
  partial: boolean;
  enabled: boolean;
  approval: boolean;
  lastClient: string;
  lastVersion: string;
  canReadPolicy: boolean;
  canWritePolicy: boolean;
  status: Record<string, number>;
  limits: {
    bytes: number;
    rate: number;
    seconds: number;
    subscriptions: number;
  };
  tools: {
    danger: string;
    description: string;
    dryRun: boolean;
    name: string;
    resource: string;
    schema: unknown;
    verb: string;
    write: boolean;
  }[];
  usage: {
    calls: number;
    client: string;
    errors: number;
    key: string;
    last: string;
    tool: string;
  }[];
}
export const getAgentOverview = () => requestClient.get<AgentOverview>(base);
export const getAgentImpact = (id: string) =>
  requestClient.get<AgentImpact>(`${base}/impact/${encodeURIComponent(id)}`);
export const extendAgentPlan = (id: string, minutes: number) =>
  requestClient.post<{ expiresAt: string }>(
    `${base}/extend/${encodeURIComponent(id)}`,
    { minutes },
  );
export const groupAgentPlans = (
  action: 'merge' | 'reset' | 'split',
  planIds: string[],
  title = '',
) =>
  requestClient.post<{ changed: number }>(`${base}/groups`, {
    action,
    planIds,
    title,
  });
export const simulateAgentPolicy = (
  policy: AgentPolicy,
  actor: { client: string; groups: string[]; user: string },
  targets: AgentTarget[],
  unverified = false,
) =>
  requestClient.post<AgentDecision>(`${base}/simulate`, {
    policy,
    actor,
    targets,
    unverified,
  });

// Self-test is isolated from the console JWT, retries, logging and persistence.
export async function testMcpConnection(
  key: string,
  signal: AbortSignal,
  step: (name: string) => void,
) {
  if (!/^[^.\s]+\.[^.\s]+$/.test(key))
    throw new Error('请输入完整的访问密钥，格式为 AK.SK');
  if (
    location.protocol !== 'https:' &&
    !['127.0.0.1', '[::1]', 'localhost'].includes(location.hostname)
  )
    throw new Error('请在 HTTPS 站点检查访问密钥');
  const headers = new Headers({
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  });
  let id = 0;
  async function rpc(method: string, params: Record<string, unknown> = {}) {
    step(method);
    const message = {
      jsonrpc: '2.0',
      ...(method.startsWith('notifications/') ? {} : { id: ++id }),
      method,
      params,
    };
    const res = await fetch('/mcp', {
      body: JSON.stringify(message),
      cache: 'no-store',
      credentials: 'omit',
      headers,
      method: 'POST',
      mode: 'same-origin',
      redirect: 'error',
      signal,
    });
    if (!res.ok) throw new Error(`${method} 未通过（HTTP ${res.status}）`);
    const session = res.headers.get('Mcp-Session-Id');
    if (method === 'initialize') {
      if (!session)
        throw new Error('会话标识缺失，请检查代理是否转发 Mcp-Session-Id');
      headers.set('Mcp-Session-Id', session);
    }
    if (method.startsWith('notifications/')) return;
    const text = await res.text();
    const payload =
      text
        .split(/\r?\n/)
        .find((line) => line.startsWith('data:'))
        ?.slice(5) ?? text;
    const reply = JSON.parse(payload);
    if (reply.id !== id || reply.error || !reply.result)
      throw new Error(`${method} 返回异常`);
    return reply.result;
  }
  const init = await rpc('initialize', {
    capabilities: {},
    clientInfo: { name: 'KuBuddy 检测', version: '1' },
    protocolVersion: '2025-03-26',
  });
  await rpc('notifications/initialized');
  await rpc('ping');
  const list = await rpc('tools/list');
  if (!Array.isArray(list?.tools)) throw new TypeError('工具列表响应不完整');
  return `握手、心跳和工具发现通过。协议 ${init.protocolVersion}，首批 ${list.tools.length} 个工具。`;
}
