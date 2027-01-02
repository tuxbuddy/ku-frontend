<script setup lang="ts">
import { computed, ref } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { restartFullSync, syncTaskLogs } from '#/api/core/cluster';
const props = defineProps<{ id: string; status: any }>();
const emit = defineEmits<{ refresh: [] }>();
const live = computed(
  () =>
    props.status?.syncMode === 'live' || props.status?.importStatus === 'live',
);
const busy = ref(false);
const error = ref('');
const onlyIssues = ref(false);
const query = ref('');
const selected = ref<string[]>([]);
const tasks = computed<any[]>(() => props.status?.synchronizeStatus ?? []);
function failed(x: any) {
  return Boolean(
    x.failureInfo ||
    x.degradedInfo ||
    x.stale ||
    /error|fail/i.test([x.fullSyncStatus, x.incrementalSyncStatus].join(' ')),
  );
}
const filtered = computed(() =>
  tasks.value.filter(
    (x) =>
      (!onlyIssues.value || failed(x)) &&
      [x.k8sApiGroup, x.k8sKind, x.k8sResourceName, x.k8sApiVersion]
        .join(' ')
        .toLowerCase()
        .includes(query.value.trim().toLowerCase()),
  ),
);
function select(rows: any[]) {
  selected.value = rows.map((x) => x.id);
}
const limit = ref(20);
const loading = ref(false);
const logError = ref('');
const logOpen = ref(false);
const logs = ref<any[]>([]);
const logTask = ref<any>();
const stack = ref(false);
let generation = 0;
async function read(row: any) {
  const token = ++generation;
  logTask.value = row;
  logs.value = [];
  logError.value = '';
  loading.value = true;
  logOpen.value = true;
  try {
    const data = await syncTaskLogs(props.id, row.id, limit.value, stack.value);
    if (token === generation) logs.value = data;
  } catch (error_: any) {
    if (token === generation)
      logError.value = error_?.message || '读取日志失败';
  } finally {
    if (token === generation) loading.value = false;
  }
}
async function restart(scope: 'all' | 'retryFailed' | 'selected') {
  const ids = [...selected.value];
  const message =
    scope === 'all'
      ? '重新构建全部缓存。同步期间数据可能短暂不完整，可能显著增加 API Server 负载。'
      : scope === 'selected'
        ? `重启选择的 ${ids.length} 项同步任务。`
        : '重新执行失败的同步任务。';
  try {
    await ElMessageBox.confirm(message, '确认同步操作', {
      type: 'warning',
      confirmButtonText: scope === 'all' ? '全量重建' : '重试',
    });
    busy.value = true;
    error.value = '';
    const result = await restartFullSync(props.id, scope, ids);
    ElMessage.success(result?.message || '同步请求已提交');
    emit('refresh');
  } catch (error_: any) {
    if (error_ !== 'cancel' && error_ !== 'close')
      error.value = error_?.message || '启动同步失败';
  } finally {
    busy.value = false;
  }
}
function tag(value?: string) {
  if (!value) return 'info';
  if (/fail|error/i.test(value)) return 'danger';
  if (/complete|success|normal|ready/i.test(value)) return 'success';
  return 'info';
}
</script>
<template>
  <el-alert
    v-if="live"
    class="mt-3"
    title="此连接仅实时访问，未启用缓存同步。"
    type="info"
    :closable="false"
  />
  <div v-else v-loading="busy">
    <div class="tools">
      <strong>资源同步任务 · {{ tasks.length }}</strong>
      <el-input
        v-model="query"
        placeholder="API 组或资源名"
        clearable
        style="width: 220px"
      />
      <el-checkbox v-model="onlyIssues">
        仅异常（{{ tasks.filter(failed).length }}）
      </el-checkbox>
      <el-button size="small" @click="emit('refresh')">刷新</el-button>
      <el-button
        size="small"
        :disabled="selected.length === 0"
        type="primary"
        @click="restart('selected')"
      >
        重试选中（{{ selected.length }}）
      </el-button>
      <el-button size="small" @click="restart('retryFailed')">
        重试失败项
      </el-button>
      <el-button size="small" type="danger" plain @click="restart('all')">
        全量重建
      </el-button>
    </div>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <el-table
      :data="filtered"
      row-key="id"
      max-height="620"
      @selection-change="select"
    >
      <el-table-column type="selection" width="44" />
      <el-table-column label="资源" min-width="200">
        <template #default="{ row }">
          <strong>{{ row.k8sKind || row.k8sResourceName }}</strong>
          <div class="muted">
            {{ row.k8sApiGroup || 'core' }} / {{ row.k8sApiVersion }}
          </div>
        </template>
      </el-table-column>
      <el-table-column label="缓存 / 对象" min-width="115">
        <template #default="{ row }">
          {{ row.cachedRows ?? '—' }} / {{ row.objectCount ?? '—' }}
        </template>
      </el-table-column>
      <el-table-column label="全量 · 增量" min-width="190">
        <template #default="{ row }">
          <el-tag :type="tag(row.fullSyncStatus)">
            {{ row.fullSyncStatus || '—' }}
          </el-tag> <el-tag :type="tag(row.incrementalSyncStatus)">
            {{ row.incrementalSyncStatus || '—' }}
          </el-tag>
          <div v-if="row.progressObjectCount !== undefined">
            {{ row.progressObjectCount }} 个对象 ·
            {{ row.progressPageCount }} 页
          </div>
        </template>
      </el-table-column>
      <el-table-column label="最近数据更新" min-width="180">
        <template #default="{ row }">
          {{ row.lastDataUpdateTime || row.lastSuccessEndTime || '—' }}
          <div v-if="failed(row)" class="warn">
            {{
              row.failureInfo
                ? '同步失败'
                : row.degradedInfo
                  ? '已降级'
                  : row.stale
                    ? '缓存过期'
                    : '需检查'
            }}
          </div>
        </template>
      </el-table-column>
      <el-table-column label="排障" width="95" fixed="right">
        <template #default="{ row }">
          <el-button type="primary" link @click="read(row)">
            任务日志
          </el-button>
        </template>
      </el-table-column>
    </el-table>
    <el-dialog
      v-model="logOpen"
      append-to-body
      destroy-on-close
      width="min(940px,95vw)"
      :title="`${logTask?.k8sKind || ''} · 同步日志`"
    >
      <div class="tools">
        <el-select v-model="limit" style="width: 150px">
          <el-option
            v-for="n in [20, 50, 100, 200]"
            :key="n"
            :value="n"
            :label="`最近 ${n} 条`"
          />
        </el-select>
        <el-checkbox v-model="stack">包含异常堆栈</el-checkbox>
        <el-button :loading="loading" @click="read(logTask)">查询</el-button>
      </div>
      <el-alert
        v-if="logError"
        type="error"
        :title="logError"
        :closable="false"
      />
      <pre v-if="logTask?.failureInfo || logTask?.degradedInfo">{{
        JSON.stringify(logTask.failureInfo || logTask.degradedInfo, null, 2)
      }}</pre>
      <div class="records">
        <details v-for="(line, i) in logs" :key="line.id" :open="i === 0">
          <summary>
            {{ line.createTime }} · {{ line.syncType }} ·
            {{ line.responseCode || line.exceptionMessage || '—' }}
          </summary>
          <pre>{{
            [
              line.requestUrl,
              line.exceptionMessage,
              line.response,
              line.exceptionStack,
            ]
              .filter(Boolean)
              .join('\n')
          }}</pre>
        </details>
        <el-empty
          v-if="logs.length === 0 && !loading"
          description="该任务暂时没有日志"
        />
      </div>
    </el-dialog>
  </div>
</template>
<style scoped>
.tools {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  margin: 16px 0;
}

.muted {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.warn {
  color: var(--el-color-danger);
}

.records {
  max-height: 54vh;
  overflow: auto;
}

summary {
  padding: 10px 0;
  cursor: pointer;
}

pre {
  padding: 12px;
  font: 12px/1.6 monospace;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
}
</style>
