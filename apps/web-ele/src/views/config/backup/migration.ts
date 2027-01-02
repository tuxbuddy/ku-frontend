import type {
  V3Credential,
  V3Grant,
  V3Inspect,
  V3Inventory,
  V3Object,
  V3Plan,
  V3Rule,
  V3Source,
  V3Stage,
} from '#/api/core/v3-migration';

import { parse as parseYaml } from 'yaml';

import { buildKubeconfigImportSecret } from '#/views/cluster/clusters/components/kubeconfigImport';

export const sourceKinds = {
  KuboardAuthUser: '用户',
  KuboardAuthGroup: '用户组',
  KuboardAuthRole: '平台角色',
  KuboardAuthUserInGroup: '用户组成员',
  KuboardAuthGlobalRoleBinding: '平台角色绑定',
  KubernetesCluster: '集群',
};
export const actions = {
  create: '新建',
  update: '更新',
  same: '无变化',
  conflict: '冲突',
  skip: '跳过',
};
export const targetKinds = {
  user: '用户',
  group: '用户组',
  membership: '成员',
  role: '角色',
  binding: '角色绑定',
  settings: '系统配置',
  cluster: '集群',
};
export type SourceKind = keyof typeof sourceKinds;
export interface GrantSelection extends V3Grant {
  selected: boolean;
  targetGroup: string;
  matchedUser: string;
  matched: boolean;
}
export interface ClusterSelection {
  source: string;
  name: string;
  existing: string;
  mode: 'existing' | 'kubeconfig' | 'skip' | 'token';
  endpoint: string;
  raw: string;
  insecure: boolean;
  credential?: V3Credential;
  inspected?: V3Inspect;
  grants: GrantSelection[];
  error: string;
  checking: boolean;
}
export interface Scope {
  items: V3Object[];
  branding: boolean;
  login: boolean;
  profiles: boolean;
}
function stage(): V3Stage {
  return { groups: [], roles: [], bindings: [], memberships: [] };
}
function uniqueBy<T>(rows: T[], key: (r: T) => string) {
  return [...new Map(rows.map((r) => [key(r), r])).values()];
}
function targetName(prefix: string, name: string) {
  const id = name.replaceAll(/[^a-zA-Z0-9_.-]/g, '-');
  const raw = `v3-${prefix}-${id}`;
  if (raw.length <= 100 && name === id) return raw;
  let hash = 0;
  for (const char of name)
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16_777_619);
  return `${raw.slice(0, 86)}-${(hash >>> 0).toString(36)}`;
}

function scalar(value: unknown) {
  return typeof value === 'string' ? value : undefined;
}
// Offline exports may contain keys, passwords and full kubeconfig objects.
// Keep the same narrow set of scalar fields as the online inventory reader.
function serverOrigin(value: unknown) {
  if (typeof value !== 'string' || !URL.canParse(value)) return;
  const u = new URL(value);
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password)
    return;
  return u.origin;
}
export function parseV3File(text: string): V3Source {
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object')
    throw new Error('请提供 v3 导出对象或列表');
  const entries = Array.isArray(data)
    ? data
    : (data.items ??
      Object.values(data).flatMap((list: any) =>
        Array.isArray(list?.items) ? list.items : [],
      ));
  if (
    !Array.isArray(entries) ||
    entries.length === 0 ||
    entries.length > 20_000
  )
    throw new Error('请导入 v3 对象数组或包含 items 的列表，最多 20000 项');
  const result: V3Source = {
    items: [],
    warnings: [],
    branding: {
      name: scalar(data.branding?.name),
      loginTitle: scalar(data.branding?.loginTitle),
    },
    login: {
      loginType: scalar(data.login?.loginType),
      mfaPolicy: { forceMfa: data.login?.mfaPolicy?.forceMfa === true },
    },
  };
  for (const obj of entries) {
    if (
      !scalar(obj?.metadata?.name) ||
      typeof obj.kind !== 'string' ||
      (!Object.hasOwn(sourceKinds, obj.kind) &&
        obj.kind !== 'KuboardAuthClusterRoleBinding')
    ) {
      result.warnings.push('跳过未识别的 v3 对象');
      continue;
    }
    const spec = obj.spec ?? {};
    result.items.push({
      kind: obj.kind,
      metadata: {
        name: String(obj.metadata.name),
        cluster: scalar(obj.metadata.cluster),
      },
      status: {
        enabled:
          typeof obj.status?.enabled === 'boolean'
            ? obj.status.enabled
            : undefined,
      },
      spec: {
        fullName: scalar(spec.fullName),
        email: scalar(spec.email),
        description: scalar(spec.description),
        resources:
          spec.resources && typeof spec.resources === 'object'
            ? Object.fromEntries(
                Object.entries(spec.resources).filter(
                  (entry): entry is [string, boolean] =>
                    typeof entry[1] === 'boolean',
                ),
              )
            : undefined,
        user: scalar(spec.user),
        group: scalar(spec.group),
        role: scalar(spec.role?.name) ? { name: spec.role.name } : undefined,
        subject:
          scalar(spec.subject?.kind) && scalar(spec.subject?.name)
            ? { kind: spec.subject.kind, name: spec.subject.name }
            : undefined,
        connectionType: scalar(spec.connectionType),
        apiServerUrl: serverOrigin(spec.apiServerUrl ?? spec.apiServer),
      },
    });
  }
  if (result.items.length === 0) throw new Error('没有受支持的 v3 对象');
  return result;
}

