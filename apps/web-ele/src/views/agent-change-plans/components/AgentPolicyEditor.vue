<script setup lang="ts">
import type { RuleField } from '../agent-model';

import type {
  AgentDecision,
  AgentPolicy,
  AgentRule,
  AgentTarget,
} from '#/api/core/agent-governance';

import { computed, onMounted, ref, toRaw, watch } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { simulateAgentPolicy } from '#/api/core/agent-governance';
import { saveBlobAs } from '#/api/core/k8s-files';
import { getSystemConfig, updateSystemConfig } from '#/api/core/system-config';

import {
  decisionText,
  newPolicy,
  parsePolicy,
  ruleFields,
  ruleScope,
  writeTools,
} from '../agent-model';

const props = defineProps<{ canSave: boolean; user: string }>();
const emit = defineEmits<{ saved: [] }>();
const uid = '00000001000';
type RuleType = 'allow' | 'deny';
const lists: RuleType[] = ['allow', 'deny'];
const labels = { allow: '放行清单', deny: '拒绝清单' };
const policy = ref<AgentPolicy>(newPolicy());
const loading = ref(false);
const error = ref('');
const saved = ref('');
const changed = computed(
  () => !!saved.value && JSON.stringify(policy.value) !== saved.value,
);
const query = ref('');
const editType = ref<RuleType>('deny');
const editIndex = ref(-1);
const draft = ref<AgentRule>({ id: '' });
const editing = ref(false);
const result = ref<AgentDecision>();
const file = ref<HTMLInputElement>();
const trialUser = ref(props.user);
const trialGroups = ref('');
const client = ref('');
const unverified = ref(false);
const sample = ref<AgentTarget>({
  apiGroup: 'apps',
  cluster: '',
  namespace: 'default',
  name: 'web',
  resource: 'deployments',
  tool: 'scale_workload',
  replicas: 2,
});
const fields = Object.keys(ruleFields) as RuleField[];
const clean = (value: string) => [
  ...new Set(
    value
      .split(/[,，\n]/)
      .map((v) => v.trim())
      .filter(Boolean),
  ),
];
const choices = (key: RuleField) =>
  key === 'tools'
    ? editType.value === 'allow'
      ? writeTools.slice(0, 3)
      : writeTools
    : ['LOW', 'MEDIUM', 'HIGH'];
const normalize = (p?: AgentPolicy) =>
  parsePolicy(
    JSON.stringify({
      ...newPolicy(),
      ...p,
      allow: p?.allow ?? [],
      deny: p?.deny ?? [],
    }),
  );
