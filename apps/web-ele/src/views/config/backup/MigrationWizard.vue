<script setup lang="ts">
import type { ClusterSelection, Scope, SourceKind } from './migration';

import type {
  V3Inventory,
  V3Object,
  V3Plan,
  V3Report,
  V3Source,
} from '#/api/core/v3-migration';

import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { saveBlobAs } from '#/api/core/k8s-files';
import {
  addV3Cluster,
  inspectV3Target,
  migrateV3,
  migrationInventory,
  migrationSource,
} from '#/api/core/v3-migration';
import { requestClient } from '#/api/request';

import {
  actions,
  credential,
  makePlan,
  matchGrants,
  newCluster,
  parseV3File,
  sourceKinds,
  targetKinds,
} from './migration';

const emit = defineEmits<{ close: [] }>();
const steps = [
  '连接 v3',
  '选择内容',
  '集群凭据',
  '集群授权',
  '差异预览',
  '执行迁移',
  '迁移报告',
];
const step = ref(0);
const busy = ref(false);
const error = ref('');
const method = ref<'accessKey' | 'file' | 'password'>('password');
const origin = ref('');
const username = ref('');
const secret = ref('');
const passcode = ref('');
const skipTLS = ref(false);
const file = ref<HTMLInputElement>();
const source = ref<V3Source>();
const inventory = ref<V3Inventory>({ users: [], groups: [], clusters: {} });
const connected = ref(false);
const scope = ref<Scope>({
  items: [],
  branding: false,
  login: false,
  profiles: false,
});
const clusters = ref<ClusterSelection[]>([]);
const selected = ref<number[]>([]);
const preview = ref<V3Report>();
const report = ref<V3Report>();
const planned = ref<V3Plan>();
const notes = ref<string[]>([]);
const query = ref('');
const action = ref('');
const added = ref<string[]>([]);
const confirm = ref('');
const counts = computed(() =>
  Object.entries(sourceKinds).map(([kind, label]) => ({
    kind,
    label,
    count: source.value?.items.filter((obj) => obj.kind === kind).length ?? 0,
  })),
);
const choices = computed(() =>
  (source.value?.items ?? [])
    .map((obj, i) => ({ obj, i, kind: sourceKinds[obj.kind as SourceKind] }))
    .filter((row) => row.kind),
);
const targets = computed(() => Object.keys(inventory.value.clusters));
const active = computed(() =>
  clusters.value.filter((row) => row.mode !== 'skip'),
);
const grants = computed(() =>
  active.value.flatMap((c) =>
    c.grants.map((g) => ({ cluster: c.name, grant: g })),
  ),
);
const groups = computed(() =>
  [
    ...new Set([
      ...inventory.value.groups,
      ...scope.value.items
        .filter((i) => i.kind === 'KuboardAuthGroup')
        .map((i) => i.metadata.name),
    ]),
  ].filter((g) => g.toLowerCase() !== 'administrators'),
);
const diff = computed(() => {
  const current = step.value === 6 ? report.value : preview.value;
  return [
    ...clusters.value.map((c) => ({
      stage: 'clusters',
      kind: 'cluster',
      name: c.name,
      action:
        c.mode === 'skip'
          ? 'skip'
          : added.value.includes(c.name) || c.mode !== 'existing'
            ? 'create'
            : 'same',
      message: c.mode === 'skip' ? '主动跳过' : c.inspected?.version,
    })),
    ...(current?.items ?? []),
  ].map((item) => ({
    ...item,
    type: targetKinds[item.kind as keyof typeof targetKinds] ?? item.kind,
    operation: actions[item.action as keyof typeof actions],
  }));
});
const visibleDiff = computed(() =>
  diff.value.filter(
    (item) =>
      (!action.value || item.action === action.value) &&
      [item.type, item.name, item.message]
        .join(' ')
        .toLowerCase()
        .includes(query.value.trim().toLowerCase()),
  ),
);
const warningList = computed(() => [
  ...new Set([
    ...notes.value,
    '密码、旧访问密钥、MFA 种子、授权文件、偏好、审计历史和外部身份源不随清单导入。',
    '新建用户须在用户管理中重置密码。默认用户和组成员关系的有效期为一年。',
  ]),
]);
function resetSecret() {
  secret.value = '';
  passcode.value = '';
}
function clearCredentials() {
  resetSecret();
  for (const row of clusters.value) {
    row.raw = '';
    row.credential = undefined;
  }
}
onBeforeUnmount(clearCredentials);
function invalidate(row: ClusterSelection) {
  row.inspected = undefined;
  row.credential = undefined;
  row.grants = [];
  row.error = '';
}
function changeMode(row: ClusterSelection) {
  row.raw = '';
  invalidate(row);
  if (row.mode === 'existing') {
    row.name = Object.hasOwn(inventory.value.clusters, row.source)
      ? row.source
      : (targets.value[0] ?? '');
    row.existing = inventory.value.clusters[row.name] ?? '';
  } else {
    row.existing = '';
    row.name = row.source;
  }
}
async function run(task: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await task();
  } catch (error_) {
    error.value =
      error_ instanceof Error ? error_.message : '操作失败，请检查权限和输入';
  } finally {
    busy.value = false;
  }
}
async function init() {
  inventory.value = await migrationInventory();
  connected.value = true;
}
function accept(data: V3Source) {
  clearCredentials();
  source.value = data;
  selected.value = choices.value.map((r) => r.i);
  scope.value = { items: [], branding: false, login: false, profiles: false };
  clusters.value = [];
  added.value = [];
  preview.value = undefined;
  report.value = undefined;
  query.value = '';
  action.value = '';
  confirm.value = '';
}
async function connect() {
  await run(async () => {
    if (!connected.value) await init();
    try {
      if (method.value === 'file') {
        const input = file.value?.files?.[0];
        if (!input || input.size > 12 * 1024 * 1024)
          throw new Error('请选择 12 MiB 以内的 v3 清单 JSON 文件');
        accept(parseV3File(await input.text()));
      } else {
        accept(
          await migrationSource({
            origin: origin.value.trim(),
            username: username.value.trim(),
            skipTLS: skipTLS.value,
            ...(method.value === 'accessKey'
              ? { accessKey: secret.value.trim() }
              : { password: secret.value, passcode: passcode.value.trim() }),
          }),
        );
      }
    } finally {
      resetSecret();
    }
  });
}
function configure() {
  scope.value.items = choices.value
    .filter((row) => selected.value.includes(row.i))
    .map((row) => row.obj);
  const selectedClusters = scope.value.items.filter(
    (r) => r.kind === 'KubernetesCluster',
  );
  clusters.value = selectedClusters.map((item) =>
    newCluster(item, inventory.value),
  );
  step.value = 2;
}
function addTarget() {
  const obj: V3Object = {
    kind: 'KubernetesCluster',
    metadata: { name: '' },
    spec: {},
  };
  clusters.value.push(newCluster(obj, inventory.value));
}
async function check(row: ClusterSelection) {
  if (row.mode === 'skip' || row.checking) return;
  invalidate(row);
  row.checking = true;
  try {
    if (!row.name.trim()) throw new Error('请填写目标集群名称');
    if (row.mode === 'existing') {
      row.existing = inventory.value.clusters[row.name] ?? '';
      if (!row.existing) throw new Error('请选择已接入集群');
    } else if (Object.hasOwn(inventory.value.clusters, row.name))
      throw new Error('目标名称已存在，请选择使用已有集群');
    let spec;
    try {
      spec = credential(row);
    } catch {
      throw new Error(
        '无法解析凭据，请核对 kubeconfig 的当前上下文、嵌入证书或 Token 和 HTTPS 地址',
      );
    }
    const result = await inspectV3Target({
      name: row.name,
      existing: row.existing,
      spec,
    });
    row.credential = spec;
    row.inspected = result;
    row.grants = matchGrants(result.grants, scope.value);
  } catch (error_) {
    row.error = error_ instanceof Error ? error_.message : '校验失败';
  } finally {
    row.checking = false;
  }
}
async function checkAll() {
  await run(async () => {
    for (const row of active.value) await check(row);
  });
}
function authorize() {
  if (active.value.some((row) => !row.inspected)) {
    ElMessage.warning('请先校验所有启用的集群，或明确跳过');
    return;
  }
  if (new Set(active.value.map((r) => r.name)).size !== active.value.length) {
    ElMessage.warning('目标集群不能重复');
    return;
  }
  step.value = 3;
}
async function review() {
  await run(async () => {
    if (!source.value) return;
    if (
      grants.value.some(
        ({ grant: g }) => g.selected && !g.targetGroup && !g.matchedUser,
      )
    )
      throw new Error('请补齐已选择主体的组映射');
    const { plan, warnings } = makePlan(
      source.value,
      scope.value,
      clusters.value,
    );
    planned.value = plan;
    notes.value = warnings;
    preview.value = await migrateV3(plan);
    query.value = '';
    action.value = '';
    confirm.value = '';
    step.value = 4;
  });
}
async function execute() {
  const digest = preview.value?.digest;
  const plan = planned.value;
  if (!plan || !digest || confirm.value !== '迁移') return;
  const ok = await ElMessageBox.confirm(
    '将先导入新集群，再写入平台数据和集群授权。已成功导入的集群不会自动删除。',
    '确认执行迁移',
    {
      type: 'warning',
      confirmButtonText: '执行迁移',
      cancelButtonText: '取消',
    },
  ).catch(() => false);
  if (!ok) return;
  await run(async () => {
    if (plan !== planned.value || digest !== preview.value?.digest)
      throw new Error('预览已变更，请重新核对');
    const current = await migrationInventory();
    const created: Record<string, string> = Object.create(null);
    for (const row of active.value) {
      if (row.existing) {
        if (current.clusters[row.name] !== row.existing)
          throw new Error('已有集群发生变化，请返回重新校验');
        continue;
      }
      if (Object.hasOwn(current.clusters, row.name) || !row.credential)
        throw new Error('目标已变化或凭据缺失，请返回重新预览');
      created[row.name] = await addV3Cluster(row.name, row.credential);
      inventory.value = await migrationInventory();
      row.existing = inventory.value.clusters[row.name] ?? '';
      if (!row.existing || row.existing !== created[row.name])
        throw new Error(`未能确认集群 ${row.name} 已导入，请先检查集群列表`);
      row.mode = 'existing';
      row.credential = undefined;
      row.raw = '';
      added.value.push(row.name);
    }
    report.value = await migrateV3(plan, digest, created);
    clearCredentials();
    step.value = 6;
    query.value = '';
    action.value = '';
    confirm.value = '';
  });
}
async function retry() {
  await run(async () => {
    await init();
    const plan = planned.value;
    if (!plan) throw new Error('请重新生成迁移计划');
    preview.value = await migrateV3(plan);
    step.value = 4;
    confirm.value = '';
  });
}
function download() {
  saveBlobAs(
    new Blob(
      [
        JSON.stringify(
          {
            timestamp: new Date().toISOString(),
            applied: report.value?.applied,
            grantsApplied: report.value?.grantsApplied,
            error: report.value?.error,
            items: diff.value,
            manual: warningList.value,
          },
          null,
          2,
        ),
      ],
      { type: 'application/json' },
    ),
    'kubuddy-v3-report.json',
  );
}
async function backup() {
  await run(async () => {
    const data = await requestClient.get('/api/config.kubuddy.cn/v4/backup', {
      params: {
        sections:
          'roles,groups,groupRoles,userGroups,users,clusters,systemConfigs',
        includeMfa: false,
        includeClusterSecret: false,
        includeHelmPassword: false,
      },
    });
    saveBlobAs(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
      'kubuddy-target-snapshot.json',
    );
  });
}
function back() {
  error.value = '';
  if (step.value === 2) clearCredentials();
  else if (step.value === 1) {
    source.value = undefined;
    selected.value = [];
  }
  if (step.value > 0) step.value--;
}
function selectMatched(value: boolean) {
  for (const { grant: g } of grants.value) {
    if (value)
      g.targetGroup = g.matched && !g.matchedUser ? g.subject.name : '';
    g.selected = value && g.matched;
  }
}
function toggleSource(value: boolean) {
  selected.value = value ? choices.value.map((r) => r.i) : [];
}
onMounted(() => run(init));
</script>

