<script setup lang="ts">
/**
 * Helm Release 详情（菜单路由 /helm/releases/:clusterId/:namespace/:name/view）。
 *
 * 取数：
 *   · 详情    GET  /api/helm.kubuddy.cn/v4/{clusterId}/namespaces/{ns}/releases/{name}
 *   · 资源    GET  .../releases/{name}/managed-resources
 *   · 版本    GET  .../releases/{name}/revisions
 *   · 清单/说明/配置
 *            GET  .../releases/{name}/revisions/{revision}/manifest|notes|values
 *   · 事件    SSE  .../releases/{name}/events?sessionId=...
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { listClusters } from '#/api/core/cluster';
import {
  getManagedResources,
  getRelease,
  getReleaseManifest,
  getReleaseNotes,
  getReleaseValues,
  listRevisions,
  uninstallRelease,
} from '#/api/core/helm';
import YamlCompare from '#/views/k8s/resource/components/YamlCompare.vue';

import ReleaseEvents from '../../ReleaseEvents.vue';
import { releaseSessionRoute } from '../../releaseSession';

defineOptions({ name: 'HelmReleaseView' });

const route = useRoute();
const router = useRouter();

const clusterId = computed(() => String(route.params.clusterId ?? ''));
const namespace = computed(() => String(route.params.namespace ?? ''));
const releaseName = computed(() => String(route.params.name ?? ''));

const detail = ref<any>({});
const clusterName = ref('');
const loading = ref(false);
const uninstalling = ref(false);

const [ResourceGrid, resourceGridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      { field: 'kind', title: '类型', width: 150 },
      { field: 'name', title: '名称', width: 240 },
      { field: 'namespace', title: '命名空间', width: 150 },
      { field: 'status', title: '状态', width: 120 },
      { field: 'ready', title: '就绪', width: 100 },
      { field: 'message', title: '信息', minWidth: 220 },
    ],
    data: [],
    height: 'auto',
    pagerConfig: { pageSize: 20, pageSizes: [10, 20, 50, 100] },
  },
});

const [RevisionGrid, revisionGridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      { field: 'revision', title: '修订号', width: 90 },
      { field: 'updated', title: '更新时间', width: 220 },
      { field: 'status', title: '状态', width: 110 },
      { field: 'chart', title: 'Chart', width: 200 },
      { field: 'description', title: '描述', minWidth: 200 },
      {
        field: 'action',
        slots: { default: 'action' },
        title: '操作',
        width: 220,
      },
    ],
    data: [],
    height: 'auto',
    pagerConfig: { pageSize: 20, pageSizes: [10, 20, 50, 100] },
  },
});

const sessionId = computed(() => String(route.query.sessionId ?? ''));
const activeTab = ref(sessionId.value ? 'events' : 'resources');

watch(sessionId, (value) => {
  activeTab.value = value ? 'events' : 'resources';
});

const dialogVisible = ref(false);
const dialogTitle = ref('');
const dialogContent = ref('');

async function loadClusterName() {
  if (!clusterId.value) return;
  try {
    const res: any = await listClusters({ pageNum: 1, pageSize: 1000 });
    const list = res?.list ?? [];
    const hit = list.find((c: any) => c?.metadata?.uid === clusterId.value);
    clusterName.value = hit?.metadata?.name ?? clusterId.value;
  } catch {
    clusterName.value = clusterId.value;
  }
}

async function loadDetail() {
  loading.value = true;
  try {
    detail.value = (await getRelease(
      clusterId.value,
      namespace.value,
      releaseName.value,
    )) as any;
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载 Release 详情失败');
  } finally {
    loading.value = false;
  }
}

async function loadResources() {
  try {
    const list = await getManagedResources(
      clusterId.value,
      namespace.value,
      releaseName.value,
    );
    resourceGridApi.setGridOptions({
      data: (list ?? []).map((item: any) => ({
        kind: item.kind ?? '',
        message: item.message ?? (item.missing ? '资源已不存在' : ''),
        name: item.name ?? '',
        namespace: item.namespace ?? '',
        ready: `${item.readyReplicas ?? 0}/${item.replicas ?? 0}`,
        status: item.status ?? '',
      })),
    });
  } catch {
    resourceGridApi.setGridOptions({ data: [] });
  }
}

const numbers = ref<number[]>([]);
const fromRevision = ref<number>();
const toRevision = ref<number>();
const comparison = ref<{
  a: number;
  b: number;
  manifest: string[];
  values: string[];
}>();
const comparing = ref(false);
const compareTab = ref('values');
async function compareRevisions() {
  const a = fromRevision.value;
  const b = toRevision.value;
  if (!a || !b || a === b || comparing.value) return;
  const cluster = clusterId.value;
  const ns = namespace.value;
  const name = releaseName.value;
  comparing.value = true;
  try {
    const [values, manifest] = await Promise.all([
      Promise.all([a, b].map((n) => getReleaseValues(cluster, ns, name, n))),
      Promise.all([a, b].map((n) => getReleaseManifest(cluster, ns, name, n))),
    ]);
    if (
      cluster !== clusterId.value ||
      ns !== namespace.value ||
      name !== releaseName.value
    )
      return;
    comparison.value = { a, b, manifest, values };
    compareTab.value = 'values';
  } catch (error: any) {
    ElMessage.error(error?.message || '读取修订失败');
  } finally {
    comparing.value = false;
  }
}
watch([clusterId, namespace, releaseName], () => {
  comparison.value = undefined;
  numbers.value = [];
});
async function loadRevisions() {
  try {
    const list = await listRevisions(
      clusterId.value,
      namespace.value,
      releaseName.value,
    );
    numbers.value = [
      ...new Set(
        (list ?? [])
          .map((x: any) => Number(x.revision))
          .filter((n) => Number.isInteger(n) && n > 0),
      ),
    ].toSorted((a, b) => b - a);
    fromRevision.value = numbers.value[1];
    toRevision.value = numbers.value[0];
    revisionGridApi.setGridOptions({
      data: (list ?? []).map((item: any) => ({
        chart: item.chart ?? '',
        description: item.description ?? '',
        revision: item.revision ?? 0,
        status: item.status ?? '',
        updated: item.updated ?? '',
      })),
    });
  } catch {
    revisionGridApi.setGridOptions({ data: [] });
  }
}

/** 打开某个修订号的内容（清单 / 说明 / 配置）。 */
async function openRevisionContent(
  row: any,
  kind: 'manifest' | 'notes' | 'values',
) {
  const revision = Number(row?.revision ?? 0);
  const titleMap = { manifest: '清单', notes: '说明', values: '配置' };
  try {
    let text = '';
    if (kind === 'manifest') {
      text = await getReleaseManifest(
        clusterId.value,
        namespace.value,
        releaseName.value,
        revision,
      );
    } else if (kind === 'notes') {
      text = await getReleaseNotes(
        clusterId.value,
        namespace.value,
        releaseName.value,
        revision,
      );
    } else {
      text = await getReleaseValues(
        clusterId.value,
        namespace.value,
        releaseName.value,
        revision,
      );
    }
    dialogTitle.value = `修订 ${revision} · ${titleMap[kind]}`;
    dialogContent.value = text ?? '';
    dialogVisible.value = true;
  } catch (error: any) {
    ElMessage.error(error?.message ?? `加载${titleMap[kind]}失败`);
  }
}

