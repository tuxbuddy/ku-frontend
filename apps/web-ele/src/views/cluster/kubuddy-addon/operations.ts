import type { KObject, PackageData } from './model';

import { selectNamespace } from '#/api/core/cluster';
import {
  k8sDeletePath,
  k8sGetPath,
  k8sPatchPath,
  k8sPostPath,
  k8sPutPath,
} from '#/api/core/k8s';
import { requestClient } from '#/api/request';

import {
  addonGroup,
  addonVersion,
  api,
  collection,
  crds,
  dns,
  groups,
  inventoryKey,
  objectPath,
  ownerKey,
  phase,
  renderPackage,
  segment,
} from './model';

type Progress = (step: string) => void;
type Saved = {
  apiVersion: string;
  kind: string;
  name: string;
  namespace?: string;
  resource: string;
  uid: string;
};
export const describe = (e: any): string =>
  e?.response?.data?.message || e?.message || String(e);
export const missing = (e: any) =>
  Number(e?.response?.status ?? e?.status ?? e?.code) === 404;
export async function optional(cluster: string, path: string): Promise<any> {
  const res = await requestClient.request<any>(
    `/k8s-api/${encodeURIComponent(cluster)}${path}`,
    {
      method: 'get',
      responseReturn: 'raw',
      validateStatus: (s: number) => s === 404 || (s >= 200 && s < 300),
    },
  );
  return res.status === 404 ? undefined : res.data;
}
export async function listAddons(cluster: string, ns?: string) {
  const issues: string[] = [];
  const result: KObject[] = [];
  let supported = false;
  for (const group of groups) {
    const resource = group === addonGroup ? 'kuboardaddons' : 'kubuddyaddons';
    try {
      const visible = ns
        ? [{ name: ns }]
        : await selectNamespace({
            clusterId: cluster,
            fallbackToLive: true,
            authApiGroup: group,
            authResource: resource,
            authVerb: 'list',
          });
      if (!visible?.length) {
        if (group === groups[0])
          issues.push('没有可读取套件的命名空间，可指定已授权的命名空间重试');
        continue;
      }
      const queue = visible.flatMap((x) => (x.name ? [x.name] : []));
      // A missing resource type is cluster-wide. Inspect the remaining namespaces only when served.
      const first = queue.includes('kuboard') ? 'kuboard' : queue[0];
      if (!first) continue;
      queue.splice(queue.indexOf(first), 1);
      const load = async (namespace: string) => {
        const data = await optional(
          cluster,
          collection(group, resource, namespace),
        );
        if (!data) return false;
        supported = true;
        for (const row of data.items ?? []) result.push(row);
        return true;
      };
      if (!(await load(first))) continue;
      await Promise.all(
        Array.from({ length: Math.min(4, queue.length) }, async () => {
          while (queue.length > 0) {
            const name = queue.shift();
            if (!name) break;
            try {
              await load(name);
            } catch (error) {
              issues.push(`${name} · ${describe(error)}`);
            }
          }
        }),
      );
    } catch (error) {
      issues.push(`${group} · ${describe(error)}`);
    }
  }
  return {
    items: result.toSorted((x, y) =>
      x.metadata.name.localeCompare(y.metadata.name),
    ),
    issues,
    supported,
  };
}
// These checks drive the UI only. Each Kubernetes operation is authorized
// independently by the API, including the resources inside an installation.
export async function addonAccess(cluster: string, addon: KObject) {
  const { group, resource, bundle } = api(addon);
  const ns = addon.metadata.namespace;
  const allowed = async (kind: string, verb: string) => {
    const rows = await selectNamespace({
      clusterId: cluster,
      checkNamespace: ns,
      fallbackToLive: true,
      authApiGroup: group,
      authResource: kind,
      authVerb: verb,
    });
    return !!rows?.some((row) => row.name === ns);
  };
  const [update, edit, remove, removeBundle] = await Promise.all([
    allowed(resource, 'update'),
    allowed(bundle, 'update'),
    allowed(resource, 'delete'),
    allowed(bundle, 'delete'),
  ]);
  return { update, edit: update && edit, remove: remove && removeBundle };
}

