import { describe, expect, it } from 'vitest';

import { diagnosticSnapshot } from '#/utils/diagnostics-snapshot';
import { authorityOptions, copyRules } from '#/views/auth/roles/copyRules';

import { clusterRelations } from '../clusterRelations';
import { liveRequests, nodePools } from '../nodePools';
import { copyPlan, discoverRelated, sourcePath } from '../relatedCopy';
import { restoreCandidate, revisionYaml, snapshotOf } from '../revision';

const source = {
  apiVersion: 'apps/v1',
  resource: 'deployments',
  namespace: 'ns',
  name: 'web',
  uid: 'id',
  clusterId: 'dev',
};
const metadata = {
  namespace: 'ns',
  name: 'web',
  uid: 'id',
  resourceVersion: '3',
};
const workload = {
  kind: 'Deployment',
  apiVersion: 'apps/v1',
  metadata,
  status: { foo: 1 },
  spec: {
    selector: { matchLabels: { track: 'old' } },
    template: {
      metadata: { labels: { track: 'old', service: 'v1' } },
      spec: { containers: [{ name: 'nginx', image: 'sample' }] },
    },
  },
};
const service = {
  kind: 'Service',
  metadata: { ...metadata, name: 'front' },
  spec: {
    clusterIP: '10.0.0.1',
    selector: { service: 'v1' },
    ports: [{ port: 80, nodePort: 31_000 }],
  },
};
const ingress = {
  kind: 'Ingress',
  metadata: { ...metadata, name: 'ing' },
  spec: {
    rules: [
      {
        host: 'example.com',
        http: { paths: [{ backend: { service: { name: 'front' } } }] },
      },
    ],
    tls: [{ hosts: ['example.com'], secretName: 'tls' }],
  },
};
describe('关联资源复制', () => {
  it('isolates overlapping selectors, strips allocated ports and rewrites TLS and service refs', () => {
    const g = discoverRelated(
      source,
      workload,
      [
        service,
        { ...service, metadata: { namespace: 'elsewhere', name: 'not-here' } },
      ],
      [ingress],
    );
    g.serviceNames.front = 'edge';
    const steps = copyPlan([g], true, true);
    if (!steps[0] || !steps[1] || !steps[2])
      throw new Error('关联复制应包含 Service、工作负载和 Ingress');
    expect(steps.map((s) => s.object.kind)).toEqual([
      'Service',
      'Deployment',
      'Ingress',
    ]);
    const labels = steps[1].object.spec.template.metadata.labels;
    expect(labels.track).not.toBe('old');
    expect(steps[1].object.spec.selector.matchLabels.track).toBe(labels.track);
    expect(labels.service).not.toBe('v1');
    expect(steps[0].object.spec.selector.service).toBe(labels.service);
    expect(steps[0].object.spec.clusterIP).toBeUndefined();
    expect(steps[0].object.spec.ports[0].nodePort).toBeUndefined();
    expect(
      steps[2].object.spec.rules[0].http.paths[0].backend.service.name,
    ).toBe('edge');
    expect(steps[2].object.spec.tls[0].hosts).toEqual(['copy-example.com']);
    expect(workload.spec.template.metadata.labels.service).toBe('v1');
    expect(steps[1].object.status).toBeUndefined();
    expect(steps[1].object.metadata.uid).toBeUndefined();
  });
  it('rejects stale IDs, duplicate target names and invalid collection paths', () => {
    expect(() =>
      discoverRelated({ ...source, uid: 'other' }, workload, [], []),
    ).toThrow(/已变更/i);
    expect(() => sourcePath({ ...source, apiVersion: '../v1' })).toThrow(
      /标识/i,
    );
    const g = discoverRelated(source, workload, [service], [ingress]);
    expect(() => copyPlan([g, g], true, true)).toThrow(/多个副本/i);
    g.hosts['example.com'] = 'example.com';
    expect(() => copyPlan([g], true, true)).toThrow(/新域名/i);
    expect(copyPlan([g], false, true)).toHaveLength(1);
  });
  it('binds headless statefulset services and crosses namespaces without adopting service fields', () => {
    const group = discoverRelated(
      {
        ...source,
        resource: 'statefulsets',
        targetNamespace: 'prod',
        targetCluster: 'target',
      },
      {
        ...workload,
        kind: 'StatefulSet',
        spec: { ...workload.spec, serviceName: 'front' },
      },
      [{ ...service, spec: { clusterIP: 'None' } }],
      [],
    );
    const steps = copyPlan([group], true, false);
    if (!steps[0] || !steps[1])
      throw new Error('关联复制应包含 Service 和工作负载');
    expect(steps[0].object.spec.clusterIP).toBe('None');
    expect(steps[1].object.spec.serviceName).toBe(
      steps[0].object.metadata.name,
    );
    expect(steps[1].collection).toBe(
      '/apis/apps/v1/namespaces/prod/statefulsets',
    );
    expect(steps[1].cluster).toBe('target');
  });
});
describe('修订与排障', () => {
  it('preserves UID, locks and finalizers and drops status when restoring', () => {
    const current = {
      ...workload,
      metadata: {
        ...metadata,
        resourceVersion: '6',
        finalizers: ['keep'],
        annotations: { new: 'yes' },
      },
    };
    const result = restoreCandidate(current, workload);
    expect(result.metadata.resourceVersion).toBe('6');
    expect(result.metadata.finalizers).toEqual(['keep']);
    expect(result.status).toBeUndefined();
    expect(result.metadata.annotations).toEqual({});
    expect(() =>
      restoreCandidate(current, {
        ...workload,
        metadata: { ...metadata, uid: 'old' },
      }),
    ).toThrow(/UID/i);
    const event = {
      metadata: {},
      spec: { verb: 'update' },
      status: { status: 200, response: JSON.stringify(workload) },
    };
    expect(snapshotOf(event)).toEqual(workload);
    expect(() =>
      snapshotOf({
        ...event,
        status: { ...event.status, url: '/apis/apps?dryRun=All' },
      }),
    ).toThrow(/快照/i);
    expect(() =>
      snapshotOf({
        ...event,
        status: {
          ...event.status,
          response: JSON.stringify({ ...workload, kind: 'Secret' }),
        },
      }),
    ).toThrow(/密文/i);
    expect(
      revisionYaml({
        ...workload,
        spec: { env: [{ name: 'PASSWORD', value: 'sensitive-value' }] },
      }),
    ).not.toContain('sensitive-value');
  });
  it('exports only known typed measures and never free-form evidence', () => {
    const value = 'customer.example.org';
    const data = diagnosticSnapshot(
      {
        platform: {
          version: 'v1.2.3',
          instanceId: value,
          database: { host: value, active: 3, pending: value },
        },
        clusters: [{ name: value }],
        findings: [
          {
            severity: 'critical',
            id: 'sync-task-failed',
            message: value,
            evidence: { token: value, ageSeconds: 3 },
          },
          { id: value, severity: value },
        ],
        webSocket: { upgradeLostSampleHeaders: { Authorization: value } },
      },
      88,
    );
    expect(data).not.toContain(value);
    expect(JSON.parse(data).platform.database).toEqual({ active: 3 });
    expect(data).toContain('sync-task-failed');
  });
  it('never grants extra verbs or carries cross-scope wildcard permissions', () => {
    const rules = [
      { apiGroup: 'apps', resource: 'deployments', verbs: ['get', 'delete'] },
      { apiGroup: '*', resource: '*', verbs: ['*'] },
    ];
    const options = authorityOptions(
      [
        {
          key: 'x',
          title: 'nodes',
          apiGroup: 'api',
          resource: 'nodes',
          verbs: ['get', 'create'],
          scopeType: 'cluster',
        },
      ],
      'cluster',
    );
    expect(copyRules(rules, true, [], {}).results).toEqual(rules);
    expect(
      copyRules(rules, false, options, { 0: 'api/nodes', 1: 'api/nodes' })
        .results,
    ).toEqual([{ apiGroup: 'api', resource: 'nodes', verbs: ['get'] }]);
  });
});
describe('集群级资源', () => {
  it('aggregates effective requests per cluster without mixing unknown and zero', () => {
    const node = {
      metadata: { name: 'node1', labels: { pool: 'db' } },
      status: {
        conditions: [{ type: 'Ready', status: 'True' }],
        allocatable: { cpu: '2', memory: '3Gi', pods: '99' },
      },
    };
    const pod = {
      spec: {
        nodeName: 'node1',
        containers: [
          { resources: { requests: { cpu: '100m', memory: '5Mi' } } },
        ],
        overhead: { cpu: '1m' },
        initContainers: [{ resources: { requests: { cpu: '500m' } } }],
      },
    };
    const requests = liveRequests([
      pod,
      { ...pod, status: { phase: 'Succeeded' } },
    ]);
    const pools = nodePools(
      [
        { nodes: [node], id: 'a', requests, source: 'pods' },
        { nodes: [node], id: 'b', source: 'unavailable' },
      ],
      'pool',
    );
    expect(pools[0]).toMatchObject({
      podCount: 1,
      schedulable: 1,
      cpu: 2,
      ready: 1,
      requestedCpu: 0.501,
      requestedMemory: 5 * 1024 ** 2,
    });
    expect(pools[1]?.known).toBe(false);
  });
  it('uses a field selector for real nodes and follows only matched namespaces', async () => {
    const paths: string[] = [];
    const data = await clusterRelations(
      'a',
      { kind: 'Node', metadata: { name: 'node', uid: 'n' } },
      'nodes',
      2,
      async (path) => {
        paths.push(path);
        if (path.includes('pods'))
          return {
            items: [
              { metadata, spec: { nodeName: 'node' } },
              {
                metadata: { name: 'no', uid: 'o' },
                spec: { nodeName: 'other' },
              },
            ],
          };
        return { kind: 'Namespace', metadata: { name: 'ns', uid: 'ns1' } };
      },
    );
    expect(paths[0]).toContain('spec.nodeName%3Dnode');
    expect(data.nodes.map((n) => n.id)).toEqual(['n', 'id', 'ns1']);
    expect(data.edges).toHaveLength(2);
  });
  it('only uses the PVC named in a PV binding and records incomplete reads', async () => {
    const pv = {
      kind: 'PersistentVolume',
      metadata: { name: 'pv', uid: 'volume' },
      spec: {
        claimRef: { namespace: 'ns', name: 'web', uid: 'id' },
        storageClassName: 'myclass',
      },
    };
    const data = await clusterRelations(
      'a',
      pv,
      'persistentvolumes',
      1,
      async (path) => {
        if (path === '/api/v1/namespaces/ns/persistentvolumeclaims/web')
          return { kind: 'PersistentVolumeClaim', metadata };
        throw new Error('unavailable');
      },
    );
    expect(data.failed).toContain('storageclasses');
    expect(data.edges[0]?.target).toBe('id');
  });
});
