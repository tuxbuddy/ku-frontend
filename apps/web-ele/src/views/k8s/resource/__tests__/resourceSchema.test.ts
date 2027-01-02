import { describe, expect, it } from 'vitest';

import { parseDetailTarget } from '../detailHelpers';
import {
  createSeed,
  dedicatedForms,
  formDefinitions,
  formFor,
  formGuard,
} from '../formDefinitions';
import { hasCreateForm, resolveResourceContext } from '../helpers';
import { hpaPatch } from '../hpaControl';
import {
  childField,
  emptyValue,
  hiddenField,
  lockedField,
  safeKey,
  schemaFor,
} from '../openApiForm';

describe('resource forms', () => {
  it('offers 45 entries with matching cluster and namespace routes', () => {
    expect(Object.keys(formDefinitions)).toHaveLength(45);
    expect(dedicatedForms.size).toBe(8);
    for (const [resource, d] of Object.entries(formDefinitions)) {
      expect(hasCreateForm(resource)).toBe(true);
      const path = `/k8s/:clusterId/${d.group || 'api'}/:version/${
        d.namespaced ? 'namespaces/:namespace/' : ''
      }${resource}`;
      const namespace = d.namespaced ? 'default' : '';
      const params = { clusterId: 'c1', version: d.version, namespace };
      const info = resolveResourceContext({
        path,
        matched: [{ path }],
        params,
      });
      expect(info).toMatchObject({ ...params, resource, apiGroup: d.group });
      const editPath = `${path
        .replace(':clusterId', 'c1')
        .replace(':version', () => d.version)
        .replace(':namespace', () => namespace)}/example/edit`;
      expect(parseDetailTarget(editPath)).toMatchObject({
        ...params,
        resource,
        apiGroup: d.group,
        name: 'example',
      });
      const obj = createSeed(resource, d.version, namespace);
      obj.metadata.name = 'example';
      if (resource === 'horizontalpodautoscalers')
        obj.spec.scaleTargetRef.name = 'demo';
      expect(() =>
        formGuard(obj, resource, namespace, d.version),
      ).not.toThrow();
      expect(formFor(resource, 'unrelated.test')).toBeUndefined();
    }
    expect(hasCreateForm('unknown')).toBe(false);
  });
  it('accepts positive quantities and rejects zero and malformed binary units', () => {
    const a = createSeed('horizontalpodautoscalers', 'v2', 'demo');
    a.metadata = {
      name: 'hpa',
      namespace: 'demo',
      uid: 'u',
      resourceVersion: '13',
    };
    a.spec.metrics[0].resource.target = {
      type: 'AverageValue',
      averageValue: '500m',
    };
    const update = (value: string) =>
      hpaPatch(a, { min: 1, max: 4 }, { index: 0, value });
    for (const value of ['1Gi', '2e3', '500m', '0.25', '1k', '10E'])
      expect(update(value).spec.metrics[0].resource.target.averageValue).toBe(
        value,
      );
    for (const value of ['0', '0.00m', '0e3', '2mi', '1ki', '2K'])
      expect(() => update(value)).toThrow(/数量值/);
  });

  it('preserves immutable identity and distinguishes HPA versions', () => {
    const a = createSeed('horizontalpodautoscalers', 'v2', 'demo');
    a.metadata = {
      name: 'hpa',
      namespace: 'demo',
      uid: 'u',
      resourceVersion: '13',
    };
    a.spec.scaleTargetRef.name = 'test';
    const patch = hpaPatch(a, { min: 1, max: 4 }, { index: 0, value: '90' });
    expect(patch.metadata.resourceVersion).toBe('13');
    expect(patch.spec.metrics[0].resource.target.averageUtilization).toBe(90);
    expect(a.spec.metrics[0].resource.target.averageUtilization).toBe(70);
    expect(() => hpaPatch(a, { min: 4, max: 2 })).toThrow(/副本数/);
    const b = createSeed('horizontalpodautoscalers', 'v1', 'demo');
    b.metadata = a.metadata;
    expect(
      hpaPatch(b, { min: 1, max: 3 }, { index: -1, value: '55' }).spec
        .targetCPUUtilizationPercentage,
    ).toBe(55);
    expect(() =>
      formGuard(
        { ...a, metadata: { ...a.metadata, uid: 'new' } },
        'horizontalpodautoscalers',
        'demo',
        'v2',
        a,
      ),
    ).toThrow(/对象标识/);
  });
  it('resolves schema references, nested required fields and metadata protection', () => {
    const d = {
      main: {
        type: 'object',
        properties: { spec: { $ref: '#/components/schemas/Spec' } },
        'x-kubernetes-group-version-kind': [
          { group: '', version: 'v1', kind: 'Pod' },
        ],
      },
      Spec: {
        type: 'object',
        required: ['list', 'count'],
        properties: {
          list: { type: 'array' },
          count: { type: 'integer', minimum: 1 },
        },
      },
    };
    const schema = schemaFor(d, '', 'Pod', 'v1');
    if (!schema) throw new Error('缺少 Pod schema');
    expect(emptyValue(childField(schema, 'spec', d), d)).toEqual({
      list: [],
      count: 1,
    });
    expect(hiddenField('metadata', 'managedFields')).toBe(true);
    expect(lockedField('deployments', 'spec.selector', true)).toBe(true);
    expect(safeKey('__proto__')).toBe(false);
  });
});