export async function readPackage(
  cluster: string,
  namespace: string,
  name: string,
  preferred?: string,
): Promise<PackageData> {
  for (const group of groups) {
    if (
      preferred &&
      (preferred === addonGroup || preferred === 'kubuddy.cn') &&
      group !== preferred
    )
      continue;
    const a = await optional(
      cluster,
      `${collection(
        group,
        group === addonGroup ? 'kuboardaddons' : 'kubuddyaddons',
        namespace,
      )}/${dns(name)}`,
    );
    if (!a) continue;
    let b;
    try {
      b = await optional(cluster, objectPath(a, true));
    } catch (error) {
      return { addon: a, bundles: [], resourceError: describe(error) };
    }
    if (!b)
      return {
        addon: a,
        bundles: [],
        resourceError:
          '未找到套件资源包。可查看已装套件的快捷入口，请先补齐资源包再管理安装。',
      };
    const bundles = [b];
    try {
      for (const extra of b.extraBundles ?? []) {
        bundles.push(
          await k8sGetPath(
            cluster,
            `${collection(group, api(a).bundle, namespace)}/${dns(extra)}`,
          ),
        );
      }
    } catch (error) {
      return {
        addon: a,
        bundles: [],
        resourceError: `读取附加包失败 · ${describe(error)}`,
      };
    }
    return { addon: a, bundles };
  }
  throw new Error('未找到套件定义，请检查命名空间、名称和 CRD');
}
async function waitForCRD(cluster: string, path: string, initial: KObject) {
  let current: KObject | undefined = initial;
  for (let n = 0; n < 30; n++) {
    const conditions = current?.status?.conditions ?? [];
    if (
      conditions.some(
        (x: any) => x.type === 'NamesAccepted' && x.status === 'False',
      )
    )
      throw new Error(`CRD 名称冲突 ${path}`);
    if (current?.metadata.deletionTimestamp)
      throw new Error(`CRD 正在删除 ${path}`);
    if (
      conditions.some(
        (x: any) => x.type === 'Established' && x.status === 'True',
      )
    )
      return;
    await new Promise((resolve) => setTimeout(resolve, 500));
    current = await optional(cluster, path);
  }
  throw new Error(`CRD 尚未就绪，请稍后重试 ${path}`);
}

