import type { CopyIssue } from './objectCopy';

import {
  buildCopyObject,
  defaultCopyName,
  resolveKind,
  validateName,
} from './objectCopy';

export interface CopySource {
  clusterId: string;
  namespace: string;
  resource: string;
  name: string;
  apiVersion: string;
  uid?: string;
  targetName?: string;
  targetCluster?: string;
  targetNamespace?: string;
  annotateSource?: boolean;
}
export interface RelatedGroup {
  source: CopySource;
  workload: any;
  services: any[];
  ingresses: any[];
  targetName: string;
  serviceNames: Record<string, string>;
  ingressNames: Record<string, string>;
  hosts: Record<string, string>;
}
export interface CopyStep {
  cluster: string;
  collection: string;
  object: Record<string, any>;
  warnings: string[];
}
export function sourcePath(s: CopySource) {
  const expected = ['cronjobs', 'jobs'].includes(s.resource)
    ? 'batch/v1'
    : 'apps/v1';
  if (
    !supportsRelations(s.resource) ||
    s.apiVersion !== expected ||
    !s.clusterId ||
    [s.namespace, s.name].some((x) => !/^[a-z0-9][-a-z0-9.]*$/.test(x))
  )
    throw new Error('工作负载标识或版本无效');
  return `/apis/${expected}/namespaces/${encodeURIComponent(s.namespace)}/${
    s.resource
  }/${encodeURIComponent(s.name)}`;
}
export function supportsRelations(resource: string) {
  return [
    'cronjobs',
    'daemonsets',
    'deployments',
    'jobs',
    'replicasets',
    'statefulsets',
  ].includes(resource);
}
function templateOf(raw: any) {
  return raw?.spec?.jobTemplate?.spec?.template ?? raw?.spec?.template;
}
function matches(selector: any, labels: any) {
  return (
    selector &&
    Object.keys(selector).length > 0 &&
    Object.entries(selector).every(([k, v]) => labels?.[k] === v)
  );
}
function backends(x: any) {
  const spec = x.spec ?? {};
  return [
    spec.defaultBackend,
    spec.backend,
    ...(spec.rules ?? []).flatMap(
      (rule: any) => rule.http?.paths?.map((p: any) => p.backend) ?? [],
    ),
  ].filter(Boolean);
}
function backendName(x: any) {
  return x?.service?.name ?? x?.serviceName;
}
function replicaName(value: string) {
  const name = defaultCopyName(value).name;
  return name.length <= 63
    ? name
    : `${name.slice(0, 55).replace(/[-.]+$/, '')}-copy`;
}
function rename(original: string, oldName: string, next: string) {
  return original === oldName
    ? next
    : original.includes(oldName)
      ? original.replace(oldName, () => next)
      : replicaName(original);
}
export function discoverRelated(
  source: CopySource,
  workload: any,
  services: any[],
  ingresses: any[],
): RelatedGroup {
  if (
    !supportsRelations(source.resource) ||
    workload.apiVersion !== source.apiVersion ||
    workload.metadata.namespace !== source.namespace ||
    workload.metadata.name !== source.name ||
    (source.uid && workload.metadata.uid !== source.uid)
  )
    throw new Error('工作负载已变更，请刷新列表');
  const labels = templateOf(workload)?.metadata?.labels;
  const related = services.filter(
    (x) =>
      x.metadata.namespace === source.namespace &&
      (matches(x.spec?.selector, labels) ||
        (source.resource === 'statefulsets' &&
          x.metadata.name === workload.spec?.serviceName)),
  );
  const names = new Set(related.map((x) => x.metadata.name));
  const links = ingresses.filter(
    (x) =>
      x.metadata.namespace === source.namespace &&
      backends(x).some((y) => names.has(backendName(y))),
  );
  const targetName = source.targetName || replicaName(source.name);
  const serviceNames = Object.fromEntries(
    related.map((x) => [
      x.metadata.name,
      rename(x.metadata.name, source.name, targetName),
    ]),
  );
  const ingressNames = Object.fromEntries(
    links.map((x) => [
      x.metadata.name,
      rename(x.metadata.name, source.name, targetName),
    ]),
  );
  const hosts = Object.fromEntries(
    links.flatMap((x) =>
      (x.spec?.rules ?? [])
        .filter((v: any) => v.host)
        .map((v: any) => [
          v.host,
          v.host.startsWith('*.')
            ? `*.copy.${v.host.slice(2)}`
            : `copy-${v.host}`,
        ]),
    ),
  );
  return {
    source,
    workload,
    services: related,
    ingresses: links,
    targetName,
    serviceNames,
    ingressNames,
    hosts,
  };
}
export function copyPlan(
  groups: RelatedGroup[],
  includeServices: boolean,
  includeIngresses: boolean,
) {
  const steps: CopyStep[] = [];
  const unique = new Set<string>();
  for (const group of groups) {
    const {
      source,
      workload,
      services,
      ingresses,
      targetName,
      serviceNames,
      ingressNames,
      hosts,
    } = group;
    const cluster = source.targetCluster || source.clusterId;
    const ns = source.targetNamespace || source.namespace;
    const same = source.namespace === ns && cluster === source.clusterId;
    function create(raw: any, resource: string, name: string) {
      const kind = resolveKind(raw, resource);
      if (
        !name ||
        validateName(name, kind) ||
        (same && name === raw.metadata.name)
      )
        throw new Error(`请检查 ${kind} 的目标名称 ${name || ''}`);
      const id = [cluster, ns, resource, name].join('/');
      if (unique.has(id))
        throw new Error(`多个副本使用相同目标，请分别设置名称 ${id}`);
      unique.add(id);
      const issues: CopyIssue[] = [];
      const apiVersion =
        resource === 'services'
          ? 'v1'
          : resource === 'ingresses'
            ? 'networking.k8s.io/v1'
            : source.apiVersion;
      const object = buildCopyObject(raw, {
        annotateSource: source.annotateSource !== false,
        clusterId: cluster,
        sourceClusterId: source.clusterId,
        sourceName: raw.metadata.name,
        sourceNamespace: source.namespace,
        targetName: name,
        targetNamespace: ns,
        apiVersion,
        resource,
        kind,
        issues,
      });
      if (issues.some((x) => x.severity === 'danger'))
        throw new Error(`${kind} 包含不允许复制的配置`);
      const collection = `${
        (apiVersion.includes('/') ? '/apis/' : '/api/') + apiVersion
      }/namespaces/${encodeURIComponent(ns)}/${resource}`;
      return { cluster, collection, object, warnings: [] as string[] };
    }
    const ctrl = create(workload, source.resource, targetName);
    const pod = templateOf(ctrl.object);
    if (!pod) throw new Error('缺少 Pod 模板');
    pod.metadata ??= {};
    pod.metadata.labels ??= {};
    const labels = pod.metadata.labels;
    const selector = ctrl.object.spec?.selector;
    const isolate = (other: Record<string, string>) => {
      if (!same || !matches(other, labels)) return;
      const key = Object.keys(other)[0];
      if (!key) throw new Error('无法隔离空的选择器');
      const suffix =
        targetName.length <= 63 ? targetName : replicaName(targetName);
      if (labels[key] === suffix)
        throw new Error(`无法隔离标签 ${key}，请更换目标名称`);
      labels[key] = suffix;
      if (selector?.matchLabels && Object.hasOwn(selector.matchLabels, key))
        selector.matchLabels[key] = suffix;
      if (ctrl.object.metadata.labels?.[key] === other[key])
        ctrl.object.metadata.labels[key] = suffix;
      ctrl.warnings.push(`已隔离标签 ${key}=${suffix}`);
    };
    isolate(workload.spec?.selector?.matchLabels);
    for (const item of services) isolate(item.spec?.selector);
    if (selector?.matchExpressions?.length)
      ctrl.warnings.push('选择器含表达式，请核对新旧工作负载匹配范围');
    if ((pod.spec?.volumes ?? []).some((x: any) => x.persistentVolumeClaim))
      ctrl.warnings.push('沿用原 PVC 名称，请确认共享卷与访问模式');
    if (!same)
      ctrl.warnings.push('请确认目标命名空间已具备所需凭据、配置、账号与存储');
    if (includeServices) {
      for (const svc of services) {
        const old = svc.metadata.name;
        const item = create(
          { ...svc, apiVersion: 'v1', kind: 'Service' },
          'services',
          serviceNames[old] || '',
        );
        const spec = item.object.spec;
        if (svc.spec?.selector)
          spec.selector = Object.fromEntries(
            Object.keys(svc.spec.selector).map((k) => [k, labels[k]]),
          );
        if (spec.externalIPs?.length) {
          delete spec.externalIPs;
          item.warnings.push('已移除 externalIPs');
        }
        if (spec.type === 'LoadBalancer')
          item.warnings.push('将新建 LoadBalancer');
        if (ctrl.object.spec?.serviceName === old)
          ctrl.object.spec.serviceName = item.object.metadata.name;
        steps.push(item);
      }
    }
    steps.push(ctrl);
    if (!includeServices || !includeIngresses) continue;
    for (const ingress of ingresses) {
      const item = create(
        {
          ...ingress,
          apiVersion: 'networking.k8s.io/v1',
          kind: 'Ingress',
        },
        'ingresses',
        ingressNames[ingress.metadata.name] || '',
      );
      for (const backend of backends(item.object)) {
        const name = backendName(backend);
        if (name && Object.hasOwn(serviceNames, name)) {
          if (backend.service) backend.service.name = serviceNames[name];
          else backend.serviceName = serviceNames[name];
        } else if (name) item.warnings.push(`保留其他后端 ${name}`);
      }
      for (const rule of item.object.spec.rules ?? []) {
        if (rule.host) {
          const next = hosts[rule.host];
          if (!next || (same && next === rule.host))
            throw new Error(`请为 ${rule.host} 设置新域名`);
          rule.host = next;
        } else item.warnings.push('无域名路由可能与现有入口冲突');
      }
      for (const tls of item.object.spec.tls ?? []) {
        if (tls.hosts)
          tls.hosts = tls.hosts.map((host: string) => hosts[host] || host);
        if (tls.secretName)
          item.warnings.push(`请确认 TLS 密文 ${tls.secretName} 覆盖新域名`);
      }
      steps.push(item);
    }
  }
  return steps;
}
