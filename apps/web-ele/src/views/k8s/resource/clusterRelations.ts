import type { GraphEdge, GraphNode } from '../resourceMap/graph';

import { buildEdges, toNode } from '../resourceMap/graph';
import { kindToResource } from './detailHelpers';

type Get = (path: string) => Promise<any>;
const core = 'v1';
const storage = 'storage.k8s.io/v1';
const rbac = 'rbac.authorization.k8s.io/v1';
const network = 'networking.k8s.io/v1';
const snap = 'snapshot.storage.k8s.io/v1';
const pageSize = 200;
const maxNodes = 300;
function path(apiVersion: string, resource: string, namespace = '', name = '') {
  const prefix = apiVersion.includes('/') ? '/apis/' : '/api/';
  if (
    [
      ...apiVersion.split('/'),
      resource,
      namespace || 'cluster',
      name || 'all',
    ].some((x) => !/^[\w][-a-z0-9._:]*$/i.test(x))
  )
    throw new Error('资源标识无效');
  const scope = namespace ? `/namespaces/${encodeURIComponent(namespace)}` : '';
  const item = name ? `/${encodeURIComponent(name)}` : '';
  return `${prefix}${apiVersion}${scope}/${resource}${item}`;
}

// Traverse explicit references or well-known reverse indexes. Never fetch an
// entire namespace's Secrets or implicitly follow a link to another cluster.
export async function clusterRelations(
  cluster: string,
  object: any,
  resource: string,
  depth: number,
  get: Get,
) {
  const center = toNode({ data: object }, resource, cluster);
  if (!center) throw new Error('当前对象没有 UID');
  const nodes = new Map<string, GraphNode>([[center.id, center]]);
  const failed = new Set<string>();
  const links: GraphEdge[] = [];
  let truncated = false;
  const kind = center.kind;
  const name = center.label;
  let remaining = 25;
  const seen = new Map<string, any>();
  async function fetch(url: string, source: string) {
    if (seen.has(url)) return seen.get(url);
    if (remaining <= 0 || nodes.size >= maxNodes) {
      truncated = true;
      return;
    }
    remaining--;
    try {
      const result = await get(url);
      seen.set(url, result);
      return result;
    } catch {
      failed.add(source);
    }
  }
  function add(
    anchor: GraphNode,
    raw: any,
    id: string,
    category: string,
    label: string,
  ) {
    if (nodes.size >= maxNodes) {
      truncated = true;
      return;
    }
    const item = toNode({ data: raw }, id, cluster);
    if (!item || anchor.id === item.id) return;
    nodes.set(item.id, item);
    links.push({
      id: `${anchor.id}->${item.id}`,
      source: anchor.id,
      target: item.id,
      label,
      category,
    });
    return item;
  }
  async function one(
    anchor: GraphNode,
    version: string,
    id: string,
    ns: string,
    target: string,
    category: string,
    label: string,
  ) {
    if (!target) return;
    const obj = await fetch(path(version, id, ns, target), id);
    if (obj?.metadata?.name === target && (obj.metadata.namespace || '') === ns)
      return add(anchor, obj, id, category, label);
  }
  async function list(
    anchor: GraphNode,
    version: string,
    id: string,
    ns: string,
    kindName: string,
    label: string,
    category: string,
    match: (data: any) => boolean,
    field = '',
  ) {
    const hits: GraphNode[] = [];
    let cursor = '';
    const root = path(version, id, ns);
    do {
      const query = new URLSearchParams({ limit: String(pageSize) });
      if (field) query.set('fieldSelector', field);
      if (cursor) query.set('continue', cursor);
      const page = await fetch(`${root}?${query.toString()}`, id);
      if (!page) break;
      for (const row of page.items || []) {
        if ((ns && row.metadata?.namespace !== ns) || !match(row)) continue;
        const node = add(
          anchor,
          {
            ...row,
            kind: row.kind || kindName,
            apiVersion: row.apiVersion || version,
          },
          id,
          category,
          label,
        );
        if (node) hits.push(node);
      }
      cursor = String(page.metadata?.continue || '');
      if (cursor && (!remaining || nodes.size >= maxNodes)) {
        truncated = true;
        break;
      }
    } while (cursor);
    return hits;
  }
  async function claim(anchor: GraphNode) {
    const ref = anchor.kubeObject.spec?.claimRef;
    if (!ref?.namespace || !ref.name) return;
    const pvc = await one(
      anchor,
      core,
      'persistentvolumeclaims',
      ref.namespace,
      ref.name,
      'storage',
      '绑定 PVC',
    );
    if (pvc && ref.uid && ref.uid !== pvc.id) {
      nodes.delete(pvc.id);
      links.pop();
      failed.add('PVC UID 不一致');
      return;
    }
    if (pvc && kind === 'PersistentVolume' && depth > 1)
      await list(
        pvc,
        core,
        'pods',
        ref.namespace,
        'Pod',
        '挂载 PVC',
        'storage',
        (o) =>
          o.spec?.volumes?.some(
            (v: any) => v.persistentVolumeClaim?.claimName === ref.name,
          ),
      );
  }
  async function subjects(binding: GraphNode) {
    for (const subject of binding.kubeObject.subjects || []) {
      const ns = subject.namespace || binding.namespace;
      if (subject.kind === 'ServiceAccount' && ns)
        await one(
          binding,
          core,
          'serviceaccounts',
          ns,
          subject.name,
          'rbac',
          '绑定服务账号',
        );
    }
  }
  const fromSpec = (key: string) => (row: any) => row.spec?.[key] === name;
  switch (kind) {
    case 'APIService':
    case 'MutatingWebhookConfiguration':
    case 'ValidatingWebhookConfiguration': {
      for (const ref of [
        object.spec?.service,
        ...(object.webhooks || []).map((x: any) => x.clientConfig?.service),
      ]) {
        if (ref?.namespace)
          await one(
            center,
            core,
            'services',
            ref.namespace,
            ref.name,
            'reference',
            '后端服务',
          );
      }
      break;
    }
    case 'ClusterRole': {
      const matches = (o: any) =>
        o.roleRef?.kind === 'ClusterRole' && o.roleRef?.name === name;
      const clusterBindings = await list(
        center,
        rbac,
        'clusterrolebindings',
        '',
        'ClusterRoleBinding',
        '集群角色绑定',
        'rbac',
        matches,
      );
      const rbs = await list(
        center,
        rbac,
        'rolebindings',
        '',
        'RoleBinding',
        '名称空间角色绑定',
        'rbac',
        matches,
      );
      if (depth > 1)
        for (const b of [...clusterBindings, ...rbs]) await subjects(b);
      break;
    }
    case 'ClusterRoleBinding': {
      if (object.roleRef?.kind === 'ClusterRole')
        await one(
          center,
          rbac,
          'clusterroles',
          '',
          object.roleRef.name,
          'rbac',
          '引用集群角色',
        );
      await subjects(center);
      break;
    }
    case 'CSIDriver':
      await list(
        center,
        storage,
        'storageclasses',
        '',
        'StorageClass',
        '提供存储',
        'storage',
        (o) => o.provisioner === name,
      );
      break;
    case 'CSINode':
      await one(center, core, 'nodes', '', name, 'storage', '所属节点');
      break;
    case 'CustomResourceDefinition': {
      const spec = object.spec || {};
      const version = spec.versions?.find(
        (x: any) => x.storage && x.served,
      )?.name;
      if (version && spec.names?.plural && spec.names.kind)
        await list(
          center,
          `${spec.group}/${version}`,
          spec.names.plural,
          '',
          spec.names.kind,
          '自定义资源实例',
          'reference',
          () => true,
        );
      break;
    }
    case 'GatewayClass':
      await list(
        center,
        'gateway.networking.k8s.io/v1',
        'gateways',
        '',
        'Gateway',
        '使用网关类',
        'gateway',
        fromSpec('gatewayClassName'),
      );
      break;
    case 'IngressClass':
      await list(
        center,
        network,
        'ingresses',
        '',
        'Ingress',
        '使用入口类',
        'reference',
        (o) =>
          (o.spec?.ingressClassName ??
            o.metadata?.annotations?.['kubernetes.io/ingress.class']) === name,
      );
      break;
    case 'Namespace': {
      for (const [version, id, k] of [
        [core, 'pods', 'Pod'],
        [core, 'services', 'Service'],
        ['apps/v1', 'deployments', 'Deployment'],
        ['apps/v1', 'statefulsets', 'StatefulSet'],
        ['apps/v1', 'daemonsets', 'DaemonSet'],
        ['batch/v1', 'jobs', 'Job'],
        [network, 'ingresses', 'Ingress'],
        [core, 'persistentvolumeclaims', 'PersistentVolumeClaim'],
        [core, 'serviceaccounts', 'ServiceAccount'],
        [rbac, 'rolebindings', 'RoleBinding'],
        [core, 'resourcequotas', 'ResourceQuota'],
        [core, 'limitranges', 'LimitRange'],
      ] as const) {
        await list(
          center,
          version,
          id,
          name,
          k,
          '名称空间内资源',
          'reference',
          () => true,
        );
      }
      break;
    }
    case 'Node': {
      const pods = await list(
        center,
        core,
        'pods',
        '',
        'Pod',
        '运行 Pod',
        'reference',
        fromSpec('nodeName'),
        `spec.nodeName=${name}`,
      );
      if (depth > 1) {
        for (const ns of new Set(pods.map((x) => x.namespace))) {
          const pod = pods.find((x) => x.namespace === ns);
          if (pod && ns)
            await one(
              pod,
              core,
              'namespaces',
              '',
              ns,
              'reference',
              '所属名称空间',
            );
        }
      }
      break;
    }
    case 'PersistentVolume': {
      await claim(center);
      await one(
        center,
        storage,
        'storageclasses',
        '',
        object.spec?.storageClassName,
        'storage',
        '存储类',
      );
      break;
    }
    case 'PriorityClass':
    case 'RuntimeClass':
      await list(
        center,
        core,
        'pods',
        '',
        'Pod',
        '应用调度配置',
        'reference',
        fromSpec(
          kind === 'RuntimeClass' ? 'runtimeClassName' : 'priorityClassName',
        ),
      );
      break;
    case 'StorageClass': {
      const pvs = await list(
        center,
        core,
        'persistentvolumes',
        '',
        'PersistentVolume',
        '提供存储卷',
        'storage',
        fromSpec('storageClassName'),
      );
      await list(
        center,
        core,
        'persistentvolumeclaims',
        '',
        'PersistentVolumeClaim',
        '使用存储类',
        'storage',
        fromSpec('storageClassName'),
      );
      if (depth > 1) for (const pv of pvs) await claim(pv);
      break;
    }
    case 'VolumeAttachment':
      await one(
        center,
        core,
        'nodes',
        '',
        object.spec?.nodeName,
        'storage',
        '挂载节点',
      );
      await one(
        center,
        core,
        'persistentvolumes',
        '',
        object.spec?.source?.persistentVolumeName,
        'storage',
        '挂载卷',
      );
      break;
    case 'VolumeSnapshotClass':
      await list(
        center,
        snap,
        'volumesnapshots',
        '',
        'VolumeSnapshot',
        '使用快照类',
        'storage',
        fromSpec('volumeSnapshotClassName'),
      );
      break;
    case 'VolumeSnapshotContent': {
      const ref = object.spec?.volumeSnapshotRef;
      if (ref?.namespace)
        await one(
          center,
          snap,
          'volumesnapshots',
          ref.namespace,
          ref.name,
          'storage',
          '卷快照',
        );
      break;
    }
  }
  for (const own of object.metadata?.ownerReferences || []) {
    if (own.apiVersion && own.kind)
      await one(
        center,
        own.apiVersion,
        kindToResource(own.kind),
        '',
        own.name,
        'owner',
        '属主',
      );
  }
  const all = [...nodes.values()];
  const edges = new Map<string, GraphEdge>();
  // Same-named service accounts and claims may coexist across namespaces.
  // Only the explicit references above bind these cluster-scoped objects.
  for (const edge of [
    ...links,
    ...buildEdges(all.filter((n) => n.namespace)),
  ]) {
    const key = [edge.source, edge.target]
      .toSorted((a, b) => a.localeCompare(b))
      .join('/');
    if (!edges.has(key)) edges.set(key, edge);
  }
  return {
    nodes: all,
    edges: [...edges.values()],
    failed: [...failed],
    truncated,
  };
}
