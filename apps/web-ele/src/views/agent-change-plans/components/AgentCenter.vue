<script setup lang="ts">
import type { AgentOverview } from '#/api/core/agent-governance';
import type { McpAgentId } from '#/views/profile/components/mcp-config';

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import {
  getAgentOverview,
  testMcpConnection,
} from '#/api/core/agent-governance';
import { copyText } from '#/utils/clipboard';
import {
  buildMcpConfig,
  MCP_AGENTS,
} from '#/views/profile/components/mcp-config';

import { toolUsage } from '../agent-model';
import AgentKpis from './AgentKpis.vue';
import AgentPolicyEditor from './AgentPolicyEditor.vue';

const props = defineProps<{ section: string }>();
const emit = defineEmits<{ section: [name: string] }>();
const loading = ref(false);
const error = ref('');
const data = ref<AgentOverview>();
const search = ref('');
const selected = ref<McpAgentId>('claude-desktop');
const template = computed(() =>
  MCP_AGENTS.find((a) => a.id === selected.value),
);
const mcpUrl = `${location.origin}/mcp`;
const config = computed(() =>
  buildMcpConfig(selected.value, mcpUrl, '<AK>.<SK>'),
);
const key = ref('');
const result = ref('');
const fault = ref('');
const testing = ref('');
const page = ref(1);
const filtered = computed(
  () =>
    data.value?.tools.filter((t) =>
      [t.name, t.description, t.resource, t.verb]
        .join(' ')
        .toLowerCase()
        .includes(search.value.trim().toLowerCase()),
    ) ?? [],
);
const selectedTool = ref<AgentOverview['tools'][number]>();
let active: AbortController | undefined;
async function load() {
  loading.value = true;
  error.value = '';
  try {
    data.value = await getAgentOverview();
  } catch {
    error.value = '读取治理数据失败，请检查当前账号权限及服务版本。';
  } finally {
    loading.value = false;
  }
}
async function test() {
  const ctrl = new AbortController();
  active = ctrl;
  const timeout = setTimeout(() => ctrl.abort(), 20_000);
  result.value = '';
  fault.value = '';
  try {
    result.value = await testMcpConnection(
      key.value.trim(),
      ctrl.signal,
      (step) => {
        testing.value = step;
      },
    );
    await load();
  } catch (error_) {
    fault.value = ctrl.signal.aborted
      ? '连接超时或已取消'
      : error_ instanceof Error
        ? error_.message
        : '连接自检失败';
  } finally {
    clearTimeout(timeout);
    key.value = '';
    testing.value = '';
    active = undefined;
  }
}
function reset() {
  key.value = '';
  active?.abort();
  page.value = 1;
  selectedTool.value = undefined;
}
watch(() => props.section, reset);
watch(search, () => {
  page.value = 1;
});
onBeforeUnmount(reset);
onMounted(load);
</script>
<template>
  <section v-loading="loading" class="center">
    <el-alert v-if="error" type="error" :closable="false" :title="error">
      <el-button link @click="load">重试</el-button>
    </el-alert>
    <template v-if="data">
      <header class="line">
        <el-tag :type="data.enabled ? 'success' : 'info'">
          {{ data.enabled ? 'MCP 已开启' : 'MCP 未开启' }}
        </el-tag>
        <span>{{
          data.approval ? '写操作经计划审批' : '写工具可直接调用'
        }}</span>
        <span class="hint">当前用户 {{ data.user }}</span>
        <el-button class="end" @click="load">刷新</el-button>
      </header>
      <template v-if="section === 'overview'">
        <AgentKpis :overview="data" />
        <el-alert
          v-if="!data.approval"
          type="warning"
          title="当前允许直接调用写工具。需要审批时，请先在 MCP 设置中开启写操作审批。"
          :closable="false"
        />
        <div class="split">
          <article>
            <h3>工具使用统计 <span class="hint">近 30 天</span></h3>
            <el-table
              :data="toolUsage(data)"
              max-height="316"
              empty-text="暂无工具调用记录"
            >
              <el-table-column prop="name" label="工具" min-width="175" />
              <el-table-column
                prop="calls"
                label="调用数"
                width="95"
                sortable
              />
              <el-table-column
                prop="errors"
                label="请求失败"
                width="110"
                sortable
              />
            </el-table>
          </article>
          <article>
            <h3>接入状态</h3>
            <dl>
              <dt>最近握手</dt>
              <dd>
                {{
                  data.lastClient === 'unknown'
                    ? '尚未连接'
                    : `${data.lastClient} ${data.lastVersion}`
                }}
              </dd>
              <dt>可用工具</dt>
              <dd>{{ data.tools.length }} 个</dd>
              <dt>请求限制</dt>
              <dd>{{ data.limits.rate }} 次 / {{ data.limits.seconds }} 秒</dd>
              <dt>请求体上限</dt>
              <dd>{{ (data.limits.bytes / 1024 / 1024).toFixed(1) }} MiB</dd>
              <dt>每用户订阅</dt>
              <dd>{{ data.limits.subscriptions }} 个</dd>
            </dl>
            <el-button @click="emit('section', 'tools')">查看工具</el-button>
            <el-button type="primary" @click="emit('section', 'connect')">
              接入自检
            </el-button>
          </article>
        </div>
      </template>
      <article v-if="section === 'overview' || section === 'connect'">
        <h3>
          激活台账
          <span class="hint"
            >近 30 天内有工具调用的客户端，按月汇总。密钥仅显示尾号。</span
          >
        </h3>
        <el-alert
          v-if="data.partial"
          type="info"
          :closable="false"
          title="部分月份缺少审计分表或超过统计上限，以下仅显示可用记录。"
        />
        <el-table
          :data="data.usage"
          max-height="300"
          empty-text="暂无客户端调用。完成自检后，请在客户端调用一次只读工具。"
        >
          <el-table-column prop="client" label="客户端" min-width="125" />
          <el-table-column prop="key" label="密钥尾号" width="122" />
          <el-table-column prop="tool" label="工具" min-width="175" />
          <el-table-column prop="calls" label="调用" width="85" sortable />
          <el-table-column
            prop="last"
            label="最近调用"
            min-width="194"
            sortable
          />
        </el-table>
      </article>
      <article v-if="section === 'tools'">
        <div class="line">
          <h3>当前账号可发现的工具</h3>
          <el-input
            v-model="search"
            clearable
            placeholder="按工具、描述、资源或动词搜索"
            style="max-width: 340px"
          />
        </div>
        <el-table
          :data="filtered.slice((page - 1) * 10, page * 10)"
          empty-text="没有符合条件的工具"
          @row-click="selectedTool = $event"
        >
          <el-table-column label="工具" min-width="212">
            <template #default="{ row }">
              <el-button link type="primary" @click="selectedTool = row">
                {{ row.name }}
              </el-button>
            </template>
          </el-table-column>
          <el-table-column
            label="说明"
            prop="description"
            min-width="265"
            show-overflow-tooltip
          />
          <el-table-column label="危险级别" prop="danger" width="112" />
          <el-table-column label="操作" prop="verb" width="98" />
          <el-table-column label="可预检" width="80">
            <template #default="{ row }">
              {{ row.dryRun ? '是' : '—' }}
            </template>
          </el-table-column>
        </el-table>
        <el-pagination
          v-model:current-page="page"
          layout="total, prev, pager, next"
          :total="filtered.length"
          :page-size="10"
        />
        <div v-if="selectedTool">
          <h3>{{ selectedTool.name }}</h3>
          <p>{{ selectedTool.description }}</p>
          <pre>{{ JSON.stringify(selectedTool.schema, null, 2) }}</pre>
        </div>
      </article>
      <article v-if="section === 'connect'" class="connect">
        <h3>1. 配置客户端</h3>
        <p>
          前往
          <router-link to="/profile?tab=keySecrets"
            >个人中心创建访问密钥</router-link
          >，在客户端本地替换模板中的 &lt;AK&gt;.&lt;SK&gt;。
        </p>
        <div class="line">
          <el-select v-model="selected" style="width: 235px">
            <el-option
              v-for="t in MCP_AGENTS"
              :key="t.id"
              :value="t.id"
              :label="t.label"
            />
          </el-select>
          <span class="hint">{{ template?.path }}</span>
          <el-button class="end" @click="copyText(config)">复制模板</el-button>
        </div>
        <pre>{{ config }}</pre>
        <h3>2. 检查 {{ mcpUrl }}</h3>
        <p>仅向本站发送握手、心跳和工具发现请求。检查结束后自动清空密钥。</p>
        <div class="line">
          <el-input
            v-model="key"
            autocomplete="off"
            type="password"
            placeholder="AK.SK"
            :disabled="!!testing"
            style="max-width: 460px"
            @keyup.enter="!testing && key && test()"
          />
          <el-button
            type="primary"
            :loading="!!testing"
            :disabled="!key || !data.enabled"
            @click="test"
          >
            {{ testing || '开始自检' }}
          </el-button>
        </div>
        <el-alert
          v-if="result || fault"
          :title="result || fault"
          :type="fault ? 'error' : 'success'"
          :closable="false"
        />
      </article>
      <template v-if="section === 'policy'">
        <AgentPolicyEditor
          v-if="data.canReadPolicy"
          :can-save="data.canWritePolicy"
          :user="data.user"
          @saved="load"
        />
        <el-alert
          v-else
          title="当前账号没有系统配置读取权限。"
          type="info"
          :closable="false"
        />
      </template>
    </template>
  </section>
</template>
<style scoped>
.center,
.connect {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.line,
h3 {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
}

h3 {
  margin: 0 0 12px;
  font-size: 15px;
  font-weight: 600;
}

.connect h3 {
  margin: 0;
}

.hint {
  font-size: 13px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

.end {
  margin-left: auto;
}

.split {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(385px, 100%), 1fr));
  gap: 16px;
}

article {
  min-width: 0;
  padding: 18px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}

dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 16px;
  margin: 22px 0;
}

dt {
  color: var(--el-text-color-secondary);
}

dd {
  margin: 0;
  text-align: right;
  overflow-wrap: anywhere;
}

a {
  color: var(--el-color-primary);
}

pre {
  max-height: 300px;
  padding: 14px;
  overflow: auto;
  font-size: 13px;
  background: var(--el-fill-color-light);
  border-radius: 6px;
}

.el-pagination {
  justify-content: flex-end;
  margin: 12px 0;
}

.connect {
  order: -1;
}
</style>
