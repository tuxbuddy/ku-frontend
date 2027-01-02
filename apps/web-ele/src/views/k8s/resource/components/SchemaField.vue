<script setup lang="ts">
import type { Catalog, Schema } from '../openApiForm';

import { computed, ref } from 'vue';

import { ElMessage } from '#/adapter/element-plus';

import {
  childField,
  commonValues,
  emptyValue,
  fieldLabels,
  fieldType,
  hiddenField,
  lockedField,
  safeKey,
} from '../openApiForm';
defineOptions({ name: 'SchemaField' });
const props = defineProps<{
  catalog: Catalog;
  depth?: number;
  editing: boolean;
  locked?: boolean;
  modelValue: any;
  path: string;
  resource: string;
  schema: Schema;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: any] }>();
const newKey = ref('');
const newType = ref('string');
const search = ref('');
const selected = ref('');
const depth = computed(() => props.depth ?? 0);
const field = computed(
  () => props.path.split('.').findLast((x) => !/^\d+$/.test(x)) || '',
);
const type = computed(() => fieldType(props.schema, props.modelValue));
const locked = computed(
  () => props.locked || lockedField(props.resource, props.path, props.editing),
);
const pick = computed(() => {
  const enums = props.schema.enum;
  if (enums?.length) return enums;
  if (props.resource === 'secrets' && props.path === 'type')
    return [
      'Opaque',
      'kubernetes.io/tls',
      'kubernetes.io/dockerconfigjson',
      'kubernetes.io/basic-auth',
      'kubernetes.io/ssh-auth',
      'kubernetes.io/service-account-token',
    ];
  return commonValues[field.value] ?? [];
});
const secret = computed(
  () => props.resource === 'secrets' && /^(stringData|data)\./.test(props.path),
);
const visible = ref(false);
const obj = computed(() => props.modelValue ?? {});
const isMap = computed(
  () =>
    !!props.schema.additionalProperties ||
    Object.keys(props.schema.properties ?? {}).length === 0,
);
const keys = computed(() =>
  Object.keys(obj.value)
    .filter((k) => !hiddenField(props.path, k))
    .toSorted(
      (a, b) =>
        Number(
          b === 'metadata' || (props.path === 'metadata' && b === 'name'),
        ) -
        Number(a === 'metadata' || (props.path === 'metadata' && a === 'name')),
    ),
);
const choices = computed(() =>
  Object.keys(props.schema.properties ?? {})
    .filter(
      (k) =>
        !(
          Object.hasOwn(obj.value, k) ||
          hiddenField(props.path, k) ||
          props.schema.properties?.[k]?.readOnly ||
          !safeKey(k)
        ),
    )
    .toSorted((x, y) => x.localeCompare(y)),
);
const pathFor = (k: string) => (props.path ? `${props.path}.${k}` : k);
const def = (k: string) => childField(props.schema, k, props.catalog);
const label = (k: string) => (fieldLabels[k] ? `${fieldLabels[k]} · ${k}` : k);
const required = (k: string) =>
  props.schema.required?.includes(k) ||
  (!props.path && k === 'metadata') ||
  pathFor(k) === 'metadata.name';
