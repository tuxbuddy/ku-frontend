import type { AuditEvent } from '#/api/core/audit';

import { stringify } from 'yaml';

type Manifest = Record<string, any>;
function isSnapshot(obj: any) {
  return (
    obj?.kind &&
    obj.apiVersion &&
    obj.metadata?.name &&
    obj.metadata.uid &&
    obj.metadata.resourceVersion
  );
}
export function snapshotOf(event: AuditEvent): Manifest {
  const status = event.status ?? {};
  if (
    !status.status ||
    status.status < 200 ||
    status.status >= 300 ||
    event.spec?.verb === 'delete' ||
    /[?&]dryRun=/i.test(status.url || '')
  ) {
    throw new Error('失败、删除或试算记录不能作为修订快照');
  }
  let parsed: any;
  try {
    parsed = JSON.parse(status.response || '');
  } catch {
    throw new Error('该审计记录没有完整的响应快照');
  }
  const obj = isSnapshot(parsed) ? parsed : parsed?.data;
  if (
    !isSnapshot(obj) ||
    obj.kind === 'Status' ||
    obj.kind === 'Scale' ||
    obj.metadata.deletionTimestamp
  )
    throw new Error('该记录不包含可恢复的完整资源');
  if (obj.kind === 'Secret') throw new Error('密文资源不支持从审计数据恢复');
  return obj;
}

function withoutRuntime(obj: Manifest) {
  const { status: _status, metadata, ...body } = obj;
  const { managedFields: _managed, selfLink: _self, ...identity } = metadata;
  return { ...body, metadata: identity };
}
const sensitive =
  /password|passphrase|credential|(?:api|access|private)[-_.]?key|token|secret|authorization|client-key-data|last-applied-configuration/i;
export function revisionYaml(obj: Manifest) {
  const data = withoutRuntime(obj);
  const printable = JSON.stringify(data, function (key, value) {
    if (
      (sensitive.test(key) ||
        (key === 'value' && sensitive.test(String(this?.name || '')))) &&
      value !== null &&
      value !== undefined
    )
      return '〈已隐藏〉';
    return value;
  });
  return stringify(JSON.parse(printable), { lineWidth: 120 });
}

// Only restore declared configuration. Keep the current UID, optimistic lock,
// finalizers, ownership and server-managed identity even if they changed since.
export function restoreCandidate(live: Manifest, revision: Manifest): Manifest {
  const after = revision.metadata;
  const before = live.metadata;
  if (
    !isSnapshot(live) ||
    !isSnapshot(revision) ||
    live.kind === 'Secret' ||
    live.kind !== revision.kind ||
    live.apiVersion !== revision.apiVersion ||
    before.uid !== after.uid ||
    before.name !== after.name ||
    (before.namespace || '') !== (after.namespace || '')
  ) {
    throw new Error('对象身份、版本或 UID 不一致，无法恢复');
  }
  if (before.deletionTimestamp || after.deletionTimestamp)
    throw new Error('不能恢复正在删除的对象');
  if (JSON.stringify(revision).includes('<redacted>'))
    throw new Error('历史快照已脱敏，不可用于恢复');
  const old = withoutRuntime(revision);
  const current = withoutRuntime(live);
  return {
    ...old,
    metadata: {
      ...current.metadata,
      labels: after.labels ?? {},
      annotations: after.annotations ?? {},
    },
  };
}
