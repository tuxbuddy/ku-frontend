<script setup lang="ts">
import { computed } from 'vue';

import { SITE_URL } from '#/constants/site';
import { useBrandingStore } from '#/store';

defineOptions({
  name: 'KubuddyFooter',
});

const brandingStore = useBrandingStore();

const footerText = computed(() => brandingStore.foot || SITE_URL);
</script>

<template>
  <div class="footer flx-center">{{ footerText }}</div>
</template>

<style>
.footer.flx-center {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  font-size: 14px;
  color: #6b7280;
  background-color: var(--el-bg-color);
}

html.dark .footer.flx-center {
  color: #9ca3af;
}

footer:has(> .footer.flx-center) {
  background: transparent;
}

/* 原版响应式：视口高度 ≤ 800px 时页脚隐藏（height:0，main 铺满） */
@media (max-height: 800px) {
  footer:has(> .footer.flx-center) {
    height: 0 !important;
    overflow: hidden;
  }

  footer:has(> .footer.flx-center) > .footer.flx-center {
    display: none;
  }
}
</style>
