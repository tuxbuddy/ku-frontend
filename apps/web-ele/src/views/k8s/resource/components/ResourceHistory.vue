<script setup lang="ts">
import type { AuditEvent, RevisionHistoryPage } from '#/api/core/audit';

import { computed, ref, watch } from 'vue';

import { ChevronsDown } from '@kubuddy/icons';

import dayjs from 'dayjs';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { getAuditEvent, listRevisionHistory } from '#/api/core/audit';
import { k8sGetPath, k8sPutPath } from '#/api/core/k8s';
import AuditEventDialog from '#/views/audit/event/components/AuditEventDialog.vue';

import { restoreCandidate, revisionYaml, snapshotOf } from '../revision';
import YamlCompare from './YamlCompare.vue';

defineOptions({ name: 'ResourceHistory' });

const props = defineProps<{
  apiGroup: string;
  clusterId: string;
  modelValue: boolean;
  name: string;
  namespace: string;
  namespaced: boolean;
  objectPath: string;
  objectUid: string;
  resource: string;
}>();

const emit = defineEmits<{ restored: []; 'update:modelValue': [boolean] }>();

/** 上游固定页大小 100（按月累加，不走分页器）。 */
const PAGE_SIZE = 100;

const base = ref<AuditEvent>();
const reading = ref(false);
const comparing = ref(false);
const after = ref('');
const before = ref('');
const from = ref('');
const to = ref('');
const candidate = ref<Record<string, any>>();
let generation = 0;
function resetComparison() {
  comparing.value = false;
  candidate.value = undefined;
  before.value = '';
  after.value = '';
}
async function getSnapshot(row: AuditEvent) {
  const requestTime = row.spec.reqTime;
  const uid = row.metadata.uid;
  if (!uid || !requestTime) throw new Error('审计记录标识缺失');
  const event = await getAuditEvent({ uid, requestTime });
  if (
    event.metadata?.uid !== uid ||
    event.spec?.clusterId !== props.clusterId ||
    event.spec?.resource !== props.resource ||
    event.spec?.instance !== props.name ||
    (event.spec?.namespace || '') !== (props.namespace || '')
  )
    throw new Error('此次操作没有同一资源的完整快照');
  const snapshot = snapshotOf(event);
  if (!props.objectUid || props.objectUid !== snapshot.metadata.uid)
    throw new Error('记录属于同名的其他对象，已阻止恢复');
  return snapshot;
}
async function compare(row: AuditEvent) {
  const current = generation;
  const baseline = base.value;
  reading.value = true;
  try {
    const [left, right] = await Promise.all([
      baseline
        ? getSnapshot(baseline)
        : k8sGetPath(props.clusterId, props.objectPath),
      getSnapshot(row),
    ]);
    if (current !== generation) return;
    const next = restoreCandidate(left, right);
    before.value = revisionYaml(left);
    after.value = revisionYaml(baseline ? right : next);
    from.value = baseline ? dateTime(baseline.spec.reqTime) : '当前版本';
    to.value = dateTime(row.spec.reqTime);
    candidate.value = baseline ? undefined : next;
    comparing.value = true;
  } catch (error: any) {
    ElMessage.warning(error?.message || '无法加载审计详情');
  } finally {
    reading.value = false;
  }
}
async function restore() {
  const body = candidate.value;
  if (!body || reading.value) return;
  const current = generation;
  reading.value = true;
  try {
    const dry = await k8sPutPath(
      props.clusterId,
      `${props.objectPath}?dryRun=All&fieldValidation=Strict`,
      body,
    );
    if (current !== generation || dry?.metadata?.uid !== props.objectUid)
      throw new Error('对象已变更，请重新比较');
    after.value = revisionYaml(dry);
    try {
      await ElMessageBox.confirm(
        `试算通过。将恢复 ${
          props.name
        } 的配置、标签和注解，可能触发滚动更新。确定继续？`,
        '确认恢复修订',
        {
          type: 'warning',
          confirmButtonText: '恢复',
          cancelButtonText: '返回查看试算结果',
        },
      );
    } catch {
      return;
    }
    if (current !== generation || !comparing.value) return;
    await k8sPutPath(props.clusterId, props.objectPath, body);
    ElMessage.success('已恢复历史配置');
    resetComparison();
    visible.value = false;
    emit('restored');
  } catch (error: any) {
    ElMessage.error(
      error?.response?.data?.message ||
        error?.message ||
        '恢复失败，请刷新后重试',
    );
  } finally {
    reading.value = false;
  }
}
const rows = ref<AuditEvent[]>([]);
const auditResponse = ref<RevisionHistoryPage>();
const loading = ref(false);
const loadingMore = ref(false);
const deltaMonth = ref(0);
const currentPage = ref(1);

