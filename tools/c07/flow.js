'use strict';

// Review-only state. Static fixtures cannot authenticate a user or protect data.
(() => {
  const $ = (id) => document.getElementById(id);
  const article = document.querySelector('article');
  const titles = {
    control: '脉冲前对照',
    pulse: '受限脉冲',
    'control-after': '脉冲后对照',
    rebuilt: '原节点重建',
    rescheduled: '跨节点调度',
    short: '旧对象晚到',
    'new-root': '同名新对象',
    'still-authorized': '独立授权',
    're-enabled': '恢复读取',
  };
  const reasons = {
    unbound: '未绑定',
    ambiguous: '绑定多义',
    expired: '引用过期',
    rebuilt: '对象重建',
    revoked: '撤销目标权限',
    moved: '主机归属变化',
    stopped: '联动停用',
    replay: '重复使用',
    unavailable: '服务不可用',
    unknown: '身份未确认',
    'short-id': '实例标识不完整',
    history: '无历史权限',
    'wrong-site': '目标站点不符',
  };
  const unavailable = '此处没有可用的主机证据。可继续在集群内核对。';
  const fields = [
    'source',
    'registration',
    'anchor',
    'revision',
    'namespace',
    'root_uid',
    'replica_set_uid',
    'pod_uid',
    'container',
    'from_ns',
    'at_ns',
    'until_ns',
  ];
  let active = fixture.objects.find((o) => o.cluster === 'a');
  let generation = 0;

  function element(tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  }

  function button(id, label, click) {
    const el = element('button', label);
    el.id = id;
    el.onclick = click;
    return el;
  }

  function rows(target, data) {
    const list = document.createElement('dl');
    for (const [key, label, value] of data) {
      const pair = document.createElement('div');
      const dd = element('dd', value);
      dd.id = key;
      pair.append(element('dt', label), dd);
      list.append(pair);
    }
    $(target).replaceChildren(list);
  }

  // Milliseconds are for labels only. Compare the original decimal nanoseconds.
  function utc(ns) {
    return (
      new Date(Number(BigInt(ns) / 1000000n))
        .toISOString()
        .slice(0, 19)
        .replace('T', ' ') +
      '.' +
      ns.slice(-9)
    );
  }

  function same(a, b) {
    return (
      [a, b].every((v) => v && Object.keys(v).length === fields.length) &&
      fields.every(
        (k) => typeof a[k] === 'string' && a[k] !== '' && a[k] === b[k],
      ) &&
      ['from_ns', 'at_ns', 'until_ns'].every((k) => /^[0-9]{19}$/.test(a[k])) &&
      a.from_ns <= a.at_ns &&
      a.at_ns < a.until_ns
    );
  }

  function context(selection) {
    rows('context', [
      ['root', 'Deployment UID', selection.root_uid],
      ['replica', 'ReplicaSet UID', selection.replica_set_uid],
      ['uid', 'Pod UID', selection.pod_uid],
      ['from', '起点 · UTC', utc(selection.from_ns)],
      ['at', '事件时刻', utc(selection.at_ns)],
      ['until', '终点 · UTC', utc(selection.until_ns)],
    ]);
  }

  function clear(view, site, heading) {
    generation++;
    article.dataset.view = view;
    $('site').textContent = site;
    $('heading').textContent = heading;
    for (const id of ['context', 'detail', 'actions', 'message'])
      $(id).replaceChildren();
  }

  function select(item) {
    active = item;
    for (const c of ['a', 'b'])
      $(c).setAttribute('aria-pressed', String(c === active.cluster));
    $('windows').replaceChildren();
    for (const o of fixture.objects.filter(
      (o) => o.cluster === active.cluster,
    )) {
      const entry = button('w-' + o.case, '', () => select(o));
      entry.setAttribute('aria-pressed', String(o === item));
      const time = element('code', utc(o.selection.at_ns).slice(11, 23));
      const suffix = element('span', ' · ' + o.selection.pod_uid.slice(0, 8));
      suffix.className = 'tiny';
      time.append(suffix);
      entry.append(element('strong', titles[o.case]), time);
      $('windows').append(entry);
    }
    workload();
  }

  function workload(notice = '') {
    const q = active.selection;
    const off = $('preset').value === 'off';
    clear(
      'workload',
      '集群 ' + active.cluster.toUpperCase(),
      active.pod + ' / ' + q.container,
    );
    context(q);
    rows('detail', [
      ['ns', '命名空间', q.namespace],
      ['registration', '集群登记', q.registration],
      ['binding', '绑定版本', q.revision],
    ]);
    const local = button('local', '单站核对', () => {
      const observed = [
        q.root_uid,
        q.replica_set_uid,
        q.pod_uid,
        utc(q.from_ns),
        utc(q.at_ns),
        utc(q.until_ns),
      ];
      const valid = ['root', 'replica', 'uid', 'from', 'at', 'until'].every(
        (id, i) => $(id).textContent === observed[i],
      );
      $('message').textContent =
        valid &&
        fixture.objects.filter((o) => same(o.selection, q)).length === 1
          ? titles[active.case] +
            ' · 已核对本地快照中的控制者、Pod 和观察窗口。'
          : '快照与所选记录不一致或记录不唯一。';
    });
    const open = button('open', '打开主机证据', request);
    open.disabled = off;
    open.className = 'primary';
    $('actions').append(local, open);
    $('message').textContent =
      notice ||
      (off ? '联动已关闭。可独立查看本地记录。' : '只核对所选对象和时间窗。');
  }

  function request() {
    const mode = $('preset').value;
    if (mode === 'off' || $('open').disabled) return;
    const token = ++generation;
    const origin = { ...active.selection };
    $('open').disabled = true;
    $('message').textContent = '正在核对两端记录…';
    setTimeout(
      () => {
        if (token !== generation) return;
        const matches = fixture.replies.filter((r) =>
          same(r.selection, origin),
        );
        if (
          !['allowed', 'slow', 'back-revoke', 'back-rebuild'].includes(mode) ||
          matches.length !== 1 ||
          !same(active.selection, origin)
        ) {
          workload(unavailable);
          return;
        }
        const reply = matches[0];
        clear('host', 'Manage', '主机证据 · ' + reply.evidence);
        context(reply.selection);
        rows('detail', [
          ['host', '主机代号', reply.host],
          ['instance', '容器实例', reply.instance],
          ['delta', '节流周期增量', String(reply.delta)],
        ]);
        const back = button('back', '返回原工作负载', () => {
          const sources = fixture.objects.filter((o) =>
            same(o.selection, origin),
          );
          if (
            mode === 'back-revoke' ||
            mode === 'back-rebuild' ||
            sources.length !== 1 ||
            sources[0] !== active
          ) {
            clear('blocked', 'KuBuddy', '无法返回原对象');
            $('windows').replaceChildren();
            $('message').textContent =
              '原上下文已清除。请重新选择获准的工作负载。';
          } else {
            workload('已重新核对原对象与时间窗。');
          }
          $('heading').focus();
        });
        back.className = 'primary';
        $('actions').append(back);
        $('message').textContent =
          '按事件时刻匹配。此处的节流计数不能单独证明故障原因。';
        $('heading').focus();
      },
      mode === 'slow' ? 500 : 0,
    );
  }

  for (const name of fixture.denied)
    $('denied').append(new Option(reasons[name], name));
  for (const c of ['a', 'b'])
    $(c).onclick = () => select(fixture.objects.find((o) => o.cluster === c));
  $('preset').onchange = () => select(active);
  select(active);
})();
