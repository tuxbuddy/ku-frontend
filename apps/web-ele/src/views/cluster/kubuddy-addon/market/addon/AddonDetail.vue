<script setup lang="ts">
import type { PackageData, Target } from '../../model';
import type { RunOptions } from '../../runtime';

import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { k8sGetPath } from '#/api/core/k8s';
import { clusterNameOf } from '#/utils/cluster-names';
import ServiceProxyDialog from '#/views/k8s/resource/components/ServiceProxyDialog.vue';

import {
  addonVersion,
  bindClusterParameter,
  documents,
  encodeDocs,
  info,
  phase,
  phaseNames,
  renderPackage,
  targetFor,
  validatePackage,
} from '../../model';
import {
  addonAccess,
  adopt,
  deleteDefinition,
  describe,
  externalResources,
  install,
  portable,
  readiness,
  readPackage,
  saveDeveloper,
  saveParameters,
  transition,
  uninstall,
  uninstallPreview,
} from '../../operations';
import { authorized, runAddon } from '../../runtime';

const props = defineProps<{
  cluster: string;
  group: string;
  name: string;
  namespace: string;
}>();
const busy = ref(false);
const error = ref('');
const events = ref<string[]>([]);
const router = useRouter();
const pkg = ref<PackageData>();
function currentPackage() {
  if (!pkg.value) throw new Error('尚未载入套件，请刷新');
  return pkg.value;
}
const access = ref<Awaited<ReturnType<typeof addonAccess>>>();
const accessIssue = ref('');
const addon = computed(() => pkg.value?.addon);
const main = computed(() => pkg.value?.bundles[0]);
const life = computed(() => main.value?.lifecycleHandler ?? {});
const meta = computed(() => info(addon.value));
const state = computed(() => phase(addon.value));
const pre = computed(() =>
  pkg.value?.bundles.some((x) => x.isPreInstallScript),
);
const warn = computed(() =>
  String(life.value.additionalStep || '')
    .replaceAll(/<(?:\/div|br|\/p|\/li)\s*\/?>/gi, '\n')
    .replaceAll(/<[^>]*>/g, '')
    .trim(),
);
const allowed = ref(false);
const progress = ref<Awaited<ReturnType<typeof readiness>>>([]);
const reviewed = ref(false);
const storageClasses = ref<string[]>([]);
const storageMessage = ref('');
const tab = ref('setup');
const tasks = ref<Parameters<NonNullable<RunOptions['onTasks']>>[0]>([]);
const inventory = computed(() => {
  if (!addon.value) return [];
  try {
    return uninstallPreview(addon.value);
  } catch {
    return undefined;
  }
});
const clean = computed(
  () =>
    ['LOADED', 'PREPARED'].includes(state.value) &&
    inventory.value?.length === 0,
);
const counted = ref(false);
const canStart = computed(
  () => counted.value && progress.value.every((x) => x.ready),
);
const proxy = ref(false);
const target = ref<Target>();
const preview = ref(false);
const stage = ref<'all' | 'install' | 'pre'>('all');
const selected = ref(0);
const convertedBudgets = ref<string[]>([]);
const objects = shallowRef<ReturnType<typeof renderPackage>>([]);
const yaml = computed(() =>
  objects.value[selected.value]
    ? encodeDocs([objects.value[selected.value]])
    : '',
);
const confirmRemove = ref(false);
const draft = ref('');
const editing = ref(false);
const reading = ref(false);
const chosen = ref<string[]>([]);
const claiming = ref(false);
const external = shallowRef<Awaited<ReturnType<typeof externalResources>>>([]);
const abort = new AbortController();
let timer: ReturnType<typeof setTimeout> | undefined;
const log = (value: string) => {
  events.value.push(value);
};
function back() {
  return router.push({
    path: `/cluster/clusters/${encodeURIComponent(props.cluster)}`,
    query: { tab: 'addons' },
  });
}
async function run(action: () => Promise<void> | void, clear = false) {
  if (busy.value) return;
  error.value = '';
  busy.value = true;
  if (clear) events.value = [];
  try {
    await action();
  } catch (error_) {
    if (error_ !== 'cancel' && error_ !== 'close' && !abort.signal.aborted) {
      error.value = describe(error_);
      log(error.value);
      if (
        preview.value ||
        editing.value ||
        claiming.value ||
        confirmRemove.value
      )
        ElMessage.error(error.value);
    }
  } finally {
    busy.value = false;
  }
}
async function check() {
  if (!pkg.value || reading.value) return;
  clearTimeout(timer);
  reading.value = true;
  counted.value = false;
  try {
    progress.value = await readiness(props.cluster, pkg.value);
    counted.value = true;
    if (!canStart.value && !abort.signal.aborted && state.value === 'INSTALLED')
      timer = setTimeout(
        () =>
          void check().catch((error_) => {
            error.value = describe(error_);
          }),
        8000,
      );
  } finally {
    reading.value = false;
  }
}
async function load() {
  clearTimeout(timer);
  const data = await readPackage(
    props.cluster,
    props.namespace,
    props.name,
    props.group,
  );
  bindClusterParameter(data, clusterNameOf(props.cluster));
  access.value = undefined;
  accessIssue.value = '';
  allowed.value = false;
  pkg.value = data;
  try {
    access.value = await addonAccess(props.cluster, data.addon);
  } catch {
    accessIssue.value = '无法验证套件管理权限，暂时仅允许查看。';
  }
  storageClasses.value = [];
  storageMessage.value = '';
  if (
    clean.value &&
    data.bundles[0]?.parameters?.some(
      (p: any) => p.selector === 'StorageClassSelector',
    )
  ) {
    try {
      const res = await k8sGetPath(
        props.cluster,
        '/apis/storage.k8s.io/v1/storageclasses',
      );
      storageClasses.value = (res.items ?? [])
        .map((item: any) => item.metadata.name)
        .toSorted((x: string, y: string) => x.localeCompare(y));
      if (storageClasses.value.length === 0)
        storageMessage.value = '没有查到存储类，请先确认集群已安装存储驱动。';
    } catch {
      storageMessage.value = '无法列出存储类，请手动输入已确认的名称。';
    }
  }
  reviewed.value = false;
  allowed.value = false;
  for (const p of main.value?.parameters ?? []) {
    p.value ??= p.default ?? '';
    if (p.type === 'boolean') p.value = String(p.value).toLowerCase();
  }
  if (state.value === 'READY') {
    tab.value = 'links';
    allowed.value = await authorized(props.cluster, data.addon);
  } else tab.value = 'setup';
  if (state.value === 'INSTALLED') await check();
}
onMounted(() => run(load));
onBeforeUnmount(() => {
  abort.abort();
  clearTimeout(timer);
});
function showPreview(mode: typeof stage.value) {
  stage.value = mode;
  convertedBudgets.value = [];
  objects.value = renderPackage(
    currentPackage(),
    mode,
    location.origin,
    (name) => {
      convertedBudgets.value.push(name);
    },
  );
  selected.value = 0;
  preview.value = true;
}
async function configure() {
  if (warn.value && !reviewed.value) throw new Error('请先确认附加步骤');
  await saveParameters(props.cluster, currentPackage());
  log('参数已保存。请核对下方安装清单。');
}
async function deploy() {
  if (stage.value === 'all') return;
  await ElMessageBox.confirm(
    `将在集群 ${props.cluster} 中按清单创建 ${
      objects.value.length
    } 个对象，可能包含集群级权限。已有同名资源会阻止安装。`,
    '确认应用清单',
    { type: 'warning', confirmButtonText: '开始安装' },
  );
  preview.value = false;
  await install(props.cluster, currentPackage(), stage.value === 'pre', log);
  if (state.value === 'INSTALLED') await check();
}
async function initialize() {
  const data = currentPackage();
  if (!canStart.value) throw new Error('仍有工作负载未就绪');
  const script = life.value.initialize;
  if (script) {
    await ElMessageBox.confirm(
      '将在隔离环境内运行初始化脚本，允许读取声明的服务。可在开发者视图核对脚本。',
      '初始化套件',
      { type: 'warning' },
    );
    tasks.value = [];
    await runAddon({
      addon: data.addon,
      cluster: props.cluster,
      context: { namespace: props.namespace, name: props.name },
      mode: 'initialize',
      script,
      onTasks: (list) => {
        tasks.value = list;
      },
      signal: abort.signal,
    });
  }
  await transition(props.cluster, data, 'READY');
  log('初始化完成，已启用扩展');
  await load();
}
async function toggle() {
  const next = state.value === 'READY' ? 'DISABLED' : 'READY';
  await ElMessageBox.confirm(
    next === 'READY'
      ? '恢复套件入口和扩展操作。'
      : '停用后将隐藏快捷链接与扩展。集群内的工作负载继续运行。',
    `确认${next === 'READY' ? '启用' : '停用'}`,
  );
  await transition(props.cluster, currentPackage(), next);
  await load();
}
async function remove() {
  await ElMessageBox.confirm(
    '确认删除所有已勾选范围内由此套件创建的非共享资源？此操作无法撤销。',
    `卸载 ${props.name}`,
    { type: 'warning', confirmButtonText: '卸载资源' },
  );
  confirmRemove.value = false;
  await uninstall(props.cluster, currentPackage(), log);
  await load();
}
async function forget() {
  await ElMessageBox.confirm(
    `将删除 ${props.namespace} 中的套件定义及 ${
      currentPackage().bundles.length
    } 个资源包，保留公共资源。`,
    `删除 ${props.name}`,
    { type: 'warning' },
  );
  await deleteDefinition(props.cluster, currentPackage());
  await back();
}
async function inspectExternal() {
  external.value = await externalResources(props.cluster, currentPackage());
  chosen.value = [];
  claiming.value = true;
}
async function record() {
  await ElMessageBox.confirm(
    `将为所选 ${
      chosen.value.length
    } 个同名资源写入归属标记。后续卸载会删除这些资源，请先确认它们仅由此套件使用。`,
    '接管外部安装',
    { type: 'warning' },
  );
  await adopt(
    props.cluster,
    currentPackage(),
    external.value.filter((x) => chosen.value.includes(x.uid)),
    log,
  );
  claiming.value = false;
}
async function browse(config: any, url: string) {
  const fresh = await readPackage(
    props.cluster,
    props.namespace,
    props.name,
    props.group,
  );
  if (
    phase(fresh.addon) !== 'READY' ||
    addon.value?.metadata.resourceVersion !==
      fresh.addon.metadata.resourceVersion ||
    !(await authorized(props.cluster, fresh.addon))
  )
    throw new Error('套件已变更、停用或当前账号未授权，请刷新');
  target.value = targetFor(config, url || '/', props.namespace);
  proxy.value = true;
}
function developer() {
  draft.value = encodeDocs(portable(currentPackage()));
  editing.value = true;
}
async function save() {
  const next = validatePackage(documents(draft.value), props.namespace);
  await ElMessageBox.confirm(
    '保存会覆盖当前资源包和脚本，状态回到待配置。',
    '保存套件版本',
    { type: 'warning' },
  );
  await saveDeveloper(props.cluster, currentPackage(), next, log);
  editing.value = false;
  await load();
}
function download() {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([draft.value], { type: 'application/yaml' }),
  );
  link.download = `${props.name}.yaml`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}
