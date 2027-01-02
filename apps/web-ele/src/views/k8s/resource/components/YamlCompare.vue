<script setup lang="ts">
import { computed, ref } from 'vue';

import { diffLines, diffSummary } from '../yamlDiff';

const props = defineProps<{
  after: string;
  afterLabel?: string;
  before: string;
  beforeLabel?: string;
}>();
const changedOnly = ref(true);
const large = computed(
  () =>
    props.before.split('\n').length * props.after.split('\n').length >
      2_000_000 || Math.max(props.before.length, props.after.length) > 800_000,
);
const lines = computed(() =>
  large.value
    ? []
    : diffLines(
        props.before,
        props.after,
        changedOnly.value ? 3 : Number.MAX_SAFE_INTEGER,
      ),
);
const stats = computed(() => diffSummary(lines.value));
</script>
<template>
  <div class="compare">
    <div class="legend">
      <strong
        >{{ beforeLabel || '当前版本' }} →
        {{ afterLabel || '待提交版本' }}</strong
      >
      <template v-if="!large">
        <span class="add">+{{ stats.added }}</span
        ><span class="del">−{{ stats.removed }}</span
        ><el-checkbox v-model="changedOnly"> 只看变更及上下文 </el-checkbox>
      </template>
    </div>
    <template v-if="large">
      <p>内容较长，以双栏显示完整文本。</p>
      <div class="split">
        <textarea :value="before" readonly aria-label="旧版本"></textarea
        ><textarea :value="after" readonly aria-label="新版本"></textarea>
      </div>
    </template>
    <div v-else-if="stats.added || stats.removed" class="code">
      <div v-for="(line, i) in lines" :key="i" :class="line.kind">
        {{ line.kind === 'add' ? '+ ' : line.kind === 'del' ? '− ' : '  '
        }}{{ line.text }}
      </div>
    </div>
    <el-empty v-else :image-size="52" description="内容相同" />
  </div>
</template>
<style scoped>
.compare {
  min-width: 0;
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  margin: 10px 0;
}

.code,
textarea {
  padding: 10px;
  overflow: auto;
  font:
    12px/1.65 ui-monospace,
    monospace;
  white-space: pre;
  background: var(--el-fill-color-light);
}

.code {
  max-height: 54vh;
}

.code div {
  width: fit-content;
  min-width: 100%;
}

.add {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}

.del {
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

.split {
  display: flex;
  gap: 6px;
}

textarea {
  width: 50%;
  height: 50vh;
}
</style>
