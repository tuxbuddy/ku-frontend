import type { VNode } from 'vue';

import { render } from 'vue';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useNewVersionNotice } from '../useNewVersionNotice';

const { close, notify } = vi.hoisted(() => {
  const close = vi.fn();
  return {
    close,
    notify: vi.fn((_options: { message: VNode; title: string }) => ({ close })),
  };
});

vi.mock('#/adapter/element-plus', () => ({
  ElMessage: { success: vi.fn(), warning: vi.fn() },
  ElNotification: notify,
}));

function release(tag: unknown, fields = {}) {
  return {
    json: async () => ({
      html_url: 'https://example.invalid/',
      tag_name: tag,
      ...fields,
    }),
    ok: true,
  };
}

const request = vi.fn();

beforeEach(() => {
  request.mockReset().mockResolvedValue(release('v0.6.2'));
  vi.stubGlobal('fetch', request);
  vi.stubEnv('VITE_APP_VERSION', '0.6.0');
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  localStorage.clear();
});

describe('控制台和服务端独立检查更新', () => {
  it('启动时仅取控制台版本，链接只指向对应仓库', async () => {
    await useNewVersionNotice().checkLatestVersion();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      'https://api.github.com/repos/tuxbuddy/kubuddy-frontend/releases/latest',
      expect.objectContaining({
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      }),
    );
    const notice = notify.mock.calls[0]?.[0];
    if (!notice) throw new Error('未显示控制台通知');
    const { message, title } = notice;
    expect(title).toContain('控制台');
    const el = document.createElement('div');
    render(message, el);
    expect(el.querySelector('a')?.href).toBe(
      'https://github.com/tuxbuddy/kubuddy-frontend/releases/tag/v0.6.2',
    );
    el.querySelector('button')?.click();
    expect(close).toHaveBeenCalledOnce();
    await useNewVersionNotice().checkLatestVersion();
    expect(notify).toHaveBeenCalledTimes(1);
    await useNewVersionNotice().checkServerVersion('v0.6.1');
    expect(notify.mock.calls[1]?.[0].title).toContain('服务端');
    render(null, el);
  });

  it('使用诊断结果里的服务端版本，轮询不重复检查', async () => {
    const { checkServerVersion } = useNewVersionNotice();
    await checkServerVersion('v0.6.2');
    await checkServerVersion('0.6.2');
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0]).toBe(
      'https://api.github.com/repos/tuxbuddy/kubuddy-service/releases/latest',
    );
    expect(notify).not.toHaveBeenCalled();
  });

  it('不读取旧版共用的忽略记录', async () => {
    localStorage.setItem('kubuddy-ignored-version', 'v0.6.2');
    await useNewVersionNotice().checkServerVersion('v0.6.0');
    expect(notify).toHaveBeenCalledOnce();
  });

  it('服务端与控制台分别记住用户忽略的版本', async () => {
    localStorage.setItem('kubuddy-ignored-service-version', 'v0.6.2');
    const { checkLatestVersion, checkServerVersion } = useNewVersionNotice();
    await checkServerVersion('v0.6.0');
    expect(notify).not.toHaveBeenCalled();
    await checkLatestVersion();
    expect(notify).toHaveBeenCalledOnce();
  });

  it('未知、缺失或非正式的本地版本不查询', async () => {
    const { checkServerVersion } = useNewVersionNotice();
    for (const value of [undefined, 5, '', 'dev', 'v1', '0.6.0-rc.1']) {
      await checkServerVersion(value);
    }
    expect(request).not.toHaveBeenCalled();
  });

  it('拒绝异常标签、草稿、预发布和查询失败', async () => {
    for (const result of [
      release('v1.0.0/../foo'),
      release({}),
      release('v1.0.0', { draft: true }),
      release('v1.0.0', { prerelease: true }),
      { ok: false },
    ]) {
      request.mockResolvedValueOnce(result);
      await useNewVersionNotice().checkLatestVersion();
    }
    expect(notify).not.toHaveBeenCalled();
  });

  it('发生网络错误时清除超时定时器，另一项仍可提醒', async () => {
    vi.useFakeTimers();
    request.mockRejectedValueOnce(new Error('offline'));
    const { checkLatestVersion, checkServerVersion } = useNewVersionNotice();
    await checkLatestVersion();
    expect(vi.getTimerCount()).toBe(0);
    await checkServerVersion('0.6.1');
    expect(notify).toHaveBeenCalledOnce();
  });

  it('超时会中止请求，忽略迟到的响应', async () => {
    vi.useFakeTimers();
    request.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2100));
      return release('v1.0.0');
    });
    const pending = useNewVersionNotice().checkLatestVersion();
    await vi.advanceTimersByTimeAsync(2100);
    await pending;
    expect(request.mock.calls[0]?.[1].signal.aborted).toBe(true);
    expect(notify).not.toHaveBeenCalled();
  });

  it('切换服务端版本时丢弃上一次检查的结果', async () => {
    const { checkServerVersion } = useNewVersionNotice();
    await Promise.all([
      checkServerVersion('v0.6.0'),
      checkServerVersion('v0.6.2'),
    ]);
    expect(notify).not.toHaveBeenCalled();
  });
});