const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
});

const detailRef = ref<InstanceType<typeof AuditEventDialog>>();

/** 状态码色阶（与 AuditEventDialog / 上游一致）。 */
function statusType(
  code?: number,
): 'danger' | 'primary' | 'success' | 'warning' {
  if (code === undefined || code === null) return 'danger';
  if (code < 200) return 'primary';
  if (code < 300) return 'success';
  if (code < 400) return 'warning';
  return 'danger';
}

const dash = (v: any) =>
  v === undefined || v === null || v === '' ? '--' : String(v);

const dateTime = (v?: string) =>
  v ? dayjs(v).format('YYYY-MM-DD HH:mm:ss') : '--';

const rowKey = (row: AuditEvent) => row.metadata?.uid ?? '';

/** 当前月份游标（上游 w）：同月还有剩余 ⇒ 本月；否则本月已取尽 ⇒ 上一个月。 */
const nextMonth = computed(() => {
  const res = auditResponse.value;
  if (!res) return dayjs().startOf('month');
  // 该月没有审计分表 ⇒ 游标停在当前尝试的月份
  if (res.tableExists === false) {
    return dayjs().add(deltaMonth.value, 'month').startOf('month');
  }
  if (!res.list) return dayjs().startOf('month');
  const loaded = res.list.length + (currentPage.value - 1) * PAGE_SIZE;
  return loaded < res.total
    ? dayjs().add(deltaMonth.value, 'month').startOf('month')
    : dayjs()
        .add(deltaMonth.value - 1, 'month')
        .startOf('month');
});

/** 剩余条数（仅「同月还能继续加载」时有意义）。 */
const remaining = computed(() => {
  const res = auditResponse.value;
  if (!res?.list) return 0;
  return res.total - res.list.length - (currentPage.value - 1) * PAGE_SIZE;
});

/** 底部状态文案（上游 q）：加载中 / 本月可继续 / 需加载上月 / 该月无表。 */
const statusText = computed(() => {
  if (loading.value || loadingMore.value) return '加载中...';
  const res = auditResponse.value;
  if (!res?.list) return '';
  const month = nextMonth.value.format('YYYY-MM');
  if (res.tableExists) {
    return remaining.value > 0
      ? `加载更多 ${month} 的记录（剩余 ${remaining.value} 条）`
      : `加载 ${month} 的记录`;
  }
  return `${month} 没有修订历史记录`;
});

/** 查一页（startTime/endTime 为当月自然月起止 ISO）。 */
async function fetchPage(
  pageNum: number,
  pageSize: number,
  startTime: string,
  endTime: string,
) {
  const current = generation;
  const res = await listRevisionHistory({
    apiGroup: props.apiGroup,
    endTime,
    name: props.name,
    pageNum,
    pageSize,
    resource: props.resource,
    scopeCluster: props.clusterId,
    scopeNamespace: props.namespaced ? props.namespace : undefined,
    scopeType: props.namespaced ? 'namespace' : 'cluster',
    startTime,
    verbs: ['create', 'update', 'delete'],
  });
  if (current !== generation) return;
  auditResponse.value = res;
  // 上游是累加（push），不是替换
  rows.value.push(...(res?.list ?? []));
}

/** 打开对话框：重置并查「当前自然月」第 1 页。 */
async function open() {
  rows.value = [];
  auditResponse.value = undefined;
  deltaMonth.value = 0;
  currentPage.value = 1;
  loading.value = true;
  loadingMore.value = true;
  try {
    await fetchPage(
      1,
      PAGE_SIZE,
      dayjs().startOf('month').toJSON(),
      dayjs().endOf('month').toJSON(),
    );
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载修订历史失败');
  } finally {
    loading.value = false;
    loadingMore.value = false;
  }
}

/** 加载更多：同月下一页，否则上一个月第 1 页（上游 K）。 */
async function loadMore() {
  const res = auditResponse.value;
  loadingMore.value = true;
  try {
    const loaded =
      (res?.list?.length ?? 0) + (currentPage.value - 1) * PAGE_SIZE;
    if (res?.list && loaded < res.total) {
      currentPage.value += 1;
    } else {
      deltaMonth.value -= 1;
      currentPage.value = 1;
    }
    await fetchPage(
      currentPage.value,
      PAGE_SIZE,
      dayjs().add(deltaMonth.value, 'month').startOf('month').toJSON(),
      dayjs().add(deltaMonth.value, 'month').endOf('month').toJSON(),
    );
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载修订历史失败');
  } finally {
    loadingMore.value = false;
  }
}

/** 行内「查看详情」⇒ 打开审计事件详情对话框。 */
function openDetail(row: AuditEvent) {
  detailRef.value?.show(row.metadata?.uid ?? '', row.spec?.reqTime ?? '');
}