export async function bootstrap(
  cluster: string,
  namespace: string,
  log: Progress,
) {
  dns(namespace, true);
  for (const def of crds()) {
    const base = '/apis/apiextensions.k8s.io/v1/customresourcedefinitions';
    const path = `${base}/${def.metadata.name}`;
    let current = await optional(cluster, path);
    if (!current) {
      log(`注册 ${def.metadata.name}`);
      current = await k8sPostPath(cluster, base, def);
    }
    await waitForCRD(cluster, path, current);
  }
  if (!(await optional(cluster, `/api/v1/namespaces/${namespace}`))) {
    log(`创建命名空间 ${namespace}`);
    await k8sPostPath(cluster, '/api/v1/namespaces', {
      apiVersion: 'v1',
      kind: 'Namespace',
      metadata: { name: namespace },
    });
  }
}
function safeMeta(obj: KObject) {
  return {
    namespace: dns(obj.metadata.namespace, true),
    name: dns(obj.metadata.name),
  };
}
export async function importPackage(
  cluster: string,
  pkg: PackageData,
  log: Progress,
) {
  const { addon, bundles } = pkg;
  if (await optional(cluster, objectPath(addon)))
    throw new Error('套件已存在，请从已安装列表进入');
  const created: { path: string; uid: string }[] = [];
  try {
    for (const b of [...bundles.toReversed(), addon]) {
      const path = objectPath(b, b !== addon);
      log(`创建 ${b.kind} / ${b.metadata.name}`);
      const obj = await k8sPostPath(
        cluster,
        path.slice(0, path.lastIndexOf('/')),
        { ...b, metadata: safeMeta(b) },
      );
      if (obj?.metadata?.uid) created.push({ path, uid: obj.metadata.uid });
    }
  } catch (error) {
    for (const obj of created.toReversed()) {
      try {
        await k8sDeletePath(cluster, obj.path, obj.uid);
      } catch (error_) {
        log(`需要人工检查 ${obj.path} ${describe(error_)}`);
      }
    }
    throw error;
  }
}
function base(version: string) {
  if (!/^([a-z0-9.-]+\/)?v\d+((alpha|beta)\d+)?$/.test(version))
    throw new Error('无效版本');
  return (version.includes('/') ? '/apis/' : '/api/') + version;
}
function pathFor(ref: Omit<Saved, 'uid'>) {
  const scope = ref.namespace ? `/namespaces/${dns(ref.namespace, true)}` : '';
  return `${base(ref.apiVersion)}${scope}/${dns(ref.resource, true)}/${encodeURIComponent(segment(ref.name))}`;
}
function inventory(a: KObject): Saved[] {
  const list = JSON.parse(a.metadata.annotations?.[inventoryKey] ?? '[]');
  if (!Array.isArray(list) || list.some((x) => !x?.uid))
    throw new Error('套件资源记录损坏，已阻止写操作');
  return list;
}
async function patch(cluster: string, pkg: PackageData, change: any) {
  const a = pkg.addon;
  if (!a.metadata.uid || !a.metadata.resourceVersion)
    throw new Error('请重新读取套件版本');
  pkg.addon = await k8sPatchPath(cluster, objectPath(a), {
    ...change,
    metadata: {
      ...change.metadata,
      resourceVersion: a.metadata.resourceVersion,
      uid: a.metadata.uid,
    },
  });
}
export async function transition(
  cluster: string,
  pkg: PackageData,
  next: string,
) {
  const allowed: Record<string, string[]> = {
    LOADED: ['PREPARED'],
    PREPARED: ['PREPARED', 'PRE-INSTALLED', 'INSTALLED'],
    'PRE-INSTALLED': ['INSTALLED', 'PREPARED'],
    INSTALLED: ['READY', 'PREPARED'],
    READY: ['DISABLED', 'PREPARED'],
    DISABLED: ['READY', 'PREPARED'],
  };
  if (!allowed[phase(pkg.addon)]?.includes(next))
    throw new Error('请先完成上一阶段');
  await patch(cluster, pkg, { status: { status: next } });
}
export async function saveParameters(cluster: string, pkg: PackageData) {
  const b = pkg.bundles[0];
  if (!b) throw new Error('缺少套件资源包');
  if (
    !['LOADED', 'PREPARED'].includes(phase(pkg.addon)) ||
    inventory(pkg.addon).length > 0
  )
    throw new Error('请完成卸载后再修改参数');
  renderPackage(pkg, 'all', location.origin);
  pkg.bundles[0] = await k8sPutPath(cluster, objectPath(b, true), b);
  await transition(cluster, pkg, 'PREPARED');
}
export async function install(
  cluster: string,
  pkg: PackageData,
  pre: boolean,
  log: Progress,
) {
  const hasPre = pkg.bundles.some((x) => x.isPreInstallScript);
  if (phase(pkg.addon) !== (!pre && hasPre ? 'PRE-INSTALLED' : 'PREPARED'))
    throw new Error('安装状态已改变，请刷新');
  const objects = renderPackage(pkg, pre ? 'pre' : 'install', location.origin);
  if (objects.length === 0 && (!hasPre || pre)) throw new Error('安装清单为空');
  const discovery = new Map<string, any[]>();
  const owned = inventory(pkg.addon);
  const uid = pkg.addon.metadata.uid;
  if (!uid) throw new Error('无法识别套件 UID');
  for (const obj of objects) {
    const version = obj.apiVersion;
    if (!discovery.has(version)) {
      const result = await k8sGetPath(cluster, base(version));
      discovery.set(version, result.resources);
    }
    const kind = discovery
      .get(version)
      ?.find((x) => x.kind === obj.kind && !x.name.includes('/'));
    if (!kind)
      throw new Error(
        `集群未提供 ${version} / ${obj.kind}，请检查 CRD 是否就绪`,
      );
    const namespace = kind.namespaced
      ? obj.metadata.namespace || pkg.addon.metadata.namespace
      : undefined;
    const ref = {
      apiVersion: version,
      kind: obj.kind,
      resource: kind.name,
      namespace,
      name: obj.metadata.name,
    };
    const path = pathFor(ref);
    const prior = await optional(cluster, path);
    const record = owned.find((x) => pathFor(x) === path);
    const isCRD =
      obj.kind === 'CustomResourceDefinition' &&
      version.startsWith('apiextensions.k8s.io/');
    if (prior) {
      if (
        prior.metadata?.annotations?.[ownerKey] === uid &&
        (!record || record.uid === prior.metadata.uid)
      ) {
        log(`继续已创建的 ${path}`);
        if (record) {
          if (isCRD) await waitForCRD(cluster, path, prior);
          continue;
        }
      } else if (['CustomResourceDefinition', 'Namespace'].includes(obj.kind)) {
        if (isCRD) await waitForCRD(cluster, path, prior);
        log(`保留已有公共资源 ${path}`);
        continue;
      } else throw new Error(`同名资源不属于当前套件，停止安装 ${path}`);
    }
    if (!prior) {
      log(`创建 ${path}`);
      if (namespace) obj.metadata.namespace = namespace;
      obj.metadata.annotations = {
        ...obj.metadata.annotations,
        [ownerKey]: uid,
      };
      delete obj.status;
    }
    const result =
      prior ??
      (await k8sPostPath(cluster, path.slice(0, path.lastIndexOf('/')), obj));
    if (!result.metadata?.uid) throw new Error(`未收到资源 UID ${path}`);
    if (record) record.uid = result.metadata.uid;
    else owned.push({ ...ref, uid: result.metadata.uid });
    await patch(cluster, pkg, {
      metadata: { annotations: { [inventoryKey]: JSON.stringify(owned) } },
    });
    if (isCRD) await waitForCRD(cluster, path, result);
  }
  await transition(cluster, pkg, pre ? 'PRE-INSTALLED' : 'INSTALLED');
}
export function uninstallPreview(a: KObject) {
  return inventory(a)
    .toReversed()
    .map((x) => ({
      ...x,
      path: pathFor(x),
      retain: [
        'CustomResourceDefinition',
        'Namespace',
        'PersistentVolume',
        'PersistentVolumeClaim',
        'StorageClass',
      ].includes(x.kind),
    }));
}
export async function uninstall(
  cluster: string,
  pkg: PackageData,
  log: Progress,
) {
  const list = uninstallPreview(pkg.addon);
  if (list.length === 0)
    throw new Error('无可验证的安装记录，不能自动卸载外部资源');
  for (const item of list) {
    if (item.retain) {
      log(`保留存储或公共资源 ${item.path}`);
      continue;
    }
    const current = await optional(cluster, item.path);
    if (!current) continue;
    if (
      current.kind !== item.kind ||
      current.metadata.uid !== item.uid ||
      current.metadata.annotations?.[ownerKey] !== pkg.addon.metadata.uid
    )
      throw new Error(`资源归属已变更，停止删除 ${item.path}`);
    log(`卸载 ${item.path}`);
    await k8sDeletePath(cluster, item.path, item.uid);
  }
  await patch(cluster, pkg, {
    metadata: { annotations: { [inventoryKey]: null } },
    status: { status: 'PREPARED' },
  });
}
export async function deleteDefinition(cluster: string, pkg: PackageData) {
  if (
    pkg.resourceError ||
    !['LOADED', 'PREPARED'].includes(phase(pkg.addon)) ||
    inventory(pkg.addon).length > 0
  )
    throw new Error('请先卸载已安装的资源');
  for (const b of [...pkg.bundles.toReversed(), pkg.addon]) {
    if (!b.metadata.uid) throw new Error('缺少资源 UID');
    await k8sDeletePath(
      cluster,
      objectPath(b, b !== pkg.addon),
      b.metadata.uid,
    );
  }
}
export async function readiness(cluster: string, pkg: PackageData) {
  const statuses: { message: string; name: string; ready: boolean }[] = [];
  for (const item of inventory(pkg.addon)) {
    if (
      !['DaemonSet', 'Deployment', 'Job', 'Pod', 'StatefulSet'].includes(
        item.kind,
      )
    )
      continue;
    const obj = await k8sGetPath(cluster, pathFor(item));
    const st = obj.status ?? {};
    const wanted =
      item.kind === 'DaemonSet'
        ? st.desiredNumberScheduled
        : item.kind === 'Job'
          ? (obj.spec?.completions ?? 1)
          : (obj.spec?.replicas ?? 1);
    const ready =
      item.kind === 'Pod'
        ? st.conditions?.some(
            (c: any) => c.type === 'Ready' && c.status === 'True',
          )
        : item.kind === 'Job'
          ? st.conditions?.some(
              (c: any) => c.type === 'Complete' && c.status === 'True',
            )
          : (st.readyReplicas ?? st.numberReady ?? 0) >= wanted;
    statuses.push({
      name: item.name,
      ready: Boolean(
        ready &&
        !obj.metadata.deletionTimestamp &&
        obj.metadata.uid === item.uid,
      ),
      message:
        st.phase ??
        `${item.kind} · ${
          st.readyReplicas ?? st.numberReady ?? st.succeeded ?? 0
        } / ${wanted}`,
    });
  }
  for (const labels of pkg.bundles[0]?.lifecycleHandler
    ?.checkPodStatusByLabels ?? []) {
    const selector = Object.entries(labels)
      .map(([k, v]) => `${k}=${String(v)}`)
      .join(',');
    const pods = await k8sGetPath(
      cluster,
      `/api/v1/namespaces/${dns(
        pkg.addon.metadata.namespace,
        true,
      )}/pods?labelSelector=${encodeURIComponent(selector)}`,
    );
    if (!pods.items?.length)
      statuses.push({ name: selector, ready: false, message: '等待 Pod' });
    for (const pod of pods.items ?? [])
      statuses.push({
        name: pod.metadata.name,
        ready: Boolean(
          !pod.metadata.deletionTimestamp &&
          pod.status?.conditions?.some(
            (x: any) => x.type === 'Ready' && x.status === 'True',
          ),
        ),
        message: pod.status?.phase,
      });
  }
  return statuses;
}

