import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

async function readFixture(url, hash) {
  const script = await readFile(new URL('./fixture.js', url), 'utf8');
  const header = 'const fixture = JSON.parse(String.raw`';
  assert.ok(script.startsWith(header) && script.endsWith('`);\n'));
  const data = script.slice(header.length, -4) + '\n';
  assert.equal(createHash('sha256').update(data).digest('hex'), hash);
  return JSON.parse(data);
}

// Files only. No Vite server, cookies, storage state or external dependencies at runtime.
async function review(url, check) {
  const target = new URL('./index.html', url).href;
  const output = process.env.REVIEW_OUT;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || undefined,
  });
  try {
    const context = await browser.newContext({
      locale: 'zh-CN',
      offline: true,
      serviceWorkers: 'block',
      viewport: { width: 1360, height: 900 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    page.setDefaultNavigationTimeout(90_000);
    const errors = [];
    page.on('request', (r) => {
      if (!r.url().startsWith('file:')) errors.push('external request');
    });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(target);
    const shot = async (name) => {
      assert.equal(page.url(), target);
      assert.deepEqual(errors, []);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        'overflow: ' + name,
      );
      if (output) {
        await mkdir(output, { recursive: true });
        await page.screenshot({
          path: join(output, name + '.png'),
          fullPage: true,
          animations: 'disabled',
        });
      }
    };
    const result = await check(page, shot);
    assert.equal(page.url(), target);
    assert.equal(context.pages().length, 1);
    assert.deepEqual(await context.cookies(), []);
    assert.equal(
      await page.evaluate(() => sessionStorage.length + localStorage.length),
      0,
    );
    assert.deepEqual(errors, []);
    const report =
      JSON.stringify({ browser: browser.version(), ...result }, null, 2) + '\n';
    if (output) await writeFile(join(output, 'report.json'), report);
    console.log(report);
  } finally {
    await browser.close();
  }
}

const data = await readFixture(
  import.meta.url,
  '61cca791e5f9c0496290a7170af3ad4b15587f27491c6f3f75337a04b3662f04',
);
const utc = (ns) =>
  new Date(Number(ns.slice(0, 13)))
    .toISOString()
    .replace('T', ' ')
    .slice(0, 20) + ns.slice(-9);
const digest = (values) =>
  createHash('sha256').update(JSON.stringify(values)).digest('hex');
const screen = ['#root', '#replica', '#uid', '#from', '#at', '#until'];
const ids = data.replies.flatMap((r) => [r.host, r.instance, r.evidence]);

await review(import.meta.url, async (p, shot) => {
  const button = (id) => p.locator('#' + id).click();
  const mode = (name) => p.selectOption('#preset', name);
  const text = (selector) => p.locator(selector).textContent();
  const values = (selectors) => Promise.all(selectors.map(text));
  const clean = async () => {
    const html = await p.locator('body').innerHTML();
    for (const id of ids) assert.equal(html.includes(id), false);
    assert.equal(await p.locator('#host, #instance, #back').count(), 0);
  };
  const inputs = async (o) => {
    const q = o.selection;
    const shown = await values(screen);
    assert.deepEqual(shown, [
      q.root_uid,
      q.replica_set_uid,
      q.pod_uid,
      utc(q.from_ns),
      utc(q.at_ns),
      utc(q.until_ns),
    ]);
    return shown;
  };
  const local = async () => {
    assert.ok(await p.locator('#open').isDisabled());
    await button('local');
    assert.match(await text('#message'), /已核对本地快照/);
    await clean();
  };
  assert.equal(await p.inputValue('#preset'), 'off');
  await local();
  const paths = [];
  await mode('allowed');
  for (const o of data.objects) {
    await button(o.cluster);
    await button('w-' + o.case);
    const origin = await inputs(o);
    assert.equal(await text('#registration'), o.selection.registration);
    assert.equal(await text('#site'), '集群 ' + o.cluster.toUpperCase());
    if (o.case === 'pulse') await shot('workload');
    const matches = data.replies.filter(
      (r) => r.selection.at_ns === o.selection.at_ns,
    );
    assert.equal(matches.length, 1);
    const r = matches[0];
    assert.deepEqual(r.selection, o.selection);
    const start = performance.now();
    await button('open');
    await p.waitForSelector('#back');
    const elapsed = Math.round(performance.now() - start);
    assert.deepEqual(await inputs(o), origin);
    const details = await values(['#host', '#instance', '#delta']);
    assert.deepEqual(details, [r.host, r.instance, String(r.delta)]);
    assert.equal(await text('#heading'), '主机证据 · ' + r.evidence);
    if (o.case === 'pulse') await shot('host');
    const back = performance.now();
    await button('back');
    const returned = await inputs(o);
    assert.deepEqual(returned, origin);
    assert.equal(await text('#registration'), o.selection.registration);
    assert.equal(
      await p.locator('#windows [aria-pressed=true]').getAttribute('id'),
      'w-' + o.case,
    );
    const backMs = Math.round(performance.now() - back);
    await clean();
    paths.push({
      case: o.case,
      cluster: o.cluster,
      evidence: r.evidence,
      at_ns: o.selection.at_ns,
      object: digest(origin),
      result: digest(details),
      returned: digest(returned),
      open_ms: elapsed,
      back_ms: backMs,
    });
  }
  const refused = [];
  await p.evaluate(() => {
    window.unexpected = 0;
    new MutationObserver((changes) => {
      for (const change of changes)
        for (const node of change.addedNodes) {
          if (node.id === 'back' || node.querySelector?.('#instance, #host'))
            window.unexpected++;
        }
    }).observe(document.body, { childList: true, subtree: true });
  });
  const denied = async () => {
    await button('open');
    await p
      .getByRole('status')
      .filter({ hasText: '此处没有可用的主机证据。可继续在集群内核对。' })
      .waitFor();
    await clean();
  };
  for (const reason of data.denied) {
    await mode(reason);
    const start = performance.now();
    await denied();
    refused.push({ reason, ms: Math.round(performance.now() - start) });
  }
  await shot('unavailable');
  // Deliberately corrupt one field at a time, including a single nanosecond.
  await mode('allowed');
  await button('a');
  const keys = Object.keys(data.objects[0].selection);
  for (const k of [...keys, 'duplicate']) {
    await p.evaluate((key) => {
      const r = fixture.replies.find((item) => item.evidence === 'E02');
      window.saved = structuredClone(fixture.replies);
      if (key === 'duplicate') fixture.replies.push(structuredClone(r));
      else if (key.endsWith('_ns'))
        r.selection[key] = String(BigInt(r.selection[key]) + 1n);
      else r.selection[key] += '-other';
    }, k);
    await denied();
    await p.evaluate(() => {
      fixture.replies = window.saved;
    });
  }
  await mode('slow');
  await button('open');
  await button('b');
  await p.waitForTimeout(650);
  await inputs(data.objects[0]);
  await clean();
  await mode('slow');
  await button('open');
  await mode('off');
  await p.waitForTimeout(650);
  await local();
  assert.equal(await p.evaluate(() => window.unexpected), 0);
  for (const name of ['back-revoke', 'back-rebuild']) {
    await mode(name);
    await button('open');
    await button('back');
    await clean();
    assert.equal(await p.locator('#uid, #windows button').count(), 0);
    assert.match(await text('#message'), /已清除/);
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await mode('allowed');
  await button('b');
  await button('w-short');
  await button('open');
  await p.waitForSelector('#back');
  assert.match(await text('#heading'), /E06/);
  await shot('mobile');
  await mode('off');
  await local();
  await shot('off');
  return {
    paths,
    refused,
    altered: keys.concat('duplicate'),
    lateIgnored: 2,
    returnRefused: 2,
    wrong: 0,
    disclosures: 0,
    externalRequests: 0,
  };
});
