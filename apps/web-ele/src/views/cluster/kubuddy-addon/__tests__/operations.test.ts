import { afterEach, describe, expect, it, vi } from 'vitest';

import { inventoryKey, ownerKey, template } from '../model';
import {
  bootstrap,
  readiness,
  uninstall,
  uninstallPreview,
} from '../operations';

const { get, request, remove, post, patch } = vi.hoisted(() => ({
  get: vi.fn(),
  request: vi.fn(),
  remove: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
}));
vi.mock('#/api/core/cluster', () => ({ selectNamespace: vi.fn() }));
vi.mock('#/api/core/k8s', () => ({
  k8sGetPath: get,
  k8sDeletePath: remove,
  k8sPostPath: post,
  k8sPatchPath: patch,
  k8sPutPath: vi.fn(),
}));
vi.mock('#/api/request', () => ({ requestClient: { request } }));

function fixture(kind = 'Job', resource = 'jobs') {
  const pkg = template('demo', 'qa', 'Demo', '1', 'ops', '', '');
  const ref = {
    apiVersion: 'batch/v1',
    namespace: 'qa',
    resource,
    kind,
    name: 'task',
    uid: 'uid-1',
  };
  Object.assign(pkg.addon.metadata, {
    uid: 'pkg-1',
    resourceVersion: '2',
    annotations: { [inventoryKey]: JSON.stringify([ref]) },
  });
  return pkg;
}
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe('套件状态与资源归属', () => {
  it('waits for the main and secondary definitions before creating the namespace', async () => {
    vi.useFakeTimers();
    const waiting = {
      status: 200,
      data: { metadata: {}, status: { conditions: [] } },
    };
    const ready = {
      status: 200,
      data: {
        metadata: {},
        status: { conditions: [{ type: 'Established', status: 'True' }] },
      },
    };
    request
      .mockResolvedValueOnce(waiting)
      .mockResolvedValueOnce(ready)
      .mockResolvedValueOnce(ready)
      .mockResolvedValueOnce({ status: 404 });
    const boot = bootstrap('c', 'qa', vi.fn());
    await vi.advanceTimersByTimeAsync(499);
    expect(post).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await boot;
    expect(post).toHaveBeenCalledExactlyOnceWith('c', '/api/v1/namespaces', {
      apiVersion: 'v1',
      kind: 'Namespace',
      metadata: { name: 'qa' },
    });
  });
  it('stops on a CRD name collision before installing dependent resources', async () => {
    request.mockResolvedValue({
      status: 200,
      data: {
        metadata: {},
        status: { conditions: [{ type: 'NamesAccepted', status: 'False' }] },
      },
    });
    await expect(bootstrap('c', 'qa', vi.fn())).rejects.toThrow(/名称冲突/);
    expect(post).not.toHaveBeenCalled();
  });
  it('does not initialize on a partial job, a terminating job or a replacement', async () => {
    const pkg = fixture();
    const completed = {
      succeeded: 2,
      conditions: [{ type: 'Complete', status: 'True' }],
    };
    for (const [metadata, status, ready] of [
      [{ uid: 'uid-1' }, { succeeded: 1 }, false],
      [{ uid: 'uid-2' }, completed, false],
      [
        { uid: 'uid-1', deletionTimestamp: '2027-01-01T00:00:00Z' },
        completed,
        false,
      ],
      [{ uid: 'uid-1' }, completed, true],
    ]) {
      get.mockResolvedValueOnce({ metadata, status, spec: { completions: 2 } });
      const result = await readiness('c', pkg);
      expect(result[0]?.ready).toBe(ready);
    }
  });
  it('retains storage and shared definitions and rechecks identity on uninstall', async () => {
    for (const kind of [
      'Namespace',
      'StorageClass',
      'PersistentVolumeClaim',
      'CustomResourceDefinition',
    ]) {
      expect(uninstallPreview(fixture(kind).addon)[0]?.retain).toBe(true);
    }
    const pkg = fixture();
    for (const [uid, owner] of [
      ['uid-2', 'pkg-1'],
      ['uid-1', 'pkg-2'],
    ]) {
      request.mockResolvedValueOnce({
        status: 200,
        data: {
          kind: 'Job',
          metadata: { uid, annotations: { [ownerKey]: owner } },
        },
      });
      await expect(uninstall('c', pkg, vi.fn())).rejects.toThrow(/归属已变更/);
    }
    expect(remove).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });
});
