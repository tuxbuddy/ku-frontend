<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { k8sGetPath, k8sPatchPath } from '#/api/core/k8s';

import { hpaMetrics } from '../expand/panels/helpers';
import { hpaAdvice, hpaPatch, metricTarget } from '../hpaControl';

const props = defineProps<{ clusterId: string; object: any }>();
const emit = defineEmits<{ saved: [raw: any] }>();
const index = ref<null | number>(null);
const max = ref(1);
const min = ref(1);
const value = ref('');
const visible = ref(false);
const original = shallowRef<any>();
const snapshot = shallowRef<any>();
const error = ref('');
const saving = ref(false);
const reading = ref(false);
const monitor = ref(false);
const samples = ref<
  Array<{ at: string; current: number; desired: number; values: string }>
>([]);
let timer: ReturnType<typeof setInterval> | undefined;
const raw = computed(() => snapshot.value || props.object);
const metric = computed(() =>
  index.value === null || !original.value
    ? undefined
    : metricTarget(original.value, index.value),
);
const path = computed(
  () =>
    `/apis/${props.object.apiVersion}/namespaces/${encodeURIComponent(
      props.object.metadata.namespace,
    )}/horizontalpodautoscalers/${encodeURIComponent(
      props.object.metadata.name,
    )}`,
);
function dots(key: 'current' | 'desired') {
  const ceiling = Math.max(
    1,
    ...samples.value.flatMap((x) => [x.current, x.desired]),
  );
  return samples.value
    .map((x, i) =>
      [
        (i * 640) / Math.max(1, samples.value.length - 1),
        135 - (125 * x[key]) / ceiling,
      ].join(','),
    )
    .join(' ');
}
function sample(x: any) {
  const cur = x.status?.currentReplicas;
  const desired = x.status?.desiredReplicas;
  if (
    cur === null ||
    cur === undefined ||
    desired === null ||
    desired === undefined
  )
    return;
  samples.value = [
    ...samples.value.slice(-119),
    {
      at: new Date().toLocaleTimeString(),
      current: Number(cur),
      desired: Number(desired),
      values: hpaMetrics(x)
        .map((m) => `${m.name} ${m.current}`)
        .join(' · '),
    },
  ];
}
async function refresh() {
  if (reading.value) return;
  reading.value = true;
  error.value = '';
  try {
    const obj = await k8sGetPath(props.clusterId, path.value);
    if (obj.metadata.uid !== props.object.metadata.uid)
      throw new Error('对象已被重建，请重新打开');
    snapshot.value = obj;
    sample(obj);
    return obj;
  } catch (error_: any) {
    error.value = error_?.message || '读取 HPA 失败';
  } finally {
    reading.value = false;
  }
}
async function edit(i: null | number = null) {
  const obj = await refresh();
  if (!obj) return;
  original.value = obj;
  index.value = i;
  min.value = obj.spec.minReplicas ?? 1;
  max.value = obj.spec.maxReplicas;
  if (i !== null) {
    const m = metric.value;
    if (!m) {
      error.value = '该目标格式暂不支持快速修改，可使用完整表单';
      return;
    }
    value.value = String(m.node[m.field]);
  }
  visible.value = true;
}
async function save() {
  saving.value = true;
  try {
    const patch = hpaPatch(
      original.value,
      { min: min.value, max: max.value },
      index.value === null
        ? undefined
        : { index: index.value, value: value.value },
    );
    const data = await k8sPatchPath(props.clusterId, path.value, patch);
    snapshot.value = data;
    emit('saved', data);
    visible.value = false;
    ElMessage.success('HPA 已更新');
  } catch (error_: any) {
    ElMessage.error(error_?.message || '保存失败，若版本冲突请刷新后重试');
  } finally {
    saving.value = false;
  }
}
watch(monitor, (v) => {
  clearInterval(timer);
  if (v) {
    void refresh();
    timer = setInterval(() => void refresh(), 15_000);
  }
});
watch(
  () => props.object?.metadata?.uid,
  () => {
    snapshot.value = undefined;
    monitor.value = false;
    samples.value = [];
    visible.value = false;
  },
);
onBeforeUnmount(() => clearInterval(timer));
defineExpose({ edit });
</script>
<template>
  <div class="hpa-control">
    <div class="buttons">
      <el-button size="small" @click="edit()">调整副本范围</el-button>
      <el-button size="small" :loading="reading" @click="monitor = true">
        诊断与趋势
      </el-button>
    </div>
    <el-alert
      v-if="error && !monitor"
      :title="error"
      :closable="false"
      type="error"
    />
    <el-dialog
      v-model="visible"
      append-to-body
      title="调整自动伸缩"
      width="min(510px,95vw)"
    >
      <p>
        {{ object.metadata.namespace }} / {{ object.metadata.name }} ·
        {{ object.spec.scaleTargetRef?.name }}
      </p>
      <el-form label-width="126px">
        <el-form-item label="最少副本">
          <el-input-number v-model="min" :min="0" :precision="0" />
        </el-form-item>
        <el-form-item label="最多副本">
          <el-input-number v-model="max" :min="1" :precision="0" />
        </el-form-item>
        <el-form-item v-if="metric" :label="metric.field">
          <el-input v-model="value">
            <template #append>{{ metric.unit || '数量' }}</template>
          </el-input>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="visible = false">取消</el-button
        ><el-button type="primary" :loading="saving" @click="save">
          保存
        </el-button>
      </template>
    </el-dialog>
    <el-dialog
      v-model="monitor"
      title="HPA 诊断与趋势"
      append-to-body
      width="min(860px,95vw)"
    >
      <el-alert v-if="error" type="error" :title="error" :closable="false" />
      <el-alert
        v-for="hint in hpaAdvice(raw)"
        :key="hint"
        type="warning"
        :title="hint"
        :closable="false"
      />
      <p>
        本次查看每 15 秒采样，保留最近 120 次。蓝线为当前副本，绿线为期望副本。
      </p>
      <el-button size="small" :loading="reading" @click="refresh">
        立即采样
      </el-button>
      <svg
        v-if="samples.length > 1"
        viewBox="0 0 640 146"
        width="100%"
        role="img"
        aria-label="副本变化"
      >
        <polyline
          :points="dots('current')"
          fill="none"
          stroke="var(--el-color-primary)"
          stroke-width="3"
        />
        <polyline
          :points="dots('desired')"
          fill="none"
          stroke="var(--el-color-success)"
          stroke-dasharray="6 3"
          stroke-width="2"
        />
      </svg>
      <el-table
        max-height="300"
        :data="samples.toReversed()"
        empty-text="等待控制器上报副本与指标"
      >
        <el-table-column
          prop="at"
          label="采样时间"
          width="120"
        /><el-table-column
          prop="current"
          label="当前副本"
          width="110"
        /><el-table-column
          prop="desired"
          label="期望副本"
          width="110"
        /><el-table-column prop="values" label="当前指标" />
      </el-table>
    </el-dialog>
  </div>
</template>
<style scoped>
.buttons {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 8px 0;
}

p {
  margin: 10px 0;
}
</style>
