import { requestClient } from '#/api/request';

export interface V3Origin {
  origin: string;
  username: string;
  password?: string;
  passcode?: string;
  accessKey?: string;
  skipTLS?: boolean;
}
export interface V3Object {
  kind: string;
  metadata: { cluster?: string; name: string };
  spec: {
    apiServer?: string;
    apiServerUrl?: string;
    connectionType?: string;
    description?: string;
    email?: string;
    fullName?: string;
    group?: string;
    resources?: Record<string, boolean>;
    role?: { name: string };
    subject?: { kind: string; name: string };
    user?: string;
  };
  status?: { enabled?: boolean };
}
export interface V3Source {
  items: V3Object[];
  warnings: string[];
  branding?: { loginTitle?: string; name?: string };
  login?: { loginType?: string; mfaPolicy?: { forceMfa?: boolean } };
}
export interface V3Inventory {
  users: string[];
  groups: string[];
  clusters: Record<string, string>;
}
export interface V3Rule {
  apiGroup: string;
  resource: string;
  verbs: string[];
}
export interface V3Grant {
  binding: string;
  namespace: string;
  role: string;
  subject: { kind: string; name: string };
  rules: V3Rule[];
}
export interface V3Inspect {
  version: string;
  grants: V3Grant[];
  warnings: string[];
}
export interface V3Credential {
  apiServerUrl: string;
  apiServerSkipVerifyHostname: boolean;
  importSecretInfo: string;
  importType: 'kubeconfig' | 'token';
}
export interface V3Stage {
  groups: { description: string; name: string }[];
  roles: {
    description: string;
    name: string;
    rules: V3Rule[];
    scope: 'cluster' | 'kubuddy' | 'namespace';
  }[];
  memberships: { group: string; username: string }[];
  bindings: {
    cluster?: string;
    group: string;
    namespace?: string;
    role: string;
  }[];
}
export interface V3Plan {
  users: {
    disabled: boolean;
    email: string;
    fullName: string;
    username: string;
  }[];
  clusters: string[];
  platform: V3Stage;
  kubernetes: V3Stage;
  updateProfiles: boolean;
  title?: string;
  productName?: string;
  requireMfa?: boolean;
}
export interface V3Report {
  applied: boolean;
  grantsApplied: boolean;
  digest: string;
  error?: string;
  items: {
    action: 'conflict' | 'create' | 'same' | 'skip' | 'update';
    kind: string;
    message: string;
    name: string;
    stage: string;
  }[];
}

const path = '/api/config.kubuddy.cn/v4/backup/migrate-v3';
function post<T>(body: Record<string, unknown>) {
  return requestClient.post<T>(path, body, { timeout: 120_000 });
}
export const migrationInventory = () =>
  post<V3Inventory>({ action: 'inventory' });
export const migrationSource = (connection: V3Origin) =>
  post<V3Source>({ action: 'source', connection });
export const inspectV3Target = (cluster: {
  existing?: string;
  name: string;
  spec?: V3Credential;
}) => post<V3Inspect>({ action: 'inspect', cluster });
export const migrateV3 = (
  plan: V3Plan,
  expected?: string,
  created?: Record<string, string>,
) =>
  post<V3Report>({
    action: expected ? 'execute' : 'preview',
    plan,
    expected,
    created,
  });
export const addV3Cluster = (name: string, spec: V3Credential) =>
  requestClient.post<string>(
    '/api/cluster.kubuddy.cn/v4/cluster',
    {
      metadata: { name, uid: '' },
      spec: {
        ...spec,
        description: '从 Kuboard v3 迁移',
        timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    },
    { timeout: 60_000 },
  );
