<script setup lang="ts">
import type { KubuddyProxyDiscovery, ProxyMethod } from '#/api/core/k8s-proxy';

import { onBeforeUnmount, ref, watch } from 'vue';

import { ElMessageBox } from '#/adapter/element-plus';
import {
  assertServicePath,
  buildProxyPath,
  callProxy,
} from '#/api/core/k8s-proxy';

const props = defineProps<{
  cluster: string;
  name: string;
  namespace: string;
  path: string;
  port: number | string;
  protocol: string;
  resource: string;
  session: KubuddyProxyDiscovery;
}>();
const emit = defineEmits<{ renew: [] }>();
const current = ref(props.path || '/');
const error = ref('');
const generation = ref(0);
let channel: MessageChannel | undefined;
const methods: Set<ProxyMethod> = new Set([
  'DELETE',
  'GET',
  'PATCH',
  'POST',
  'PUT',
]);
function reload() {
  assertServicePath(current.value);
  channel?.port1.close();
  error.value = '';
  generation.value++;
}
watch(() => props.session, reload);
onBeforeUnmount(() => channel?.port1.close());
function connect(event: Event) {
  const frame = event.target as HTMLIFrameElement;
  if (!frame.contentWindow) return;
  channel?.port1.close();
  channel = new MessageChannel();
  const port = channel.port1;
  let concurrent = 0;
  let total = 0;
  port.addEventListener('message', async ({ data: m }) => {
    if (port !== channel?.port1 || !m) return;
    if (m.error) {
      error.value = String(m.error).slice(0, 480);
      return;
    }
    try {
      if (m.navigate) {
        assertServicePath(m.navigate);
        current.value = m.navigate;
        reload();
        return;
      }
      if (
        typeof m.url !== 'string' ||
        m.url.length > 32_768 ||
        !methods.has(m.method) ||
        !Number.isInteger(m.id)
      )
        throw new Error('服务请求无效');
      if (++total > 10_000 || concurrent >= 128)
        throw new Error('服务请求过多，请重新加载');
      if (
        m.body &&
        ((!(m.body instanceof ArrayBuffer) && typeof m.body !== 'string') ||
          (m.body.byteLength ?? m.body.length) > 8 * 1024 * 1024)
      )
        throw new Error('请求体类型或长度不支持');
      assertServicePath(m.url);
      const path = buildProxyPath({
        cluster: props.cluster,
        namespace: props.namespace,
        resource: props.resource,
        name: props.name,
        port: props.port,
        protocol: props.protocol,
        path: m.url,
      });
      if (m.method !== 'GET') {
        await ElMessageBox.confirm(
          `允许服务 ${props.namespace}/${props.name} 执行 ${
            m.method
          } ${m.url.slice(0, 350)} ？`,
          '确认上游写入',
          {
            type: 'warning',
            confirmButtonText: '允许一次',
            cancelButtonText: '拒绝',
          },
        );
        if (port !== channel?.port1) return;
      }
      concurrent++;
      try {
        const { body, status, contentType, location } = await callProxy({
          path,
          method: m.method,
          binary: true,
          body: m.body,
          session: props.session,
          contentType:
            typeof m.contentType === 'string' ? m.contentType : undefined,
          dashboardId: /^\d+$/.test(m.org) ? m.org : undefined,
        });
        port.postMessage(
          { id: m.id, status, type: contentType, body, location },
          body instanceof ArrayBuffer ? [body] : [],
        );
      } finally {
        concurrent--;
      }
    } catch (error_) {
      const message = error_ instanceof Error ? error_.message : '已取消请求';
      port.postMessage({ id: m.id, error: message });
      if (message.includes('重新授权')) error.value = message;
    }
  });
  port.start();
  frame.contentWindow.postMessage({ path: current.value }, '*', [
    channel.port2,
  ]);
}
</script>
<template>
  <div class="viewer">
    <div class="options">
      <span
        >{{ protocol }}://{{ namespace }}/{{ name }}:{{ port
        }}{{ current }}</span
      >
      <el-button size="small" @click="reload">重新加载</el-button>
      <el-button size="small" type="primary" @click="emit('renew')">
        重新授权
      </el-button>
    </div>
    <el-alert v-if="error" type="warning" :title="error" :closable="false" />
    <iframe
      :key="generation"
      src="/api/cluster.kubuddy.cn/v4/service-view/"
      title="隔离服务视图"
      referrerpolicy="no-referrer"
      sandbox="allow-scripts"
      @load.once="connect"
    ></iframe>
  </div>
</template>
<style scoped>
.viewer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: calc(100vh - 120px);
}

.options {
  display: flex;
  gap: 10px;
  align-items: center;
}

.options span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  font: 13px monospace;
  white-space: nowrap;
}

iframe {
  flex: 1;
  width: 100%;
  min-height: 300px;
  background: #fff;
  border: 1px solid var(--el-border-color);
}
</style>