</script>

<template>
  <div class="page" v-loading="busy">
    <div class="row">
      <el-button @click="back">返回套件市场</el-button>
      <span class="muted">{{ cluster }} / {{ namespace }} / {{ name }}</span>
      <el-button class="right" @click="run(load)">刷新状态</el-button>
    </div>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <el-card v-if="pkg && addon" shadow="never">
      <div class="row">
        <h2>{{ meta.name || name }}</h2>
        <span>{{ meta.version }}</span>
        <el-tag :type="state === 'READY' ? 'success' : 'info'">
          {{ phaseNames[state] || state }}
        </el-tag>
        <el-button
          v-if="
            access?.update &&
            !pkg.resourceError &&
            ['READY', 'DISABLED'].includes(state)
          "
          class="right"
          @click="run(toggle)"
        >
          {{ state === 'READY' ? '停用' : '启用' }}
        </el-button>
      </div>
      <p>{{ meta.description }}</p>
      <div class="muted">
        {{ addon.apiVersion }} · {{ meta.maintainer || '未声明维护人' }} ·
        {{ meta.lastUpdate }} · {{ pkg.bundles.length }} 个资源包 ·
        {{ addon.spec?.extensions?.length || 0 }} 项扩展
      </div>
      <el-alert
        v-if="!main"
        type="warning"
        :closable="false"
        :title="
          pkg.resourceError ||
          '未找到配套资源包。当前仅展示套件定义与已有入口。'
        "
      />
      <el-alert
        v-if="!inventory"
        type="error"
        :closable="false"
        title="安装记录损坏，已阻止卸载和删除。"
      />
      <el-alert
        v-if="accessIssue || (access && !access.update)"
        :title="accessIssue || '当前账号可查看套件，未授予更新套件的权限。'"
        type="info"
        :closable="false"
      />
      <el-tabs v-model="tab">
        <el-tab-pane label="安装与状态" name="setup">
          <div class="steps">
            <span
              v-for="(label, id) in phaseNames"
              v-show="id !== 'PRE-INSTALLED' || pre"
              :key="id"
              :class="{ current: id === state }"
              >{{ label }}</span
            >
          </div>
          <template v-if="main">
            <el-form
              v-if="main.parameters?.length"
              label-position="top"
              :disabled="!clean || !access?.edit"
            >
              <div class="grid">
                <el-form-item
                  v-for="param in main.parameters"
                  :key="param.name"
                  :label="param.name"
                  :required="param.required"
                >
                  <span v-if="param.name === 'KUBERNETES_CLUSTER'">{{
                    param.value
                  }}</span>
                  <template
                    v-else-if="param.selector === 'StorageClassSelector'"
                  >
                    <el-select
                      v-model="param.value"
                      filterable
                      allow-create
                      default-first-option
                      placeholder="选择存储类或填写已有名称"
                    >
                      <el-option
                        v-for="sc in storageClasses"
                        :key="sc"
                        :label="sc"
                        :value="sc"
                      />
                    </el-select>
                    <span v-if="storageMessage" class="muted">{{
                      storageMessage
                    }}</span>
                  </template>
                  <el-select
                    v-else-if="param.type === 'boolean'"
                    v-model="param.value"
                  >
                    <el-option label="是" value="true" /><el-option
                      label="否"
                      value="false"
                    />
                  </el-select>
                  <el-input
                    v-else
                    v-model="param.value"
                    :type="
                      /token|password|secret/i.test(param.name)
                        ? 'password'
                        : 'text'
                    "
                    :placeholder="String(param.default || '')"
                    autocomplete="off"
                  />
                  <span class="muted">{{ param.description }}</span>
                </el-form-item>
              </div>
            </el-form>
            <template v-if="warn && clean">
              <pre class="notice">{{ warn }}</pre>
              <el-checkbox v-model="reviewed">
                已核对以上版本、依赖与额外步骤
              </el-checkbox>
            </template>
            <div class="row">
              <el-button
                v-if="clean && access?.edit"
                :disabled="Boolean(warn && !reviewed)"
                :type="state === 'LOADED' ? 'primary' : 'default'"
                @click="run(configure)"
              >
                确认参数并准备
              </el-button>
              <el-button
                v-if="access?.update && state === 'PREPARED' && pre"
                type="primary"
                @click="run(() => showPreview('pre'))"
              >
                预览并执行预安装
              </el-button>
              <el-button
                v-if="
                  access?.update &&
                  ((state === 'PREPARED' && !pre) || state === 'PRE-INSTALLED')
                "
                type="primary"
                @click="run(() => showPreview('install'))"
              >
                核对并安装
              </el-button>
              <el-button @click="run(() => showPreview('all'))">
                全部资源预览
              </el-button>
              <el-button
                v-if="['INSTALLED', 'READY', 'DISABLED'].includes(state)"
                :loading="reading"
                @click="run(check)"
              >
                检测就绪状态
              </el-button>
            </div>
            <div v-if="progress.length > 0 || state === 'INSTALLED'">
              <el-table v-if="progress.length > 0" :data="progress">
                <el-table-column
                  label="工作负载 / Pod"
                  prop="name"
                /><el-table-column label="进度" prop="message" />
                <el-table-column label="就绪">
                  <template #default="{ row }">
                    <el-tag :type="row.ready ? 'success' : 'warning'">
                      {{ row.ready ? '已就绪' : '等待中' }}
                    </el-tag>
                  </template>
                </el-table-column>
              </el-table>
              <p v-else class="muted">
                {{ counted ? '清单中没有需要等待的工作负载。' : '检测中…' }}
              </p>
              <div v-for="task in tasks" :key="task.name">
                {{ task.description || task.name }} ·
                {{
                  task.state === 'ready'
                    ? '完成'
                    : task.state === 'failed'
                      ? '失败'
                      : '执行中'
                }}
              </div>
              <el-button
                v-if="access?.update && state === 'INSTALLED'"
                type="primary"
                :disabled="!canStart"
                @click="run(initialize)"
              >
                初始化并启用
              </el-button>
            </div>
          </template>
          <div v-if="state === 'DISABLED'" class="notice">
            套件入口已停用，部署的资源仍在运行。
          </div>
        </el-tab-pane>
        <el-tab-pane
          v-if="state === 'READY'"
          label="快捷访问与配置"
          name="links"
        >
          <el-alert
            v-if="!allowed"
            title="当前账号无权访问套件声明的服务"
            type="warning"
            :closable="false"
          />
          <template v-else>
            <div
              v-for="(links, i) in addon.spec?.quickLinks"
              :key="i"
              class="row"
            >
              <span>{{
                links.kuboardProxy?.service || links.kubuddyProxy?.service
              }}</span>
              <el-button
                v-for="link in links.links"
                :key="link.url"
                type="primary"
                plain
                @click="run(() => browse(links, link.url))"
              >
                {{ link.text || link.url }}
              </el-button>
            </div>
            <div v-for="config in life.config" :key="config.url" class="row">
              <el-button
                type="primary"
                @click="run(() => browse(config, config.url))"
              >
                {{ config.title || '配置' }}
              </el-button>
            </div>
            <el-empty
              v-if="!addon.spec?.quickLinks?.length && !life.config?.length"
              description="此套件未声明服务入口"
            />
          </template>
        </el-tab-pane>
        <el-tab-pane label="扩展与资源" name="manage">
          <el-table
            :data="addon.spec?.extensions || []"
            empty-text="未声明扩展"
          >
            <el-table-column
              label="扩展点"
              prop="extensionPoint"
            /><el-table-column label="标识" prop="id" /><el-table-column
              label="按钮"
              prop="extensionParams.buttonText"
            />
          </el-table>
          <div class="row">
            <el-button @click="run(developer)">开发者视图与导出</el-button>
            <el-button
              v-if="access?.update && inventory?.length"
              type="danger"
              plain
              @click="confirmRemove = true"
            >
              卸载资源（{{ inventory.length }}）
            </el-button>
            <el-button
              v-else-if="access?.update && !clean && main && inventory"
              @click="run(inspectExternal)"
            >
              检查外部安装
            </el-button>
            <el-button
              v-if="access?.remove && clean && !pkg.resourceError"
              type="danger"
              plain
              @click="run(forget)"
            >
              删除套件定义
            </el-button>
          </div>
          <p class="muted">
            卸载只删除归属和 UID
            匹配的资源。外部安装须先核对并接管，公共资源及存储默认保留。
          </p>
        </el-tab-pane>
      </el-tabs>
    </el-card>
    <details v-if="events.length > 0" open class="activity">
      <summary>操作记录 · {{ events.length }}</summary>
      <div v-for="(entry, i) in events" :key="i">{{ entry }}</div>
    </details>
    <el-dialog
      v-model="preview"
      append-to-body
      title="安装清单"
      width="min(960px,96vw)"
      destroy-on-close
    >
      <p>
        共
        {{ objects.length }}
        个对象。安装前请检查命名空间、镜像来源和集群级授权。
      </p>
      <p v-if="convertedBudgets.length > 0" role="status">
        已将以下 PodDisruptionBudget 从 policy/v1beta1 转换为
        policy/v1。旧版的空选择器仍不选择任何 Pod。
        {{ convertedBudgets.join('、') }}
      </p>
      <el-select v-model="selected" style="width: 100%">
        <el-option
          v-for="(obj, i) in objects"
          :key="i"
          :value="i"
          :label="`${obj.kind} / ${
            obj.metadata.namespace || '默认或集群级'
          } / ${obj.metadata.name}`"
        />
      </el-select>
      <textarea
        class="yaml"
        aria-label="资源清单"
        readonly
        :value="yaml"
      ></textarea>
      <template #footer>
        <el-button @click="preview = false">关闭</el-button
        ><el-button
          v-if="access?.update && stage !== 'all'"
          :loading="busy"
          type="primary"
          @click="run(deploy, true)"
        >
          {{ stage === 'pre' ? '执行预安装' : '安装资源' }}
        </el-button>
      </template>
    </el-dialog>
    <el-dialog
      v-model="editing"
      append-to-body
      title="开发者视图"
      width="min(1000px,96vw)"
      destroy-on-close
    >
      <p>
        包含安装清单、脚本和已填参数，导出文件可能包含凭据。仅允许编辑未安装的
        {{ addonVersion }} 套件。
      </p>
      <textarea
        v-model="draft"
        :readonly="
          !access?.edit || !clean || !main || addon?.apiVersion !== addonVersion
        "
        class="yaml"
        aria-label="套件源文件"
        spellcheck="false"
      ></textarea>
      <template #footer>
        <el-button @click="download">导出 YAML</el-button
        ><el-button
          v-if="
            access?.edit && clean && main && addon?.apiVersion === addonVersion
          "
          :loading="busy"
          type="primary"
          @click="run(save)"
        >
          校验并保存
        </el-button>
      </template>
    </el-dialog>
    <el-dialog
      v-model="confirmRemove"
      append-to-body
      title="卸载预览"
      width="min(800px,96vw)"
    >
      <div v-for="item in inventory" :key="item.path" class="line">
        {{ item.retain ? '保留' : '删除' }} · {{ item.path }}
      </div>
      <template #footer>
        <el-button @click="confirmRemove = false">取消</el-button
        ><el-button type="danger" :loading="busy" @click="run(remove, true)">
          确认卸载
        </el-button>
      </template>
    </el-dialog>
    <el-dialog
      v-model="claiming"
      append-to-body
      title="接管已安装资源"
      width="min(860px,96vw)"
    >
      <p>
        仅同一命名空间、有匹配标签且无其他所有者的非存储资源可以接管。未选对象需由原安装方管理。
      </p>
      <el-checkbox-group v-model="chosen">
        <div v-for="x in external" :key="x.path" class="line">
          <el-checkbox :value="x.uid" :disabled="!x.eligible">
            {{ x.path }}
          </el-checkbox>
        </div>
      </el-checkbox-group>
      <template #footer>
        <el-button
          :disabled="chosen.length === 0"
          :loading="busy"
          type="primary"
          @click="run(record)"
        >
          接管所选资源
        </el-button>
      </template>
    </el-dialog>
    <ServiceProxyDialog
      v-if="target"
      v-model="proxy"
      :cluster-id="cluster"
      resource="services"
      v-bind="target"
      auto-open
    />
  </div>
</template>
<style scoped>
.page {
  display: grid;
  gap: 14px;
  padding: 16px;
}

.row,
.steps {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  margin: 10px 0;
}

.right {
  margin-left: auto;
}

h2 {
  font-size: 19px;
  font-weight: 600;
}

.muted {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr));
  gap: 0 22px;
}

.steps span {
  padding: 5px 12px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border-radius: 6px;
}

.steps .current {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.notice,
.activity {
  max-height: 310px;
  padding: 14px;
  overflow: auto;
  font-size: 13px;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
  border-radius: 6px;
}

.notice {
  border-left: 3px solid var(--el-color-warning);
}

.yaml {
  width: 100%;
  height: 55vh;
  padding: 14px;
  margin-top: 12px;
  font: 12px/1.65 monospace;
  white-space: pre;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color);
}

.line {
  padding: 4px 0;
  font: 12px/1.6 monospace;
  overflow-wrap: anywhere;
}
</style>
