import { describe, expect, it } from 'vitest';

import {
  credential,
  makePlan,
  matchGrants,
  newCluster,
  parseV3File,
  platformRules,
} from '../migration';

function fixture() {
  const source = parseV3File(
    JSON.stringify({
      branding: { name: 'brand', loginTitle: 'display' },
      login: { mfaPolicy: { forceMfa: true }, password: 'not-in-plan' },
      items: [
        {
          kind: 'KuboardAuthUser',
          metadata: { name: 'alice' },
          spec: {
            fullName: 'Alice',
            password: 'not-in-plan',
            user: { token: 'not-in-plan' },
          },
        },
        { kind: 'KuboardAuthGroup', metadata: { name: 'ops' }, spec: {} },
        {
          kind: 'KuboardAuthUserInGroup',
          metadata: { name: 'member' },
          spec: { user: 'alice', group: 'ops' },
        },
        {
          kind: 'KuboardAuthRole',
          metadata: { name: 'read' },
          spec: {
            resources: {
              'KuboardAuthUser.get': true,
              'Unknown.get': true,
              'KubernetesCluster.delete': false,
            },
          },
        },
        {
          kind: 'KuboardAuthGlobalRoleBinding',
          metadata: { name: 'binding' },
          spec: {
            role: { name: 'read' },
            subject: { name: 'alice', kind: 'KuboardAuthUser' },
          },
        },
        {
          kind: 'KubernetesCluster',
          metadata: { name: 'dev' },
          spec: {
            apiServer: 'https://dev.example:6443/a?token=not-in-plan',
            token: 'not-in-plan',
          },
        },
      ],
    }),
  );
  const scope = {
    items: source.items,
    branding: false,
    login: false,
    profiles: false,
  };
  const item = source.items.at(-1);
  if (!item) throw new Error('fixture missing');
  const cluster = newCluster(item, {
    clusters: { dev: 'uid' },
    groups: [],
    users: [],
  });
  return { source, scope, cluster };
}
describe('v3 迁移计划', () => {
  it('离线导入和报告清单只保留可迁移字段', () => {
    const { source, scope, cluster } = fixture();
    expect(cluster.endpoint).toBe('https://dev.example:6443');
    expect(cluster.existing).toBe('uid');
    expect(JSON.stringify(source)).not.toContain('not-in-plan');
    const { plan, warnings } = makePlan(source, scope, [cluster]);
    expect(plan).not.toHaveProperty('requireMfa');
    expect(plan).not.toHaveProperty('title');
    expect(plan.platform.roles[0]?.rules).toEqual([
      { apiGroup: 'auth.kubuddy.cn', resource: 'users', verbs: ['get'] },
    ]);
    expect(warnings.join(',')).toContain('Unknown.get');
    expect(plan.platform.memberships).toContainEqual({
      username: 'alice',
      group: 'ops',
    });
    expect(
      makePlan(source, { ...scope, login: true, branding: true }, []).plan,
    ).toMatchObject({ title: 'brand', requireMfa: true });
    expect(() => parseV3File('null')).toThrow(/v3/i);
    expect(() => parseV3File('[]')).toThrow(/v3/i);
  });
  it('未勾选主体不通过同名对象重新关联，陌生动词不转为通配符', () => {
    const { source, scope } = fixture();
    scope.items = scope.items.slice(1);
    const { plan } = makePlan(source, scope, []);
    expect(plan.platform.memberships).toHaveLength(0);
    expect(plan.platform.bindings).toHaveLength(0);
    const warnings: string[] = [];
    expect(
      platformRules(
        {
          kind: 'KuboardAuthRole',
          metadata: { name: 'unknown' },
          spec: {
            resources: { 'constructor.get': true, 'KuboardAuthUser.*': true },
          },
        },
        warnings,
      ),
    ).toEqual([]);
    expect(warnings).toHaveLength(1);
  });
  it('仅自动选择匹配的主体，同一个 ClusterRoleBinding 分别授权两个作用域', () => {
    const { source, scope, cluster } = fixture();
    const common = {
      role: 'reader',
      binding: 'read-all',
      namespace: '',
      rules: [{ apiGroup: 'api', resource: 'pods', verbs: ['get'] }],
    };
    cluster.grants = matchGrants(
      ['ops', 'others', 'administrators'].map((name) => ({
        ...common,
        subject: { kind: 'Group', name },
      })),
      scope,
    );
    expect(cluster.grants.map((r) => r.selected)).toEqual([true, false, false]);
    const { plan, warnings } = makePlan(source, scope, [cluster]);
    expect(
      plan.kubernetes.bindings.map((r) => [r.group, r.cluster, r.namespace]),
    ).toEqual([
      ['ops', 'dev', ''],
      ['ops', 'dev', '*'],
    ]);
    expect(warnings.join(',')).toContain('others');
  });
  it('未明确提供有效凭据时拒绝提交，凭据不进入迁移计划', () => {
    const { source, scope, cluster } = fixture();
    expect(credential(cluster)).toBeUndefined();
    cluster.mode = 'token';
    expect(() => credential(cluster)).toThrow(/凭据/i);
    cluster.raw = 'not-in-plan';
    expect(credential(cluster)?.importType).toBe('token');
    expect(JSON.stringify(makePlan(source, scope, [cluster]))).not.toContain(
      'not-in-plan',
    );
    cluster.endpoint = 'http://dev.example';
    expect(() => credential(cluster)).toThrow(/HTTPS/i);
    cluster.mode = 'kubeconfig';
    expect(() => credential(cluster)).toThrow(/current-context/i);
  });
});
