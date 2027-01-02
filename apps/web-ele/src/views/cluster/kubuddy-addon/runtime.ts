import type { KObject, Target } from './model';

import { selectNamespace } from '#/api/core/cluster';
import {
  assertServicePath,
  buildProxyPath,
  callProxy,
  proxyDiscover,
} from '#/api/core/k8s-proxy';

import bridge from './bridge.txt?raw';
import { dns, targetFor } from './model';

type Mode = 'click' | 'enabled' | 'initialize';
type Task = {
  description?: string;
  name: string;
  state: 'failed' | 'pending' | 'ready';
};
export interface RunOptions {
  cluster: string;
  addon: KObject;
  context: Record<string, unknown>;
  script: string;
  mode: Mode;
  onTasks?: (tasks: Task[]) => void;
  signal?: AbortSignal;
}
const runner = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; connect-src 'none'; form-action 'none'; base-uri 'none'"><script>
onmessage=e=>{
  if(e.source!==parent||!e.ports[0])return;
  onmessage=null;
  const channel=e.ports[0];
  const url=URL.createObjectURL(new Blob([e.data.code],{type:'text/javascript'}));
  const worker=new Worker(url);
  worker.onerror=ev=>channel.postMessage({type:'done',error:ev.message||'脚本加载失败'});
  worker.onmessage=ev=>channel.postMessage(ev.data);
  channel.onmessage=ev=>worker.postMessage(ev.data);
  worker.postMessage(e.data.input);
  setTimeout(()=>URL.revokeObjectURL(url),3000);
};
</script>`;

export async function authorized(cluster: string, a: KObject) {
  const auth = a.spec?.authTarget;
  if (!auth) return true;
  const namespace = auth.namespace || a.metadata.namespace;
  const rows = await selectNamespace({
    clusterId: cluster,
    checkNamespace: namespace,
    fallbackToLive: true,
    authApiGroup: auth.apiGroup || 'api',
    authResource: auth.resource,
    authVerb: auth.verb || 'get',
  });
  return rows?.some((x) => x.name === namespace) ?? false;
}

function serviceOf(addon: KObject, target: any, path: string) {
  const t = targetFor(target, path, addon.metadata.namespace);
  assertServicePath(t.initialPath);
  const a = addon.spec?.authTarget;
  if (a) {
    if (
      a.resource !== 'services/proxy' ||
      (a.verb || 'get') !== 'get' ||
      a.name !== t.name ||
      (a.namespace || addon.metadata.namespace) !== t.namespace
    )
      throw new Error('服务不在插件的授权范围内');
  } else if (
    !addon.spec.quickLinks?.some((x: any) => {
      const allow = targetFor(x, '/', addon.metadata.namespace);
      return (
        t.name === allow.name &&
        t.namespace === allow.namespace &&
        t.initialPort === allow.initialPort &&
        t.protocol === allow.protocol
      );
    })
  )
    throw new Error('套件未声明该服务');
  return t;
}

export function contextFor(point: string, source: any, container?: string) {
  const { name, namespace, labels } = source?.metadata ?? {};
  const meta = { name, namespace, labels: { ...labels } };
  const obj = { kind: source?.kind, metadata: meta };
  if (point === 'node')
    return {
      node: {
        ...obj,
        status: {
          addresses: source.status?.addresses,
          daemonEndpoints: source.status?.daemonEndpoints,
        },
      },
    };
  if (point === 'container')
    return { pod: obj, container: { name: container } };
  return { [point]: obj };
}

// No extension source is interpolated into an HTML document. A private port
// connects the host to an opaque iframe, which owns a cancellable module Worker.
export function runAddon(options: RunOptions) {
  const { cluster, mode, script, addon, signal } = options;
  return new Promise<{ enabled: boolean; open?: Target }>((resolve, reject) => {
    if (signal?.aborted || !script || script.length > 128 * 1024)
      throw new Error('插件脚本不可用');
    const source = script.replaceAll(
      /import\s*\{[\w\s,]+\}\s*from\s*['"]\/addon-api\/index\.js['"];?/g,
      '',
    );
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    const channel = new MessageChannel();
    const port = channel.port1;
    const timers = window.setTimeout(
      () => finish('插件运行超时'),
      mode === 'enabled' ? 5000 : 60_000,
    );
    const abort = () => finish('插件运行已取消');
    const tasks: Task[] = [];
    let count = 0;
    let done = false;
    let enabled = true;
    let last: Target | undefined;
    let opened: Target | undefined;
    let reads = 0;
    function finish(reason?: string) {
      if (done) return;
      done = true;
      clearTimeout(timers);
      signal?.removeEventListener('abort', abort);
      port.close();
      frame.remove();
      if (reason) reject(new Error(String(reason).slice(0, 640)));
      else resolve({ enabled, open: opened });
    }
    signal?.addEventListener('abort', abort, { once: true });
    port.addEventListener('message', async ({ data: m }) => {
      if (done) return;
      try {
        if (++count > 120) throw new Error('插件请求过于频繁');
        if (m.type === 'done') {
          enabled = m.value === true;
          if (
            mode === 'initialize' &&
            tasks.some((x) => x.state !== 'ready') &&
            !m.error
          )
            throw new Error('有初始化任务尚未完成');
          finish(m.error);
          return;
        }
        if (mode === 'enabled') throw new Error('启用条件只允许本地判断');
        if (
          m.type === 'tasks' &&
          Array.isArray(m.items) &&
          m.items.length <= 48
        ) {
          for (const item of m.items)
            tasks.push({
              name: String(item.name).slice(0, 100),
              description: String(item.description || '').slice(0, 300),
              state: 'pending',
            });
          options.onTasks?.([...tasks]);
        }
        if (m.type === 'completed' || m.type === 'failed') {
          const task = tasks.find((x) => x.name === m.name);
          if (task) task.state = m.type === 'failed' ? 'failed' : 'ready';
          options.onTasks?.([...tasks]);
        }
        if (m.type === 'open' && mode === 'click') {
          if (!last || typeof m.url !== 'string' || m.url.length > 16_384)
            throw new Error('打开链接前需要先访问已授权服务');
          const local = targetFor(
            {
              service: last.name,
              namespace: last.namespace,
              port: last.initialPort,
              protocol: last.protocol,
            },
            m.url,
            last.namespace,
          );
          assertServicePath(local.initialPath);
          opened = local;
        }
        if (m.type === 'read') {
          if (
            ++reads > 12 ||
            typeof m.url !== 'string' ||
            m.url.length > 16_384
          )
            throw new Error('插件服务调用超出限制');
          const t = serviceOf(addon, m.target, m.url);
          const target = {
            namespace: dns(t.namespace, true),
            name: dns(t.name, true),
            port: t.initialPort,
            resource: 'services',
            protocol: t.protocol,
          };
          try {
            const session = await proxyDiscover({
              ...target,
              clusterId: cluster,
            });
            if (done) return;
            const res = await callProxy({
              method: 'GET',
              session,
              path: buildProxyPath({
                ...target,
                cluster: session.clusterName || cluster,
                path: t.initialPath,
              }),
            });
            if (res.status < 200 || res.status >= 300)
              throw new Error(`服务返回 HTTP ${res.status}`);
            if ((JSON.stringify(res.body) || '').length > 2 * 1024 * 1024)
              throw new Error('插件响应超过 2 MiB');
            last = t;
            port.postMessage({
              type: 'response',
              id: m.id,
              body: res.body,
              status: res.status,
            });
          } catch (error) {
            port.postMessage({
              type: 'response',
              id: m.id,
              error: error instanceof Error ? error.message : '服务访问失败',
            });
          }
        }
      } catch (error) {
        finish(error instanceof Error ? error.message : '插件调用失败');
      }
    });
    port.start();
    // Vue proxies cannot be structured-cloned. Serialize as the JSON sent over the wire.
    const jsonSnapshot = JSON.stringify(options.context);
    const context = JSON.parse(jsonSnapshot);
    frame.addEventListener('load', () => {
      if (done) return;
      const code = `const extensionSource=${JSON.stringify(source)};\n${bridge}`;
      frame.contentWindow?.postMessage(
        { code, input: { cluster, context, mode } },
        '*',
        [channel.port2],
      );
    });
    frame.srcdoc = runner;
    document.body.append(frame);
  });
}
