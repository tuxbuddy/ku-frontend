import { encodeDocs, template } from './model';

const server = 'metrics-server';
const scraper = 'metrics-scraper';
export const defaultImages = {
  server: 'registry.k8s.io/metrics-server/metrics-server:v0.8.0',
  scraper: 'docker.io/eipwork/metrics-scraper:v1.2.2',
};

// Keep each component independent. An existing provider for metrics.k8s.io must
// never be replaced just to enable the 30-minute dashboard.
export function metricsPackage(
  type: 'scraper' | 'server',
  image: string,
  insecure = false,
) {
  const isServer = type === 'server';
  const name = isServer ? server : scraper;
  const namespace = isServer ? 'kube-system' : 'kubuddy';
  const meta = { namespace, name };
  const role = `kubuddy-${name}`;
  const group = 'rbac.authorization.k8s.io';
  const rbac = `${group}/v1`;
  const port = isServer ? 10_250 : 8000;
  const label = { 'app.kubernetes.io/name': name };
  const selector = ['get', 'list', 'watch'];
  if (!/^[\w./:-]+(@sha256:[a-f0-9]{64})?$/.test(image))
    throw new Error('请填写有效镜像');
  const binding = (key: string, roleName: string, local = false) => ({
    apiVersion: rbac,
    kind: local ? 'RoleBinding' : 'ClusterRoleBinding',
    metadata: { name: key, ...(local ? { namespace } : {}) },
    roleRef: {
      apiGroup: group,
      kind: local ? 'Role' : 'ClusterRole',
      name: roleName,
    },
    subjects: [{ kind: 'ServiceAccount', ...meta }],
  });
  const reader = {
    apiGroups: ['metrics.k8s.io'],
    resources: ['pods', 'nodes'],
    verbs: selector,
  };
  const manifests = [
    { apiVersion: 'v1', kind: 'ServiceAccount', metadata: meta },
    {
      apiVersion: rbac,
      kind: 'ClusterRole',
      metadata: { name: role },
      rules: isServer
        ? [
            { apiGroups: [''], resources: ['nodes/metrics'], verbs: ['get'] },
            { apiGroups: [''], resources: ['nodes', 'pods'], verbs: selector },
          ]
        : [reader],
    },
    binding(role, role),
    ...(isServer
      ? [
          binding(`${role}-delegator`, 'system:auth-delegator'),
          binding(
            `${role}-reader`,
            'extension-apiserver-authentication-reader',
            true,
          ),
          {
            apiVersion: rbac,
            kind: 'ClusterRole',
            metadata: {
              name: `${role}-reader`,
              labels: Object.fromEntries(
                ['admin', 'edit', 'view'].map((v) => [
                  `rbac.authorization.k8s.io/aggregate-to-${v}`,
                  'true',
                ]),
              ),
            },
            rules: [reader],
          },
        ]
      : []),
    {
      apiVersion: 'v1',
      kind: 'Service',
      metadata: meta,
      spec: {
        selector: label,
        ports: [
          {
            name: isServer ? 'https' : 'http',
            port: isServer ? 443 : port,
            targetPort: port,
          },
        ],
      },
    },
    {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: meta,
      spec: {
        replicas: 1,
        selector: { matchLabels: label },
        template: {
          metadata: { labels: label },
          spec: {
            serviceAccountName: name,
            securityContext: { seccompProfile: { type: 'RuntimeDefault' } },
            volumes: [{ name: 'tmp', emptyDir: {} }],
            containers: [
              {
                name,
                image,
                args: isServer
                  ? [
                      '--cert-dir=/tmp',
                      '--secure-port=10250',
                      '--kubelet-preferred-address-types=InternalIP,ExternalIP,Hostname',
                      '--kubelet-use-node-status-port',
                      '--metric-resolution=15s',
                      ...(insecure ? ['--kubelet-insecure-tls'] : []),
                    ]
                  : ['--metric-duration=30m'],
                ports: [{ containerPort: port }],
                securityContext: {
                  runAsNonRoot: true,
                  runAsUser: 1000,
                  readOnlyRootFilesystem: true,
                  allowPrivilegeEscalation: false,
                  capabilities: {
                    drop: ['ALL'],
                    ...(isServer ? { add: ['NET_BIND_SERVICE'] } : {}),
                  },
                },
                volumeMounts: [{ mountPath: '/tmp', name: 'tmp' }],
                resources: {
                  requests: isServer
                    ? { cpu: '100m', memory: '200Mi' }
                    : { cpu: '10m', memory: '32Mi' },
                },
                readinessProbe: isServer
                  ? { httpGet: { scheme: 'HTTPS', port, path: '/readyz' } }
                  : { tcpSocket: { port } },
              },
            ],
          },
        },
      },
    },
    ...(isServer
      ? [
          {
            apiVersion: 'apiregistration.k8s.io/v1',
            kind: 'APIService',
            metadata: { name: 'v1beta1.metrics.k8s.io' },
            spec: {
              group: 'metrics.k8s.io',
              version: 'v1beta1',
              groupPriorityMinimum: 100,
              versionPriority: 100,
              service: meta,
              insecureSkipTLSVerify: true,
            },
          },
        ]
      : []),
  ];
  const pkg = template(
    name,
    namespace,
    name,
    image.split(':').at(-1) ?? 'local',
    'KuBuddy',
    isServer
      ? '提供 CPU 和内存实时用量，注册 metrics.k8s.io API。'
      : '缓存近 30 分钟指标，依赖 metrics.k8s.io。',
    encodeDocs(manifests),
  );
  pkg.addon.spec.scope = 'Cluster';
  return pkg;
}
