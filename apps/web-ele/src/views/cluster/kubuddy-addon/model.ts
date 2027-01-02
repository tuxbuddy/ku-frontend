import { JSON_SCHEMA, loadAll } from 'js-yaml';
import { stringify } from 'yaml';

export type KObject = Record<string, any> & {
  apiVersion: string;
  kind: string;
  metadata: Record<string, any>;
};
export interface PackageData {
  addon: KObject;
  bundles: KObject[];
  resourceError?: string;
}
export interface CatalogItem {
  id: string;
  name: string;
  description?: string;
  version: string;
  maintainer?: string;
  lastUpdate?: string;
  document?: string;
  addonUrl?: string;
  addonResourceUrl?: string;
  scope?: string;
}
// Use only explicit Kubernetes ranges in catalog titles. The addon version
// itself (for example v3.2.0) says nothing about Kubernetes compatibility.
export function catalogVersionMatch(
  title: string,
  clusterVersion?: string,
): boolean | undefined {
  const current = /^v?(\d{1,4})\.(\d{1,4})(?:\.\d+)?(?:[-+].*)?$/i.exec(
    clusterVersion?.trim() ?? '',
  );
  if (!current || typeof title !== 'string') return;
  const range =
    /(?:^|[^\da-z])(?:k8s|kubernetes)\s*(?:(>=|≥)\s*)?v?(\d{1,4})\.(\d{1,4})(?:\s*[-~–—至]\s*v?(\d{1,4})\.(\d{1,4}))?(?=$|[\s）),，])/i.exec(
      title,
    );
  if (!range || Boolean(range[1]) === Boolean(range[4])) return;
  const version = (major?: string, minor?: string) =>
    Number(major) * 10_000 + Number(minor);
  const actual = version(current[1], current[2]);
  const min = version(range[2], range[3]);
  const max = range[1] ? Infinity : version(range[4], range[5]);
  if (min > max) return;
  return actual >= min && actual <= max;
}

