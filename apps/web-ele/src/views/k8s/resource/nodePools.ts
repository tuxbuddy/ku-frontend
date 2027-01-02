import type { NodeRequestOnNode } from '#/api/core/cluster-cache-ext';

import { podEffective } from './nodeDetail';
import { parseQuantity } from './quantity';

export interface PoolSource {
  id: string;
  nodes: any[];
  requests?: NodeRequestOnNode[];
  source: string;
}
export function liveRequests(pods: any[]) {
  const result = new Map<string, NodeRequestOnNode>();
  for (const pod of pods) {
    const nodeName = pod.spec?.nodeName;
    if (!nodeName || ['Failed', 'Succeeded'].includes(pod.status?.phase))
      continue;
    const rec = result.get(nodeName) ?? {
      nodeName,
      podCount: 0,
      cpuRequestMilli: 0,
      memoryRequestByte: 0,
    };
    const req = podEffective(pod);
    const overhead = pod.spec?.overhead;
    rec.podCount++;
    rec.cpuRequestMilli += Math.round(
      (req.cpu + parseQuantity(overhead?.cpu)) * 1000,
    );
    rec.memoryRequestByte += req.mem + parseQuantity(overhead?.memory);
    result.set(nodeName, rec);
  }
  return [...result.values()];
}
function emptyPool(id: string, label: string, source: string, known: boolean) {
  return {
    id,
    label,
    source,
    known,
    names: [] as string[],
    ready: 0,
    schedulable: 0,
    cpu: 0,
    memory: 0,
    pods: 0,
    requestedCpu: 0,
    requestedMemory: 0,
    podCount: 0,
  };
}
export function nodePools(sources: PoolSource[], key: string) {
  const result = [];
  for (const { id, nodes, requests, source } of sources) {
    const index = new Map(requests?.map((x) => [x.nodeName, x]));
    const pools = new Map<string, ReturnType<typeof emptyPool>>();
    for (const node of nodes) {
      const name = node.metadata?.name;
      if (!name || node.metadata?.deletionTimestamp) continue;
      const labels = node.metadata.labels || {};
      const label = key
        ? Object.hasOwn(labels, key)
          ? labels[key] || '（标签值为空）'
          : '（无此标签）'
        : '全部节点';
      const pool = pools.get(label) ?? emptyPool(id, label, source, !!requests);
      const alloc = node.status?.allocatable ?? {};
      const req = index.get(name);
      pool.names.push(name);
      if (
        node.status?.conditions?.some(
          (c: any) => c.type === 'Ready' && c.status === 'True',
        )
      ) {
        pool.ready++;
        if (!node.spec?.unschedulable) pool.schedulable++;
      }
      pool.cpu += parseQuantity(alloc.cpu);
      pool.memory += parseQuantity(alloc.memory);
      pool.pods += parseQuantity(alloc.pods);
      pool.requestedCpu += Number(req?.cpuRequestMilli || 0) / 1000;
      pool.requestedMemory += Number(req?.memoryRequestByte || 0);
      pool.podCount += Number(req?.podCount || 0);
      pools.set(label, pool);
    }
    result.push(...pools.values());
  }
  return result.toSorted(
    (a, b) => a.id.localeCompare(b.id) || a.label.localeCompare(b.label),
  );
}
