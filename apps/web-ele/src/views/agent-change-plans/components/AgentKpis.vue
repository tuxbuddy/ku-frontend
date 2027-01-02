<script setup lang="ts">
import type { AgentOverview } from '#/api/core/agent-governance';

import { onMounted, ref } from 'vue';

import { getAgentOverview } from '#/api/core/agent-governance';

import { kpis } from '../agent-model';

const props = defineProps<{ overview?: AgentOverview }>();
const local = ref<AgentOverview>();
onMounted(async () => {
  if (!props.overview)
    local.value = await getAgentOverview().catch(() => undefined);
});
</script>

<template>
  <section v-if="overview || local" class="agent-kpis">
    <header>
      我的 Agent 治理成效 <span>近 30 天 · 无样本显示 —</span>
      <router-link
        v-if="!overview"
        :to="{ path: '/agent-change-plans', query: { section: 'overview' } }"
        >查看总览 →</router-link
      >
    </header>
    <div class="metric-row">
      <div
        v-for="card in kpis((overview || local)!)"
        :key="card.label"
        class="metric"
      >
        <span>{{ card.label }}</span><strong>{{ card.value }}</strong
        ><small>{{ card.detail }}</small>
      </div>
    </div>
  </section>
</template>
<style scoped>
.agent-kpis {
  display: grid;
  gap: 12px;
}

.metric-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(185px, 100%), 1fr));
  gap: 12px;
}

header {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: baseline;
  font-weight: 600;
}

header span,
small {
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

header a {
  margin-left: auto;
  color: var(--el-color-primary);
}

.metric {
  display: grid;
  gap: 6px;
  padding: 16px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}

strong {
  font-size: 26px;
  font-variant-numeric: tabular-nums;
}
</style>
