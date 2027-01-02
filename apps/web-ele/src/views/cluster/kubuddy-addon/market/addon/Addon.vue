<script setup lang="ts">
import { useRoute } from 'vue-router';

import AddonDetail from './AddonDetail.vue';

defineOptions({ name: 'KubuddyAddonDetail' });
const route = useRoute();
</script>
<template>
  <AddonDetail
    :key="route.fullPath"
    :cluster="String(route.params.clusterId)"
    :namespace="String(route.params.namespace)"
    :name="String(route.params.name)"
    :group="String(route.query.group || '')"
  />
</template>
