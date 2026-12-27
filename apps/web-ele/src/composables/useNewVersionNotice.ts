import { h } from 'vue';

import { ElMessage, ElNotification } from '#/adapter/element-plus';
import {
  compareVersion,
  shouldPromptForVersion,
  stableVersion,
} from '#/utils/version';

const components = {
  console: {
    ignoredKey: 'kubuddy-ignored-console-version',
    label: '控制台',
    repo: 'yi-nology/kubuddy-frontend',
  },
  service: {
    // 旧版只查询服务端 Release，已忽略的版本也只适用于服务端。
    ignoredKey: 'kubuddy-ignored-version',
    label: '服务端',
    repo: 'yi-nology/kubuddy-service',
  },
} as const;

type ComponentName = keyof typeof components;

function showNotice(component: ComponentName, current: string, tag: string) {
  const { ignoredKey, label, repo } = components[component];
  let ignored = null;
  try {
    ignored = localStorage.getItem(ignoredKey);
  } catch {
    // 浏览器禁用本地存储时仍可查看更新。
  }
  if (!shouldPromptForVersion({ current, ignored, latest: tag })) return;

  const notice = ElNotification({
    duration: 0,
    message: h('div', [
      h(
        'a',
        {
          href: `https://github.com/${repo}/releases/tag/${tag}`,
          rel: 'noopener noreferrer',
          style: 'color: var(--el-color-primary)',
          target: '_blank',
        },
        `当前 v${current}，查看 ${tag} 的更新说明`,
      ),
      h(
        'button',
        {
          onClick: () => {
            try {
              localStorage.setItem(ignoredKey, tag);
              ElMessage.success(`已忽略${label} ${tag}`);
            } catch {
              ElMessage.warning('无法保存偏好，已关闭本次提醒');
            }
            notice.close();
          },
          style:
            'display: block; margin: 12px 0 0 auto; cursor: pointer; color: var(--el-text-color-secondary)',
          type: 'button',
        },
        '忽略此版本',
      ),
    ]),
    position: 'bottom-left',
    title: `${label}有新版本`,
    type: 'info',
  });
}

/** 启动时只检查控制台。已获授权的诊断页可传入实际服务端版本。 */
export function useNewVersionNotice() {
  // 诊断页会轮询。相同版本每次挂载只检查一次，版本变化时丢弃旧响应。
  const checks = new Map<ComponentName, { current: string }>();

  async function check(component: ComponentName, version: unknown) {
    if (/^\/(?:logs|console)\//.test(location.pathname)) return;
    const current = stableVersion(version);
    if (!current) {
      checks.delete(component);
      return;
    }
    if (checks.get(component)?.current === current) return;
    const checkState = { current };
    checks.set(component, checkState);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    try {
      const response = await fetch(
        `https://api.github.com/repos/${components[component].repo}/releases/latest`,
        {
          credentials: 'omit',
          headers: { Accept: 'application/vnd.github+json' },
          referrerPolicy: 'no-referrer',
          signal: controller.signal,
        },
      );
      if (!response.ok) return;
      const release = await response.json();
      if (
        controller.signal.aborted ||
        checks.get(component) !== checkState ||
        release?.draft ||
        release?.prerelease
      ) {
        return;
      }
      const tag = release?.tag_name;
      if (typeof tag === 'string' && stableVersion(tag)) {
        showNotice(component, current, tag.trim());
      }
    } catch {
      // 公开发布页不可用时不影响登录、诊断和其他组件的更新检查。
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    checkLatestVersion: () =>
      check('console', import.meta.env.VITE_APP_VERSION),
    checkServerVersion: (version: unknown) => check('service', version),
    compareVersion,
  };
}
