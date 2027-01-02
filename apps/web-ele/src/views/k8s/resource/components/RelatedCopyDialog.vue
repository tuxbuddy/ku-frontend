<script setup lang="ts">
import type { CopySource, CopyStep, RelatedGroup } from '../relatedCopy';

import { computed, onMounted, ref, shallowRef } from 'vue';

import { stringify } from 'yaml';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { k8sGetPath, k8sPostPath } from '#/api/core/k8s';

import { copyPlan, discoverRelated, sourcePath } from '../relatedCopy';

const props = defineProps<{ sources: CopySource[] }>();
const emit = defineEmits<{ close: [changed: boolean] }>();
const groups = ref<RelatedGroup[]>([]);
const error = ref('');
const ingresses = ref(false);
const running = ref(false);
const services = ref(false);
const created = ref<string[]>([]);
const warnings = ref<string[]>([]);
const pending = shallowRef<CopyStep[]>([]);
const plan = computed(() => {
  try {
    const steps = copyPlan(groups.value, services.value, ingresses.value);
    return {
      steps,
      yaml: steps
        .map((s) => stringify(s.object, { lineWidth: 120 }))
        .join('---\n'),
      invalid: '',
    };
  } catch (error_) {
    return { steps: [], yaml: '', invalid: describe(error_) };
  }
});
function describe(e: any) {
  return e?.response?.data?.message || e?.message || '操作失败';
}
function label(step: CopyStep) {
  return [
    step.cluster,
    step.object.kind,
    step.object.metadata.namespace,
    step.object.metadata.name,
  ].join('/');
}
async function load() {
  running.value = true;
  error.value = '';
  warnings.value = [];
  groups.value = [];
  const cache = new Map<string, any[]>();
  async function list(s: CopySource, prefix: string, resource: string) {
    const url = `${prefix}/namespaces/${encodeURIComponent(s.namespace)}/${
      resource
    }`;
    const id = s.clusterId + url;
    if (!cache.has(id)) {
      try {
        const result = await k8sGetPath(s.clusterId, url);
        if (!Array.isArray(result?.items))
          throw new TypeError('未返回资源列表');
        cache.set(id, result.items);
      } catch (error_) {
        warnings.value.push(
          `${[s.clusterId, s.namespace, resource].join(
            '/',
          )} 关联关系未检查，请核对选择器和引用。${describe(error_)}`,
        );
        cache.set(id, []);
      }
    }
    return cache.get(id) ?? [];
  }
  try {
    const results = [];
    for (const source of props.sources) {
      const obj = await k8sGetPath(source.clusterId, sourcePath(source));
      const sourceServices = await list(source, '/api/v1', 'services');
      const links =
        sourceServices.length > 0
          ? await list(source, '/apis/networking.k8s.io/v1', 'ingresses')
          : [];
      results.push(discoverRelated(source, obj, sourceServices, links));
    }
    groups.value = results;
  } catch (error_) {
    error.value = describe(error_);
  } finally {
    running.value = false;
  }
}
function close() {
  if (!running.value) emit('close', created.value.length > 0);
}
async function submit() {
  if (running.value) return;
  const steps = pending.value.length > 0 ? pending.value : plan.value.steps;
  if (steps.length === 0) return;
  running.value = true;
  error.value = '';
  let current = '';
  try {
    for (const step of steps) {
      current = label(step);
      await k8sPostPath(
        step.cluster,
        `${step.collection}?dryRun=All&fieldValidation=Strict`,
        step.object,
      );
    }
    try {
      await ElMessageBox.confirm(
        `试算已通过。确定依次新建 ${
          steps.length
        } 个对象？如中途失败，已创建对象将保留。`,
        '确认创建副本',
        {
          type: 'warning',
          confirmButtonText: '创建',
          cancelButtonText: '返回预览',
        },
      );
    } catch {
      return;
    }
    pending.value = steps;
    for (const step of steps) {
      current = label(step);
      await k8sPostPath(step.cluster, step.collection, step.object);
      created.value.push(current);
      pending.value = pending.value.slice(1);
    }
    ElMessage.success(`已创建 ${created.value.length} 个对象`);
    emit('close', true);
  } catch (error_) {
    if (created.value.length === 0) pending.value = [];
    error.value = `${current} · ${describe(error_)}`;
  } finally {
    running.value = false;
  }
}
onMounted(load);
</script>
<template>
  <el-dialog
    append-to-body
    :model-value="true"
    width="min(960px,94vw)"
    top="5vh"
    title="创建副本与关联资源"
    :show-close="!running"
    :close-on-click-modal="false"
    :close-on-press-escape="!running"
    @close="close"
  >
    <div class="copy-scroll">
      <el-alert
        v-for="msg in warnings"
        :key="msg"
        type="warning"
        :closable="false"
        :title="msg"
      />
      <fieldset :disabled="running || pending.length > 0">
        <el-checkbox
          v-model="services"
          :disabled="
            running ||
            pending.length > 0 ||
            groups.every((g) => g.services.length === 0)
          "
        >
          一起复制 Service
        </el-checkbox>
        <el-checkbox
          v-model="ingresses"
          :disabled="
            running ||
            pending.length > 0 ||
            !services ||
            groups.every((g) => g.ingresses.length === 0)
          "
        >
          一起复制 Ingress 并重写后端
        </el-checkbox>
        <article
          v-for="g in groups"
          :key="`${g.source.clusterId}/${g.source.namespace}/${g.source.name}`"
        >
          <b
            >{{ g.source.clusterId }} / {{ g.source.namespace }} /
            {{ g.source.name }} →
            {{ g.source.targetCluster || g.source.clusterId }} /
            {{ g.source.targetNamespace || g.source.namespace }}</b
          >
          <div class="pair">
            <span>工作负载名称</span
            ><el-input v-model.trim="g.targetName" aria-label="工作负载名称" />
          </div>
          <p>
            匹配到 {{ g.services.length }} 个 Service、{{ g.ingresses.length }}
            个 Ingress
          </p>
          <template v-if="services">
            <div
              v-for="key in Object.keys(g.serviceNames)"
              :key="key"
              class="pair"
            >
              <span>Service / {{ key }}</span
              ><el-input
                v-model.trim="g.serviceNames[key]"
                :aria-label="`Service ${key}`"
              />
            </div>
            <template v-if="ingresses">
              <div
                v-for="key in Object.keys(g.ingressNames)"
                :key="key"
                class="pair"
              >
                <span>Ingress / {{ key }}</span
                ><el-input
                  v-model.trim="g.ingressNames[key]"
                  :aria-label="`Ingress ${key}`"
                />
              </div>
              <div v-for="key in Object.keys(g.hosts)" :key="key" class="pair">
                <span>域名 / {{ key }}</span
                ><el-input
                  v-model.trim="g.hosts[key]"
                  :aria-label="`域名 ${key}`"
                />
              </div>
            </template>
          </template>
        </article>
      </fieldset>
      <el-alert
        v-if="plan.invalid"
        type="warning"
        :title="plan.invalid"
        :closable="false"
      />
      <div v-for="step in plan.steps" :key="label(step)">
        <b>{{ label(step) }}</b>
        <div v-for="msg in step.warnings" :key="msg" class="warning">
          {{ msg }}
        </div>
      </div>
      <details v-if="plan.yaml">
        <summary>查看将要提交的 YAML（{{ plan.steps.length }} 项）</summary>
        <pre>{{ plan.yaml }}</pre>
      </details>
    </div>
    <template #footer>
      <el-alert v-if="error" type="error" :title="error" :closable="false" />
      <p v-if="created.length > 0">已保留 {{ created.join('、') }}</p>
      <el-button :disabled="running" @click="close">关闭</el-button>
      <el-button v-if="groups.length === 0" :loading="running" @click="load">
        重新读取
      </el-button>
      <el-button
        v-else
        type="primary"
        :disabled="plan.steps.length === 0"
        :loading="running"
        @click="submit"
      >
        {{
          pending.length > 0
            ? `重试剩余 ${pending.length} 项`
            : '试算并确认创建'
        }}
      </el-button>
    </template>
  </el-dialog>
</template>
<style scoped>
.copy-scroll {
  max-height: 62vh;
  overflow: auto;
  overflow-wrap: anywhere;
}

fieldset {
  min-width: 0;
  padding: 0;
  border: 0;
}

article {
  padding: 12px 0;
  margin-bottom: 10px;
  border-block-end: 1px solid var(--el-border-color-lighter);
}

.pair {
  display: grid;
  grid-template-columns: minmax(120px, 35%) 1fr;
  gap: 12px;
  align-items: center;
  margin: 8px 0;
}

.warning {
  color: var(--el-color-warning-dark-2);
}

summary {
  margin-top: 12px;
  color: var(--el-color-primary);
  cursor: pointer;
}

pre {
  max-height: 45vh;
  padding: 8px;
  overflow: auto;
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
}
</style>
