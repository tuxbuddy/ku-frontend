import { requestClient } from '#/api/request';

/** Proxy discovery and isolated, target-bound sessions. The login bearer remains
 * in the console. V2 tickets are held per view to support multiple services. */
/** proxy-discover 的响应（字段顺序对齐后端 orderedmap）。 */
export interface KubuddyProxyDiscovery {
  ticketVersion?: number;
  expiresAt?: number;
  idleUntil?: number;
  metrics?: Record<string, number>;
  /** 同时具有资源 get 权限时返回 Service 或 Pod 对象。 */
  service?: any;
  /** 写进 KubuddyProxy cookie 的签名串。 */
  sign?: string;
  /** cookie 过期时间（后端 proxyTTLLayout 格式的绝对时间）。 */
  cookieTTL?: string;
  /** 目标 IP（Service 取 spec.clusterIP，Pod 取 status.podIP）。 */
  clusterIP?: string;
  /** 注入上游应用的用户名头名（注解 proxy.kubuddy.cn/auth-header-user-<port>）。 */
  userHeader?: string;
  /** 注入上游应用的组名头名。 */
  groupsHeader?: string;
  /** 是否禁用路径重写（字符串 'true'/'false'）。 */
  disableRebase?: string;
  /** 集群名（转发路径第一段要用名字而非 uid）。 */
  clusterName?: string;
}

/** 代理 cookie 名（后端写死 KubuddyProxy）。 */
export const PROXY_COOKIE_NAME = 'KubuddyProxy';

/** 转发路由支持的 HTTP 方法（后端 5 条同形路由）。 */
export type ProxyMethod = 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT';

/** 服务发现：拿代理配置 + 签名（GET …/proxy-discover/{port}）。 */
export function proxyDiscover(params: {
  clusterId: string;
  name: string;
  namespace: string;
  port: number | string;
  protocol?: string;
  /** 'services' 或 'pods'。 */
  resource: string;
}) {
  const url = `/k8s-proxy/${encodeURIComponent(
    params.clusterId,
  )}/api/v1/namespaces/${encodeURIComponent(
    params.namespace,
  )}/${encodeURIComponent(params.resource)}/${encodeURIComponent(
    params.name,
  )}/proxy-discover/${encodeURIComponent(String(params.port))}`;
  return requestClient.get<KubuddyProxyDiscovery>(url, {
    params: { protocol: params.protocol || 'http' },
  });
}

/**
 * 拼转发 URL（不含 origin）。
 *
 * @param cluster 集群**名字**（discover 返回的 clusterName）或 uid —— 后端两者都认
 * @param protocol 协议（'http' / 'https'），末尾冒号可有可无
 */
export function buildProxyPath(params: {
  cluster: string;
  name: string;
  namespace: string;
  path?: string;
  port: number | string;
  protocol: string;
  resource: string;
}): string {
  const prefix = params.protocol.replace(/:+$/, '');
  const raw = (params.path || '').replace(/^\/+/, '');
  assertServicePath(`/${raw}`);
  // 转发路由只匹配 `/proxy/…`；省略尾斜杠会被静态兜底当成 404
  const sub = `/${raw}`;
  return `/k8s-proxy/${encodeURIComponent(
    params.cluster,
  )}/api/v1/namespaces/${encodeURIComponent(
    params.namespace,
  )}/${encodeURIComponent(params.resource)}/${prefix}:${encodeURIComponent(
    params.name,
  )}:${encodeURIComponent(String(params.port))}/proxy${sub}`;
}

/** 把 discover 拿到的 sign 写进 cookie（域名/路径按当前站点）。 */
export function setProxyCookie(sign: string) {
  if (!sign) {
    return;
  }
  // eslint-disable-next-line unicorn/no-document-cookie -- 后端只从 Cookie 里读 KubuddyProxy 签名，没有别的写入口
  document.cookie = `${PROXY_COOKIE_NAME}=${sign}; path=/`;
}

/** 清除代理 cookie（关闭对话框时收尾，避免残留签名）。 */
export function clearProxyCookie() {
  // eslint-disable-next-line unicorn/no-document-cookie -- 同 setProxyCookie：签名只存 Cookie
  document.cookie = `${PROXY_COOKIE_NAME}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}

/** Only a relative path inside the selected Service is allowed. */
export function assertServicePath(value: string) {
  let path = value.split(/[?#]/, 1)[0] || '/';
  for (let i = 0; i < 4; i++) {
    if (
      !/^\/(?!\/)/.test(path) ||
      /[\\\p{Cc}]/u.test(path) ||
      path.split('/').some((s) => s === '.' || s === '..')
    )
      throw new Error('服务路径无效');
    if (!path.includes('%')) return;
    try {
      path = decodeURIComponent(path);
    } catch {
      if (i > 0) return;
      throw new Error('服务路径编码无效');
    }
  }
  throw new Error('服务路径包含过多编码');
}

export interface ProxyCallResult {
  body: any;
  contentType: string;
  status: number;
  location?: string;
}

export async function callProxy(params: {
  binary?: boolean;
  body?: ArrayBuffer | string;
  contentType?: string;
  dashboardId?: string;
  method: ProxyMethod;
  path: string;
  session?: KubuddyProxyDiscovery;
}): Promise<ProxyCallResult> {
  const hasBody = params.body !== undefined && params.body !== '';
  const session = params.session;
  if (
    session?.ticketVersion === 2 &&
    (!session.sign ||
      Date.now() / 1000 >=
        Math.min(session.idleUntil || 0, session.expiresAt || 0))
  )
    throw new Error('代理会话已过期，请重新授权');
  const res: any = await requestClient.request(params.path, {
    data: hasBody ? params.body : undefined,
    headers: {
      ...(hasBody
        ? { 'Content-Type': params.contentType || 'application/json' }
        : {}),
      ...(session?.sign ? { 'X-Kubuddy-Proxy-Ticket': session.sign } : {}),
      ...(params.dashboardId ? { 'X-Grafana-Org-Id': params.dashboardId } : {}),
    },
    method: params.method,
    responseReturn: 'raw',
    ...(params.binary ? { responseType: 'arraybuffer' as const } : {}),
    validateStatus: () => true,
    timeout: 60_000,
  });
  const headers = res?.headers ?? {};
  if (headers['x-kubuddy-proxy-reauthorize'] || res.status === 419)
    throw new Error('代理会话无效或过期，请重新授权');
  if (session && headers['x-kubuddy-proxy-ticket']) {
    session.sign = headers['x-kubuddy-proxy-ticket'];
    session.idleUntil = Number(headers['x-kubuddy-proxy-idle-until']);
  }
  return {
    body: res.data,
    contentType: String(headers['content-type'] ?? ''),
    status: Number(res.status ?? 0),
    location: headers['x-kubuddy-proxy-location'],
  };
}