function update(k: string, value: any) {
  if (locked.value) return;
  const next = Array.isArray(obj.value) ? [...obj.value] : { ...obj.value };
  if (Array.isArray(next)) next[Number(k)] = value;
  else
    Object.defineProperty(next, k, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  emit('update:modelValue', next);
}
function swap(i: number, offset: number) {
  const next = [...obj.value];
  const [v] = next.splice(i, 1);
  next.splice(i + offset, 0, v);
  emit('update:modelValue', next);
}
function remove(k: string) {
  if (Array.isArray(obj.value)) {
    const next = [...obj.value];
    next.splice(Number(k), 1);
    emit('update:modelValue', next);
  } else {
    const next = { ...obj.value };
    Reflect.deleteProperty(next, k);
    emit('update:modelValue', next);
  }
}
function add(key: string) {
  const k = key.trim();
  if (
    !safeKey(k) ||
    Object.hasOwn(obj.value, k) ||
    hiddenField(props.path, k)
  ) {
    ElMessage.warning('请使用未被占用的有效字段名');
    return;
  }
  const schema = def(k);
  update(
    k,
    emptyValue(
      Object.keys(schema).length > 0 ? schema : { type: newType.value },
      props.catalog,
    ),
  );
  selected.value = '';
  newKey.value = '';
}
function scalar(value: any) {
  if (type.value === 'union' && /^-?(?:0|[1-9]\d*)$/.test(String(value)))
    value = Number(value);
  emit('update:modelValue', value);
}
function match(k: string) {
  return label(k).toLowerCase().includes(search.value.trim().toLowerCase());
}
</script>
<template>
  <div v-if="type === 'array'" class="array">
    <div v-for="(row, i) in modelValue || []" :key="i" class="item">
      <div class="line">
        <span class="key"># {{ Number(i) + 1 }}</span>
        <div v-if="!locked" class="actions">
          <el-button
            text
            size="small"
            :disabled="!Number(i)"
            @click="swap(Number(i), -1)"
          >
            上移
          </el-button>
          <el-button
            text
            size="small"
            :disabled="Number(i) === modelValue.length - 1"
            @click="swap(Number(i), 1)"
          >
            下移
          </el-button>
          <el-button text size="small" type="danger" @click="remove(String(i))">
            移除
          </el-button>
        </div>
      </div>
      <SchemaField
        :model-value="row"
        :schema="def(String(i))"
        :catalog="catalog"
        :resource="resource"
        :path="pathFor(String(i))"
        :editing="editing"
        :depth="depth + 1"
        :locked="locked"
        @update:model-value="(v) => update(String(i), v)"
      />
    </div>
    <el-button
      v-if="!locked"
      size="small"
      type="primary"
      plain
      @click="
        update(String(modelValue?.length ?? 0), emptyValue(def('0'), catalog))
      "
    >
      ＋ 添加一项
    </el-button>
  </div>
  <div v-else-if="type === 'object'" class="fields" :class="{ root: !depth }">
    <el-input
      v-if="keys.length > 10"
      v-model="search"
      placeholder="查找当前层字段"
      clearable
    />
    <template v-for="key in keys" :key="key">
      <div
        v-if="match(key)"
        class="entry"
        :class="{
          nested: ['array', 'object'].includes(fieldType(def(key), obj[key])),
        }"
      >
        <div class="line">
          <span class="key" :title="def(key).description"
            >{{ required(key) ? '* ' : ''
            }}{{ isMap && depth ? key : label(key) }}</span
          >
          <span
            v-if="def(key).description"
            tabindex="0"
            class="help"
            :title="def(key).description"
            >?</span
          >
          <el-button
            v-if="
              !required(key) &&
              !locked &&
              !lockedField(resource, pathFor(key), editing)
            "
            text
            size="small"
            class="remove"
            :aria-label="`移除 ${key}`"
            @click="remove(key)"
          >
            移除
          </el-button>
        </div>
        <SchemaField
          :model-value="obj[key]"
          :schema="def(key)"
          :catalog="catalog"
          :resource="resource"
          :path="pathFor(key)"
          :editing="editing"
          :depth="depth + 1"
          :locked="locked"
          @update:model-value="(v) => update(key, v)"
        />
      </div>
    </template>
    <div v-if="!locked && choices.length > 0" class="add">
      <el-select
        v-model="selected"
        filterable
        clearable
        size="small"
        placeholder="选择要添加的字段"
      >
        <el-option
          v-for="k in choices"
          :key="k"
          :value="k"
          :label="label(k)"
          :title="def(k).description"
        />
      </el-select>
      <el-button size="small" :disabled="!selected" @click="add(selected)">
        添加字段
      </el-button>
    </div>
    <div v-if="!locked && isMap" class="add">
      <el-input
        v-model="newKey"
        size="small"
        placeholder="新键名"
        @keyup.enter.prevent="add(newKey)"
      />
      <el-select
        v-if="!schema.additionalProperties"
        v-model="newType"
        size="small"
        style="max-width: 115px"
      >
        <el-option
          v-for="(title, k) in {
            string: '文本',
            integer: '整数',
            boolean: '开关',
            array: '列表',
            object: '对象',
          }"
          :key="k"
          :label="title"
          :value="k"
        />
      </el-select>
      <el-button size="small" :disabled="!newKey.trim()" @click="add(newKey)">
        添加键值
      </el-button>
    </div>
  </div>
  <el-switch
    v-else-if="type === 'boolean'"
    :disabled="locked"
    :model-value="modelValue"
    @update:model-value="scalar"
  />
  <el-input-number
    v-else-if="type === 'number' || type === 'integer'"
    :model-value="modelValue"
    :disabled="locked"
    :precision="type === 'integer' ? 0 : undefined"
    :min="schema.minimum"
    :max="schema.maximum"
    controls-position="right"
    @update:model-value="scalar"
  />
  <el-select
    v-else-if="pick.length > 0 && !secret"
    :model-value="modelValue"
    :disabled="locked"
    filterable
    :allow-create="!schema.enum?.length"
    default-first-option
    @update:model-value="scalar"
  >
    <el-option
      v-for="option in pick"
      :key="option"
      :value="option"
      :label="String(option)"
    />
  </el-select>
  <div v-else-if="secret">
    <el-button link type="primary" @click="visible = !visible">
      {{ visible ? '隐藏' : '查看或修改'
      }}{{ path.startsWith('data.') ? ' Base64 数据' : '明文' }}
    </el-button>
    <el-input
      v-if="visible"
      type="textarea"
      :rows="3"
      :model-value="modelValue"
      :disabled="locked"
      autocomplete="off"
      @update:model-value="scalar"
    />
    <span v-else class="masked">{{ modelValue ? '••••••••' : '未填写' }}</span>
  </div>
  <el-input
    v-else
    :model-value="modelValue"
    :disabled="locked"
    :type="
      String(modelValue || '').includes('\n') ||
      String(modelValue || '').length > 128
        ? 'textarea'
        : 'text'
    "
    :aria-label="path"
    :placeholder="type === 'union' ? '整数或字符串' : field"
    @update:model-value="scalar"
  />
