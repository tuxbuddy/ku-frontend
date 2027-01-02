<script setup lang="ts">
import type { AgentImpact } from '#/api/core/agent-governance';

import { ref } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { extendAgentPlan } from '#/api/core/agent-governance';

import { decisionText } from '../agent-model';
const props = defineProps<{
  canExtend: boolean;
  id: string;
  impact: AgentImpact;
}>();
const emit = defineEmits<{ changed: []; open: [id: string] }>();
const minutes = ref(60);
const busy = ref(false);
const labels: Record<string, string> = {
  changed: '已变化',
  closed: '已处理',
  current: '一致',
  new: '将新建',
  unknown: '无法核对',
};
async function extend() {
  if (
    !(await ElMessageBox.confirm(
      `延长 ${minutes.value} 分钟，不刷新对象基线。每个计划最多延长 3 次。`,
      '延长待审批有效期',
    ).catch(() => false))
  )
    return;
  busy.value = true;
  try {
    await extendAgentPlan(props.id, minutes.value);
    ElMessage.success('已延长待审批有效期');
    emit('changed');
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section>
    <strong>{{ impact.summary }}</strong>
    <p>
      当前策略预判为{{ decisionText[impact.decision.would] }} ·
      {{ impact.decision.reason }} {{ impact.decision.ruleIds.join('、') }}
    </p>
    <el-alert
      v-if="impact.changed"
      title="计划生成后目标对象已被修改。执行受影响步骤会被拦截，请重新创建计划。"
      type="warning"
      :closable="false"
    />
    <el-table size="small" :data="impact.rows" max-height="240">
      <el-table-column prop="seq" label="步骤" width="52" />
      <el-table-column label="集群 / 命名空间" min-width="154">
        <template #default="{ row }">
          {{ row.cluster }} / {{ row.namespace || '集群级' }}
        </template>
      </el-table-column>
      <el-table-column label="对象" min-width="165">
        <template #default="{ row }">
          {{ row.resource }} / {{ row.name || '集合' }}
        </template>
      </el-table-column>
      <el-table-column prop="currentPods" label="当前 Pod" width="90">
        <template #default="{ row }">
          {{ row.currentPods ?? '—' }}
        </template>
      </el-table-column>
      <el-table-column label="基线" min-width="130">
        <template #default="{ row }">
          {{ row.reason || labels[row.state] }}
        </template>
      </el-table-column>
    </el-table>
    <div v-if="canExtend" class="actions">
      已延期 {{ impact.extensions }} / 3 次
      <el-input-number
        v-model="minutes"
        :min="1"
        :max="1440"
        :precision="0"
        size="small"
        style="width: 120px"
      />
      分钟
      <el-button
        size="small"
        :loading="busy"
        :disabled="!minutes || impact.extensions >= 3"
        @click="extend"
      >
        延长有效期
      </el-button>
    </div>
    <el-collapse v-if="impact.similar.length > 0">
      <el-collapse-item
        :title="`涉及同一对象的计划（${impact.similar.length}）`"
      >
        <div v-for="r in impact.similar" :key="r.id" class="actions">
          <el-button link type="primary" @click="emit('open', r.id)">
            {{ r.id }}
          </el-button>
          <span
            >{{ r.description }} · {{ r.status }} ·
            {{ r.common }} 个共同目标</span
          >
          <el-tag v-if="r.sameTask" type="info">同一任务</el-tag
          ><span>{{ r.createdAt }}</span>
        </div>
      </el-collapse-item>
    </el-collapse>
  </section>
</template>
<style scoped>
section {
  display: grid;
  gap: 8px;
  min-width: 0;
  margin: 18px 0;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 6px 0;
}

p,
.actions {
  font-size: 13px;
  color: var(--el-text-color-regular);
}
</style>
