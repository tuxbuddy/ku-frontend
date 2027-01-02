<script setup lang="ts">
import type { ResourceContext } from '../helpers';
import type { Catalog, Schema } from '../openApiForm';

import { computed, onMounted, ref, shallowRef } from 'vue';
import { useRouter } from 'vue-router';

import { parse, stringify } from 'yaml';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';

import { createSeed, formFor, formGuard } from '../formDefinitions';
import { schemaFor } from '../openApiForm';
import SchemaField from './SchemaField.vue';
import YamlCompare from './YamlCompare.vue';
const props = defineProps<{
  editing?: boolean;
  info: ResourceContext & { name?: string };
}>();
const router = useRouter();
const catalog = shallowRef<Catalog>({});
const draft = shallowRef<any>();
const original = shallowRef<any>();
const schema = shallowRef<Schema>({});
const error = ref('');
const gateMode = ref(false);
const hint = ref('');
const known = ref(false);
const loading = ref(false);
const missing = ref(false);
const mode = ref<'form' | 'yaml'>('form');
const review = ref(false);
const saving = ref(false);
const validated = ref(false);
const yaml = ref('');
const header = computed(() => {
  const def = formFor(props.info.resource, props.info.apiGroup);
  if (!def) throw new Error('当前资源没有表单定义');
  return def;
});
const kind = computed(() => (gateMode.value ? 'Pod' : header.value.kind));
const group = computed(() => (gateMode.value ? '' : props.info.apiGroup));
const version = computed(() =>
  gateMode.value ? 'v1' : props.info.version || header.value.version,
);
const resource = computed(() =>
  gateMode.value ? 'pods' : props.info.resource,
);
const apiBase = computed(() =>
  group.value
    ? `/apis/${group.value}/${version.value}`
    : `/api/${version.value}`,
);
const base = computed(
  () => `/k8s-api/${encodeURIComponent(props.info.clusterId)}`,
);
const endpoint = computed(() => {
  const ns = header.value.namespaced
    ? `/namespaces/${encodeURIComponent(props.info.namespace)}`
    : '';
  const item = props.editing
    ? `/${encodeURIComponent(props.info.name || '')}`
    : '';
  return `${base.value}${apiBase.value}${ns}/${resource.value}${item}`;
});
const secret = computed(() => kind.value === 'Secret');
const buffer = shallowRef<any>();
const encode = (obj: any) =>
  stringify(obj, { lineWidth: 0, aliasDuplicateObjects: false });