export function portable(pkg: PackageData) {
  return [pkg.addon, ...pkg.bundles].map((obj) => {
    const copy: KObject = { ...obj, metadata: safeMeta(obj) };
    delete copy.status;
    return copy;
  });
}

export async function saveDeveloper(
  cluster: string,
  pkg: PackageData,
  updated: PackageData,
  log: Progress,
) {
  if (
    pkg.addon.apiVersion !== addonVersion ||
    !['LOADED', 'PREPARED'].includes(phase(pkg.addon)) ||
    inventory(pkg.addon).length > 0
  )
    throw new Error('只能编辑未安装的原版套件');
  const next = [...updated.bundles, updated.addon];
  const old = [...pkg.bundles, pkg.addon];
  if (
    old.length !== next.length ||
    old.some(
      (x, i) =>
        x.metadata.name !== next[i]?.metadata.name ||
        x.kind !== next[i]?.kind ||
        x.metadata.namespace !== next[i]?.metadata.namespace,
    )
  )
    throw new Error('在线编辑不能更换 ID、命名空间、资源类型或增删资源包');
  const replaced: { before: KObject; path: string; version: string }[] = [];
  try {
    for (const [i, source] of old.entries()) {
      const path = objectPath(source, source !== pkg.addon);
      log(`保存 ${source.kind} / ${source.metadata.name}`);
      const result = await k8sPutPath(cluster, path, {
        ...next[i],
        metadata: source.metadata,
      });
      replaced.push({
        path,
        before: source,
        version: result.metadata.resourceVersion,
      });
    }
  } catch (error) {
    for (const { path, before, version } of replaced.toReversed()) {
      try {
        await k8sPutPath(cluster, path, {
          ...before,
          metadata: { ...before.metadata, resourceVersion: version },
        });
      } catch (error_) {
        log(`版本已变更，请手动核对 ${path} · ${describe(error_)}`);
      }
    }
    throw error;
  }
}