<template>
  <section v-loading="busy" class="wizard">
    <header>
      <h2>从 Kuboard v3 迁移</h2>
      <el-button class="end" @click="backup">下载目标配置快照</el-button>
      <el-button @click="emit('close')">返回备份</el-button>
    </header>
    <ol>
      <li
        v-for="(label, i) in steps"
        :key="label"
        :class="{ done: i < step, current: i === step }"
      >
        <b>{{ i + 1 }}</b>{{ label }}
      </li>
    </ol>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <article v-if="step === 0">
      <h3>只读连接源站</h3>
      <p>
        读取账号可见的用户、角色、集群和配置。迁移前建议下载一份目标配置快照。
      </p>
      <el-radio-group
        v-model="method"
        @change="
          resetSecret();
          source = undefined;
        "
      >
        <el-radio-button value="password">用户名与密码</el-radio-button>
        <el-radio-button value="accessKey">访问密钥</el-radio-button>
        <el-radio-button value="file">离线清单</el-radio-button>
      </el-radio-group>
      <div v-if="method !== 'file'" class="form">
        <label
          >v3 站点根地址<el-input
            v-model.trim="origin"
            placeholder="https://kuboard.example.org"
            @input="source = undefined"
        /></label>
        <label
          >v3 用户名<el-input
            v-model.trim="username"
            autocomplete="off"
            @input="source = undefined"
        /></label>
        <label
          >{{ method === 'password' ? '密码' : 'AK.SK'
          }}<el-input
            v-model="secret"
            autocomplete="new-password"
            type="password"
            @input="source = undefined"
        /></label>
        <label v-if="method === 'password'"
          >动态验证码（如已开启）<el-input
            v-model="passcode"
            inputmode="numeric"
            maxlength="6"
            autocomplete="off"
        /></label>
        <el-checkbox v-model="skipTLS">跳过源站证书校验</el-checkbox>
        <p>
          内网、HTTP 或自签名来源须在服务端 KUBUDDY_V3_ORIGINS
          中列明。仅访问本站登录入口，不跟随外部登录跳转。
        </p>
      </div>
      <div v-else>
        <p>
          支持 v3 API 的对象数组、含 items
          的列表或按资源类型组织的列表集合。凭据需在后续步骤重新提供。
        </p>
        <input
          ref="file"
          type="file"
          accept=".json,application/json"
          @change="source = undefined"
        />
      </div>
      <el-button type="primary" @click="connect">
        {{ method === 'file' ? '读取清单' : '测试连接' }}
      </el-button>
      <template v-if="source">
        <h3>已读取 {{ source.items.length }} 个可见对象</h3>
        <div class="line">
          <el-tag v-for="v in counts" :key="v.kind" type="info">
            {{ v.label }} {{ v.count }}
          </el-tag>
        </div>
        <el-alert
          v-for="note in source.warnings"
          :key="note"
          type="warning"
          :title="note"
          :closable="false"
        />
      </template>
    </article>

    <article v-if="step === 1">
      <h3>选择迁移范围</h3>
      <div class="line">
        <el-button link type="primary" @click="toggleSource(true)">
          全选
        </el-button>
        <el-button link @click="toggleSource(false)">清空选择</el-button>
        <span>已选择 {{ selected.length }} 项</span>
      </div>
      <el-table :data="choices" max-height="385">
        <el-table-column label="迁移" width="70">
          <template #default="{ row }">
            <el-checkbox
              v-model="selected"
              :value="row.i"
              :aria-label="row.obj.metadata.name"
            >
              <span></span>
            </el-checkbox>
          </template>
        </el-table-column>
        <el-table-column prop="kind" label="类型" width="170" />
        <el-table-column label="对象" min-width="190">
          <template #default="{ row }">
            {{ row.obj.metadata.name }}
          </template>
        </el-table-column>
        <el-table-column label="说明" min-width="180">
          <template #default="{ row }">
            {{ row.obj.spec.description || row.obj.spec.fullName || '—' }}
          </template>
        </el-table-column>
      </el-table>
      <div class="line">
        <el-checkbox v-model="scope.profiles">
          更新同名用户的姓名和邮箱
        </el-checkbox>
        <el-checkbox
          v-model="scope.branding"
          :disabled="!source?.branding?.name && !source?.branding?.loginTitle"
        >
          更新品牌文字
        </el-checkbox>
        <el-checkbox
          v-model="scope.login"
          :disabled="!source?.login?.mfaPolicy?.forceMfa"
        >
          迁移强制 MFA 策略
        </el-checkbox>
      </div>
      <el-alert
        title="已有账号保留密码和 MFA。新账号需管理员重置密码。SSO、登录会话、访问密钥及审计记录不会导入。"
        type="info"
        :closable="false"
      />
    </article>

    <article v-if="step === 2">
      <h3>逐个确认集群</h3>
      <p>
        v3 不会返回集群凭据。新集群须重新提供 kubeconfig 或 ServiceAccount
        Token，已接入的集群可直接映射。
      </p>
      <div class="line">
        <el-button @click="addTarget">补充集群</el-button>
        <el-button :disabled="active.length === 0" @click="checkAll">
          全部校验
        </el-button>
      </div>
      <el-empty
        v-if="clusters.length === 0"
        description="没有选中的集群，可直接迁移平台数据"
      />
      <section
        v-for="(row, i) in clusters"
        :key="i"
        v-loading="row.checking"
        class="target"
      >
        <div class="line">
          <strong>{{ row.source || '补充集群' }}</strong>
          <el-select
            v-model="row.mode"
            style="width: 188px"
            @change="changeMode(row)"
          >
            <el-option
              label="已接入集群"
              value="existing"
              :disabled="targets.length === 0"
            />
            <el-option label="kubeconfig" value="kubeconfig" />
            <el-option label="ServiceAccount Token" value="token" />
            <el-option label="跳过" value="skip" />
          </el-select>
          <template v-if="row.mode !== 'skip'">
            <el-select
              v-if="row.mode === 'existing'"
              v-model="row.name"
              placeholder="选择已有集群"
              style="width: 220px"
              filterable
              @change="invalidate(row)"
            >
              <el-option v-for="t in targets" :key="t" :label="t" :value="t" />
            </el-select>
            <el-input
              v-else
              v-model.trim="row.name"
              placeholder="目标集群名"
              style="max-width: 240px"
              @input="invalidate(row)"
            />
            <el-button @click="check(row)">校验凭据</el-button>
            <el-tag v-if="row.inspected" type="success">
              {{ row.inspected.version }} · {{ row.grants.length }} 条候选授权
            </el-tag>
          </template>
          <el-button v-if="!row.source" link @click="clusters.splice(i, 1)">
            移除
          </el-button>
        </div>
        <template v-if="row.mode === 'token' || row.mode === 'kubeconfig'">
          <el-input
            v-if="row.mode === 'token'"
            v-model.trim="row.endpoint"
            placeholder="https://apiserver.example.org:6443"
            @input="invalidate(row)"
          />
          <el-input
            v-model="row.raw"
            :type="row.mode === 'token' ? 'password' : 'textarea'"
            autocomplete="off"
            :rows="4"
            placeholder="粘贴当前集群的凭据"
            @input="invalidate(row)"
          />
          <el-checkbox
            v-if="row.mode === 'kubeconfig'"
            v-model="row.insecure"
            @change="invalidate(row)"
          >
            跳过 apiserver 证书主机名校验
          </el-checkbox>
          <p v-else>
            请确认目标地址可信。现有 Token 导入方式不验证服务器证书。
          </p>
        </template>
        <el-alert
          v-if="row.error"
          type="error"
          :closable="false"
          :title="row.error"
        />
        <p v-for="msg in row.inspected?.warnings" :key="msg">{{ msg }}</p>
      </section>
    </article>

    <article v-if="step === 3">
      <h3>集群授权映射</h3>
      <p>
        仅默认选中与本次所选 v3
        用户、组匹配的授权。其余主体可手动指定目标组。集群内的权限不会提升为平台权限。
      </p>
      <div class="line">
        <el-button @click="selectMatched(true)">只选择已匹配项</el-button>
        <el-button @click="selectMatched(false)">清空选择</el-button>
      </div>
      <el-table
        :data="grants"
        empty-text="暂无可自动映射的集群授权"
        max-height="455"
      >
        <el-table-column type="expand">
          <template #default="{ row }">
            <pre>{{ JSON.stringify(row.grant.rules, null, 2) }}</pre>
          </template>
        </el-table-column>
        <el-table-column label="迁移" width="70">
          <template #default="{ row }">
            <el-checkbox
              v-model="row.grant.selected"
              :disabled="!row.grant.matchedUser && !row.grant.targetGroup"
              :aria-label="row.grant.subject.name"
            />
          </template>
        </el-table-column>
        <el-table-column label="范围" min-width="152">
          <template #default="{ row }">
            {{ row.cluster }} /
            {{ row.grant.namespace || '整个集群' }}
          </template>
        </el-table-column>
        <el-table-column label="原主体" min-width="160">
          <template #default="{ row }">
            {{ row.grant.subject.kind }} ·
            {{ row.grant.subject.name }}
          </template>
        </el-table-column>
        <el-table-column label="来源角色" min-width="160">
          <template #default="{ row }">
            {{ row.grant.role }}
            <p>{{ row.grant.binding }}</p>
          </template>
        </el-table-column>
        <el-table-column label="目标主体" min-width="220">
          <template #default="{ row }">
            <span v-if="row.grant.matchedUser"
              >用户 · {{ row.grant.matchedUser }}</span
            >
            <el-select
              v-else
              v-model="row.grant.targetGroup"
              placeholder="未匹配，指定用户组"
              clearable
              filterable
              @change="row.grant.selected = !!$event"
            >
              <el-option v-for="g in groups" :key="g" :value="g" />
            </el-select>
          </template>
        </el-table-column>
      </el-table>
    </article>

    <article v-if="step === 4 || step === 6">
      <h3>{{ step === 4 ? '差异预览 · 尚未写入' : '只读迁移报告' }}</h3>
      <template v-if="step === 6">
        <el-alert
          v-if="report?.error"
          :title="report.error"
          type="error"
          :closable="false"
        />
        <el-alert
          v-else
          title="平台数据和集群授权已处理，请逐项核对跳过与冲突记录。"
          type="success"
          :closable="false"
        />
        <div class="line">
          <el-button @click="download">下载 JSON 报告</el-button>
          <el-button v-if="report?.error" type="primary" @click="retry">
            重新预览并重试授权
          </el-button>
          <router-link to="/cluster/clusters">检查集群同步 →</router-link>
        </div>
      </template>
      <div class="line">
        <el-button
          v-for="(label, k) in actions"
          :key="k"
          :type="action === k ? 'primary' : 'default'"
          @click="action = action === k ? '' : k"
        >
          {{ label }} {{ diff.filter((v) => v.action === k).length }}
        </el-button>
        <el-input
          v-model="query"
          placeholder="搜索类型、名称或原因"
          clearable
          style="max-width: 280px"
        />
      </div>
      <el-table
        :data="visibleDiff"
        max-height="386"
        empty-text="没有符合条件的记录"
      >
        <el-table-column prop="type" label="类型" width="115" />
        <el-table-column prop="name" label="名称" min-width="230" />
        <el-table-column prop="operation" label="处理" width="100" />
        <el-table-column prop="message" label="详情" min-width="240" />
      </el-table>
      <el-collapse>
        <el-collapse-item
          :title="`需人工复核与后续操作（${warningList.length}）`"
        >
          <ul>
            <li v-for="item in warningList" :key="item">{{ item }}</li>
          </ul>
        </el-collapse-item>
        <el-collapse-item title="查看将写入的角色与规则">
          <pre>{{
            JSON.stringify(
              [
                ...(planned?.platform.roles ?? []),
                ...(planned?.kubernetes.roles ?? []),
              ],
              null,
              2,
            )
          }}</pre>
        </el-collapse-item>
      </el-collapse>
    </article>

    <article v-if="step === 5">
      <h3>核对执行范围</h3>
      <p>
        将新建 {{ diff.filter((v) => v.action === 'create').length }} 项，更新
        {{ diff.filter((v) => v.action === 'update').length }}
        项。冲突对象保留本地内容。
      </p>
      <p>
        按顺序导入新集群、平台数据、集群授权。授权事务失败时会回滚当前阶段，保留此前完成的操作。
      </p>
      <el-alert
        v-if="planned?.requireMfa"
        type="warning"
        title="本次将要求用户绑定 MFA，请确保管理员已准备好验证方式。"
        :closable="false"
      />
      <el-alert
        v-if="added.length > 0"
        :title="`已接入 ${added.join('、')}，重试时将继续使用这些集群`"
        :closable="false"
        type="info"
      />
      <el-input
        v-model="confirm"
        placeholder="输入“迁移”确认"
        style="max-width: 290px"
      />
    </article>

    <footer>
      <el-button v-if="step > 0 && step < 6" @click="back">上一步</el-button>
      <el-button
        v-if="step === 0"
        type="primary"
        :disabled="!source"
        @click="step = 1"
      >
        选择内容
      </el-button>
      <el-button v-else-if="step === 1" type="primary" @click="configure">
        配置集群凭据
      </el-button>
      <el-button
        v-else-if="step === 2"
        type="primary"
        :disabled="clusters.some((c) => c.checking)"
        @click="authorize"
      >
        确认集群授权
      </el-button>
      <el-button v-else-if="step === 3" type="primary" @click="review">
        生成差异预览
      </el-button>
      <el-button
        v-else-if="step === 4"
        type="primary"
        :disabled="diff.length === 0"
        @click="step = 5"
      >
        核对并执行
      </el-button>
      <el-button
        v-else-if="step === 5"
        type="danger"
        :disabled="confirm !== '迁移'"
        @click="execute"
      >
        确认迁移
      </el-button>
      <el-button v-else type="primary" @click="emit('close')">完成</el-button>
    </footer>
  </section>