const initial = computed(() => (original.value ? encode(original.value) : ''));
const outgoing = computed(() => (buffer.value ? encode(buffer.value) : ''));
function describe(e: any) {
  return e?.response?.data?.message || e?.message || '请求未完成，请重试';
}
function replace(obj: any) {
  draft.value = obj;
  validated.value = false;
  error.value = '';
}
function editable(obj: any) {
  // Vue proxies cannot be structured-cloned. Serialize as the JSON sent over the wire.
  const jsonSnapshot = JSON.stringify(obj);
  const copy = JSON.parse(jsonSnapshot);
  delete copy.status;
  delete copy.metadata.managedFields;
  return copy;
}
async function probe(path: string) {
  const res = await requestClient.request<any>(base.value + path, {
    method: 'get',
    responseReturn: 'raw',
    validateStatus: (s: number) => [200, 403, 404].includes(s),
  });
  return res.status === 200 ? res.data : res.status === 404 ? null : undefined;
}
async function load() {
  if (
    !props.info.clusterId ||
    !header.value ||
    (header.value.namespaced && !props.info.namespace) ||
    (props.editing && !props.info.name)
  ) {
    error.value = '页面缺少集群或资源定位信息';
    return;
  }
  loading.value = true;
  error.value = '';
  hint.value = '';
  mode.value = 'form';
  missing.value = false;
  known.value = false;
  gateMode.value = false;
  draft.value = undefined;
  catalog.value = {};
  schema.value = {};
  validated.value = false;
  try {
    const discovery = await probe(apiBase.value).catch(() => undefined);
    missing.value =
      discovery === null ||
      Boolean(
        discovery?.resources &&
        discovery.resources.every((x: any) => x.name !== props.info.resource),
      );
    if (
      missing.value &&
      props.info.resource === 'podschedulingreadiness' &&
      !props.editing
    ) {
      gateMode.value = true;
      missing.value = false;
    }
    if (missing.value) {
      hint.value = `该集群未提供 ${apiBase.value}/${
        resource.value
      }，可先查看表单模板。保存前请安装相应 CRD 或切换 API 版本。`;
    }
    if (props.editing) {
      original.value = editable(await requestClient.get(endpoint.value));
      replace(structuredClone(original.value));
    } else {
      replace(
        gateMode.value
          ? {
              apiVersion: 'v1',
              kind: 'Pod',
              metadata: {
                name: '',
                namespace: props.info.namespace,
                labels: {},
                annotations: {},
              },
              spec: {
                schedulingGates: [{ name: '' }],
                containers: [{ name: 'main', image: '' }],
              },
            }
          : createSeed(resource.value, version.value, props.info.namespace),
      );
    }
    const document = missing.value
      ? undefined
      : await probe(`/openapi/v3${apiBase.value}`).catch(() => undefined);
    catalog.value = document?.components?.schemas ?? {};
    const root = schemaFor(
      catalog.value,
      group.value,
      kind.value,
      version.value,
    );
    if (root) {
      schema.value = root;
      known.value = true;
    } else if (!hint.value)
      hint.value =
        '集群未返回该版本的字段定义，已使用内置模板与已有字段，可切换 YAML 或执行服务端预检。';
  } catch (error_) {
    error.value = describe(error_);
  } finally {
    loading.value = false;
  }
}
function object() {
  const obj =
    mode.value === 'yaml'
      ? parse(yaml.value, { maxAliasCount: 100 })
      : draft.value;
  if (gateMode.value) {
    if (
      obj?.kind !== 'Pod' ||
      obj.apiVersion !== 'v1' ||
      obj.metadata?.namespace !== props.info.namespace ||
      !obj.metadata?.name ||
      !obj.spec?.schedulingGates?.length
    )
      throw new Error('请输入 Pod 名称和调度门');
  } else
    formGuard(
      obj,
      resource.value,
      props.info.namespace,
      version.value,
      original.value,
    );
  return obj;
}
async function switchMode() {
  try {
    if (mode.value === 'form') {
      if (secret.value)
        await ElMessageBox.confirm(
          '切换后可看到 Secret 全部内容，请注意屏幕安全。',
          '显示 YAML',
        );
      yaml.value = encode(draft.value);
      mode.value = 'yaml';
    } else {
      const next = parse(yaml.value, { maxAliasCount: 100 });
      if (
        !next?.metadata ||
        next.kind !== kind.value ||
        next.apiVersion !== draft.value.apiVersion
      )
        throw new Error('请保留当前版本、对象类型和 metadata');
      replace(next);
      mode.value = 'form';
    }
    error.value = '';
  } catch (error_) {
    if (error_ !== 'cancel' && error_ !== 'close')
      error.value = describe(error_);
  }
}
async function check() {
  error.value = '';
  saving.value = true;
  validated.value = false;
  try {
    const obj = object();
    await requestClient.request(endpoint.value, {
      method: props.editing ? 'put' : 'post',
      data: obj,
      params: { dryRun: 'All', fieldValidation: 'Strict' },
    });
    validated.value = true;
    ElMessage.success('服务端预检通过，未保存对象');
  } catch (error_) {
    error.value = describe(error_);
  } finally {
    saving.value = false;
  }
}
function prepare() {
  try {
    buffer.value = object();
    review.value = true;
    error.value = '';
  } catch (error_) {
    error.value = describe(error_);
  }
}
async function save() {
  saving.value = true;
  try {
    await requestClient.request(endpoint.value, {
      method: props.editing ? 'put' : 'post',
      data: buffer.value,
      params: { fieldValidation: 'Strict' },
    });
    review.value = false;
    ElMessage.success(props.editing ? '保存成功' : '创建成功');
    if (props.editing) await load();
    else router.back();
  } catch (error_) {
    review.value = false;
    error.value = describe(error_);
  } finally {
    saving.value = false;
  }
}
function secretPair() {
  const x = draft.value;
  const data = { ...x.stringData };
  for (const key of x.type === 'kubernetes.io/tls'
    ? ['tls.crt', 'tls.key']
    : x.type === 'kubernetes.io/dockerconfigjson'
      ? ['.dockerconfigjson']
      : x.type === 'kubernetes.io/basic-auth'
        ? ['username', 'password']
        : ['ssh-privatekey']) {
    if (!Object.hasOwn(data, key) && !Object.hasOwn(x.data ?? {}, key))
      data[key] = '';
  }
  replace({ ...x, stringData: data });
}
onMounted(load);
</script>
<template>
  <div v-loading="loading" class="resource-form">
    <div class="bar">
      <div>
        <div class="heading">
          {{ editing ? '编辑' : '创建' }} {{ kind }}
          <el-tag v-if="known" size="small" type="success">集群字段定义</el-tag>
        </div>
        <div class="context">
          {{ info.clusterId }} · {{ info.namespace || '集群级' }} ·
          {{ draft?.apiVersion || version }}
        </div>
      </div>
      <div class="actions">
        <el-button @click="router.back()">返回</el-button>
        <el-button :disabled="!draft" @click="switchMode">
          {{ mode === 'form' ? '切换 YAML' : '切换表单' }}
        </el-button>
        <el-button v-if="editing" @click="load">重新加载</el-button>
        <el-button
          :disabled="!draft || missing"
          :loading="saving"
          @click="check"
        >
          {{ validated ? '预检通过' : '服务端预检' }}
        </el-button>
        <el-button
          :disabled="!draft || missing"
          :loading="saving"
          type="primary"
          @click="prepare"
        >
          {{ editing ? '保存' : '创建' }}
        </el-button>
      </div>
    </div>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <el-alert v-if="hint" :title="hint" type="warning" :closable="false" />
    <el-alert
      v-if="gateMode"
      title="此集群使用 Pod 的 spec.schedulingGates 管理调度就绪。将创建带调度门的 Pod，移除所有调度门后才会调度。"
      type="info"
      :closable="false"
    />
    <el-alert
      v-if="resource === 'networkpolicies' && !editing"
      title="空的 podSelector 会选择命名空间内全部 Pod。请核对标签与允许的流量范围。"
      type="warning"
      :closable="false"
    />
    <div v-if="draft && mode === 'form'">
      <div v-if="secret" class="secret">
        <span
          >新增内容可填入 stringData，已有 data 以 Base64 保存。相同键由
          stringData 覆盖。</span
        >
        <el-button
          v-if="
            [
              'kubernetes.io/tls',
              'kubernetes.io/dockerconfigjson',
              'kubernetes.io/basic-auth',
              'kubernetes.io/ssh-auth',
            ].includes(draft.type)
          "
          size="small"
          @click="secretPair"
        >
          补全所需键
        </el-button>
      </div>
      <SchemaField
        :model-value="draft"
        :schema="schema"
        :catalog="catalog"
        :resource="resource"
        path=""
        :editing="!!editing"
        @update:model-value="replace"
      />
    </div>
    <textarea
      v-else-if="draft"
      v-model="yaml"
      class="yaml"
      aria-label="资源 YAML"
      spellcheck="false"
      @input="validated = false"
    ></textarea>
    <el-dialog
      v-model="review"
      title="确认资源变更"
      width="min(960px,94vw)"
      append-to-body
      destroy-on-close
    >
      <p>{{ editing ? '更新' : '创建' }} · {{ endpoint }}</p>
      <el-alert
        v-if="secret"
        title="已隐藏 Secret 内容。需要核对时，请关闭对话框并切换 YAML。"
        type="info"
        :closable="false"
      />
      <YamlCompare v-else :before="initial" :after="outgoing" />
      <template #footer>
        <el-button @click="review = false">继续编辑</el-button
        ><el-button :loading="saving" type="primary" @click="save">
          确认提交
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>
<style scoped>
.resource-form {
  display: grid;
  gap: 12px;
  align-content: start;
  min-width: 0;
  padding: 16px;
}

.bar,
.actions,
.secret {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.bar,
.secret {
  justify-content: space-between;
  padding: 14px;
  background: var(--el-bg-color);
  border-radius: 8px;
}

.heading {
  font-size: 18px;
  font-weight: 600;
}

.context,
.secret {
  font-size: 13px;
  color: var(--el-text-color-secondary);
  overflow-wrap: anywhere;
}

.yaml {
  width: 100%;
  min-height: 60vh;
  padding: 16px;
  font: 13px/1.65 monospace;
  white-space: pre;
  background: var(--el-fill-color-blank);
}
</style>