watch(
  [policy, sample, trialGroups, trialUser, unverified, client],
  () => {
    result.value = undefined;
  },
  { deep: true },
);
async function load() {
  loading.value = true;
  try {
    const cfg = await getSystemConfig(uid);
    if (!cfg.spec?.data) throw new Error('没有读取到 MCP 配置');
    policy.value = normalize(cfg.spec.data.approvalPolicy);
    saved.value = JSON.stringify(policy.value);
    error.value = '';
  } catch (error_) {
    error.value = error_ instanceof Error ? error_.message : '读取审批策略失败';
  } finally {
    loading.value = false;
  }
}
function rows(type: RuleType) {
  const term = query.value.trim().toLowerCase();
  return policy.value[type].filter((r) =>
    [r.id, r.description, ruleScope(r), r.tools?.join(' ')]
      .join(' ')
      .toLowerCase()
      .includes(term),
  );
}
function open(type: RuleType, rule?: AgentRule) {
  editType.value = type;
  editIndex.value = rule ? policy.value[type].indexOf(rule) : -1;
  draft.value = rule
    ? structuredClone(toRaw(rule))
    : {
        id: '',
        tools: ['scale_workload'],
        resources: ['deployments'],
        ...(type === 'allow'
          ? { users: [props.user], minReplicas: 1, maxReplicas: 3 }
          : {}),
      };
  editing.value = true;
}
function commit() {
  const r = draft.value;
  r.id = r.id.trim();
  if (
    !r.id ||
    lists.some((t) =>
      policy.value[t].some(
        (v, i) =>
          v.id === r.id && (t !== editType.value || i !== editIndex.value),
      ),
    )
  ) {
    ElMessage.warning('请填写唯一的规则 ID');
    return;
  }
  if (r.tools?.length !== 1 || r.tools[0] !== 'scale_workload') {
    delete r.minReplicas;
    delete r.maxReplicas;
  }
  if (
    editType.value === 'allow' &&
    (!(r.users?.length || r.groups?.length) ||
      !r.namespaces?.length ||
      !r.clusters?.length ||
      !r.tools?.length ||
      !r.resources?.length)
  ) {
    ElMessage.warning('放行规则须限定用户或组、集群、命名空间、工具和资源');
    return;
  }
  const list = policy.value[editType.value];
  if (editIndex.value < 0) list.push(r);
  else list[editIndex.value] = r;
  editing.value = false;
}
function remove(type: RuleType, rule: AgentRule) {
  policy.value[type] = policy.value[type].filter((r) => r.id !== rule.id);
}
function example(rule: AgentRule) {
  trialUser.value = rule.users?.[0] ?? props.user;
  trialGroups.value = rule.groups?.join(',') ?? '';
  client.value = rule.clients?.[0] ?? '';
  sample.value = {
    tool: rule.tools?.[0] ?? 'scale_workload',
    resource: rule.resources?.[0] ?? 'deployments',
    name: rule.names?.[0] ?? 'web',
    cluster: rule.clusters?.[0] ?? '',
    namespace: rule.namespaces?.[0] ?? 'default',
    apiGroup: rule.apiGroups?.[0] ?? 'apps',
    replicas: rule.minReplicas ?? 2,
  };
  document.querySelector('#agent-trial')?.scrollIntoView({ block: 'nearest' });
}
async function trial() {
  const target = { ...sample.value };
  if (target.tool !== 'scale_workload') delete target.replicas;
  result.value = await simulateAgentPolicy(
    policy.value,
    {
      user: trialUser.value,
      groups: clean(trialGroups.value),
      client: client.value,
    },
    [target],
    unverified.value,
  );
}
function download() {
  saveBlobAs(
    new Blob([JSON.stringify(policy.value, null, 2)], {
      type: 'application/json',
    }),
    'kubuddy-agent-policy.json',
  );
}
async function upload() {
  const input = file.value;
  const selected = input?.files?.[0];
  if (!selected || !input) return;
  try {
    if (selected.size > 512 * 1024) throw new Error('文件超过 512 KiB');
    policy.value = parsePolicy(await selected.text());
    ElMessage.success('已载入草稿。请试算并确认后保存。');
  } catch (error_) {
    ElMessage.error(error_ instanceof Error ? error_.message : '导入失败');
  } finally {
    input.value = '';
  }
}
async function save() {
  if (!props.canSave || loading.value || !changed.value) return;
  let snapshot: AgentPolicy;
  try {
    snapshot = parsePolicy(JSON.stringify(policy.value));
  } catch (error_) {
    ElMessage.error(error_ instanceof Error ? error_.message : '请检查策略');
    return;
  }
  const text =
    snapshot.mode === 'enforce'
      ? `将立即启用 ${snapshot.allow.filter((r) => !r.disabled).length} 条放行规则和 ${snapshot.deny.filter((r) => !r.disabled).length} 条拒绝规则，适用于所有账号。`
      : '将更新全站审批策略和工具协议设置。';
  const confirmed = await ElMessageBox.confirm(text, '保存审批策略', {
    type: 'warning',
    confirmButtonText: '确认保存',
  }).catch(() => false);
  if (!confirmed) return;
  loading.value = true;
  try {
    const cfg = await getSystemConfig(uid);
    if (
      !cfg.spec?.data ||
      JSON.stringify(normalize(cfg.spec.data.approvalPolicy)) !== saved.value
    ) {
      ElMessage.warning('策略已由其他人修改。请先导出草稿，再重新加载。');
      return;
    }
    await updateSystemConfig(uid, {
      ...cfg,
      spec: {
        ...cfg.spec,
        data: { ...cfg.spec.data, approvalPolicy: snapshot },
      },
    });
    await load();
    if (saved.value === JSON.stringify(normalize(snapshot))) {
      ElMessage.success('审批策略已保存');
      emit('saved');
    } else ElMessage.warning('未能回读同一份策略，请刷新核对');
  } finally {
    loading.value = false;
  }
}
onMounted(load);
</script>
<template>
  <section v-loading="loading" class="editor">
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <div class="line">
      <h3>审批策略</h3>
      <el-tag v-if="changed" type="warning">草稿尚未保存</el-tag>
      <span class="spacer"></span>
      <input
        ref="file"
        hidden
        type="file"
        accept=".json,application/json"
        @change="upload"
      />
      <el-button @click="file?.click()">导入 JSON</el-button>
      <el-button @click="download">导出 JSON</el-button>
      <el-button @click="load">重新加载</el-button>
      <el-button
        type="primary"
        :disabled="!changed || !canSave || !!error"
        @click="save"
      >
        {{ canSave ? '保存策略' : '仅可试算' }}
      </el-button>
    </div>
    <div class="line">
      <span>运行模式</span>
      <el-radio-group v-model="policy.mode">
        <el-radio-button value="off">关闭</el-radio-button>
        <el-radio-button value="shadow">影子模式</el-radio-button>
        <el-radio-button value="enforce">正式启用</el-radio-button>
      </el-radio-group>
      <span>工具描述</span>
      <el-select v-model="policy.toolLanguage" style="width: 145px">
        <el-option value="zh" label="中文" /><el-option
          value="en"
          label="英文"
        /><el-option value="both" label="中英双语" />
      </el-select>
    </div>
    <div class="line">
      <el-checkbox v-model="policy.annotations">工具行为提示</el-checkbox>
      <el-checkbox
        v-model="policy.structuredContent"
        @change="!$event && (policy.outputSchema = false)"
      >
        只读工具返回结构化结果
      </el-checkbox>
      <el-checkbox
        v-model="policy.outputSchema"
        :disabled="!policy.structuredContent"
      >
        发布输出 Schema
      </el-checkbox>
    </div>
    <el-alert
      type="info"
      :closable="false"
      title="拒绝优先。只有所有步骤都命中放行规则且对象基线完整，才会自动批准。影子模式仅记录预判，仍需人工审批。"
    />
    <el-input
      v-model="query"
      clearable
      placeholder="搜索规则 ID、描述、工具或任意匹配维度"
    />
    <article v-for="type in lists" :key="type">
      <div class="line">
        <h3>{{ labels[type] }} · {{ policy[type].length }}</h3>
        <span class="spacer"></span>
        <el-button @click="open(type)">
          新增{{ type === 'allow' ? '放行' : '拒绝' }}规则
        </el-button>
      </div>
      <el-table :data="rows(type)" empty-text="暂无匹配规则">
        <el-table-column label="启用" width="82">
          <template #default="{ row }">
            <el-switch
              :model-value="!row.disabled"
              @change="row.disabled = !$event"
            />
          </template>
        </el-table-column>
        <el-table-column label="规则" min-width="154">
          <template #default="{ row }">
            <strong>{{ row.id }}</strong>
            <p>{{ row.description }}</p>
          </template>
        </el-table-column>
        <el-table-column label="工具" min-width="150">
          <template #default="{ row }">
            {{ row.tools?.join('、') || '全部写工具' }}
          </template>
        </el-table-column>
        <el-table-column label="匹配维度" min-width="230">
          <template #default="{ row }">
            {{ ruleScope(row) }}
          </template>
        </el-table-column>
        <el-table-column label="操作" width="178">
          <template #default="{ row }">
            <el-button link type="primary" @click="open(type, row)">
              编辑
            </el-button>
            <el-button link type="primary" @click="example(row)">
              取样
            </el-button>
            <el-button link type="danger" @click="remove(type, row)">
              移除
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </article>
    <article id="agent-trial">
      <h3>策略试算</h3>
      <p>
        使用当前草稿和填写的样例，只读计算，不调用集群。组 ID
        需按样例主体手动填写。
      </p>
      <div class="fields">
        <label>用户 ID<el-input v-model.trim="trialUser" /></label>
        <label
          >组 ID<el-input v-model="trialGroups" placeholder="逗号分隔"
        /></label>
        <label>客户端<el-input v-model.trim="client" /></label>
        <label
          >工具<el-select v-model="sample.tool"
            ><el-option
              v-for="t in writeTools"
              :key="t"
              :value="t" /></el-select
        ></label>
        <label>集群 ID<el-input v-model.trim="sample.cluster" /></label>
        <label>命名空间<el-input v-model.trim="sample.namespace" /></label>
        <label>资源复数名<el-input v-model.trim="sample.resource" /></label>
        <label>API 组<el-input v-model.trim="sample.apiGroup" /></label>
        <label>对象名称<el-input v-model.trim="sample.name" /></label>
        <label v-if="sample.tool === 'scale_workload'"
          >副本数<el-input-number
            v-model="sample.replicas"
            :min="0"
            :precision="0"
        /></label>
      </div>
      <div class="line">
        <el-checkbox v-model="unverified">缺少对象基线</el-checkbox
        ><el-button type="primary" @click="trial">只读试算</el-button>
      </div>
      <el-alert
        v-if="result"
        :closable="false"
        :type="result.decision === 'deny' ? 'error' : 'info'"
        :title="`生效结果为${decisionText[result.decision]}，规则预判为${decisionText[result.would]}`"
      >
        {{ result.reason }} {{ result.ruleIds.join('、') }}
      </el-alert>
    </article>
    <el-dialog
      v-model="editing"
      :title="`${labels[editType]} · 规则`"
      width="min(780px,94vw)"
      append-to-body
    >
      <p>
        同一项多个值用逗号分隔，任一值匹配即可。不同项需同时匹配，空白表示不限。核心
        API 组填 core。客户端由调用方声明。
      </p>
      <div class="fields">
        <label>规则 ID<el-input v-model="draft.id" maxlength="80" /></label>
        <label>描述<el-input v-model="draft.description" /></label>
        <label v-for="k in fields" :key="k"
          >{{ ruleFields[k] }}
          <el-select
            v-if="k === 'tools' || k === 'dangerLevels'"
            v-model="draft[k]"
            multiple
            clearable
            collapse-tags
            collapse-tags-tooltip
          >
            <el-option v-for="v in choices(k)" :key="v" :value="v" />
          </el-select>
          <el-input
            v-else
            :model-value="draft[k]?.join(',')"
            :placeholder="k === 'apiGroups' ? 'apps,core' : '精确值，逗号分隔'"
            @change="draft[k] = clean($event)"
          />
        </label>
        <template
          v-if="
            draft.tools?.length === 1 && draft.tools[0] === 'scale_workload'
          "
        >
          <label
            >最小副本数<el-input-number
              v-model="draft.minReplicas"
              :min="editType === 'allow' ? 1 : 0"
              :precision="0"
          /></label>
          <label
            >最大副本数<el-input-number
              v-model="draft.maxReplicas"
              :min="draft.minReplicas ?? 0"
              :precision="0"
          /></label>
        </template>
      </div>
      <template #footer>
        <el-button @click="editing = false">取消</el-button
        ><el-button type="primary" @click="commit"> 加入草稿 </el-button>
      </template>
    </el-dialog>
  </section>
</template>
<style scoped>
.editor {
  display: grid;
  gap: 18px;
}

article,
.editor {
  min-width: 0;
}

article {
  padding: 16px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
}

.line {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
}

.spacer {
  flex: 1;
}

h3 {
  font-size: 15px;
  font-weight: 600;
}

p {
  margin: 6px 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(218px, 1fr));
  gap: 14px;
  margin: 18px 0;
}

label {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
</style>