</template>

<style scoped>
.fields,
.array {
  display: grid;
  gap: 10px;
  min-width: 0;
}

.fields {
  grid-template-columns: repeat(auto-fit, minmax(min(285px, 100%), 1fr));
}

.entry {
  min-width: 0;
}

.nested,
.add,
.fields > .el-input {
  grid-column: 1/-1;
}

.nested {
  padding: 12px;
  background: var(--el-fill-color-blank);
  border-left: 2px solid var(--el-border-color);
}

.root > .nested {
  padding: 16px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
}

.root > .nested > .line > .key {
  font-size: 15px;
  font-weight: 600;
}

.item {
  padding: 10px;
  background: var(--el-fill-color-light);
  border-radius: 6px;
}

.line,
.add {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  min-height: 24px;
}

.line {
  margin: 0 0 5px;
}

.key {
  font-size: 13px;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.actions,
.remove {
  margin-left: auto;
}

.remove {
  color: var(--el-text-color-secondary);
}

.add > .el-select,
.add > .el-input {
  flex: 1;
  min-width: 118px;
  max-width: 360px;
}

.help {
  width: 15px;
  font-size: 10px;
  color: var(--el-text-color-secondary);
  text-align: center;
  cursor: help;
  border: 1px solid var(--el-border-color);
  border-radius: 50%;
}

.masked {
  margin-left: 8px;
}

@media (max-width: 700px) {
  .nested,
  .root > .nested,
  .item {
    padding: 6px;
  }
}
</style>