export interface Target {
  name: string;
  namespace: string;
  initialPort: number | string;
  initialPath: string;
  protocol: 'http' | 'https';
}
export const addonGroup = 'kuboard.cn';
export const addonVersion = `${addonGroup}/v1`;
export const groups = [addonGroup, 'kubuddy.cn'] as const;
export const pointLabels = {
  cluster: '集群',
  namespace: '命名空间',
  node: '节点',
  workload: '工作负载',
  pod: 'Pod',
  container: '容器',
};
export const phaseNames: Record<string, string> = {
  LOADED: '待配置',
  PREPARED: '待安装',
  'PRE-INSTALLED': '已预安装',
  INSTALLED: '待初始化',
  READY: '已启用',
  DISABLED: '已停用',
};
export const ownerKey = 'addons.kubuddy.cn/owner';
export const inventoryKey = 'addons.kubuddy.cn/inventory';
export const official = 'https://addons.kuboard.cn/v4/repository.json';
export function dns(value: unknown, single = false): string {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > (single ? 63 : 253) ||
    value
      .split('.')
      .some(
        (p) =>
          !p || p.length > 63 || !/^[a-z0-9](?:[-a-z0-9]*[a-z0-9])?$/.test(p),
      ) ||
    (single && value.includes('.'))
  )
    throw new Error(`无效的资源名称或命名空间 ${String(value)}`);
  return value;
}
export function info(a: any) {
  return a?.spec?.info ?? a?.spec ?? {};
}
export function phase(a: any): string {
  return a?.status?.status ?? 'LOADED';
}
export function api(a: KObject) {
  const group = a.apiVersion.split('/', 1)[0];
  if (group !== addonGroup && group !== 'kubuddy.cn')
    throw new Error('无法识别套件 API 组');
  const prefix = group === addonGroup ? 'kuboard' : 'kubuddy';
  return {
    group,
    resource: `${prefix}addons`,
    bundle: `${prefix}addonresources`,
  };
}
export function collection(
  group: string,
  resource: string,
  namespace?: string,
) {
  const scope = namespace ? `namespaces/${dns(namespace, true)}/` : '';
  return `/apis/${dns(group)}/v1/${scope}${dns(resource, true)}`;
}
export function objectPath(a: KObject, bundle = false) {
  const { group, resource, bundle: b } = api(a);
  return `${collection(
    group,
    bundle ? b : resource,
    a.metadata.namespace,
  )}/${dns(a.metadata.name)}`;
}
export function crds() {
  return ['KuboardAddon', 'KuboardAddonResource'].map((kind) => {
    const singular = kind.toLowerCase();
    const plural = `${singular}s`;
    return {
      apiVersion: 'apiextensions.k8s.io/v1',
      kind: 'CustomResourceDefinition',
      metadata: { name: `${plural}.${addonGroup}` },
      spec: {
        group: addonGroup,
        scope: 'Namespaced',
        names: { kind, plural, singular },
        versions: [
          {
            name: 'v1',
            served: true,
            storage: true,
            schema: {
              openAPIV3Schema: {
                type: 'object',
                'x-kubernetes-preserve-unknown-fields': true,
              },
            },
          },
        ],
      },
    };
  });
}
export function documents(src: string): KObject[] {
  if (src.length > 16 * 1024 * 1024) throw new Error('套件文件超过 16 MiB');
  const result: KObject[] = [];
  // Some v4 bundles wrap a double-quoted additionalStep at the parent's indentation.
  // Keep duplicate-key rejection and bound alias expansion before traversing objects.
  const seen = new WeakSet<object>();
  let aliases = 0;
  let remaining = 1_000_000;
  function check(node: any, depth = 0) {
    if (depth > 100 || --remaining < 0) throw new Error('套件结构超出限制');
    if (!node || typeof node !== 'object') return;
    if (seen.has(node) && ++aliases > 100) throw new Error('套件引用超出限制');
    seen.add(node);
    for (const v of Object.values(node)) check(v, depth + 1);
  }
  let continued = false;
  if (/^ {2}(?:additionalStep|initialize): "/m.test(src))
    src = src
      .split('\n')
      .map((line) => {
        const extend = continued && /^ {2}\S/.test(line);
        continued =
          (continued || /^ {2}(?:additionalStep|initialize): "/.test(line)) &&
          line.trimEnd().endsWith('\\');
        return extend ? `  ${line}` : line;
      })
      .join('\n');
  loadAll(
    src,
    (v: unknown) => {
      if (v === null || v === undefined) return;
      const doc = v as KObject;
      check(doc);
      if (!doc.kind || !doc.apiVersion)
        throw new Error('每个对象必须声明 apiVersion 和 kind');
      if (doc.kind === 'List') result.push(...doc.items);
      else result.push(doc);
    },
    { schema: JSON_SCHEMA },
  );
  return result;
}
export function segment(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > 253 ||
    !/^[a-zA-Z0-9_:.-]+$/.test(value) ||
    value === '.' ||
    value === '..'
  )
    throw new Error('资源名不能作为路径参数');
  return value;
}
export function encodeDocs(objects: unknown[]) {
  return objects
    .map((x) => stringify(x, { lineWidth: 0, aliasDuplicateObjects: false }))
    .join('---\n');
}
export function template(
  name: string,
  namespace: string,
  title: string,
  version: string,
  maintainer: string,
  description: string,
  manifests: string,
) {
  const metadata = { namespace: dns(namespace, true), name: dns(name) };
  const addon = {
    apiVersion: addonVersion,
    kind: 'KuboardAddon',
    metadata: { ...metadata },
    spec: {
      scope: namespace === 'kuboard' ? 'Cluster' : 'Namespace',
      extensions: [],
      info: {
        id: name,
        name: title || name,
        maintainer,
        version,
        description,
        lastUpdate: new Date().toISOString().slice(0, 10),
      },
    },
    status: { status: 'LOADED' },
  };
  const bundle = {
    apiVersion: addonVersion,
    kind: 'KuboardAddonResource',
    metadata: { ...metadata },
    k8sYamls: { 'install.yaml': manifests },
    parameters: [],
    initResources: {},
    lifecycleHandler: { install: ['install.yaml'] },
  };
  return { addon, bundles: [bundle] };
}
export function validatePackage(
  objects: KObject[],
  ns: string,
  entry?: CatalogItem,
): PackageData {
  const defs = objects.filter((d) => d.kind === 'KuboardAddon');
  const bundles = objects.filter((d) => d.kind === 'KuboardAddonResource');
  if (
    defs.length !== 1 ||
    bundles.length === 0 ||
    objects.length !== 1 + bundles.length ||
    objects.some((o) => o.apiVersion !== addonVersion)
  )
    throw new Error(
      '请选择一份 KuboardAddon 和对应的 KuboardAddonResource 文件',
    );
  const addon = defs[0];
  if (!addon) throw new Error('缺少套件定义');
  const name = dns(entry?.id ?? addon.metadata?.name);
  if (!addon.spec) throw new Error('缺少套件 spec');
  const namespace = dns(ns || addon.metadata?.namespace, true);
  addon.metadata = { namespace, name };
  addon.spec.info = { ...addon.spec.info, ...entry, id: name };
  addon.spec.scope = entry?.scope ?? addon.spec.scope ?? 'Cluster';
  addon.spec.extensions ??= [];
  addon.status = { status: 'LOADED' };
  const primary = bundles.find((d) => d.metadata?.name === name);
  if (!primary) throw new Error('套件 ID 与主资源包名称不一致');
  const names = [name, ...(primary.extraBundles ?? [])];
  if (new Set(names).size !== names.length || names.length !== bundles.length)
    throw new Error('附加资源包列表不匹配');
  const ordered = names.map((id) => {
    const b = bundles.find((o) => o.metadata?.name === id);
    if (!b || !Array.isArray(b.lifecycleHandler?.install) || !b.k8sYamls)
      throw new Error(`缺少安装资源包 ${String(id)}`);
    b.metadata = { namespace, name: dns(id) };
    for (const key of b.lifecycleHandler.install)
      if (typeof b.k8sYamls[key] !== 'string')
        throw new TypeError(`缺少安装清单 ${key}`);
    return b;
  });
  return { addon, bundles: ordered };
}
// Kuboard injects the cluster name before rendering Grafana URLs. Always
// re-bind on import so an exported package cannot point back to its source.
export function bindClusterParameter(pkg: PackageData, clusterName: string) {
  const main = pkg.bundles[0];
  if (!main) return;
  const key = 'KUBERNETES_CLUSTER';
  const params = main.parameters ?? [];
  if (!Array.isArray(params)) throw new TypeError('套件参数列表格式错误');
  const used =
    params.some((p) => p.name === key) ||
    pkg.bundles.some((b) =>
      Object.values(b.k8sYamls ?? {}).some(
        (s) => typeof s === 'string' && s.includes(`\${KUBERNETES_CLUSTER}`),
      ),
    );
  if (!used) return;
  if (!clusterName || /[\\/?#\p{Cc}]/u.test(clusterName))
    throw new Error('无法识别当前集群名称');
  main.parameters = [
    {
      name: key,
      value: clusterName,
      default: clusterName,
      required: true,
      type: 'string',
      description: '当前集群名称，用于套件中的代理链接',
    },
    ...params.filter((p) => p.name !== key),
  ];
}
// policy/v1beta1 interprets an empty selector as matching no pods.
// Leaving it empty in policy/v1 would instead select every pod in the namespace.
function normalizeDisruptionBudget(
  obj: KObject,
  onConverted?: (name: string) => void,
) {
  if (obj.apiVersion !== 'policy/v1beta1' || obj.kind !== 'PodDisruptionBudget')
    return;
  const selector = obj.spec?.selector;
  if (selector && typeof selector === 'object' && !Array.isArray(selector)) {
    const empty = Object.entries(selector).every(([key, value]) => {
      if (key === 'matchLabels') {
        return (
          value === null ||
          (typeof value === 'object' &&
            !Array.isArray(value) &&
            Object.keys(value).length === 0)
        );
      }
      if (key === 'matchExpressions')
        return value === null || (Array.isArray(value) && value.length === 0);
      return false;
    });
    if (empty) {
      obj.spec = { ...obj.spec };
      delete obj.spec.selector;
    }
  }
  obj.apiVersion = 'policy/v1';
  onConverted?.(obj.metadata.name);
}

export function renderPackage(
  pkg: PackageData,
  stage: 'all' | 'install' | 'pre',
  origin: string,
  onBudgetConverted?: (name: string) => void,
) {
  const params = pkg.bundles[0]?.parameters ?? [];
  const objects: KObject[] = [];
  for (const bundle of pkg.bundles) {
    if (
      stage !== 'all' &&
      Boolean(bundle.isPreInstallScript) !== (stage === 'pre')
    )
      continue;
    for (const file of bundle.lifecycleHandler.install) {
      let text = String(bundle.k8sYamls[file]);
      for (const p of params) {
        const value = String(p.value ?? p.default ?? '');
        if (p.required && !value.trim()) throw new Error(`请填写 ${p.name}`);
        if (p.type === 'integer' && value && !/^-?\d+$/.test(value))
          throw new Error(`${p.name} 需要整数`);
        if (p.type === 'boolean' && !['false', 'true'].includes(value))
          throw new Error(`${p.name} 需要布尔值`);
        text = text.replaceAll(`\${${p.name}}`, () => value);
      }
      for (const obj of documents(
        text.replaceAll('http://kuboard-hostname:port', () => origin),
      )) {
        segment(obj.metadata?.name);
        if (
          !/^[a-zA-Z][a-zA-Z0-9]*$/.test(obj.kind) ||
          !/^([a-z0-9.-]+\/)?v\d+((alpha|beta)\d+)?$/.test(obj.apiVersion)
        )
          throw new Error(`无效 API 类型 ${obj.kind}`);
        if (obj.metadata.namespace) dns(obj.metadata.namespace, true);
        normalizeDisruptionBudget(obj, onBudgetConverted);
        objects.push(obj);
      }
    }
  }
  return objects;
}
export function targetFor(config: any, url: string, ns: string): Target {
  const p = config?.kuboardProxy ?? config?.kubuddyProxy ?? config;
  const protocol = String(p?.protocol || 'http').replace(/[:/]+$/, '');
  const initialPort =
    typeof p?.port === 'string' && /^[a-z][a-z0-9-]{0,14}$/.test(p.port)
      ? (p.port as string)
      : Number(p?.port);
  if (
    (typeof initialPort === 'number' &&
      (!Number.isInteger(initialPort) ||
        initialPort < 1 ||
        initialPort > 65_535)) ||
    !['http', 'https'].includes(protocol)
  )
    throw new Error('代理目标协议或端口无效');
  const name = dns(p.service || p.name, true);
  const namespace = dns(p.namespace || ns, true);
  const initialPath =
    url.replace(
      /^\/k8s-proxy\/[^/]+\/api\/v1\/namespaces\/[^/]+\/services\/[^/]+\/proxy(?=\/|$)/,
      '',
    ) || '/';
  if (
    !/^\/(?!\/)/.test(initialPath) ||
    /\\|\p{Cc}|(?:^|\/)(?:\.|%2e){1,2}(?:[/?#]|$)/iu.test(initialPath)
  )
    throw new Error('快捷链接必须是服务内的绝对路径');
  return {
    name,
    namespace,
    initialPort,
    initialPath,
    protocol: protocol as Target['protocol'],
  };
}
export function httpsUrl(text: string, sameOrigin?: string) {
  const url = new URL(text);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (sameOrigin && url.origin !== sameOrigin)
  )
    throw new Error('请使用与目录同源的 HTTPS 文件地址');
  return url;
}
export async function readPublic(url: URL) {
  const res = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`仓库请求失败 HTTP ${res.status}`);
  if (Number(res.headers.get('content-length')) > 16 * 1024 * 1024)
    throw new Error('文件超过 16 MiB');
  const reader = res.body?.getReader();
  if (!reader) throw new Error('仓库没有返回文件内容');
  let length = 0;
  const text: string[] = [];
  const decoder = new TextDecoder('utf-8', { fatal: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 16 * 1024 * 1024) {
        await reader.cancel();
        throw new Error('文件超过 16 MiB');
      }
      text.push(decoder.decode(value, { stream: true }));
    }
    text.push(decoder.decode());
    return text.join('');
  } finally {
    reader.releaseLock();
  }
}
export async function downloadPackage(
  entry: CatalogItem,
  repo: string,
  namespace: string,
) {
  const origin = httpsUrl(repo).origin;
  const parts = await Promise.all(
    [entry.addonUrl, entry.addonResourceUrl].map((s) =>
      readPublic(httpsUrl(s || '', origin)),
    ),
  );
  return validatePackage(
    parts.flatMap((x) => documents(x)),
    namespace,
    entry,
  );
}
