<script setup lang="ts">
import type { KubuddyProxyDiscovery, ProxyMethod } from '#/api/core/k8s-proxy';

import { computed, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { k8sGetPath } from '#/api/core/k8s';
import {
  buildProxyPath,
  callProxy,
  clearProxyCookie,
  proxyDiscover,
  setProxyCookie,
} from '#/api/core/k8s-proxy';

import IsolatedService from './IsolatedService.vue';

defineOptions({ name: 'ServiceProxyDialog' });

const props = defineProps<{
  autoOpen?: boolean;
  clusterId: string;
  /**
   * 打开时的初始子路径（Addon 快捷链接会把链接 URL 直接带进来）。
   * 例：'/grafana/login'。
   */
  initialPath?: string;
  /** 打开时预选的端口（行级「访问」按所选端口直达）。 */
  initialPort?: number | string;
  modelValue: boolean;
  name: string;
  namespace: string;
  protocol?: 'http' | 'https';
  /** services 或 pods。 */
  resource: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
});

const loading = ref(false);
const scheme = ref(props.protocol || 'http');
const web = ref(false);
const error = ref('');
const ports = ref<{ label: string; value: number | string }[]>([]);
const port = ref<null | number | string>(null);
const discovery = ref<KubuddyProxyDiscovery | null>(null);
const discovering = ref(false);

const method = ref<ProxyMethod>('GET');
const subPath = ref('/');
const body = ref('');
const calling = ref(false);
const result = ref<null | { body: string; status: number; type: string }>(null);

/** 从对象里取端口清单（Service 取 spec.ports，Pod 取 containers[].ports）。 */
function extractPorts(obj: any): { label: string; value: number }[] {
  if (props.resource === 'services') {
    return (obj?.spec?.ports ?? []).map((p: any) => ({
      label: `${(p.name ? `${p.name} / ` : '') + p.port}/${p.protocol ?? 'TCP'}`,
      value: Number(p.port),
    }));
  }
  const out: { label: string; value: number }[] = [];
  for (const c of obj?.spec?.containers ?? []) {
    for (const p of c?.ports ?? []) {
      out.push({
        label: `${(c.name ?? '') + (p.name ? ` / ${p.name}` : '')} : ${
          p.containerPort
        }`,
        value: Number(p.containerPort),
      });
    }
  }
  return out;
}

async function loadPorts() {
  loading.value = true;
  error.value = '';
  try {
    // Add-on links specify the endpoint. A proxy-only grant does not
    // authorize fetching the underlying Service or Pod.
    if (props.initialPort !== undefined) {
      const chosen = props.initialPort;
      ports.value = [{ label: String(chosen), value: chosen }];
      port.value = chosen;
      if (props.autoOpen && visible.value) await openInWindow();
      return;
    }
    const path = `/api/v1/namespaces/${encodeURIComponent(props.namespace)}/${
      props.resource
    }/${encodeURIComponent(props.name)}`;
    const obj = await k8sGetPath(props.clusterId, path);
    ports.value = extractPorts(obj);
    port.value = ports.value[0]?.value ?? null;
    if (props.autoOpen && visible.value) await openInWindow();
  } catch (error_: any) {
    error.value = error_?.message ?? '读取端口失败';
  } finally {
    loading.value = false;
  }
}

async function discover() {
  if (port.value === null) {
    ElMessage.warning('请选择端口');
    return;
  }
  discovering.value = true;
  error.value = '';
  try {
    const res = await proxyDiscover({
      clusterId: props.clusterId,
      name: props.name,
      namespace: props.namespace,
      port: port.value,
      protocol: scheme.value,
      resource: props.resource,
    });
    discovery.value = res;
    if (!res.sign) throw new Error('缺少代理签名');
    if (res.ticketVersion !== 2) setProxyCookie(res.sign);
  } catch (error_: any) {
    discovery.value = null;
    error.value = error_?.message ?? '服务发现失败';
  } finally {
    discovering.value = false;
  }
}

/** 拼一次完整的转发路径。 */
function proxyPath() {
  const cluster = discovery.value?.clusterName || props.clusterId;
  return buildProxyPath({
    cluster,
    name: props.name,
    namespace: props.namespace,
    path: subPath.value,
    port: port.value ?? 0,
    protocol: scheme.value,
    resource: props.resource,
  });
}

/** 把响应体转成可展示文本（Blob / 对象 / 字符串都兜住）。 */
async function renderBody(raw: any): Promise<string> {
  if (raw === undefined || raw === null) {
    return '';
  }
  if (typeof raw === 'string') {
    return raw;
  }
  if (raw instanceof Blob) {
    return await raw.text();
  }
  try {
    return JSON.stringify(raw, null, 2);
  } catch {
    return String(raw);
  }
}