export function newCluster(
  item: V3Object,
  inventory: V3Inventory,
): ClusterSelection {
  const name = item.metadata.name;
  const existing = Object.hasOwn(inventory.clusters, name)
    ? (inventory.clusters[name] ?? '')
    : '';
  return {
    name,
    source: name,
    existing,
    mode: existing ? 'existing' : 'kubeconfig',
    endpoint: item.spec.apiServerUrl ?? item.spec.apiServer ?? '',
    raw: '',
    insecure: false,
    error: '',
    grants: [],
    checking: false,
  };
}
export function credential(row: ClusterSelection): undefined | V3Credential {
  if (row.mode === 'skip' || row.mode === 'existing') return;
  let url = row.endpoint.trim();
  let secret = row.raw.trim();
  if (!secret) throw new Error('请填写凭据');
  if (row.mode === 'kubeconfig') {
    const cfg = parseYaml(secret);
    const ctx = cfg?.contexts?.find(
      (e: any) => e.name === cfg['current-context'],
    )?.context;
    const cluster = cfg?.clusters?.find((e: any) => e.name === ctx?.cluster);
    const user = cfg?.users?.find((e: any) => e.name === ctx?.user);
    if (!ctx || !cluster?.cluster || !user?.user)
      throw new Error('请提供带 current-context 的 kubeconfig');
    if (
      !user.user.token &&
      !(user.user['client-certificate-data'] && user.user['client-key-data'])
    )
      throw new Error('仅支持内嵌客户端证书及私钥或 Token');
    url = cluster.cluster.server;
    secret = buildKubeconfigImportSecret(cluster, user);
  }
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash)
    throw new Error('请提供 HTTPS apiserver 地址');
  return {
    apiServerUrl: url.replace(/\/+$/, ''),
    apiServerSkipVerifyHostname: row.insecure,
    importSecretInfo: secret,
    importType: row.mode,
  };
}

export function matchGrants(grants: V3Grant[], scope: Scope): GrantSelection[] {
  const selected = (kind: string) =>
    scope.items.filter((i) => i.kind === kind).map((i) => i.metadata.name);
  const users = new Set(selected('KuboardAuthUser'));
  const groups = new Set(selected('KuboardAuthGroup'));
  return grants.map((row) => {
    const { kind, name } = row.subject;
    const user =
      kind === 'User' && name.toLowerCase() !== 'admin' && users.has(name)
        ? name
        : '';
    const group =
      kind === 'Group' &&
      name.toLowerCase() !== 'administrators' &&
      groups.has(name)
        ? name
        : '';
    const matched = !!(user || group);
    return {
      ...row,
      matched,
      selected: matched,
      matchedUser: user,
      targetGroup: group,
    };
  });
}

