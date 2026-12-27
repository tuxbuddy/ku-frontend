<script setup lang="ts">
import {
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  watch,
} from 'vue';
import { useRoute } from 'vue-router';

import { k8sGetPath } from '#/api/core/k8s';
import { getAllMenusApi } from '#/api/core/menu';

import { monitorDetailAccess } from './detailAccess';
import DetailBody from './detailBody.vue';
import { objectApiPath, parseDetailTarget } from './detailHelpers';

defineOptions({ name: 'K8sResourceDetail' });

const route = useRoute();
const denied = ref(false);
const masked = ref(false);
const active = ref(true);
let monitor: ReturnType<typeof monitorDetailAccess> | undefined;

function stop() {
  monitor?.stop();
  monitor = undefined;
}

function track(uid: string) {
  if (!active.value || denied.value) return;
  stop();
  if (!uid) {
    denied.value = true;
    return;
  }
  const target = parseDetailTarget(
    route.path,
    route.params as Record<string, string>,
  );
  monitor = monitorDetailAccess({
    check: async () => {
      const object = await k8sGetPath(target.clusterId, objectApiPath(target));
      return object?.metadata?.uid;
    },
    onDenied: () => {
      // Unmount the entire object subtree, including its dialogs and child requests.
      denied.value = true;
    },
    onMask: (value) => {
      masked.value = value;
    },
    // login-menu checks the current session against the database. A Kubernetes
    // read on its own may still use a cached grant after a second login.
    session: async () => {
      const snapshot = await getAllMenusApi();
      return Array.isArray(snapshot?.menus);
    },
    uid,
  });
  if (document.hidden) monitor.pause();
}

function suspend() {
  monitor?.pause();
}
function resume() {
  if (document.hidden) {
    suspend();
  } else if (masked.value) {
    void monitor?.verify();
  }
}

function reset() {
  stop();
  masked.value = false;
  denied.value = false;
}

watch(() => route.path, reset, { flush: 'sync' });
onMounted(() => {
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', resume);
});
onDeactivated(() => {
  active.value = false;
  reset();
});
onActivated(() => {
  active.value = true;
});
onBeforeUnmount(() => {
  stop();
  document.removeEventListener('visibilitychange', resume);
  window.removeEventListener('pagehide', suspend);
  window.removeEventListener('pageshow', resume);
});
</script>

<template>
  <el-alert
    v-if="denied"
    type="warning"
    :closable="false"
    show-icon
    title="无法确认当前资源的访问权限"
    description="请重新进入列表，检查登录状态、权限和资源是否仍然有效。"
  />
  <DetailBody
    v-else-if="active"
    v-show="!masked"
    :key="route.path"
    :masked="masked"
    @loaded="track"
  />
</template>
