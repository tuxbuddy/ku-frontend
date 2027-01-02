import type { RouteRecordRaw } from 'vue-router';

import { createMemoryHistory, createRouter } from 'vue-router';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createRouterGuard } from '../guard';
import { coreRoutes } from '../routes/core';

const { access, user, menus } = vi.hoisted(() => {
  const access = { accessToken: 'session', isAccessChecked: false };
  const user = vi.fn(async () => ({ roles: ['reader'] }));
  const menus = vi.fn(async () => {
    access.isAccessChecked = true;
  });
  return { access, user, menus };
});

vi.mock('@kubuddy/preferences', () => ({
  preferences: {
    app: { defaultHomePath: '/home/index' },
    transition: { progress: false },
  },
}));
vi.mock('@kubuddy/stores', () => ({
  useAccessStore: () => access,
  useUserStore: () => ({ userInfo: null }),
}));
vi.mock('#/store', () => ({ useAuthStore: () => ({ fetchUserInfo: user }) }));
vi.mock('../access', () => ({ ensureAccessRoutes: menus }));
vi.mock('#/router/routes', async () => {
  const { coreRoutes: core } = await import('../routes/core');
  return {
    coreRouteNames: core.flatMap((r) => [
      r.name,
      ...(r.children ?? []).map((c) => c.name),
    ]),
  };
});

function withoutComponents(r: RouteRecordRaw): RouteRecordRaw {
  return {
    path: r.path,
    name: r.name,
    meta: r.meta,
    component: {},
    children: r.children?.map((item) => withoutComponents(item)),
  };
}
function setup() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: coreRoutes
      .filter((r) => !r.redirect)
      .map((item) => withoutComponents(item)),
  });
  createRouterGuard(router);
  return router;
}
const paths = [
  '/k8s/c1/networking.k8s.io/v1/namespaces/qa/ingresses?ref=demo%26v1',
  '/k8s/c1/api/v1/namespaces',
  '/k8s/resource/create?clusterId=c1&resource=services&namespace=qa',
] as const;
describe('直接打开资源创建页', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    access.accessToken = 'session';
    access.isAccessChecked = false;
  });
  it.each(paths)('加载一次当前用户及菜单，保留资源上下文 %s', async (path) => {
    const router = setup();
    await router.push(path);
    expect(router.currentRoute.value.fullPath).toBe(path);
    expect(user).toHaveBeenCalledOnce();
    expect(menus).toHaveBeenCalledWith(router, ['reader']);
    await router.push(`${paths[0]}#next`);
    expect(menus).toHaveBeenCalledOnce();
  });
  it('匿名访问保留回跳地址，登录页不加载集群菜单', async () => {
    access.accessToken = '';
    const router = setup();
    await router.push(paths[0]);
    expect(router.currentRoute.value.path).toBe('/login');
    expect(router.currentRoute.value.query.to).toBe(paths[0]);
    expect(user).not.toHaveBeenCalled();
    expect(menus).not.toHaveBeenCalled();
  });
});