const mapResources: Record<string, [string, string]> = {
  KubernetesCluster: ['cluster.kubuddy.cn', 'cluster'],
  KuboardAuthGroup: ['auth.kubuddy.cn', 'group'],
  KuboardAuthUser: ['auth.kubuddy.cn', 'users'],
  KuboardAuthUserInGroup: ['auth.kubuddy.cn', 'user-group'],
  KuboardAuthRole: ['auth.kubuddy.cn', 'role'],
  KuboardAuthGlobalRoleBinding: ['auth.kubuddy.cn', 'group-role'],
};
export function platformRules(obj: V3Object, warnings: string[]) {
  const rules = new Map<string, V3Rule>();
  const rejected: string[] = [];
  for (const [key, enabled] of Object.entries(obj.spec.resources ?? {})) {
    if (enabled !== true) continue;
    const [name, op, ...sub] = key.split('.');
    const pair =
      name && Object.hasOwn(mapResources, name)
        ? mapResources[name]
        : undefined;
    const verb = op?.toLowerCase();
    if (
      !verb ||
      !name ||
      sub.length > 0 ||
      !pair ||
      !['create', 'delete', 'get', 'list', 'update'].includes(verb)
    ) {
      rejected.push(key);
      continue;
    }
    const rule = rules.get(name) ?? {
      apiGroup: pair[0],
      resource: pair[1],
      verbs: [] as string[],
    };
    if (!rule.verbs.includes(verb)) rule.verbs.push(verb);
    rules.set(name, rule);
  }
  if (rejected.length > 0)
    warnings.push(
      `角色 ${obj.metadata.name} 未自动映射 ${rejected.length} 项 · ${rejected.join('、')}`,
    );
  return [...rules.values()];
}
function personalGroup(target: V3Stage, username: string) {
  const group = targetName('user', username);
  target.groups.push({ name: group, description: `v3 个人授权 · ${username}` });
  target.memberships.push({ group, username });
  return group;
}
export function makePlan(
  source: V3Source,
  scope: Scope,
  clusters: ClusterSelection[],
) {
  const warnings = [...source.warnings];
  const kubernetes = stage();
  const platform = stage();
  const plan: V3Plan = {
    users: [],
    clusters: [],
    platform,
    kubernetes,
    updateProfiles: scope.profiles,
  };
  // Do not silently reconnect an unchecked v3 subject to a namesake on the target.
  const selected = new Set(
    scope.items.map((item) => `${item.kind}/${item.metadata.name}`),
  );
  for (const item of scope.items) {
    const { kind, spec, metadata } = item;
    const name = metadata.name;
    switch (kind) {
      case 'KuboardAuthGlobalRoleBinding': {
        const sub = spec.subject;
        if (
          !sub?.name ||
          !spec.role?.name ||
          !['KuboardAuthGroup', 'KuboardAuthUser'].includes(sub.kind) ||
          ['admin', 'administrators'].includes(sub.name.toLowerCase()) ||
          !selected.has(`${sub.kind}/${sub.name}`) ||
          !selected.has(`KuboardAuthRole/${spec.role.name}`)
        ) {
          warnings.push(`请人工复核平台授权 ${name}`);
          break;
        }
        const group =
          sub.kind === 'KuboardAuthUser'
            ? personalGroup(platform, sub.name)
            : sub.name;
        platform.bindings.push({
          group,
          role: targetName('platform', spec.role.name),
        });
        break;
      }
      case 'KuboardAuthGroup': {
        platform.groups.push({ name, description: spec.description ?? '' });
        break;
      }
      case 'KuboardAuthRole': {
        const rules = platformRules(item, warnings);
        if (rules.length > 0)
          platform.roles.push({
            name: targetName('platform', name),
            scope: 'kubuddy',
            description: spec.description ?? name,
            rules,
          });
        else warnings.push(`角色 ${name} 没有可转换的规则`);
        break;
      }
      case 'KuboardAuthUser': {
        plan.users.push({
          username: name,
          email: spec.email ?? '',
          fullName: spec.fullName ?? name,
          disabled: item.status?.enabled === false,
        });
        break;
      }
      case 'KuboardAuthUserInGroup': {
        if (
          spec.user &&
          spec.group &&
          selected.has(`KuboardAuthUser/${spec.user}`) &&
          selected.has(`KuboardAuthGroup/${spec.group}`)
        )
          platform.memberships.push({ username: spec.user, group: spec.group });
        else warnings.push(`成员关系 ${name} 的用户或组缺失或未选中，已跳过`);
        break;
      }
    }
  }
  for (const item of source.items)
    if (item.kind === 'KuboardAuthClusterRoleBinding')
      warnings.push(
        `${item.metadata.cluster} 的 v3 集群访问规则 ${item.metadata.name} 需人工复核，未转换为全局权限`,
      );
  if (scope.branding) {
    plan.title = source.branding?.name;
    plan.productName = source.branding?.loginTitle;
  }
  if (scope.login && source.login?.mfaPolicy?.forceMfa) plan.requireMfa = true;
  if (source.login?.loginType && source.login.loginType !== 'default')
    warnings.push('请手动配置外部身份源及 SSO');
  for (const cluster of clusters) {
    if (cluster.mode === 'skip') {
      warnings.push(`跳过集群 ${cluster.source}`);
      continue;
    }
    plan.clusters.push(cluster.name);
    warnings.push(
      ...(cluster.inspected?.warnings ?? []).map(
        (s) => `${cluster.name} · ${s}`,
      ),
    );
    for (const grant of cluster.grants) {
      if (!grant.selected || (!grant.matchedUser && !grant.targetGroup)) {
        warnings.push(
          `${cluster.name} · ${grant.binding} 的 ${grant.subject.name} 未选择或未匹配，已跳过`,
        );
        continue;
      }
      const group = grant.matchedUser
        ? personalGroup(kubernetes, grant.matchedUser)
        : grant.targetGroup;
      // A ClusterRoleBinding spans both cluster resources and all namespaces.
      // RoleBindings stay within the single declared namespace.
      const scopes: ('cluster' | 'namespace')[] = grant.namespace
        ? ['namespace']
        : ['cluster', 'namespace'];
      for (const type of scopes) {
        const role = targetName(
          type,
          `${cluster.name}/${grant.namespace}/${grant.role}`,
        );
        kubernetes.roles.push({
          name: role,
          scope: type,
          description: grant.role,
          rules: grant.rules,
        });
        kubernetes.bindings.push({
          group,
          role,
          cluster: cluster.name,
          namespace: type === 'cluster' ? '' : grant.namespace || '*',
        });
      }
    }
  }
  for (const section of [platform, kubernetes]) {
    section.roles = uniqueBy(section.roles, (r) => r.name);
    section.groups = uniqueBy(section.groups, (g) => g.name);
    section.memberships = uniqueBy(section.memberships, (r) =>
      JSON.stringify(r),
    );
    section.bindings = uniqueBy(section.bindings, (r) => JSON.stringify(r));
  }
  return { plan, warnings: [...new Set(warnings)] };
}