</template>

<style scoped>
.wizard,
article,
.target,
.form,
.form > label:not(.el-checkbox) {
  display: grid;
  gap: 15px;
  min-width: 0;
}

.wizard {
  padding: 18px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
}

h2 {
  font-size: 17px;
  font-weight: 600;
}

h3 {
  font-size: 15px;
  font-weight: 600;
}

header,
footer,
.line,
ol,
ol li {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}

.end {
  margin-left: auto;
}

ol {
  justify-content: space-between;
  padding: 14px 0;
  border-block: 1px solid var(--el-border-color-lighter);
}

ol li,
p {
  font-size: 13px;
  color: var(--el-text-color-regular);
}

ol b {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  background: var(--el-fill-color);
  border-radius: 50%;
}

ol .done b {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}

.current {
  font-weight: 600;
  color: var(--el-color-primary);
}

.current b {
  color: white;
  background: var(--el-color-primary);
}

article {
  justify-items: start;
}

article > .el-table,
article > .el-collapse,
.form,
.target {
  width: 100%;
}

.form {
  grid-template-columns: repeat(auto-fit, minmax(min(290px, 100%), 1fr));
  max-width: 820px;
}

.form > label:not(.el-checkbox) {
  gap: 7px;
}

.target {
  padding: 14px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
}

footer {
  justify-content: flex-end;
  padding-top: 16px;
  border-top: 1px solid var(--el-border-color-lighter);
}

ul {
  margin-left: 16px;
  overflow-wrap: anywhere;
  list-style: disc;
}

pre {
  max-height: 340px;
  padding: 12px;
  overflow: auto;
  font-size: 12px;
  background: var(--el-fill-color-lighter);
}

a {
  color: var(--el-color-primary);
}
</style>
