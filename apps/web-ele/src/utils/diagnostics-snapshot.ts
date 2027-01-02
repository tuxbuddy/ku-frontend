import type { Diagnostics } from '#/api/core/diagnostics';

import { FINDING_TITLE } from './diagnostics-finding';

// Allowlist fields and scalar types. Unknown free text and nested data such as
// probe headers, action params, Kubernetes names, hostnames and URLs stay local.
function metrics(source: Record<string, unknown> = {}, keys: string[]) {
  const out: Record<string, boolean | number> = {};
  for (const key of keys) {
    const value = source?.[key];
    if (
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))
    )
      out[key] = value;
  }
  return out;
}
function status(value: unknown) {
  const text = String(value || '').toLowerCase();
  return [
    'critical',
    'degraded',
    'disabled',
    'error',
    'failed',
    'healthy',
    'info',
    'normal',
    'notready',
    'ok',
    'pending',
    'ready',
    'running',
    'success',
    'unhealthy',
    'warning',
  ].includes(text)
    ? text
    : 'unknown';
}
export function diagnosticSnapshot(
  report: Diagnostics,
  score: number,
  now = new Date(),
) {
  const platform = report.platform || {};
  const version = String(platform.version || '');
  return JSON.stringify(
    {
      format: 'kubuddy-diagnostics/v1',
      generatedAt: now.toISOString(),
      score,
      platform: {
        version: /^v?\d+\.\d+\.\d+(?:\.\d+)?$/.test(version)
          ? version
          : undefined,
        ...metrics(platform, [
          'uptimeSeconds',
          'schedulerLeader',
          'leaderLeaseTtlSeconds',
          'watchesHeld',
          'jvmHeapUsedBytes',
          'jvmHeapMaxBytes',
          'jvmThreadCount',
          'jvmProcessorCount',
          'sseConnections',
          'sseSubscriptions',
          'websocketConnections',
          'auditEventsWritten',
          'auditWritesInLastMinute',
        ]),
        database: metrics(platform.database, [
          'active',
          'idle',
          'max',
          'pending',
        ]),
      },
      webSocket: metrics(report.webSocket, [
        'upgradeLostCount',
        'handshakeRejectedCount',
        'plainRequestCount',
      ]),
      proxy: metrics(report.proxy, ['behindProxy']),
      probe: metrics(report.proxyProbe, [
        'reachedBackend',
        'upgradeForwarded',
        'authForwarded',
      ]),
      clusters: (report.clusters || []).map((c, index) => ({
        ref: `cluster-${index + 1}`,
        status: status(c?.status?.status ?? c?.healthStatus ?? c?.status),
        ...metrics(c, [
          'nodeCount',
          'cached',
          'cachedObjectCount',
          'syncTaskCount',
          'failedTaskCount',
          'fullSyncDurationMillis',
        ]),
      })),
      cacheResourceCount: report.cacheResources?.length || 0,
      findings: (report.findings || []).map((x) => ({
        id: Object.hasOwn(FINDING_TITLE, x.id) ? x.id : 'unknown',
        severity: status(x.severity),
        measures: metrics(x.evidence, [
          'failedCount',
          'total',
          'count',
          'max',
          'active',
          'ageSeconds',
          'durationSeconds',
          'thresholdSeconds',
          'pending',
          'idle',
          'durationMillis',
          'fullSyncDurationMillis',
          'lagSeconds',
          'retries',
          'retryCount',
          'lastStatus',
          'statusCode',
        ]),
      })),
    },
    null,
    2,
  );
}
