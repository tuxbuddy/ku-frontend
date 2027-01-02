import type { CapabilityEntry } from '#/api/core/k8s-capability';

import { shallowRef, watch } from 'vue';

import { getCapabilities } from '#/api/core/k8s-capability';

/** A failed probe doesn't hide a user's existing values. Only an explicit
 * negative decision disables a field. Admission is checked by the API server. */
export function useFormCapabilities(cluster: () => string) {
  const capabilities = shallowRef<Record<string, CapabilityEntry>>({});
  const can = (feature: string) => capabilities.value[feature]?.value !== false;
  watch(
    cluster,
    async (id) => {
      capabilities.value = {};
      if (!id) return;
      try {
        const data = await getCapabilities({ clusterId: id });
        if (cluster() === id) capabilities.value = data?.capabilities ?? {};
      } catch {
        /* Allow manual server validation on clusters without probes. */
      }
    },
    { immediate: true },
  );
  return { can, capabilities };
}
