<script setup lang="ts">
import type { WorkloadOptions } from '../createForms';
import type { Catalog, Schema } from '../openApiForm';

import { computed, onMounted, shallowRef } from 'vue';

import { requestClient } from '#/api/request';

import { childField, schemaFor } from '../openApiForm';
import SchemaField from './SchemaField.vue';
const props = defineProps<{
  can: (name: string) => boolean;
  clusterId: string;
  modelValue: WorkloadOptions;
  resource: string;
}>();
const emit = defineEmits<{ 'update:modelValue': [WorkloadOptions] }>();
const available = shallowRef<Catalog>({});
const common = { type: 'object', additionalProperties: { type: 'string' } };
const pod = computed(() => {
  const doc = available.value;
  const root = schemaFor(doc, '', 'Pod', 'v1');
  const spec = root ? childField(root, 'spec', doc) : undefined;
  const fields: Catalog = {
    serviceAccountName: { type: 'string' },
    automountServiceAccountToken: { type: 'boolean' },
    nodeSelector: common,
    affinity: { type: 'object' },
    tolerations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          operator: { type: 'string' },
          value: { type: 'string' },
          effect: { type: 'string' },
          tolerationSeconds: { type: 'integer' },
        },
      },
    },
    nodeName: { type: 'string' },
    topologySpreadConstraints: { type: 'array', items: { type: 'object' } },
    priorityClassName: { type: 'string' },
    schedulerName: { type: 'string' },
    runtimeClassName: { type: 'string' },
    securityContext: { type: 'object' },
    hostAliases: { type: 'array', items: { type: 'object' } },
    dnsPolicy: { type: 'string' },
    dnsConfig: { type: 'object' },
    terminationGracePeriodSeconds: { type: 'integer' },
    readinessGates: { type: 'array', items: { type: 'object' } },
    schedulingGates: { type: 'array', items: { type: 'object' } },
  };
  return {
    type: 'object',
    properties: spec?.properties
      ? Object.fromEntries(
          Object.entries(spec.properties).filter(([k]) =>
            Object.hasOwn(fields, k),
          ),
        )
      : fields,
  };
});
const advanced = computed<Schema>(() => {
  const fields: Catalog = {};
  const enabled = props.can;
  if (props.resource === 'statefulsets') {
    if (enabled('statefulset.ordinals'))
      fields.ordinals = {
        type: 'object',
        properties: { start: { type: 'integer', minimum: 0 } },
      };
    const action = { type: 'string', enum: ['Retain', 'Delete'] };
    if (enabled('statefulset.pvcRetentionPolicy'))
      fields.persistentVolumeClaimRetentionPolicy = {
        type: 'object',
        properties: { whenDeleted: action, whenScaled: action },
      };
  }
  if (props.resource === 'daemonsets' && enabled('daemonset.maxSurge'))
    fields.maxSurge = { type: 'integer', minimum: 0 };
  if (props.resource === 'cronjobs' && enabled('cronjob.timeZone'))
    fields.timeZone = { type: 'string', default: 'Asia/Shanghai' };
  if (['cronjobs', 'jobs'].includes(props.resource)) {
    if (enabled('job.backoffLimitPerIndex'))
      fields.backoffLimitPerIndex = { type: 'integer', minimum: 0 };
    if (enabled('job.podReplacementPolicy'))
      fields.podReplacementPolicy = {
        type: 'string',
        enum: ['Failed', 'TerminatingOrFailed'],
      };
    if (enabled('job.podFailurePolicy'))
      fields.podFailurePolicy = {
        type: 'object',
        required: ['rules'],
        properties: {
          rules: {
            type: 'array',
            items: {
              type: 'object',
              required: ['action'],
              properties: {
                action: {
                  type: 'string',
                  enum: ['FailJob', 'Ignore', 'Count', 'FailIndex'],
                },
                onExitCodes: {
                  type: 'object',
                  required: ['operator', 'values'],
                  properties: {
                    containerName: { type: 'string' },
                    operator: { type: 'string', enum: ['In', 'NotIn'] },
                    values: { type: 'array', items: { type: 'integer' } },
                  },
                },
                onPodConditions: {
                  type: 'array',
                  items: {
                    type: 'object',
                    required: ['type', 'status'],
                    properties: {
                      type: { type: 'string' },
                      status: {
                        type: 'string',
                        enum: ['True', 'False', 'Unknown'],
                      },
                    },
                  },
                },
              },
            },
          },
        },
      };
  }
  return { type: 'object', properties: fields };
});
onMounted(async () => {
  try {
    const doc = await requestClient.get<any>(
      `/k8s-api/${encodeURIComponent(props.clusterId)}/openapi/v3/api/v1`,
    );
    available.value = doc?.components?.schemas ?? {};
  } catch {
    /* Built-in options remain editable. */
  }
});
function update(key: 'controller' | 'pod', value: Record<string, any>) {
  emit('update:modelValue', { ...props.modelValue, [key]: value });
}
</script>
<template>
  <div class="wrapper">
    <h4>Pod 调度、身份与安全</h4>
    <p>
      可按需添加节点选择器、亲和性、容忍、服务账号或其他字段。未添加的字段由
      Kubernetes 决定。
    </p>
    <SchemaField
      path="spec.template.spec"
      :schema="pod"
      :catalog="available"
      :model-value="modelValue.pod"
      :resource="resource"
      :editing="false"
      @update:model-value="(v) => update('pod', v)"
    />
    <template v-if="Object.keys(advanced.properties || {}).length > 0">
      <h4>控制器可选字段</h4>
      <SchemaField
        path="spec"
        :schema="advanced"
        :catalog="{}"
        :model-value="modelValue.controller"
        :resource="resource"
        :editing="false"
        @update:model-value="(v) => update('controller', v)"
      />
    </template>
  </div>
</template>
<style scoped>
.wrapper {
  max-height: 58vh;
  padding: 12px;
  overflow: auto;
}

h4 {
  margin: 14px 0;
  font-weight: 600;
}

p {
  margin-bottom: 14px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
