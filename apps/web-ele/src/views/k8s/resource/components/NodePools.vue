<script setup lang="ts">
import type { PoolSource } from '../nodePools';

import { computed, ref, shallowRef, watch } from 'vue';

import { getNodeSummary } from '#/api/core/cluster';
import { getRequestsOnNodes } from '#/api/core/cluster-cache-ext';
import { k8sGetPath } from '#/api/core/k8s';

import { liveRequests, nodePools } from '../nodePools';

const props = defineProps<{ clusterIds: string[]; labelKeys: string[] }>();
const label = ref('');
const running = ref(false);
const visible = ref(false);
const errors = ref<string[]>([]);
const sources = shallowRef<PoolSource[]>([]);
const keys = computed(() =>
  [
    ...new Set([
      ...props.labelKeys,
      ...sources.value.flatMap((x) =>
        x.nodes.flatMap((n) => Object.keys(n.metadata.labels || {})),
      ),
    ]),
  ].toSorted((a, b) => a.localeCompare(b)),
);
const pools = computed(() => nodePools(sources.value, label.value));
let serial = 0;
async function reload() {
  const turn = ++serial;
  sources.value = [];
  errors.value = [];
  running.value = true;
  try {
    for (const id of props.clusterIds) {
      if (turn !== serial) return;
      try {
        const [list, summary, stats] = await Promise.all([
          k8sGetPath(id, '/api/v1/nodes'),
          getNodeSummary({ clusterId: id, includeNodes: false }).catch(
            () => undefined,
          ),
          getRequestsOnNodes(id).catch(() => undefined),
        ]);
        if (!Array.isArray(list.items)) throw new TypeError('节点列表不可用');
        let requests = summary?.cached && stats?.length ? stats : undefined;
        let source = '缓存';
        if (!requests) {
          try {
            const pods = await k8sGetPath(id, '/api/v1/pods');
            if (!Array.isArray(pods.items) || pods.metadata?.continue)
              throw new Error('Pod 列表不完整');
            requests = liveRequests(pods.items);
            source = '实时 Pod';
          } catch {
            source = '请求量不可用';
          }
        }
        if (turn === serial)
          sources.value = [
            ...sources.value,
            { id, nodes: list.items, requests, source },
          ];
      } catch (error: any) {
        if (turn === serial)
          errors.value.push(`${id} · ${error.message || '节点读取失败'}`);
      }
    }
  } finally {
    if (turn === serial) running.value = false;
  }
}
function quantity(value: number, scale = 1) {
  return (value / scale).toLocaleString('zh-CN', { maximumFractionDigits: 3 });
}
function ratio(value: number, total: number) {
  return total > 0 ? ` (${((value / total) * 100).toFixed(1)}%)` : '';
}
watch(
  () => props.clusterIds.join(','),
  () => {
    serial++;
    visible.value = false;
    sources.value = [];
  },
);
</script>
<template>
  <div class="pool-trigger">
    <el-button
      :disabled="clusterIds.length === 0"
      @click="
        visible = true;
        reload();
      "
    >
      节点池
    </el-button>
  </div>
  <el-dialog
    v-model="visible"
    title="按标签查看节点池"
    width="min(1250px,96vw)"
    append-to-body
    @closed="
      serial++;
      sources = [];
    "
  >
    <div class="flex flex-wrap gap-3 mb-4">
      <el-select
        v-model="label"
        style="width: min(410px, 68vw)"
        filterable
        clearable
        placeholder="选择分组标签，默认按集群汇总"
      >
        <el-option
          v-for="item in keys"
          :key="item"
          :value="item"
          :label="item"
        />
      </el-select>
      <el-button :loading="running" @click="reload">刷新</el-button>
    </div>
    <p class="mb-3">
      按当前列表涉及的集群汇总全部节点。资源列显示请求量 /
      可分配量。未启用缓存时尝试读取实时 Pod，权限不足时请求量显示为 —。
    </p>
    <el-alert
      v-for="e in errors"
      :key="e"
      :title="e"
      type="warning"
      :closable="false"
    />
    <el-table v-loading="running" :data="pools" max-height="510">
      <el-table-column type="expand">
        <template #default="{ row }">
          <div class="p-3">{{ row.names.join('、') }}</div>
        </template>
      </el-table-column>
      <el-table-column label="集群" prop="id" min-width="125" />
      <el-table-column label="标签值" prop="label" min-width="145" />
      <el-table-column label="就绪 / 总数" width="108">
        <template #default="{ row }">
          {{ row.ready }} / {{ row.names.length }}
        </template>
      </el-table-column>
      <el-table-column label="就绪且未封锁" prop="schedulable" width="110" />
      <el-table-column label="CPU（核）" min-width="175">
        <template #default="{ row }">
          {{ row.known ? quantity(row.requestedCpu) : '—' }} /
          {{ quantity(row.cpu)
          }}{{ row.known ? ratio(row.requestedCpu, row.cpu) : '' }}
        </template>
      </el-table-column>
      <el-table-column label="内存（GiB）" min-width="180">
        <template #default="{ row }">
          {{ row.known ? quantity(row.requestedMemory, 1024 ** 3) : '—' }} /
          {{ quantity(row.memory, 1024 ** 3)
          }}{{ row.known ? ratio(row.requestedMemory, row.memory) : '' }}
        </template>
      </el-table-column>
      <el-table-column label="Pod" width="100">
        <template #default="{ row }">
          {{ row.known ? row.podCount : '—' }} / {{ row.pods }}
        </template>
      </el-table-column>
      <el-table-column label="请求量来源" prop="source" width="132" />
    </el-table>
  </el-dialog>
</template>
<style scoped>
.pool-trigger {
  display: flex;
  justify-content: flex-end;
  padding: 6px 0;
}
</style>
