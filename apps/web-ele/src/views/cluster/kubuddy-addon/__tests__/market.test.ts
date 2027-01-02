import { describe, expect, it } from 'vitest';

import { defaultImages, metricsPackage } from '../metrics';
import {
  bindClusterParameter,
  catalogVersionMatch,
  crds,
  documents,
  encodeDocs,
  httpsUrl,
  info,
  objectPath,
  phase,
  renderPackage,
  targetFor,
  template,
  validatePackage,
} from '../model';

const make = () =>
  template(
    'demo',
    'kuboard',
    'Sample',
    'v1',
    'ku',
    '',
    `apiVersion: v1
kind: ConfigMap
metadata: {name: sample}
data: {value: "\${COUNT}"}
`,
  );
describe('套件市场', () => {
  it('uses the catalog Kubernetes range, preserving unknown compatibility', () => {
    const title = '资源层监控套件（K8S 1.26-1.31）';
    expect(catalogVersionMatch(title, 'v1.31.7+k3s1')).toBe(true);
    expect(catalogVersionMatch(title, 'v1.26.0-eks-test')).toBe(true);
    expect(catalogVersionMatch(title, '1.32')).toBe(false);
    expect(catalogVersionMatch(title, 'v1.9.2')).toBe(false);
    expect(catalogVersionMatch('CSI快照控制器_k8s>=1.17', 'v1.17.0')).toBe(
      true,
    );
    expect(catalogVersionMatch('CSI快照控制器_k8s>=1.17', 'v1.16.1')).toBe(
      false,
    );
    expect(catalogVersionMatch('Kubernetes 1.33-1.24', '1.26')).toBeUndefined();
    expect(catalogVersionMatch('custom 1.20-1.30', '1.26')).toBeUndefined();
    expect(
      catalogVersionMatch('custom K8S 1.23.0-1.30.0', '1.26'),
    ).toBeUndefined();
    expect(catalogVersionMatch(title)).toBeUndefined();
  });
  it('migrates old disruption budgets without turning an empty selector into select-all', () => {
    const pkg = make();
    const b = pkg.bundles[0];
    if (!b) throw new Error('missing test bundle');
    const labels = { matchLabels: { app: 'demo' } };
    b.k8sYamls['install.yaml'] = [
      {},
      { matchLabels: {}, matchExpressions: [] },
      labels,
      {},
    ]
      .map((selector, i) =>
        JSON.stringify({
          apiVersion: i === 3 ? 'policy/v1' : 'policy/v1beta1',
          kind: 'PodDisruptionBudget',
          metadata: { name: `pdb-${i}` },
          spec: { minAvailable: 1, selector },
        }),
      )
      .join('\n---\n');
    const converted: string[] = [];
    const objects = renderPackage(pkg, 'all', '', (name) => {
      converted.push(name);
    });
    expect(converted).toEqual(['pdb-0', 'pdb-1', 'pdb-2']);
    expect(objects.map((o) => o.apiVersion)).toEqual(
      Array.from({ length: 4 }, () => 'policy/v1'),
    );
    expect(objects.map((o) => o.spec.selector)).toEqual([
      undefined,
      undefined,
      labels,
      {},
    ]);
    expect(b.k8sYamls['install.yaml']).toContain('policy/v1beta1');
  });
  it('rebinds the reserved cluster variable and leaves other parameters intact', () => {
    const p = make();
    const bundle = p.bundles[0];
    if (!bundle) throw new Error('fixture bundle missing');
    bundle.k8sYamls['install.yaml'] = bundle.k8sYamls['install.yaml'].replace(
      `\${COUNT}`,
      `\${KUBERNETES_CLUSTER}`,
    );
    const pkg = validatePackage(
      documents(encodeDocs([p.addon, ...p.bundles])),
      'kuboard',
    );
    bindClusterParameter(pkg, 'imported');
    bindClusterParameter(pkg, 'active');
    expect(pkg.bundles[0]?.parameters).toHaveLength(1);
    expect(
      renderPackage(pkg, 'install', 'https://site.example')[0]?.data.value,
    ).toBe('active');
    expect(() => bindClusterParameter(pkg, 'x/other')).toThrow(/集群名称/i);
    expect(() => bindClusterParameter(pkg, 'x\ny')).toThrow(/集群名称/i);
  });
  it('round-trips a v4 package and discards imported status', () => {
    const p = make();
    p.addon.status.status = 'READY';
    const pkg = validatePackage(
      documents(encodeDocs([p.addon, ...p.bundles])),
      'ku-fixture',
    );
    expect(phase(pkg.addon)).toBe('LOADED');
    expect(info(pkg.addon).version).toBe('v1');
    expect(objectPath(pkg.addon)).toBe(
      '/apis/kuboard.cn/v1/namespaces/ku-fixture/kuboardaddons/demo',
    );
    expect(objectPath(pkg.addon, true)).toContain('/kuboardaddonresources/');
    expect(crds().map((x) => x.spec.names.plural)).toEqual([
      'kuboardaddons',
      'kuboardaddonresources',
    ]);
    expect(objectPath({ ...pkg.addon, apiVersion: 'kubuddy.cn/v1' })).toContain(
      'kubuddyaddons/demo',
    );
  });
  it('orders preinstall and extra bundles, validates parameters and permits RBAC names', () => {
    const pkg = validatePackage(
      documents(encodeDocs([make().addon, ...make().bundles])),
      'kuboard',
    );
    const first = pkg.bundles[0];
    if (!first) throw new Error('first bundle missing');
    first.parameters = [
      { name: 'COUNT', value: '2', required: true, type: 'integer' },
    ];
    first.isPreInstallScript = true;
    first.extraBundles = ['extra'];
    const next = {
      ...first,
      isPreInstallScript: false,
      metadata: { name: 'extra' },
      k8sYamls: {
        'install.yaml':
          'apiVersion: rbac.authorization.k8s.io/v1\nkind: ClusterRole\nmetadata: {name: "system:metrics"}',
      },
    };
    const ordered = validatePackage([pkg.addon, next, first], 'kuboard');
    expect(renderPackage(ordered, 'pre', '')[0]?.data.value).toBe('2');
    expect(renderPackage(ordered, 'install', '')[0]?.metadata.name).toBe(
      'system:metrics',
    );
    first.parameters[0].value = 'nan';
    expect(() => renderPackage(ordered, 'all', '')).toThrow(/整数/);
    expect(() => validatePackage([pkg.addon, first], 'kuboard')).toThrow(
      /附加资源包|缺少安装资源包/i,
    );
  });
  it('rejects unrelated documents, duplicate keys, invalid names, cross-origin files and unsafe links', () => {
    const p = make();
    expect(() =>
      validatePackage([p.addon, ...p.bundles, p.addon], 'kuboard'),
    ).toThrow(/一份 KuboardAddon/i);
    expect(() => documents('kind: Pod\nkind: Role\napiVersion: v1')).toThrow(
      /unique|duplicate|重复/i,
    );
    expect(() =>
      validatePackage([p.addon, ...p.bundles], '../default'),
    ).toThrow(/无效的资源名称/i);
    expect(() =>
      httpsUrl('https://test.invalid/', 'https://other.invalid'),
    ).toThrow(/同源/i);
    for (const url of [
      '//external',
      'https://external',
      '/../a',
      '/%2e%2e/',
      String.raw`/\test`,
    ])
      expect(() => targetFor({ name: 'demo', port: 80 }, url, 'test')).toThrow(
        /快捷链接|服务内/i,
      );
  });
  it('keeps HTTPS, configured names, fragments and named ports for either proxy field', () => {
    for (const key of ['kuboardProxy', 'kubuddyProxy']) {
      const cfg = {
        [key]: { service: 'demo', port: '8443', protocol: 'https://' },
      };
      expect(
        targetFor(
          cfg,
          '/k8s-proxy/fixture/api/v1/namespaces/ns/services/https:demo:8443/proxy/dash#one',
          'ns',
        ),
      ).toEqual({
        name: 'demo',
        namespace: 'ns',
        protocol: 'https',
        initialPort: 8443,
        initialPath: '/dash#one',
      });
    }
    expect(
      targetFor({ name: 'demo', port: 'web' }, '/', 'ns').initialPort,
    ).toBe('web');
  });
  it('keeps the metrics collector and the dashboard separate', () => {
    const scraper = renderPackage(
      metricsPackage('scraper', defaultImages.scraper),
      'all',
      '',
    );
    expect(scraper.some((o) => o.kind === 'APIService')).toBe(false);
    expect(
      scraper.find((o) => o.kind === 'Deployment')?.spec.template.spec
        .containers[0].args,
    ).toContain('--metric-duration=30m');
    const server = renderPackage(
      metricsPackage('server', defaultImages.server),
      'all',
      '',
    );
    expect(server.some((o) => o.kind === 'APIService')).toBe(true);
    expect(
      server.find((o) => o.kind === 'Deployment')?.spec.template.spec
        .containers[0].args,
    ).not.toContain('--kubelet-insecure-tls');
  });
});
