<script setup lang="ts">
import type { CertificateReport } from '#/api/core/cluster';

import { onBeforeUnmount, ref, watch } from 'vue';

import { clusterCertificates } from '#/api/core/cluster';
const props = defineProps<{ id: string }>();
const error = ref('');
const loading = ref(false);
const report = ref<CertificateReport>();
let serial = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const status: Record<string, string> = {
  valid: '有效',
  expired: '已过期',
  expiring: '临近到期',
  'not-yet-valid': '尚未生效',
  unknown: '未知',
};
const scope: Record<string, string> = {
  ca: '证书机构',
  apiserver: 'API Server',
  'kubuddy-client': '客户端',
  'access-token': '访问令牌',
};
async function load(force = false, attempt = 0) {
  const gen = ++serial;
  clearTimeout(timer);
  loading.value = true;
  error.value = '';
  try {
    const result = await clusterCertificates(props.id, force);
    if (gen !== serial) return;
    report.value = result;
    if (result.refreshing) {
      if (attempt < 15)
        timer = setTimeout(() => load(false, attempt + 1), 1800);
      else error.value = '采集仍在进行，可稍后刷新。';
    }
  } catch (error_: any) {
    if (gen === serial) error.value = error_?.message || '证书报告读取失败';
  } finally {
    if (gen === serial) loading.value = false;
  }
}
watch(
  () => props.id,
  () => {
    report.value = undefined;
    void load();
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  serial++;
  clearTimeout(timer);
});
</script>
<template>
  <div class="report">
    <div class="head">
      <strong>证书与凭据期限</strong
      ><span>最近采集 {{ report?.collectedAt || '—' }}</span>
      <el-tag v-if="report?.stale" type="warning">报告已过期</el-tag>
      <el-button
        :loading="loading || Boolean(report?.refreshing && !error)"
        size="small"
        @click="load(true)"
      >
        重新采集
      </el-button>
    </div>
    <el-alert v-if="error" :title="error" type="warning" :closable="false" />
    <el-alert
      v-for="w in report?.warnings"
      :key="w.code"
      :title="w.detail || w.code"
      :description="w.code"
      type="warning"
      :closable="false"
    />
    <el-table
      :data="report?.items || []"
      :empty-text="report?.refreshing ? '正在采集…' : '暂无证书记录'"
    >
      <el-table-column label="用途与来源" min-width="170">
        <template #default="{ row }">
          {{ scope[row.scope] || row.scope }}
          <div class="muted">{{ row.source }}</div>
        </template>
      </el-table-column>
      <el-table-column label="使用者 / 签发者" min-width="230">
        <template #default="{ row }">
          {{ row.subject || row.key }}
          <div class="muted">{{ row.issuer || row.message }}</div>
        </template>
      </el-table-column>
      <el-table-column label="生效和到期时间" min-width="195">
        <template #default="{ row }">
          {{ row.notBefore || '—' }}
          <div>{{ row.notAfter || '—' }}</div>
        </template>
      </el-table-column>
      <el-table-column label="剩余天数" min-width="125">
        <template #default="{ row }">
          <el-tag
            :type="
              row.status === 'valid'
                ? 'success'
                : row.status === 'expired'
                  ? 'danger'
                  : 'warning'
            "
          >
            {{ status[row.status] || row.status }}
          </el-tag>
          {{ row.notAfter ? `${row.daysRemaining ?? 0} 天` : '—' }}
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>
<style scoped>
.head {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  align-items: center;
  margin: 18px 0 8px;
}

.head span,
.muted {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
