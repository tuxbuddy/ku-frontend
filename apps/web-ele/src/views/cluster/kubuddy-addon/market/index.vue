<script setup lang="ts">
import type { CatalogItem, KObject, PackageData } from '../model';

import { computed, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';

import { defaultImages, metricsPackage } from '../metrics';
import {
  addonGroup,
  catalogVersionMatch,
  documents,
  downloadPackage,
  encodeDocs,
  httpsUrl,
  info,
  official,
  phase,
  phaseNames,
  readPublic,
  template,
  validatePackage,
} from '../model';
import {
  bootstrap,
  describe,
  importPackage,
  listAddons,
  optional,
} from '../operations';

defineOptions({ name: 'AddonMarket' });
const props = defineProps<{ clusterId: string; version?: string }>();
const route = useRoute();
const router = useRouter();
const category = ref('全部');
const keyword = ref('');
const tab = ref('installed');
const busy = ref(false);
const namespace = ref('');
const target = ref('kuboard');
const all = shallowRef<KObject[]>([]);
const issues = ref<string[]>([]);
const supported = ref(false);
const entries = shallowRef<CatalogItem[]>([]);
const repo = ref(official);
const source = ref('');
const error = ref('');
const events = ref<string[]>([]);
const pending = shallowRef<PackageData>();
const files = ref<File[]>([]);
const preview = ref(false);
const review = ref(false);
const metadata = reactive({
  id: '',
  name: '',
  maintainer: '',
  description: '',
  version: '1.0.0',
  yaml: '',
});
const images = reactive({ ...defaultImages });
const insecure = ref(false);
const probe = ref<Record<string, string>>({});
const log = (s: string) => {
  events.value.push(s);
};
const installed = computed(() =>
  all.value.filter((x) =>
    matches(
      x.metadata.name,
      info(x).name,
      info(x).description,
      x.metadata.namespace,
    ),
  ),
);
function matches(...values: any[]) {
  return values
    .join(' ')
    .toLowerCase()
    .includes(keyword.value.trim().toLowerCase());
}
function typeOf(item: CatalogItem) {
  if (/monitor|metrics|监控/i.test(item.id + item.name)) return '监控';
  if (/loki|logs|日志/i.test(item.id + item.name)) return '日志';
  if (/csi|pv-|存储/i.test(item.id + item.name)) return '存储';
  return '其他';
}
const filtered = computed(() =>
  entries.value
    .filter(
      (x) =>
        (category.value === '全部' || category.value === typeOf(x)) &&
        matches(x.name, x.description, x.id, x.maintainer),
    )
    .map((item) => {
      const match = catalogVersionMatch(item.name, props.version);
      return { item, match, rank: match === undefined ? 1 : match ? 0 : 2 };
    })
    .toSorted((x, y) => x.rank - y.rank),
);
const outsideRange = computed(
  () =>
    Boolean(pending.value) &&
    catalogVersionMatch(
      pending.value?.addon.spec?.info?.name,
      props.version,
    ) === false,
);
function present(id: string) {
  return all.value.find((x) => x.metadata.name === id);
}
function detail(x: KObject) {
  const path = [
    '',
    'cluster',
    'clusters',
    props.clusterId,
    'addon',
    x.metadata.namespace,
    x.metadata.name,
  ]
    .map((x) => encodeURIComponent(x))
    .join('/');
  return router.push({ path, query: { group: x.apiVersion.split('/', 1)[0] } });
}
async function run(action: () => Promise<void> | void) {
  if (busy.value) return;
  busy.value = true;
  events.value = [];
  error.value = '';
  try {
    await action();
  } catch (error_) {
    if (error_ !== 'cancel' && error_ !== 'close')
      error.value = describe(error_);
  } finally {
    busy.value = false;
  }
}
async function refresh() {
  const result = await listAddons(props.clusterId, namespace.value.trim());
  all.value = result.items;
  issues.value = result.issues;
  supported.value = result.supported;
}
async function catalog() {
  const address = httpsUrl(repo.value);
  const data = JSON.parse(await readPublic(address));
  if (
    !Array.isArray(data) ||
    data.some((x) => !x?.id || !x.name || !x.addonUrl || !x.addonResourceUrl)
  )
    throw new Error('目录格式应为包含 id、name 和两份资源地址的 JSON 数组');
  source.value = address.href;
  entries.value = data;
}
async function inspectMetrics() {
  for (const [key, path] of Object.entries({
    server: '/apis/metrics.k8s.io/v1beta1',
    scraper: '/api/v1/namespaces/kubuddy/services/metrics-scraper',
    legacy: '/api/v1/namespaces/kuboard/services/metrics-scraper',
  })) {
    try {
      probe.value[key] = (await optional(props.clusterId, path))
        ? '已找到'
        : '未发现';
    } catch (error_) {
      probe.value[key] = `探测失败 · ${describe(error_)}`;
    }
  }
}
function applyIntent() {
  if (route.query.install === 'scraper') tab.value = 'metrics';
  else if (route.query.install === 'prometheus') {
    tab.value = 'catalog';
    category.value = '监控';
    keyword.value = 'Prometheus';
  }
}
onMounted(() =>
  run(async () => {
    applyIntent();
    await refresh();
    if (tab.value === 'metrics') await inspectMetrics();
    else if (tab.value === 'catalog') await catalog();
  }),
);
watch(() => route.query.install, applyIntent);
watch(tab, (val) => {
  if (val === 'catalog' && !source.value) void run(catalog);
  if (val === 'metrics') void run(inspectMetrics);
});
function stage(pkg: PackageData) {
  pending.value = pkg;
  review.value = false;
  preview.value = true;
}
function localPackage() {
  const x = metadata;
  const pkg = template(
    x.id,
    target.value,
    x.name,
    x.version,
    x.maintainer,
    x.description,
    x.yaml,
  );
  if (documents(x.yaml).length === 0)
    throw new Error('请填写要部署的 Kubernetes 清单');
  stage(validatePackage([pkg.addon, ...pkg.bundles], target.value));
}
async function readFiles() {
  if (
    files.value.length === 0 ||
    files.value.reduce((n, x) => n + x.size, 0) > 16 * 1024 * 1024
  )
    throw new Error('选择不超过 16 MiB 的套件包');
  const content = await Promise.all(files.value.map((x) => x.text()));
  stage(
    validatePackage(
      content.flatMap((x) => documents(x)),
      target.value,
    ),
  );
}
async function prepare(ns: string) {
  await ElMessageBox.confirm(
    `将检查并按需创建 kuboardaddons.${addonGroup}、kuboardaddonresources.${addonGroup} 两项集群 CRD 和命名空间 ${
      ns
    }。已有定义保持原样。`,
    '准备套件环境',
    { type: 'warning' },
  );
  await bootstrap(props.clusterId, ns, log);
  ElMessage.success('环境检查完成');
  await refresh();
}
async function submit() {
  const pkg = pending.value;
  if (!pkg || !review.value) return;
  await importPackage(props.clusterId, pkg, log);
  preview.value = false;
  ElMessage.success('已导入，请在详情中核对参数和资源');
  await detail(pkg.addon);
}
const selected = ref(0);
const raw = computed(() =>
  pending.value && preview.value
    ? encodeDocs([
        [pending.value.addon, ...pending.value.bundles][selected.value],
      ])
    : '',
);
watch(pending, () => {
  selected.value = 0;
});
function choose(event: Event) {
  files.value = [...((event.target as HTMLInputElement).files ?? [])];
}
</script>

<template>
  <el-card shadow="never" v-loading="busy">
    <div class="toolbar">
      <div>
        <h3>集群套件</h3>
        <span class="muted"
          >集群 {{ clusterId }} · {{ version || '版本未知' }}</span
        >
      </div>
      <el-input
        v-if="tab === 'installed' || tab === 'catalog'"
        v-model="keyword"
        clearable
        placeholder="搜索名称、描述或 ID"
        style="max-width: 290px"
      />
    </div>
    <el-alert
      v-if="error && !preview"
      type="error"
      :closable="false"
      :title="error"
    />
    <el-tabs v-model="tab">
      <el-tab-pane label="已导入" name="installed">
        <div class="row">
          <el-input
            v-model="namespace"
            style="max-width: 270px"
            clearable
            placeholder="全部可访问的命名空间"
            @keyup.enter="run(refresh)"
          />
          <el-button @click="run(refresh)">刷新列表</el-button>
          <el-button type="primary" @click="tab = 'catalog'">
            浏览仓库
          </el-button>
        </div>
        <el-alert
          v-for="issue in issues"
          :key="issue"
          :title="issue"
          type="warning"
          :closable="false"
        />
        <el-alert
          v-if="!busy && !supported && issues.length === 0"
          type="info"
          :closable="false"
          title="没有发现套件 CRD。首次导入时可在预览窗口中准备环境。"
        />
        <el-table :data="installed" empty-text="当前范围内没有匹配的套件">
          <el-table-column label="套件" min-width="230">
            <template #default="{ row }">
              <el-button link type="primary" @click="detail(row)">
                {{ info(row).name || row.metadata.name }}
              </el-button>
              <div class="muted">
                {{ row.metadata.name }} · {{ row.apiVersion }}
              </div>
            </template>
          </el-table-column>
          <el-table-column prop="metadata.namespace" label="命名空间" />
          <el-table-column label="版本">
            <template #default="{ row }">
              {{ info(row).version || '—' }}
            </template>
          </el-table-column>
          <el-table-column label="状态">
            <template #default="{ row }">
              <el-tag :type="phase(row) === 'READY' ? 'success' : 'info'">
                {{ phaseNames[phase(row)] || phase(row) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="100">
            <template #default="{ row }">
              <el-button link type="primary" @click="detail(row)">
                管理
              </el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>
      <el-tab-pane label="在线仓库" name="catalog">
        <div class="row">
          <el-input
            v-model="repo"
            style="flex: 1; min-width: 200px"
            placeholder="HTTPS 仓库目录"
          />
          <el-button @click="run(catalog)">加载目录</el-button>
          <el-button
            @click="
              repo = official;
              run(catalog);
            "
          >
            官方仓库
          </el-button>
          <el-select v-model="category" style="width: 130px">
            <el-option
              v-for="v in ['全部', '监控', '日志', '存储', '其他']"
              :key="v"
              :label="v"
              :value="v"
            />
          </el-select>
        </div>
        <p class="muted">
          从浏览器匿名读取目录及同源文件，请根据集群版本选择套件。{{
            source ? `当前目录 ${source}` : ''
          }}
        </p>
        <div class="grid">
          <article
            v-for="{ item, match } in filtered"
            :key="`${item.id}@${item.version}`"
            class="entry"
          >
            <div class="entry-tags">
              <el-tag size="small">{{ typeOf(item) }}</el-tag>
              <el-tag
                v-if="match !== undefined"
                size="small"
                :type="match ? 'success' : 'warning'"
              >
                {{ match ? '集群版本匹配' : '超出标注范围' }}
              </el-tag>
            </div>
            <strong>{{ item.name }}</strong>
            <p>{{ item.description }}</p>
            <span class="muted"
              >{{ item.version }} · {{ item.maintainer }} ·
              {{ item.lastUpdate }}</span
            >
            <div class="row">
              <el-button
                v-if="present(item.id)"
                type="success"
                plain
                @click="detail(present(item.id)!)"
              >
                已导入 · 管理
              </el-button>
              <el-button
                v-else
                type="primary"
                plain
                @click="
                  run(async () =>
                    stage(await downloadPackage(item, source, 'kuboard')),
                  )
                "
              >
                下载并核对
              </el-button>
              <a
                v-if="item.document?.startsWith('https://')"
                :href="item.document"
                target="_blank"
                rel="noreferrer"
                >使用说明</a
              >
            </div>
          </article>
        </div>
        <el-empty
          v-if="!busy && filtered.length === 0"
          description="没有匹配的套件，可调整筛选或改用离线导入"
        />
      </el-tab-pane>
      <el-tab-pane label="监控安装向导" name="metrics">
        <p>先检测实时指标，再添加历史曲线。已有可用组件时无需重复安装。</p>
        <el-button @click="run(inspectMetrics)">重新检测</el-button>
        <div class="grid">
          <article
            v-for="key in ['server', 'scraper'] as const"
            :key="key"
            class="entry"
          >
            <strong>{{
              key === 'server' ? '1 · metrics-server' : '2 · metrics-scraper'
            }}</strong>
            <p>
              {{
                key === 'server'
                  ? '实时 CPU 与内存用量 · kube-system · 0.8 适用于 Kubernetes 1.31 起'
                  : '最近 30 分钟趋势 · kubuddy · 依赖 metrics.k8s.io'
              }}
            </p>
            <span
              >检测结果 {{ probe[key] || '待检查' }}
              <template v-if="key === 'scraper'">
                · 原版 kuboard {{ probe.legacy || '待检查' }}</template
              ></span
            >
            <el-input v-model="images[key]" placeholder="镜像地址" />
            <el-checkbox v-if="key === 'server'" v-model="insecure">
              跳过 kubelet 证书校验（仅限测试）
            </el-checkbox>
            <el-button
              type="primary"
              plain
              @click="
                run(() => stage(metricsPackage(key, images[key], insecure)))
              "
            >
              预览安装包
            </el-button>
          </article>
        </div>
      </el-tab-pane>
      <el-tab-pane label="离线导入" name="offline" />
      <el-tab-pane label="自定义套件" name="custom" />
    </el-tabs>
    <el-form v-if="['offline', 'custom'].includes(tab)" label-position="top">
      <el-form-item label="保存套件定义的命名空间">
        <el-input v-model="target" placeholder="kuboard" />
      </el-form-item>
      <template v-if="tab === 'offline'">
        <p>
          选择 KuboardAddon、KuboardAddonResource 及附加包。支持合并的多文档
          YAML。资源清单中的目标命名空间保持原样。
        </p>
        <input
          multiple
          type="file"
          accept=".yaml,.yml,.json"
          @change="choose"
        />
        <el-button type="primary" @click="run(readFiles)">
          检查套件文件
        </el-button>
      </template>
      <template v-else>
        <div class="grid">
          <el-form-item label="套件 ID">
            <el-input
              v-model="metadata.id"
              placeholder="例如 tools.example.cn"
            />
          </el-form-item>
          <el-form-item label="显示名称">
            <el-input v-model="metadata.name" />
          </el-form-item>
          <el-form-item label="版本">
            <el-input v-model="metadata.version" />
          </el-form-item>
          <el-form-item label="维护人">
            <el-input v-model="metadata.maintainer" />
          </el-form-item>
        </div>
        <el-form-item label="描述">
          <el-input v-model="metadata.description" />
        </el-form-item>
        <el-form-item label="安装清单 · 支持多文档 YAML">
          <el-input
            v-model="metadata.yaml"
            type="textarea"
            :rows="12"
            placeholder="apiVersion: v1"
          />
        </el-form-item>
        <el-button type="primary" @click="run(localPackage)">
          生成并预览
        </el-button>
      </template>
    </el-form>
    <el-dialog
      v-model="preview"
      title="检查套件定义"
      width="min(900px, 94vw)"
      append-to-body
      destroy-on-close
    >
      <div v-if="pending" v-loading="busy">
        <strong
          >{{ pending.addon.metadata.namespace }} /
          {{ pending.addon.metadata.name }} ·
          {{ info(pending.addon).version }}</strong
        >
        <el-alert
          v-if="outsideRange"
          type="warning"
          :closable="false"
          :title="`当前集群 ${version} 超出套件名称标注的版本范围，安装前请核对兼容性。`"
        />
        <p>
          导入将保存 {{ pending.bundles.length + 1 }} 个自定义资源，包含
          {{ pending.addon.spec.extensions?.length || 0 }}
          项扩展。安装在详情页单独确认。
        </p>
        <el-select v-model="selected" style="width: 100%">
          <el-option
            v-for="(obj, i) in [pending.addon, ...pending.bundles]"
            :key="i"
            :value="i"
            :label="`${obj.kind} / ${obj.metadata.name}`"
          />
        </el-select>
        <textarea
          class="manifest"
          :value="raw"
          readonly
          spellcheck="false"
          aria-label="套件 YAML"
        ></textarea>
        <el-alert v-if="error" :title="error" type="error" :closable="false" />
        <div v-for="line in events" :key="line">{{ line }}</div>
        <el-checkbox v-model="review">
          我已核对来源、安装清单和脚本，允许保存套件定义
        </el-checkbox>
      </div>
      <template #footer>
        <el-button :disabled="busy" @click="preview = false">取消</el-button>
        <el-button
          :disabled="busy"
          @click="run(() => prepare(pending!.addon.metadata.namespace))"
        >
          首次使用 · 准备环境
        </el-button>
        <el-button
          type="primary"
          :loading="busy"
          :disabled="!review"
          @click="run(submit)"
        >
          导入并配置
        </el-button>
      </template>
    </el-dialog>
  </el-card>
</template>

<style scoped>
.row,
.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  margin: 10px 0;
}

.toolbar {
  justify-content: space-between;
  margin-top: 0;
}

h3 {
  font-size: 17px;
  font-weight: 600;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr));
  gap: 14px;
  margin: 14px 0;
}

.entry {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  overflow-wrap: anywhere;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
}

.entry-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.entry p {
  flex: 1;
  font-size: 14px;
  line-height: 1.6;
}

.muted {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.manifest {
  width: 100%;
  height: 41vh;
  padding: 12px;
  margin: 12px 0;
  font: 12px/1.65 monospace;
  white-space: pre;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color);
}

a {
  color: var(--el-color-primary);
}
</style>
