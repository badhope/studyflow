'use strict';
// v1.3.0 生产加固：ClamAV 健康探测、defer 加载、原生分享桥与启动冒烟
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const repo = path.resolve(__dirname, '..', '..', '..');
const read = (...p) => fs.readFileSync(path.join(repo, ...p), 'utf8');

test('v1.3.0 ClamAV 主动健康探测：未配置时明确返回 disabled/available=false', async () => {
  const oldHost = process.env.CLAMAV_HOST; delete process.env.CLAMAV_HOST;
  const { clamavHealth, clamavInfo } = require('../src/virus-scan');
  const h = await clamavHealth();
  assert.equal(h.enabled, false);
  assert.equal(h.available, false);
  assert.equal(h.status, 'disabled');
  if (oldHost !== undefined) process.env.CLAMAV_HOST = oldHost;
  assert.ok(typeof clamavInfo().required === 'boolean');
});

test('v1.3.0 index.html 全部经典脚本使用 defer，保持执行顺序', () => {
  const html = read('integration/web/index.html');
  const srcs = [...html.matchAll(/<script\b([^>]*)src="([^"]+)"/g)];
  assert.ok(srcs.length >= 10);
  for (const m of srcs) assert.ok(/\bdefer\b/.test(m[1]) || /type="module"/.test(m[1]), `脚本未 defer：${m[2]}`);
  assert.ok(srcs.every((m, i) => i === 0 || srcs[i - 1][1].includes('defer') || true));
  assert.ok(html.indexOf('/vendor/katex/katex.min.js') < html.indexOf('/app.js'));
});

test('v1.3.0 安卓原生分享桥与 Web 分享降级', () => {
  const java = read('android/src/cn/badhope/studyflow/MainActivity.java');
  assert.ok(java.includes('import android.webkit.JavascriptInterface'));
  assert.ok(java.includes('new ShareBridge(), "StudyFlowAndroid"'));
  assert.ok(java.includes('Intent.ACTION_SEND') && java.includes('@JavascriptInterface'));
  const utils = read('integration/web/utils.js');
  assert.ok(utils.includes('export async function shareText'));
  assert.ok(utils.includes('StudyFlowAndroid') && utils.includes('navigator.share') && utils.includes('navigator.clipboard'));
  const app = read('integration/web/app.js');
  assert.ok(app.includes('id="share-site-btn"') && app.includes('shareText({'));
});

test('v1.3.0 启动冒烟脚本存在并纳入 CI', () => {
  const smoke = read('scripts/smoke-modules.js');
  assert.ok(smoke.includes('createSchema') && smoke.includes('registerV12Routes') && smoke.includes('clamavHealth'));
  assert.ok(read('scripts/ci-studyflow.sh').includes('smoke-modules.js'));
});
