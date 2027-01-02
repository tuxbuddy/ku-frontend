export type Schema = {
  $ref?: string;
  additionalProperties?: boolean | Schema;
  allOf?: Schema[];
  default?: any;
  description?: string;
  enum?: any[];
  format?: string;
  items?: Schema;
  maximum?: number;
  minimum?: number;
  properties?: Record<string, Schema>;
  readOnly?: boolean;
  required?: string[];
  title?: string;
  type?: string;
  'x-kubernetes-group-version-kind'?: Array<{
    group: string;
    kind: string;
    version: string;
  }>;
  'x-kubernetes-int-or-string'?: boolean;
};
export type Catalog = Record<string, Schema>;
export function schemaFor(
  catalog: Catalog,
  group: string,
  kind: string,
  version: string,
) {
  return Object.values(catalog).find((x) =>
    x['x-kubernetes-group-version-kind']?.some(
      (y) => y.group === group && y.kind === kind && y.version === version,
    ),
  );
}
export function deref(
  field: Schema | undefined,
  catalog: Catalog,
  depth = 0,
): Schema {
  if (!field || depth > 8) return {};
  const key = field.$ref?.split('/').at(-1);
  const linked =
    key && Object.hasOwn(catalog, key)
      ? deref(catalog[key], catalog, depth + 1)
      : {};
  let composite: Schema = {};
  for (const child of field.allOf ?? [])
    composite = { ...composite, ...deref(child, catalog, depth + 1) };
  return { ...linked, ...composite, ...field };
}
export function fieldType(field: Schema, value?: any) {
  if (field['x-kubernetes-int-or-string']) return 'union';
  if (field.type) return field.type;
  if (field.properties || field.additionalProperties) return 'object';
  if (field.items || Array.isArray(value)) return 'array';
  return value === null || value === undefined ? 'string' : typeof value;
}
export function childField(field: Schema, key: string, catalog: Catalog) {
  if (field.items) return deref(field.items, catalog);
  const item =
    field.properties && Object.hasOwn(field.properties, key)
      ? field.properties[key]
      : undefined;
  return deref(
    item ??
      (typeof field.additionalProperties === 'object'
        ? field.additionalProperties
        : {}),
    catalog,
  );
}
export function emptyValue(field: Schema, catalog: Catalog, depth = 0): any {
  const def = deref(field, catalog);
  if (def.default !== undefined && def.default !== null)
    return structuredClone(def.default);
  if (def.enum?.length) return def.enum[0];
  switch (fieldType(def)) {
    case 'array':
      return [];
    case 'boolean':
      return false;
    case 'integer':
    case 'number':
      return def.minimum ?? 0;
    case 'object':
      return depth > 5
        ? {}
        : Object.fromEntries(
            (def.required ?? [])
              .filter((x) => safeKey(x))
              .map((k) => [
                k,
                emptyValue(childField(def, k, catalog), catalog, depth + 1),
              ]),
          );
    default:
      return '';
  }
}
export function safeKey(key: string) {
  return (
    key.trim() !== '' &&
    !['__proto__', 'constructor', 'prototype'].includes(key)
  );
}
export function hiddenField(path: string, key: string) {
  if (!path) return ['apiVersion', 'kind', 'status'].includes(key);
  return (
    path === 'metadata' &&
    [
      'creationTimestamp',
      'deletionGracePeriodSeconds',
      'deletionTimestamp',
      'generation',
      'managedFields',
      'namespace',
      'resourceVersion',
      'selfLink',
      'uid',
    ].includes(key)
  );
}
export function lockedField(resource: string, path: string, editing: boolean) {
  if (!editing) return false;
  if (
    [
      'apiVersion',
      'kind',
      'metadata.name',
      'metadata.namespace',
      'metadata.uid',
    ].includes(path)
  )
    return true;
  if (
    ['clusterrolebindings', 'rolebindings'].includes(resource) &&
    /^roleRef(?:\.|$)/.test(path)
  )
    return true;
  if (
    ['daemonsets', 'deployments', 'jobs', 'statefulsets'].includes(resource) &&
    /^spec\.selector(?:\.|$)/.test(path)
  )
    return true;
  if (
    resource === 'services' &&
    ['spec.clusterIP', 'spec.clusterIPs'].includes(path)
  )
    return true;
  if (
    resource === 'persistentvolumeclaims' &&
    [
      'spec.accessModes',
      'spec.storageClassName',
      'spec.volumeMode',
      'spec.volumeName',
    ].includes(path)
  )
    return true;
  return false;
}
export const commonValues: Record<string, string[]> = {
  accessModes: [
    'ReadWriteOnce',
    'ReadWriteMany',
    'ReadOnlyMany',
    'ReadWriteOncePod',
  ],
  volumeMode: ['Filesystem', 'Block'],
  reclaimPolicy: ['Retain', 'Delete'],
  persistentVolumeReclaimPolicy: ['Retain', 'Delete', 'Recycle'],
  volumeBindingMode: ['Immediate', 'WaitForFirstConsumer'],
  deletionPolicy: ['Retain', 'Delete'],
  restartPolicy: ['Always', 'OnFailure', 'Never'],
  imagePullPolicy: ['IfNotPresent', 'Always', 'Never'],
  effect: ['NoSchedule', 'PreferNoSchedule', 'NoExecute'],
  failurePolicy: ['Ignore', 'Fail'],
  pathType: ['Exact', 'Prefix', 'ImplementationSpecific'],
  policyTypes: ['Ingress', 'Egress'],
  preemptionPolicy: ['Never', 'PreemptLowerPriority'],
  verbs: [
    'get',
    'list',
    'watch',
    'create',
    'update',
    'patch',
    'delete',
    'deletecollection',
    '*',
  ],
  operations: ['CREATE', 'UPDATE', 'DELETE', 'CONNECT', '*'],
  validationActions: ['Audit', 'Deny', 'Warn'],
  protocol: ['TCP', 'UDP', 'SCTP', 'HTTP', 'HTTPS', 'TLS'],
  operator: ['In', 'NotIn', 'Exists', 'DoesNotExist', 'Gt', 'Lt', 'Equal'],
};
export const fieldLabels: Record<string, string> = {
  name: '名称',
  metadata: '对象信息',
  spec: '资源配置',
  labels: '标签',
  annotations: '注解',
  data: '数据',
  stringData: '明文键值',
  binaryData: '二进制数据',
  type: '类型',
  immutable: '不可变',
  resources: '资源',
  limits: '上限',
  requests: '请求',
  hard: '配额上限',
  storage: '容量',
  replicas: '副本数',
  selector: '选择器',
  matchLabels: '匹配标签',
  template: '模板',
  containers: '容器',
  image: '镜像',
  env: '环境变量',
  volumeMounts: '挂载',
  volumes: '卷',
  ports: '端口列表',
  port: '端口',
  number: '端口号',
  protocol: '协议',
  rules: '规则',
  host: '主机名',
  backend: '后端',
  service: '服务',
  paths: '路径列表',
  path: '路径',
  pathType: '匹配方式',
  ingressClassName: '入口类',
  ingress: '入站',
  egress: '出站',
  policyTypes: '方向',
  podSelector: 'Pod 选择器',
  accessModes: '访问模式',
  storageClassName: '存储类',
  volumeMode: '卷模式',
  provisioner: '制备器',
  parameters: '参数',
  driver: '驱动',
  source: '来源',
  volumeSnapshotClassName: '快照类',
  scaleTargetRef: '伸缩目标',
  minReplicas: '最少副本',
  maxReplicas: '最多副本',
  metrics: '指标',
  target: '目标值',
  averageUtilization: '平均利用率 (%)',
  kind: '对象类型',
  apiGroups: 'API 组',
  verbs: '操作',
  subjects: '主体',
  roleRef: '绑定角色',
  role: '角色',
  controllerName: '控制器',
  parentRefs: '父级网关',
  backendRefs: '后端引用',
  listeners: '监听器',
  matches: '匹配条件',
  gatewayClassName: '网关类',
  hostname: '域名',
  hostnames: '域名列表',
  webhooks: '回调配置',
  clientConfig: '客户端配置',
  validations: '验证条件',
  expression: 'CEL 表达式',
  value: '值',
  description: '说明',
  nodeSelector: '节点选择器',
  tolerations: '容忍',
  affinity: '亲和性',
  serviceAccountName: '服务账号',
  priorityClassName: '优先级类',
  nodeName: '指定节点',
  imagePullSecrets: '拉取凭据',
  from: '来源',
  to: '目标',
  namespace: '命名空间',
  matchExpressions: '匹配表达式',
  apiVersion: 'API 版本',
};