async function onUninstall() {
  const targetCluster = clusterId.value;
  const targetNamespace = namespace.value;
  const targetName = releaseName.value;
  try {
    await ElMessageBox.confirm(
      `确认卸载 Release ${targetName}（集群 ${targetCluster}，命名空间 ${targetNamespace}）？`,
      '卸载确认',
      { confirmButtonText: '卸载', type: 'warning' },
    );
  } catch {
    return;
  }
  uninstalling.value = true;
  try {
    const res = await uninstallRelease(
      targetCluster,
      targetNamespace,
      targetName,
    );
    ElMessage.info('卸载已提交');
    await router.push(
      releaseSessionRoute(
        targetCluster,
        targetNamespace,
        targetName,
        'uninstall',
        res,
      ),
    );
  } catch (error: any) {
    ElMessage.error(error?.message ?? '卸载失败');
  } finally {
    uninstalling.value = false;
  }
}

async function refreshRelease() {
  await Promise.all([loadDetail(), loadResources(), loadRevisions()]);
}

onMounted(() => {
  void loadClusterName();
  // 安装尚未完成、或刚刚卸载时，Release 可能尚不存在。
  if (
    !sessionId.value ||
    !['install', 'uninstall'].includes(String(route.query.action))
  ) {
    void refreshRelease();
  }
});
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="breadcrumb">
      <span>{{ clusterName || clusterId }}</span>
      <span class="sep">/</span>
      <span>{{ namespace }}</span>
      <span class="sep">/</span>
      <span>{{ releaseName }}</span>
    </div>

    <div class="head">
      <h3 class="title">Release 详情</h3>
      <div class="actions">
        <el-button
          type="primary"
          @click="
            router.push(
              `/helm/releases/${encodeURIComponent(clusterId)}/${encodeURIComponent(namespace)}/${encodeURIComponent(releaseName)}/upgrade`,
            )
          "
        >
          升级
        </el-button>
        <el-button
          @click="
            router.push(
              `/helm/releases/${encodeURIComponent(clusterId)}/${encodeURIComponent(namespace)}/${encodeURIComponent(releaseName)}/rollback`,
            )
          "
        >
          回滚
        </el-button>
        <el-button
          @click="
            router.push({
              path: `/helm/events/${encodeURIComponent(clusterId)}/${encodeURIComponent(namespace)}/${encodeURIComponent(releaseName)}`,
              query: sessionId ? { sessionId } : {},
            })
          "
        >
          操作事件
        </el-button>
        <el-button
          :loading="uninstalling"
          type="danger"
          plain
          @click="onUninstall"
        >
          卸载
        </el-button>
      </div>
    </div>

    <el-descriptions :column="3" border class="info">
      <el-descriptions-item label="集群">
        {{ clusterName || clusterId }}
      </el-descriptions-item>
      <el-descriptions-item label="命名空间">
        {{ namespace }}
      </el-descriptions-item>
      <el-descriptions-item label="名称">
        {{ detail?.name ?? releaseName }}
      </el-descriptions-item>
      <el-descriptions-item label="Chart">
        {{ detail?.chart ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="Chart 版本">
        {{ detail?.chartVersion ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="应用版本">
        {{ detail?.appVersion ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="修订号">
        {{ detail?.revision ?? 0 }}
      </el-descriptions-item>
      <el-descriptions-item label="状态">
        {{ detail?.status ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="更新时间">
        {{ detail?.updated ?? '-' }}
      </el-descriptions-item>
    </el-descriptions>

    <el-tabs v-model="activeTab" class="tabs">
      <el-tab-pane label="K8S 资源" name="resources">
        <ResourceGrid />
      </el-tab-pane>

      <el-tab-pane label="版本历史" name="history">
        <div
          v-if="numbers.length > 1"
          class="flex flex-wrap items-center gap-3 py-2"
        >
          <el-select
            v-model="fromRevision"
            aria-label="基准修订"
            style="width: 140px"
          >
            <el-option
              v-for="n in numbers"
              :key="n"
              :value="n"
              :label="`修订 ${n}`"
            />
          </el-select>
          <span>→</span>
          <el-select
            v-model="toRevision"
            aria-label="目标修订"
            style="width: 140px"
          >
            <el-option
              v-for="n in numbers"
              :key="n"
              :value="n"
              :label="`修订 ${n}`"
            />
          </el-select>
          <el-button
            type="primary"
            :loading="comparing"
            :disabled="
              !fromRevision || !toRevision || fromRevision === toRevision
            "
            @click="compareRevisions"
          >
            对比修订
          </el-button>
        </div>
        <el-dialog
          v-if="comparison"
          :model-value="true"
          width="min(1200px,96vw)"
          append-to-body
          title="Helm 修订对比"
          @close="comparison = undefined"
        >
          <el-tabs v-model="compareTab">
            <el-tab-pane
              v-for="kind in ['values', 'manifest'] as const"
              :key="kind"
              :name="kind"
              :label="kind === 'values' ? 'Values 配置' : 'Manifest 清单'"
              lazy
            >
              <YamlCompare
                :before="comparison[kind][0] || ''"
                :after="comparison[kind][1] || ''"
                :before-label="`修订 ${comparison.a}`"
                :after-label="`修订 ${comparison.b}`"
              />
            </el-tab-pane>
          </el-tabs>
        </el-dialog>
        <RevisionGrid>
          <template #action="{ row }">
            <a
              class="row-action"
              @click.stop="openRevisionContent(row, 'manifest')"
            >
              清单
            </a>
            <a
              class="row-action"
              @click.stop="openRevisionContent(row, 'notes')"
            >
              说明
            </a>
            <a
              class="row-action"
              @click.stop="openRevisionContent(row, 'values')"
            >
              配置
            </a>
          </template>
        </RevisionGrid>
      </el-tab-pane>

      <el-tab-pane label="操作事件" name="events">
        <ReleaseEvents
          :key="route.fullPath"
          :cluster-id="clusterId"
          :namespace="namespace"
          :release-name="releaseName"
          :session-id="sessionId"
          @finished="
            (event) =>
              event.action !== 'uninstall' &&
              event.type === 'COMPLETED' &&
              refreshRelease()
          "
        />
      </el-tab-pane>
    </el-tabs>

    <el-dialog v-model="dialogVisible" :title="dialogTitle" width="70%">
      <pre class="code">{{ dialogContent }}</pre>
    </el-dialog>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.breadcrumb {
  display: flex;
  gap: 6px;
  margin-bottom: 10px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.sep {
  margin: 0 4px;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.title {
  margin: 0;
}

.actions {
  display: flex;
  gap: 8px;
}

.info {
  margin-bottom: 12px;
}

.tabs {
  background: var(--el-bg-color);
}

.w-64 {
  width: 360px;
}

.row-action {
  margin-right: 10px;
  color: var(--el-color-primary);
  cursor: pointer;
}

.code {
  max-height: 60vh;
  padding: 12px;
  overflow: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
  border-radius: 4px;
}
</style>
