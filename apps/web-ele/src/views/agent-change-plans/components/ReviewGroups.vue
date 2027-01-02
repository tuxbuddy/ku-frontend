<script setup lang="ts">
import type { ChangePlanTaskSummary } from '#/api/core/change-plan';

import { ref, watch } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { groupAgentPlans } from '#/api/core/agent-governance';
import { rejectChangePlan, rollbackChangePlan } from '#/api/core/change-plan';
const props = defineProps<{
  groups: ChangePlanTaskSummary[];
  rows: Record<string, any>[];
}>();
const emit = defineEmits<{
  approve: [g: ChangePlanTaskSummary];
  open: [id: string];
  refresh: [];
}>();
const selection = ref<string[]>([]);
const title = ref('');
const busy = ref(false);
function eligible(group: ChangePlanTaskSummary, action: 'reject' | 'rollback') {
  const members = group.members ?? [];
  if (action === 'reject') return members.filter((m) => m.status === 'PENDING');
  return members
    .filter((m) => (m.rollbackSteps ?? 0) > 0)
    .toSorted((a, b) => (b.appliedAt ?? '').localeCompare(a.appliedAt ?? ''));
}
async function processGroup(
  group: ChangePlanTaskSummary,
  action: 'reject' | 'rollback',
) {
  if (busy.value) return;
  const members = eligible(group, action);
  if (members.length === 0) return;
  let reason = '';
  const label = action === 'reject' ? '拒绝' : '回滚';
  const ids = members.map((m) => m.id).join('、');
  try {
    if (action === 'reject') {
      const input = await ElMessageBox.prompt(
        `将拒绝 ${members.length} 个待审批计划，其他状态保持不变。计划 ID 为 ${ids}。`,
        '拒绝整组待审计划',
        {
          confirmButtonText: '确认拒绝',
          cancelButtonText: '取消',
          inputPlaceholder: '请输入拒绝原因',
          inputValidator: (value: string) =>
            !!value?.trim() || '请填写拒绝原因',
        },
      );
      reason = input.value.trim();
    } else {
      const count = members.reduce((n, m) => n + (m.rollbackSteps ?? 0), 0);
      await ElMessageBox.confirm(
        `将按执行时间从新到旧，回滚 ${members.length} 个计划中有前后快照的 ${count} 个 apply_k8s 步骤。遇到失败将停止提交后续计划，已回滚的步骤会保留。计划 ID 为 ${ids}。`,
        '回滚已执行的变更',
        {
          type: 'warning',
          confirmButtonText: '确认回滚',
          cancelButtonText: '取消',
        },
      );
    }
  } catch {
    return;
  }
  busy.value = true;
  let completed = 0;
  try {
    for (const m of members) {
      const r =
        action === 'reject'
          ? await rejectChangePlan(m.id, reason)
          : await rollbackChangePlan(m.id);
      if (
        !r?.success ||
        (action === 'rollback' &&
          (r.failed || r.rolledBack !== m.rollbackSteps))
      ) {
        ElMessage.warning(
          `已完成 ${completed} 个计划。${m.id} 未完全${label}，请核对步骤结果，后续计划未提交。`,
        );
        return;
      }
      completed++;
    }
    ElMessage.success(`已${label} ${completed} 个计划`);
  } catch {
    ElMessage.warning(
      `已完成 ${completed} 个计划。请刷新核对结果，后续计划未提交。`,
    );
  } finally {
    busy.value = false;
    emit('refresh');
  }
}
function row(id: string) {
  return props.rows.find((p) => p.planId === id);
}
watch(
  () => props.groups,
  () => {
    selection.value = [];
  },
);
async function submit(action: 'merge' | 'reset' | 'split') {
  const ids = [...selection.value];
  const verb = { merge: '合并', split: '拆分', reset: '恢复原始分组' }[action];
  if (
    !(await ElMessageBox.confirm(
      `确定对 ${ids.length} 个计划执行“${verb}”？此操作只改变审批分组。`,
      '调整变更集',
    ).catch(() => false))
  )
    return;
  busy.value = true;
  try {
    const res = await groupAgentPlans(action, ids, title.value.trim());
    ElMessage.success(`已更新 ${res.changed} 个计划`);
    selection.value = [];
    title.value = '';
    emit('refresh');
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section v-loading="busy" class="sets">
    <header>
      <span>已选 {{ selection.length }} 项</span>
      <el-input
        v-model="title"
        style="max-width: 270px"
        placeholder="合并后的变更集名称"
        maxlength="100"
      />
      <el-button
        :disabled="selection.length < 2 || !title.trim()"
        type="primary"
        @click="submit('merge')"
      >
        合并
      </el-button>
      <el-button :disabled="selection.length === 0" @click="submit('split')">
        拆为独立计划
      </el-button>
      <el-button :disabled="selection.length === 0" @click="submit('reset')">
        恢复原始分组
      </el-button>
      <el-button @click="emit('refresh')">刷新</el-button>
    </header>
    <p>
      显示最近 200
      个计划。按任务声明、相同对象、明确引用或归属标签自动分组。手动调整会保留原始任务标识和执行权限。
    </p>
    <el-empty v-if="groups.length === 0" description="还没有变更计划" />
    <article v-for="group in groups" :key="group.taskId || 'ungrouped'">
      <header>
        <strong>{{ group.taskTitle || group.taskId || '未声明任务' }}</strong>
        <el-tag v-if="group.taskId?.startsWith('manual:')" type="info">
          手动分组
        </el-tag>
        <el-tag v-if="group.declarationMismatch" type="warning">
          任务声明不一致
        </el-tag>
        <el-tag v-if="group.mixedClients" type="warning">来自多个客户端</el-tag>
        <el-tag v-if="group.conflictCount" type="danger">
          {{ group.conflictCount }} 个计划可能操作同一对象
        </el-tag>
        <span>{{ group.clientName }}</span>
        <span>{{ group.planIds?.length ?? 0 }} 个计划</span>
        <span v-if="group.oldestExpiresAt"
          >最早到期 {{ new Date(group.oldestExpiresAt).toLocaleString() }}</span
        >
        <el-button
          v-if="eligible(group, 'reject').length > 0"
          type="danger"
          link
          @click="processGroup(group, 'reject')"
        >
          拒绝待审计划
        </el-button>
        <el-button
          v-if="eligible(group, 'rollback').length > 0"
          type="warning"
          link
          @click="processGroup(group, 'rollback')"
        >
          回滚已执行
        </el-button>
        <el-button
          style="margin-left: auto"
          :disabled="!group.pendingCount"
          @click="emit('approve', group)"
        >
          整组批准（{{ group.pendingCount ?? 0 }}）
        </el-button>
      </header>
      <p v-if="group.groupEvidence?.length">
        分组依据为 {{ group.groupEvidence.join('、') }}
      </p>
      <div v-for="id in group.planIds" :key="id" class="plan">
        <el-checkbox
          v-model="selection"
          :value="id"
          :disabled="selection.length >= 50 && !selection.includes(id)"
        >
          {{ id }}
        </el-checkbox>
        <span>{{
          group.members?.find((m) => m.id === id)?.description ??
          row(id)?.description
        }}</span>
        <el-tag type="info">
          {{
            group.members?.find((m) => m.id === id)?.status ?? row(id)?.state
          }}
        </el-tag>
        <el-button link type="primary" @click="emit('open', id)">
          查看影响与审批
        </el-button>
      </div>
    </article>
  </section>
</template>
<style scoped>
.sets {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

header,
.plan {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}

article {
  padding: 16px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
}

p,
header span {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.plan {
  padding-top: 8px;
  margin-top: 10px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.plan span {
  flex: 1;
  min-width: 140px;
  overflow-wrap: anywhere;
}
</style>