// Adoption is explicit, requires a matching identity and current version, and
// never claims existing storage, cluster-wide objects, or other owners' data.
export async function externalResources(cluster: string, pkg: PackageData) {
  const items: (Saved & {
    eligible: boolean;
    path: string;
    version: string;
  })[] = [];
  const discovered = new Map<string, any[]>();
  const manifest = renderPackage(pkg, 'all', location.origin);
  for (const obj of manifest) {
    if (!discovered.has(obj.apiVersion)) {
      const result = await k8sGetPath(cluster, base(obj.apiVersion));
      discovered.set(obj.apiVersion, result.resources);
    }
    const resource = discovered
      .get(obj.apiVersion)
      ?.find((x) => x.kind === obj.kind && !x.name.includes('/'));
    if (!resource) continue;
    const namespace = resource.namespaced
      ? obj.metadata.namespace || pkg.addon.metadata.namespace
      : undefined;
    const ref = {
      apiVersion: obj.apiVersion,
      kind: obj.kind,
      resource: resource.name,
      namespace,
      name: obj.metadata.name,
    };
    const path = pathFor(ref);
    const live = await optional(cluster, path);
    if (!live) continue;
    const labels = obj.metadata.labels ?? {};
    const matching = Object.entries(labels).some(
      ([k, v]) => v && live.metadata.labels?.[k] === v,
    );
    const owner = live.metadata.annotations?.[ownerKey];
    const eligible =
      namespace === pkg.addon.metadata.namespace &&
      !['PersistentVolumeClaim', 'VolumeSnapshot'].includes(obj.kind) &&
      live.kind === obj.kind &&
      !live.metadata.ownerReferences?.length &&
      (!owner || owner === pkg.addon.metadata.uid) &&
      matching;
    items.push({
      ...ref,
      path,
      uid: live.metadata.uid,
      version: live.metadata.resourceVersion,
      eligible,
    });
  }
  return items;
}
export async function adopt(
  cluster: string,
  pkg: PackageData,
  selected: Awaited<ReturnType<typeof externalResources>>,
  log: Progress,
) {
  const owned = inventory(pkg.addon);
  for (const item of selected) {
    if (
      !item.eligible ||
      !item.uid ||
      !item.version ||
      item.path !== pathFor(item)
    )
      throw new Error(`无法接管 ${item.path}`);
    if (owned.some((x) => x.uid === item.uid)) continue;
    await k8sPatchPath(cluster, item.path, {
      metadata: {
        uid: item.uid,
        resourceVersion: item.version,
        annotations: { [ownerKey]: pkg.addon.metadata.uid },
      },
    });
    log(`已记录 ${item.path}`);
    const { name, uid, resource, kind, apiVersion, namespace } = item;
    owned.push({ name, uid, resource, kind, apiVersion, namespace });
    await patch(cluster, pkg, {
      metadata: { annotations: { [inventoryKey]: JSON.stringify(owned) } },
    });
  }
}