watch(
  () => props.modelValue,
  (value) => {
    generation++;
    base.value = undefined;
    resetComparison();
    if (value) void open();
  },
);
</script>

<template>
  <el-dialog
    v-model="visible"
    class="resource-history-dialog"
    top="5vh"
    append-to-body
    width="min(1380px,96vw)"
    title="修订历史"
  >
    <div v-if="base" class="mb-2">
      已选对比基准 {{ dateTime(base.spec.reqTime) }}
      <el-button link type="primary" @click="base = undefined">
        改为当前版本
      </el-button>
    </div>
    <div v-loading="loading || reading" class="table-box">
      <el-table
        :data="rows"
        :row-key="rowKey"
        border
        empty-text="暂无修订历史记录"
        max-height="560"
        size="small"
      >
        <el-table-column label="操作人">
          <el-table-column label="用户 ID" width="100">
            <template #default="{ row }">
              {{ dash(row.spec?.userId) }}
            </template>
          </el-table-column>
          <el-table-column label="用户名" width="160">
            <template #default="{ row }">
              {{ dash(row.spec?.userName) }}
            </template>
          </el-table-column>
        </el-table-column>

        <el-table-column label="操作对象">
          <el-table-column label="资源类型" width="180">
            <template #default="{ row }">
              {{ dash(row.spec?.resource) }}
            </template>
          </el-table-column>
          <el-table-column label="metadata.uid">
            <template #default="{ row }">
              <span class="text-mono">{{ dash(row.spec?.uid) }}</span>
            </template>
          </el-table-column>
        </el-table-column>

        <el-table-column label="操作">
          <el-table-column label="操作" width="70">
            <template #default="{ row }">
              {{ dash(row.spec?.method) }}
            </template>
          </el-table-column>
          <el-table-column label="状态码" width="60">
            <template #default="{ row }">
              <el-tag
                :type="statusType(row.status?.status)"
                effect="dark"
                round
                size="small"
              >
                {{ row.status?.status }}
              </el-tag>
            </template>
          </el-table-column>
        </el-table-column>

        <el-table-column label="发起时间" width="160">
          <template #default="{ row }">
            {{ dateTime(row.spec?.reqTime) }}
          </template>
        </el-table-column>

        <el-table-column label="操作" width="236" fixed="right">
          <template #default="{ row }">
            <template
              v-if="
                resource !== 'secrets' &&
                row.spec?.verb !== 'delete' &&
                row.status?.status >= 200 &&
                row.status?.status < 300
              "
            >
              <el-button link size="small" type="primary" @click="base = row">
                设为基准
              </el-button>
              <el-button
                link
                size="small"
                type="primary"
                :disabled="base?.metadata.uid === row.metadata?.uid"
                @click="compare(row)"
              >
                {{ base ? '比较' : '对比与恢复' }}
              </el-button>
            </template>
            <el-button
              link
              size="small"
              type="primary"
              v-if="resource !== 'secrets'"
              @click="openDetail(row)"
            >
              查看详情
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <div class="history-footer">
      <div class="footer-left">已加载 {{ rows.length }} 条修订历史记录</div>
      <div class="footer-center">
        <el-button plain text :loading="loadingMore" @click="loadMore">
          <ChevronsDown class="btn-icon" :size="14" />
          {{ statusText }}
        </el-button>
      </div>
      <div class="footer-right">
        <el-button text @click="visible = false">关闭</el-button>
      </div>
    </div>

    <el-dialog
      v-model="comparing"
      append-to-body
      width="min(1120px,96vw)"
      title="修订对比"
      :close-on-click-modal="false"
      @closed="resetComparison"
    >
      <p v-if="candidate">
        保留当前对象身份、所有者和终结器。状态与受管字段不参与恢复，敏感字段在对比中隐藏。
      </p>
      <YamlCompare
        :before="before"
        :after="after"
        :before-label="from"
        :after-label="to"
      />
      <template #footer>
        <el-button :disabled="reading" @click="comparing = false">
          关闭
        </el-button>
        <el-button
          v-if="candidate"
          type="primary"
          :loading="reading"
          @click="restore"
        >
          试算并恢复
        </el-button>
      </template>
    </el-dialog>
    <AuditEventDialog ref="detailRef" />
  </el-dialog>
</template>

<style scoped>
.table-box {
  width: 100%;
}

.history-footer {
  display: flex;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
  padding-top: 12px;
}

.footer-left,
.footer-right {
  width: 30%;
  font-size: 12px;
  color: var(--el-text-color-regular);
}

.footer-right {
  text-align: right;
}

.footer-center {
  flex: 1;
  text-align: center;
}

.btn-icon {
  margin-right: 4px;
  vertical-align: -2px;
}

.text-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}
</style>
