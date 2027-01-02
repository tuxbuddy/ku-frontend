<script setup lang="ts">
import type { Scope } from '../copyRules';

import type { AuthorityRule } from '#/api/core/auth';

import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { createRole, getAuthorityCatalog } from '#/api/core/auth';

import { authorityOptions, copyRules, ruleLabel } from '../copyRules';

const props = defineProps<{
  role: {
    metadata: { name: string; uid: string };
    spec: { description?: string; rules?: AuthorityRule[]; scopeType: Scope };
  };
}>();
const scopes: Record<Scope, string> = {
  kubuddy: 'KuBuddy',
  cluster: '集群',
  namespace: '名称空间',
};
const router = useRouter();
const error = ref('');
const loading = ref(false);
const saving = ref(false);
const show = ref(false);
const description = ref('');
const name = ref('');
const scope = ref<Scope>('kubuddy');
const choices = ref<Record<number, string>>({});
const options = ref<AuthorityRule[]>([]);
const same = computed(() => props.role.spec.scopeType === scope.value);
const plan = computed(() =>
  copyRules(
    props.role.spec.rules || [],
    same.value,
    options.value,
    choices.value,
  ),
);
let turn = 0;
function open() {
  name.value = `${props.role.metadata.name}-copy`;
  description.value =
    props.role.spec.description || `复制自 ${props.role.metadata.name}`;
  scope.value = props.role.spec.scopeType;
  error.value = '';
  show.value = true;
}
watch(
  () => props.role.metadata.uid,
  () => {
    show.value = false;
    turn++;
  },
);
watch(scope, async (value) => {
  const current = ++turn;
  options.value = [];
  choices.value = {};
  error.value = '';
  loading.value = false;
  if (same.value) return;
  loading.value = true;
  try {
    const catalog = await getAuthorityCatalog(value);
    if (current !== turn) return;
    options.value = authorityOptions(catalog, value);
    for (const [i, item] of (props.role.spec.rules || []).entries()) {
      const exact = options.value.find(
        (x) => x.apiGroup === item.apiGroup && x.resource === item.resource,
      );
      if (exact) choices.value[i] = ruleLabel(exact);
    }
  } catch (error_: any) {
    if (current === turn) error.value = error_?.message || '授权目录加载失败';
  } finally {
    if (current === turn) loading.value = false;
  }
});
async function save() {
  if (
    loading.value ||
    saving.value ||
    error.value ||
    !name.value.trim() ||
    !description.value.trim()
  )
    return;
  const rules = plan.value.results;
  const id = props.role.metadata.uid;
  const body = {
    apiVersion: 'auth.kubuddy.cn/v4',
    kind: 'Role',
    metadata: { name: name.value.trim() },
    spec: {
      scopeType: scope.value,
      description: description.value.trim(),
      rules,
    },
    status: { status: '' },
  };
  saving.value = true;
  try {
    try {
      await ElMessageBox.confirm(
        `即将创建${scopes[scope.value]}角色 “${body.metadata.name}”，包含 ${
          rules.length
        } 条权限规则。${
          rules.length > 0 ? '' : '此角色暂时没有权限。'
        }不会复制任何绑定。`,
        '确认新角色权限',
        {
          type: 'warning',
          confirmButtonText: '创建角色',
          cancelButtonText: '继续检查',
        },
      );
    } catch {
      return;
    }
    if (!show.value || props.role.metadata.uid !== id) return;
    const uid = await createRole(body);
    ElMessage.success('角色已创建，请检查权限后再绑定用户组');
    show.value = false;
    if (typeof uid === 'string' && uid)
      await router.push(`/auth/roles/${encodeURIComponent(uid)}`);
  } catch (error_: any) {
    ElMessage.error(error_?.message || '复制角色失败');
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <el-button size="small" @click="open">复制角色</el-button>
  <el-dialog
    v-model="show"
    title="复制角色与作用域映射"
    append-to-body
    width="min(980px,96vw)"
    :close-on-click-modal="false"
  >
    <el-form label-width="110px" :disabled="saving">
      <el-form-item label="源角色">
        {{ role.metadata.name }} ·
        {{ scopes[role.spec.scopeType] }}（当前已保存授权）
      </el-form-item>
      <el-form-item label="名称" required>
        <el-input v-model.trim="name" maxlength="128" />
      </el-form-item>
      <el-form-item label="描述" required>
        <el-input v-model.trim="description" />
      </el-form-item>
      <el-form-item label="目标作用域">
        <el-radio-group v-model="scope">
          <el-radio-button v-for="(text, id) in scopes" :key="id" :value="id">
            {{ text }}
          </el-radio-button>
        </el-radio-group>
      </el-form-item>
    </el-form>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <el-alert
      v-if="!same"
      type="warning"
      :closable="false"
      title="跨作用域只自动匹配相同的 API 组和资源，不迁移通配符。可手工映射到目标资源，只保留双方都支持的操作。"
    />
    <el-table
      v-loading="loading"
      :data="plan.changes"
      max-height="350"
      size="small"
    >
      <el-table-column prop="name" label="源资源" min-width="180" />
      <el-table-column v-if="!same" label="目标资源" min-width="260">
        <template #default="{ $index }">
          <el-select
            v-model="choices[$index]"
            filterable
            clearable
            placeholder="跳过"
            :disabled="saving"
          >
            <el-option
              v-for="item in options"
              :key="ruleLabel(item)"
              :label="ruleLabel(item)"
              :value="ruleLabel(item)"
            />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column label="将授予的操作">
        <template #default="{ row }">
          {{ row.kept.join(', ') || '—' }}
        </template>
      </el-table-column>
      <el-table-column label="已排除的操作">
        <template #default="{ row }">
          {{ row.dropped.join(', ') || '—' }}
        </template>
      </el-table-column>
    </el-table>
    <template #footer>
      <el-button :disabled="saving" @click="show = false">取消</el-button>
      <el-button
        type="primary"
        :loading="saving"
        :disabled="
          loading ||
          !name ||
          !description ||
          !!error ||
          name === role.metadata.name
        "
        @click="save"
      >
        复制 {{ plan.results.length }} 条规则
      </el-button>
    </template>
  </el-dialog>
</template>
