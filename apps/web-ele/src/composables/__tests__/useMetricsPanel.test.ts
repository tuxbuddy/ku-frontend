import { createApp, h } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import * as metricsApi from '#/api/core/metrics';

import { useMetricsPanel } from '../useMetricsPanel';

/**
 * 回归：组件卸载后不得再续排轮询。
 *
 * 缺陷形态：卸载时 `stopPolling()` 把 timer 清成 undefined，但此刻可能有一次
 * `refresh()` 卡在 await 上；它回来后看到 `timer === undefined` 又 setInterval
 * 一个新的 —— 页面切走后仍每 30s 打一次 metrics-server。
 *
 * 判定：卸载 → 放行挂起的探测 → 断言 setInterval 从未被调用。
 */
vi.mock('#/api/core/metrics', () => {
  const control: { resolveLocation: ((value: unknown) => void) | null } = {
    resolveLocation: null,
  };
  return {
    __control: control,
    buildNodeCpuSeries: () => [],
    buildNodeMemorySeries: () => [],
    buildPodCpuSeries: () => [],
    buildPodMemorySeries: () => [],
    // 挂住第一次探测：让「卸载发生在 refresh 的 await 期间」成为确定场景
    metricsServerDashboard: vi.fn(async () => ({
      series: [{ metric: {}, ts_ms: 1, value: 1 }],
    })),
    metricsServerNodes: vi.fn(async () => ({ response: { items: [] } })),
    metricsServerPods: vi.fn(async () => ({ response: { items: [] } })),
    normalizePodMetricsResponse: () => [],
    prometheusLocation: vi.fn(
      () =>
        new Promise((resolve) => {
          control.resolveLocation = resolve;
        }),
    ),
    prometheusQueryRange: vi.fn(async () => ({ series: [] })),
  };
});

const control = (metricsApi as any).__control as {
  resolveLocation: ((value: unknown) => void) | null;
};

/** 让挂起的微任务链跑完。 */
async function flush(times = 6): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await Promise.resolve();
  }
}

function mountPanel() {
  let api!: ReturnType<typeof useMetricsPanel>;
  const app = createApp({
    setup() {
      api = useMetricsPanel(() => ({
        clusterId: 'c1',
        namespace: 'default',
        targetName: 'web-1',
        targetType: 'pod' as const,
      }));
      return () => h('div');
    },
  });
  app.mount(document.createElement('div'));

  return { app, api };
}

describe('useMetricsPanel 生命周期', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    control.resolveLocation = null;
  });

  it('scraper 初次采集前用实时数据，下一次刷新自动切换到历史序列', async () => {
    const dashboard = vi.mocked(metricsApi.metricsServerDashboard);
    dashboard
      .mockResolvedValueOnce({ series: [] } as any)
      .mockResolvedValueOnce({ series: [] } as any);
    const { app, api } = mountPanel();
    try {
      control.resolveLocation?.(undefined);
      await flush(30);
      expect(metricsApi.metricsServerPods).toHaveBeenCalledWith(
        'c1',
        'default',
        'web-1',
      );
      expect(api.msFlavor.value).toBe('metrics-server');
      const next = api.refresh(true);
      control.resolveLocation?.(undefined);
      await next;
      expect(api.msFlavor.value).toBe('metrics-scraper');
    } finally {
      app.unmount();
      vi.clearAllMocks();
    }
  });
  it('卸载后不续排轮询（无僵尸定时器）', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');

    const { app, api } = mountPanel();

    // 首次探测已发出且被挂住
    expect(metricsApi.prometheusLocation).toHaveBeenCalledTimes(1);
    expect(setIntervalSpy).not.toHaveBeenCalled();

    app.unmount();

    // 放行挂起的探测：它会继续走完 refresh 的剩余流程
    control.resolveLocation?.(undefined);
    await flush();

    // 卸载后既不报错，也不注册新的定时器
    expect(api).toBeDefined();
    expect(setIntervalSpy).not.toHaveBeenCalled();
    // 每轮探测只调用一次 prometheusLocation（说明没有第二轮被触发）
    expect(metricsApi.prometheusLocation).toHaveBeenCalledTimes(1);
  });
});
