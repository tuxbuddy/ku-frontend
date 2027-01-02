<script setup lang="ts">
import type {
  PodFileAction,
  PodFileEntry,
  PodFileOperation,
} from '#/api/core/k8s-files';

import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { podFileAction } from '#/api/core/k8s-files';

const props = defineProps<{
  clusterId: string;
  container: string;
  namespace: string;
  podName: string;
}>();
const emit = defineEmits<{
  busy: [value: boolean];
  download: [path: string];
}>();
const scope = {
  clusterId: props.clusterId,
  namespace: props.namespace,
  podName: props.podName,
};
const actual = ref(props.container);
const podUID = ref('');
const address = ref('/');
const dir = ref('/');
const search = ref('');
const busy = ref(false);
const error = ref('');
const truncated = ref(false);
const rows = ref<PodFileEntry[]>([]);
const digest = ref('');
const draft = ref('');
const editing = ref('');
const original = ref('');
const draftBytes = computed(() => new TextEncoder().encode(draft.value).length);
let disposed = false;
const entries = computed(() =>
  rows.value
    .filter((row) =>
      row.name.toLowerCase().includes(search.value.toLowerCase()),
    )
    .toSorted(
      (x, y) =>
        Number(y.type === 'directory') - Number(x.type === 'directory') ||
        x.name.localeCompare(y.name),
    ),
);
const labels: Record<PodFileOperation, string> = {
  mkdir: '创建目录',
  copy: '复制',
  rename: '重命名',
  remove: '删除',
  chmod: '修改权限',
  pack: '打包',
  unpack: '解压',
  read: '编辑',
  write: '保存',
  list: '浏览',
};
const kinds = { directory: '目录', file: '文件', link: '链接', other: '特殊' };
function join(name: string) {
  return dir.value === '/' ? `/${name}` : `${dir.value}/${name}`;
}
function parent(p: string) {
  return p.slice(0, p.lastIndexOf('/')) || '/';
}
function request(action: PodFileAction) {
  if (disposed) throw new Error('文件会话已关闭');
  return podFileAction(scope, {
    ...action,
    podUID: podUID.value,
    container: actual.value,
  });
}
async function perform(fn: () => Promise<void>) {
  if (disposed || busy.value) return;
  busy.value = true;
  emit('busy', true);
  error.value = '';
  try {
    await fn();
  } catch (error_: any) {
    if (!disposed)
      error.value =
        error_?.response?.data?.detail ||
        error_?.response?.data?.message ||
        error_?.message ||
        '操作失败';
  } finally {
    busy.value = false;
    if (!disposed) emit('busy', false);
  }
}
async function load(path: string) {
  const clean = path.replace(/\/+$/, '') || '/';
  const result = await request({ path: clean, operation: 'list' });
  if (!result?.podUID || !Array.isArray(result.items))
    throw new Error('服务器未返回目录信息');
  dir.value = clean;
  address.value = clean;
  search.value = '';
  rows.value = result.items;
  podUID.value = result.podUID;
  actual.value = result.container;
  truncated.value = Boolean(result.truncated);
}
function browse(path: string) {
  return perform(() => load(path));
}
async function confirmed(title: string, path: string, message: string) {
  try {
    await ElMessageBox.confirm(
      `${[scope.namespace, scope.podName, actual.value].join(
        '/',
      )} · ${JSON.stringify(path)}。${message}`,
      title,
      {
        type: 'warning',
        confirmButtonText: title,
        cancelButtonText: '取消',
        closeOnClickModal: false,
      },
    );
    return !disposed;
  } catch {
    return false;
  }
}
function cancelEdit() {
  editing.value = '';
  draft.value = '';
  original.value = '';
  digest.value = '';
}
async function leaveEdit() {
  if (
    original.value !== draft.value &&
    !(await confirmed('放弃更改', editing.value, '未保存的内容会丢失。'))
  )
    return;
  cancelEdit();
  error.value = '';
}
function save() {
  return perform(async () => {
    const content = draft.value;
    if (
      !(await confirmed(
        '保存文件',
        editing.value,
        '将用新内容替换原文件。若其他进程已修改该文件，保存将被拒绝。',
      ))
    )
      return;
    await request({
      operation: 'write',
      path: editing.value,
      content,
      digest: digest.value,
    });
    cancelEdit();
    ElMessage.success('文件已保存');
    await load(dir.value);
  });
}
function act(operation: PodFileOperation, row?: PodFileEntry) {
  return perform(async () => {
    const path = row ? join(row.name) : dir.value;
    const action: PodFileAction = { path, operation };
    if (operation === 'read') {
      const result = await request(action);
      if (typeof result.content !== 'string' || !result.digest)
        throw new Error('未读取到文本');
      editing.value = path;
      draft.value = result.content;
      original.value = result.content;
      digest.value = result.digest;
      return;
    }
    if (operation === 'remove') {
      if (
        !(await confirmed(
          '删除',
          path,
          '只能删除普通文件、符号链接和空目录，操作无法撤销。',
        ))
      )
        return;
    } else {
      const chmod = operation === 'chmod';
      let initial = path;
      switch (operation) {
        case 'chmod':
          initial = row?.mode || '644';
          break;
        case 'copy':
          initial = `${path}.copy`;
          break;
        case 'mkdir':
          initial = join('');
          break;
        case 'pack':
          initial = `${path}.tar.gz`;
          break;
        case 'unpack':
          initial = `${path}.unpacked`;
          break;
      }
      const hint = chmod
        ? '权限（3 位八进制）'
        : operation === 'unpack'
          ? '解压到新目录，限普通文件与目录，压缩包 ≤16 MiB，展开 ≤64 MiB'
          : '新路径（绝对路径，目标必须不存在）';
      try {
        const { value } = await ElMessageBox.prompt(
          `${hint} · ${JSON.stringify(path)}`,
          labels[operation],
          {
            inputValue: initial,
            inputPattern: chmod ? /^[0-7]{3}$/ : /^\/(?!\/).+$/,
            inputErrorMessage: chmod ? '请输入 000 到 777' : '请输入绝对路径',
            confirmButtonText: labels[operation],
            cancelButtonText: '取消',
            closeOnClickModal: false,
          },
        );
        if (chmod) action.mode = value;
        else if (operation === 'mkdir') action.path = value;
        else action.target = value;
      } catch {
        return;
      }
    }
    await request(action);
    ElMessage.success(`${labels[operation]}成功`);
    await load(dir.value);
  });
}
onMounted(() => browse('/'));
onBeforeUnmount(() => {
  disposed = true;
  cancelEdit();
});
</script>
<template>
  <div class="directory">
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <template v-if="editing">
      <div class="tools">
        <b>{{ editing }}</b><span>{{ draftBytes }} / 262144 字节</span>
        <el-button :disabled="busy" @click="leaveEdit">返回目录</el-button>
        <el-button
          :loading="busy"
          type="primary"
          :disabled="draftBytes > 262144 || draft === original"
          @click="save"
        >
          保存文件
        </el-button>
      </div>
      <el-input
        v-model="draft"
        type="textarea"
        aria-label="文件内容"
        :rows="16"
        :disabled="busy"
        spellcheck="false"
      />
    </template>
    <template v-else>
      <div class="tools">
        <el-button :disabled="busy || dir === '/'" @click="browse(parent(dir))">
          上一级
        </el-button>
        <el-input
          v-model="address"
          aria-label="目录路径"
          placeholder="/tmp"
          :disabled="busy"
          @keyup.enter="browse(address)"
        />
        <el-button type="primary" :loading="busy" @click="browse(address)">
          转到
        </el-button>
        <el-button :disabled="busy || !podUID" @click="act('mkdir')">
          新建目录
        </el-button>
      </div>
      <div class="tools">
        <span
          >{{ actual || '默认容器' }} · {{ dir }} ·
          {{ entries.length }} 项</span
        >
        <el-input
          v-model="search"
          clearable
          placeholder="筛选文件名"
          style="max-width: 210px"
        />
        <span v-if="truncated">列表有截断或不支持的文件名</span>
      </div>
      <el-table :data="entries" max-height="390" size="small" row-key="name">
        <el-table-column label="名称" min-width="170">
          <template #default="{ row }">
            <el-button
              v-if="row.type === 'directory'"
              :disabled="busy"
              link
              type="primary"
              @click="browse(join(row.name))"
            >
              {{ row.name }}/
            </el-button>
            <code v-else>{{ row.name }}</code>
          </template>
        </el-table-column>
        <el-table-column label="类型" width="62">
          <template #default="{ row }">
            {{ kinds[row.type as PodFileEntry['type']] }}
          </template>
        </el-table-column>
        <el-table-column label="权限" prop="mode" width="60" />
        <el-table-column label="UID:GID" prop="owner" width="100" />
        <el-table-column label="字节" prop="bytes" width="90" />
        <el-table-column label="修改时间" width="145">
          <template #default="{ row }">
            {{ new Date(row.modified * 1000).toLocaleString() }}
          </template>
        </el-table-column>
        <el-table-column label="操作" width="192" fixed="right">
          <template #default="{ row }">
            <template v-if="row.type === 'file'">
              <el-button
                link
                type="primary"
                :disabled="busy"
                @click="act('read', row)"
              >
                编辑
              </el-button>
              <el-button
                link
                type="primary"
                :disabled="busy"
                @click="emit('download', join(row.name))"
              >
                下载
              </el-button>
            </template>
            <el-dropdown
              trigger="click"
              :disabled="busy"
              @command="(op: PodFileOperation) => act(op, row)"
            >
              <el-button link type="primary" :disabled="busy">更多 ▾</el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item
                    v-if="['file', 'directory'].includes(row.type)"
                    command="copy"
                  >
                    复制
                  </el-dropdown-item>
                  <el-dropdown-item command="rename">重命名</el-dropdown-item>
                  <el-dropdown-item
                    v-if="['file', 'directory'].includes(row.type)"
                    command="chmod"
                  >
                    修改权限
                  </el-dropdown-item>
                  <el-dropdown-item
                    v-if="['file', 'directory'].includes(row.type)"
                    command="pack"
                  >
                    打包
                  </el-dropdown-item>
                  <el-dropdown-item v-if="row.type === 'file'" command="unpack">
                    解压
                  </el-dropdown-item>
                  <el-dropdown-item divided command="remove">
                    删除
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </template>
        </el-table-column>
      </el-table>
    </template>
    <small
      >需要 pods/exec 权限，容器须有 sh、stat 和对应文件工具。编辑支持 256 KiB
      以内的 UTF-8 文本。</small
    >
  </div>
</template>
<style scoped>
.tools {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  margin: 10px 0;
  overflow-wrap: anywhere;
}

.directory :deep(textarea) {
  font-family: monospace;
}

code {
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.el-dropdown {
  margin-inline-start: 10px;
  vertical-align: middle;
}
</style>