async function send() {
  if (!discovery.value) {
    ElMessage.warning('先做一次服务发现');
    return;
  }
  calling.value = true;
  result.value = null;
  try {
    const res = await callProxy({
      body: method.value === 'GET' ? undefined : body.value,
      method: method.value,
      session: discovery.value,
      path: proxyPath(),
    });
    const text = await renderBody(res.body);
    result.value = {
      body: text.length > 4000 ? `${text.slice(0, 4000)}…` : text,
      status: res.status,
      type: res.contentType,
    };
  } catch (error_: any) {
    result.value = {
      body: String(error_?.message ?? error_),
      status: Number(error_?.status ?? 0),
      type: 'error',
    };
  } finally {
    calling.value = false;
  }
}

async function openInWindow() {
  if (!discovery.value) await discover();
  if (discovery.value && visible.value) web.value = true;
}
watch([scheme, port], () => {
  discovery.value = null;
  web.value = false;
});
watch(
  visible,
  (open) => {
    if (open) {
      scheme.value = props.protocol || 'http';
      port.value = null;
      result.value = null;
      discovery.value = null;
      subPath.value = props.initialPath || '/';
      body.value = '';
      method.value = 'GET';
      void loadPorts();
    } else {
      if (discovery.value?.ticketVersion !== 2) clearProxyCookie();
      web.value = false;
      discovery.value = null;
    }
  },
  { immediate: true },
);
</script>

<template>
  <el-dialog v-model="visible" append-to-body title="端口代理" width="720px">
    <el-alert
      :closable="false"
      show-icon
      title="代理会话绑定当前账号与服务。活跃时自动续签，过期后请重新授权。"
      type="info"
    />

    <el-alert
      v-if="error"
      :closable="false"
      :title="error"
      class="mt-3"
      type="error"
    />

    <el-form class="mt-3" label-width="96px">
      <el-form-item label="协议">
        <el-select v-model="scheme">
          <el-option value="http" label="HTTP" /><el-option
            value="https"
            label="HTTPS"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="端口">
        <el-select v-model="port" :loading="loading" placeholder="选择端口">
          <el-option
            v-for="p in ports"
            :key="p.value"
            :label="p.label"
            :value="p.value"
          />
        </el-select>
        <el-button :loading="discovering" class="ml-2" @click="discover">
          服务发现
        </el-button>
      </el-form-item>
    </el-form>

    <el-descriptions v-if="discovery" :column="2" border size="small">
      <el-descriptions-item label="目标 IP">
        {{ discovery.clusterIP || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="集群名">
        {{ discovery.clusterName || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="用户 Header">
        {{ discovery.userHeader || '未设置' }}
      </el-descriptions-item>
      <el-descriptions-item label="组 Header">
        {{ discovery.groupsHeader || '未设置' }}
      </el-descriptions-item>
      <el-descriptions-item label="会话截至">
        {{ discovery.cookieTTL || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="禁用 Rebase">
        {{ discovery.disableRebase || 'false' }}
      </el-descriptions-item>
      <el-descriptions-item v-if="discovery.metrics" label="代理统计" :span="2">
        签发 {{ discovery.metrics.issued }} · 续签
        {{ discovery.metrics.renewed }} · 过期 {{ discovery.metrics.expired }} ·
        拒绝 {{ discovery.metrics.rejected }} · 转发
        {{ discovery.metrics.forwarded }} · 失败 {{ discovery.metrics.failed }}
      </el-descriptions-item>
    </el-descriptions>

    <el-divider content-position="left">代理请求</el-divider>
    <div class="row">
      <el-select v-model="method" style="width: 110px">
        <el-option label="GET" value="GET" />
        <el-option label="POST" value="POST" />
        <el-option label="PUT" value="PUT" />
        <el-option label="PATCH" value="PATCH" />
        <el-option label="DELETE" value="DELETE" />
      </el-select>
      <el-input v-model="subPath" placeholder="/" />
      <el-button
        :loading="calling"
        data-testid="btn-proxy-send"
        type="primary"
        @click="send"
      >
        发送
      </el-button>
      <el-button @click="openInWindow">打开服务页面</el-button>
    </div>
    <el-input
      v-if="method !== 'GET'"
      v-model="body"
      :rows="4"
      class="mt-2"
      placeholder="请求体（JSON）"
      type="textarea"
    />

    <div v-if="result" class="mt-3">
      <el-alert
        :closable="false"
        :title="`HTTP ${result.status} ${result.type}`"
        type="success"
      />
      <pre class="raw">{{ result.body }}</pre>
    </div>
  </el-dialog>
  <el-dialog
    v-model="web"
    append-to-body
    destroy-on-close
    fullscreen
    title="服务访问"
  >
    <IsolatedService
      v-if="web && discovery && port"
      :session="discovery"
      :cluster="discovery.clusterName || clusterId"
      :namespace="namespace"
      :name="name"
      :resource="resource"
      :port="port"
      :protocol="scheme"
      :path="subPath"
      @renew="discover"
    />
    <el-alert v-if="error" type="error" :title="error" />
  </el-dialog>
</template>

<style scoped>
.row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.mt-2 {
  margin-top: 8px;
}

.mt-3 {
  margin-top: 12px;
}

.ml-2 {
  margin-left: 8px;
}

.raw {
  padding: 8px;
  margin: 8px 0 0;
  overflow: auto;
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
}
</style>
