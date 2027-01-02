/** Lightweight entry points for built-in resources. The full field catalog is
 * taken from the selected cluster's OpenAPI document, including CRD schemas. */
export interface FormDefinition {
  group: string;
  version: string;
  kind: string;
  namespaced: boolean;
  seed: Record<string, any>;
}
const net = 'networking.k8s.io';
const gateway = 'gateway.networking.k8s.io';
const storage = 'snapshot.storage.k8s.io';
const rbac = 'rbac.authorization.k8s.io';
const admission = 'admissionregistration.k8s.io';
const flow = 'flowcontrol.apiserver.k8s.io';
const dra = 'resource.k8s.io';
const route = (kind: string, version: string, rule: Record<string, any>) =>
  def(
    gateway,
    kind,
    true,
    {
      spec: {
        parentRefs: [{ name: '' }],
        rules: [{ ...rule, backendRefs: [{ name: '', port: 80 }] }],
      },
    },
    version,
  );
const rules = [{ apiGroups: [''], resources: ['pods'], verbs: ['get'] }];
const binding = (kind: string) => ({
  roleRef: { apiGroup: rbac, kind, name: '' },
  subjects: [{ kind: 'User', apiGroup: rbac, name: '' }],
});
const webhook = {
  webhooks: [
    {
      name: '',
      clientConfig: {
        service: { name: '', namespace: '', path: '/', port: 443 },
        caBundle: '',
      },
      rules: [
        {
          apiGroups: [''],
          apiVersions: ['v1'],
          operations: ['CREATE'],
          resources: ['pods'],
        },
      ],
      admissionReviewVersions: ['v1'],
      sideEffects: 'None',
      failurePolicy: 'Ignore',
      timeoutSeconds: 5,
    },
  ],
};
const claim = {
  devices: { requests: [{ name: 'device', deviceClassName: '', count: 1 }] },
};
function def(
  group: string,
  kind: string,
  namespaced: boolean,
  seed: Record<string, any> = {},
  version = 'v1',
): FormDefinition {
  return { group, kind, namespaced, seed, version };
}
export const formDefinitions: Record<string, FormDefinition> = {
  deployments: def('apps', 'Deployment', true),
  statefulsets: def('apps', 'StatefulSet', true),
  daemonsets: def('apps', 'DaemonSet', true),
  jobs: def('batch', 'Job', true),
  cronjobs: def('batch', 'CronJob', true),
  configmaps: def('', 'ConfigMap', true, { data: {} }),
  services: def('', 'Service', true),
  ingressclasses: def(net, 'IngressClass', false, { spec: { controller: '' } }),
  horizontalpodautoscalers: def(
    'autoscaling',
    'HorizontalPodAutoscaler',
    true,
    {
      spec: {
        scaleTargetRef: { apiVersion: 'apps/v1', kind: 'Deployment', name: '' },
        minReplicas: 1,
        maxReplicas: 5,
        metrics: [
          {
            type: 'Resource',
            resource: {
              name: 'cpu',
              target: { type: 'Utilization', averageUtilization: 70 },
            },
          },
        ],
      },
    },
    'v2',
  ),
  secrets: def('', 'Secret', true, { type: 'Opaque', stringData: {} }),
  ingresses: def(net, 'Ingress', true, {
    spec: {
      rules: [
        {
          host: '',
          http: {
            paths: [
              {
                path: '/',
                pathType: 'Prefix',
                backend: { service: { name: '', port: { number: 80 } } },
              },
            ],
          },
        },
      ],
    },
  }),
  networkpolicies: def(net, 'NetworkPolicy', true, {
    spec: {
      podSelector: { matchLabels: {} },
      policyTypes: ['Ingress'],
      ingress: [{ from: [{ podSelector: { matchLabels: {} } }] }],
    },
  }),
  namespaces: def('', 'Namespace', false),
  limitranges: def('', 'LimitRange', true, {
    spec: {
      limits: [
        {
          type: 'Container',
          default: { cpu: '500m', memory: '512Mi' },
          defaultRequest: { cpu: '100m', memory: '128Mi' },
        },
      ],
    },
  }),
  resourcequotas: def('', 'ResourceQuota', true, {
    spec: {
      hard: { pods: '10', 'requests.cpu': '4', 'requests.memory': '8Gi' },
    },
  }),
  serviceaccounts: def('', 'ServiceAccount', true, {
    automountServiceAccountToken: false,
    imagePullSecrets: [],
  }),
  storageclasses: def('storage.k8s.io', 'StorageClass', false, {
    provisioner: '',
    parameters: {},
    reclaimPolicy: 'Retain',
    volumeBindingMode: 'WaitForFirstConsumer',
    allowVolumeExpansion: false,
  }),
  persistentvolumes: def('', 'PersistentVolume', false, {
    spec: {
      capacity: { storage: '10Gi' },
      accessModes: ['ReadWriteOnce'],
      persistentVolumeReclaimPolicy: 'Retain',
      csi: { driver: '', volumeHandle: '', fsType: 'ext4' },
    },
  }),
  persistentvolumeclaims: def('', 'PersistentVolumeClaim', true, {
    spec: {
      accessModes: ['ReadWriteOnce'],
      resources: { requests: { storage: '10Gi' } },
      volumeMode: 'Filesystem',
    },
  }),
  volumesnapshotclasses: def(storage, 'VolumeSnapshotClass', false, {
    driver: '',
    deletionPolicy: 'Retain',
    parameters: {},
  }),
  volumesnapshots: def(storage, 'VolumeSnapshot', true, {
    spec: { source: { persistentVolumeClaimName: '' } },
  }),
  gatewayclasses: def(gateway, 'GatewayClass', false, {
    spec: { controllerName: '' },
  }),
  gateways: def(gateway, 'Gateway', true, {
    spec: {
      gatewayClassName: '',
      listeners: [{ name: 'http', protocol: 'HTTP', port: 80 }],
    },
  }),
  httproutes: route('HTTPRoute', 'v1', {
    matches: [{ path: { type: 'PathPrefix', value: '/' } }],
  }),
  tlsroutes: route('TLSRoute', 'v1alpha2', {}),
  tcproutes: route('TCPRoute', 'v1alpha2', {}),
  udproutes: route('UDPRoute', 'v1alpha2', {}),
  grpcroutes: route('GRPCRoute', 'v1', {}),
  referencegrants: def(
    gateway,
    'ReferenceGrant',
    true,
    {
      spec: {
        from: [{ group: gateway, kind: 'HTTPRoute', namespace: '' }],
        to: [{ group: '', kind: 'Service', name: '' }],
      },
    },
    'v1beta1',
  ),
  roles: def(rbac, 'Role', true, { rules }),
  clusterroles: def(rbac, 'ClusterRole', false, { rules }),
  rolebindings: def(rbac, 'RoleBinding', true, binding('Role')),
  clusterrolebindings: def(
    rbac,
    'ClusterRoleBinding',
    false,
    binding('ClusterRole'),
  ),
  mutatingwebhookconfigurations: def(
    admission,
    'MutatingWebhookConfiguration',
    false,
    webhook,
  ),
  validatingwebhookconfigurations: def(
    admission,
    'ValidatingWebhookConfiguration',
    false,
    webhook,
  ),
  validatingadmissionpolicies: def(
    admission,
    'ValidatingAdmissionPolicy',
    false,
    {
      spec: {
        failurePolicy: 'Fail',
        matchConstraints: {
          resourceRules: [
            {
              apiGroups: [''],
              apiVersions: ['v1'],
              operations: ['CREATE', 'UPDATE'],
              resources: ['pods'],
            },
          ],
        },
        validations: [{ expression: '', message: '' }],
      },
    },
  ),
  validatingadmissionpolicybindings: def(
    admission,
    'ValidatingAdmissionPolicyBinding',
    false,
    { spec: { policyName: '', validationActions: ['Audit'] } },
  ),
  runtimeclasses: def('node.k8s.io', 'RuntimeClass', false, { handler: '' }),
  priorityclasses: def('scheduling.k8s.io', 'PriorityClass', false, {
    value: 100,
    globalDefault: false,
    description: '',
    preemptionPolicy: 'Never',
  }),
  poddisruptionbudgets: def('policy', 'PodDisruptionBudget', true, {
    spec: { minAvailable: 1, selector: { matchLabels: { app: '' } } },
  }),
  resourceclaims: def(dra, 'ResourceClaim', true, { spec: claim }, 'v1beta1'),
  resourceclaimtemplates: def(
    dra,
    'ResourceClaimTemplate',
    true,
    { spec: { spec: claim } },
    'v1beta1',
  ),
  podschedulingreadiness: def(
    dra,
    'PodSchedulingReadiness',
    true,
    { spec: { schedulingGates: [{ name: '' }] } },
    'v1alpha1',
  ),
  flowschemas: def(flow, 'FlowSchema', false, {
    spec: {
      matchingPrecedence: 1000,
      priorityLevelConfiguration: { name: '' },
      distinguisherMethod: { type: 'ByUser' },
      rules: [
        {
          subjects: [{ kind: 'User', user: { name: '' } }],
          resourceRules: [
            {
              verbs: ['get'],
              apiGroups: [''],
              resources: ['pods'],
              namespaces: ['default'],
              clusterScope: false,
            },
          ],
        },
      ],
    },
  }),
  prioritylevelconfigurations: def(flow, 'PriorityLevelConfiguration', false, {
    spec: {
      type: 'Limited',
      limited: {
        nominalConcurrencyShares: 30,
        limitResponse: {
          type: 'Queue',
          queuing: { queues: 64, handSize: 8, queueLengthLimit: 50 },
        },
      },
    },
  }),
};
export const dedicatedForms = new Set([
  'configmaps',
  'cronjobs',
  'daemonsets',
  'deployments',
  'ingressclasses',
  'jobs',
  'services',
  'statefulsets',
]);
export function formFor(resource: string, group?: string) {
  const definition = Object.hasOwn(formDefinitions, resource)
    ? formDefinitions[resource]
    : undefined;
  return definition &&
    (group === undefined || definition.group === (group === 'api' ? '' : group))
    ? definition
    : undefined;
}
export function createSeed(
  resource: string,
  version: string,
  namespace: string,
) {
  const d = formFor(resource);
  if (!d) throw new Error('未登记的资源类型');
  const object: Record<string, any> = {
    apiVersion: d.group ? `${d.group}/${version}` : version,
    kind: d.kind,
    metadata: {
      name: '',
      ...(d.namespaced ? { namespace } : {}),
      labels: {},
      annotations: {},
    },
    ...structuredClone(d.seed),
  };
  if (resource === 'horizontalpodautoscalers' && version === 'v1') {
    delete object.spec.metrics;
    object.spec.targetCPUUtilizationPercentage = 70;
  }
  if (
    ['resourceclaims', 'resourceclaimtemplates'].includes(resource) &&
    ['v1', 'v1beta2'].includes(version)
  ) {
    const spec = resource === 'resourceclaims' ? object.spec : object.spec.spec;
    spec.devices.requests = [
      { name: 'device', exactly: { deviceClassName: '', count: 1 } },
    ];
  }
  return object;
}
export function formGuard(
  obj: any,
  resource: string,
  namespace: string,
  version: string,
  original?: any,
) {
  const d = formFor(resource);
  if (
    !d ||
    obj?.kind !== d.kind ||
    obj.apiVersion !== (d.group ? `${d.group}/${version}` : version)
  )
    throw new Error('资源类型或 API 版本与当前页面不一致');
  if (
    !obj.metadata?.name ||
    typeof obj.metadata.name !== 'string' ||
    !obj.metadata.name.trim()
  )
    throw new Error('请填写资源名称');
  if (
    (obj.metadata.namespace || '') !== (d.namespaced ? namespace : '') ||
    (d.namespaced && !namespace)
  )
    throw new Error('资源命名空间与当前页面不一致');
  if (
    original &&
    (obj.metadata.name !== original.metadata.name ||
      obj.metadata.uid !== original.metadata.uid ||
      obj.metadata.resourceVersion !== original.metadata.resourceVersion)
  )
    throw new Error('不能修改对象标识或资源版本，请刷新后重试');
  if (
    resource === 'horizontalpodautoscalers' &&
    (!obj.spec?.scaleTargetRef?.name ||
      !obj.spec.maxReplicas ||
      obj.spec.minReplicas > obj.spec.maxReplicas)
  )
    throw new Error('请检查伸缩目标与副本数范围');
  if (
    resource === 'poddisruptionbudgets' &&
    obj.spec?.maxUnavailable !== undefined &&
    obj.spec?.minAvailable !== undefined
  )
    throw new Error('minAvailable 与 maxUnavailable 只能设置一项');
  if (
    resource === 'secrets' &&
    obj.type === 'kubernetes.io/tls' &&
    ['tls.crt', 'tls.key'].some((k) => !obj.data?.[k] && !obj.stringData?.[k])
  )
    throw new Error('TLS Secret 需要 tls.crt 和 tls.key');
}
