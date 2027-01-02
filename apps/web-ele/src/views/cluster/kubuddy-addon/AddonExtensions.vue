<script setup lang="ts">
import type { KObject, Target } from './model';

import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessageBox } from '#/adapter/element-plus';
import ServiceProxyDialog from '#/views/k8s/resource/components/ServiceProxyDialog.vue';

import { info, objectPath, phase, pointLabels } from './model';
import { describe, listAddons, optional } from './operations';
import { authorized, contextFor, runAddon } from './runtime';

const props = defineProps<{
  clusterId: string;
  object: any;
  resource: string;
}>();
type Entry = {
  addon: KObject;
  context: Record<string, unknown>;
  item: any;
  title: string;
};
const router = useRouter();
const points: Record<string, string> = {
  clusters: 'cluster',
  namespaces: 'namespace',
  nodes: 'node',
  pods: 'pod',
  deployments: 'workload',
  daemonsets: 'workload',
  statefulsets: 'workload',
  jobs: 'workload',
  cronjobs: 'workload',
  replicasets: 'workload',
};
const point = computed(() => points[props.resource] || '');
const busy = ref(false);
const entries = shallowRef<Entry[]>([]);
const issues = ref<string[]>([]);
const open = ref(false);
const proxy = ref(false);
const target = ref<Target>();
let cancel = new AbortController();
function reset() {
  cancel.abort();
  cancel = new AbortController();
  entries.value = [];
  issues.value = [];
  open.value = false;
  proxy.value = false;
  busy.value = false;
}
onBeforeUnmount(() => cancel.abort());
watch(() => [props.object?.metadata?.uid, props.clusterId, point.value], reset);
async function discover() {
  if (!point.value || busy.value) return;
  open.value = true;
  busy.value = true;
  issues.value = [];
  entries.value = [];
  const cluster = props.clusterId;
  const signal = cancel.signal;
  try {
    const result = await listAddons(cluster);
    if (signal.aborted) return;
    issues.value = result.issues;
    const available: Entry[] = [];
    for (const addon of result.items) {
      if (
        phase(addon) !== 'READY' ||
        !Array.isArray(addon.spec?.extensions) ||
        addon.spec.extensions.length === 0
      )
        continue;
      const ns =
        point.value === 'namespace'
          ? props.object?.metadata?.name
          : props.object?.metadata?.namespace;
      if (addon.spec.scope === 'Namespace' && addon.metadata.namespace !== ns)
        continue;
      try {
        if (!(await authorized(cluster, addon))) continue;
        for (const item of addon.spec.extensions.slice(0, 100)) {
          const key = item.extensionPoint?.split(
            '-context.extension-point.',
            1,
          )[0] as keyof typeof pointLabels;
          const list =
            key === point.value
              ? [undefined]
              : key === 'container' && point.value === 'pod'
                ? (props.object?.spec?.containers ?? []).map((x: any) => x.name)
                : [];
          const params = item.extensionParams;
          if (!params?.handler) continue;
          for (const container of list) {
            if (signal.aborted) return;
            const context = contextFor(key, props.object, container);
            const script = params.isEnabledFor;
            if (
              script &&
              !/^\s*export\s+function\s+isEnabledFor\s*\([^)]*\)\s*\{\s*return true;?\s*\}\s*$/.test(
                script,
              )
            ) {
              const result = await runAddon({
                addon,
                cluster,
                mode: 'enabled',
                context,
                script,
                signal,
              });
              if (!result.enabled) continue;
            }
            available.push({
              addon,
              item,
              context,
              title:
                (container ? `${container} · ` : '') +
                (params.buttonText || item.id),
            });
          }
        }
      } catch (error) {
        if (!signal.aborted)
          issues.value.push(`${addon.metadata.name} · ${describe(error)}`);
      }
    }
    if (!signal.aborted) entries.value = available;
  } catch (error) {
    if (!signal.aborted) issues.value.push(describe(error));
  } finally {
    if (!signal.aborted) busy.value = false;
  }
}
async function invoke(entry: Entry) {
  const cluster = props.clusterId;
  const signal = cancel.signal;
  const { item, addon, context } = entry;
  busy.value = true;
  issues.value = [];
  try {
    const fresh = await optional(cluster, objectPath(addon));
    if (
      !fresh ||
      phase(fresh) !== 'READY' ||
      fresh.metadata.uid !== addon.metadata.uid ||
      fresh.metadata.resourceVersion !== addon.metadata.resourceVersion ||
      !(await authorized(cluster, fresh))
    )
      throw new Error('插件已变更、停用或不再可用，请刷新');
    const service = addon.spec.authTarget;
    await ElMessageBox.confirm(
      `允许 ${addon.metadata.name} 使用当前对象的名称和标签，读取 ${
        service ? `${service.namespace}/${service.name}` : '声明的服务'
      } 并打开服务内链接？`,
      `运行扩展 · ${entry.title}`,
      { type: 'warning' },
    );
    const result = await runAddon({
      addon,
      cluster,
      mode: 'click',
      script: item.extensionParams.handler,
      context,
      signal,
    });
    if (result.open && !signal.aborted) {
      target.value = result.open;
      proxy.value = true;
    }
  } catch (error) {
    if (error !== 'cancel' && error !== 'close' && !signal.aborted)
      issues.value = [describe(error)];
  } finally {
    if (!signal.aborted) busy.value = false;
  }
}
function manage(x: KObject) {
  void router.push({
    path: [
      '',
      'cluster',
      'clusters',
      props.clusterId,
      'addon',
      x.metadata.namespace,
      x.metadata.name,
    ]
      .map((x) => encodeURIComponent(x))
      .join('/'),
    query: { group: x.apiVersion.split('/', 1)[0] },
  });
}
</script>
<template>
  <div v-if="point" class="extensions">
    <div class="bar">
      <el-button
        :loading="busy"
        size="small"
        plain
        @click="open ? (open = false) : discover()"
      >
        {{ open ? '收起' : '查看'
        }}{{ pointLabels[point as keyof typeof pointLabels]
        }}{{ point === 'pod' ? ' 和容器' : '' }}扩展
      </el-button>
      <el-button
        v-if="open"
        size="small"
        link
        :disabled="busy"
        @click="discover"
      >
        重新发现
      </el-button>
      <el-button
        v-if="open"
        size="small"
        link
        type="primary"
        @click="
          router.push({
            path: `/cluster/clusters/${encodeURIComponent(clusterId)}`,
            query: { tab: 'addons' },
          })
        "
      >
        套件市场
      </el-button>
    </div>
    <div v-if="open">
      <el-alert
        v-for="(issue, i) in issues"
        :key="i"
        :title="issue"
        type="warning"
        :closable="false"
      />
      <p v-if="!busy && entries.length === 0" class="muted">
        当前对象没有已启用且有权访问的扩展。
      </p>
      <div v-for="(entry, i) in entries" :key="i" class="bar">
        <el-button
          size="small"
          type="primary"
          plain
          :disabled="busy"
          @click="invoke(entry)"
        >
          {{ entry.title }}
        </el-button>
        <el-button size="small" link @click="manage(entry.addon)">
          {{ info(entry.addon).name || entry.addon.metadata.name }}
        </el-button>
      </div>
    </div>
    <ServiceProxyDialog
      v-if="target"
      v-model="proxy"
      :cluster-id="clusterId"
      v-bind="target"
      resource="services"
      auto-open
    />
  </div>
</template>
<style scoped>
.extensions {
  margin: 8px 0;
}

.bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin: 6px 0;
}

.muted {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
