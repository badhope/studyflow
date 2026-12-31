'use strict';
// v1.6.0 收尾清零回归测试：路由域拆分 / .xls / 通知渠道 / Android 1.6.0 / iOS PWA / CI
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const repo = path.resolve(__dirname, '..', '..', '..');
const read = (...p) => fs.readFileSync(path.join(repo, ...p), 'utf8');

test('v1.6.0 路由域拆分：index.js 瘦身、四个路由模块与全部路由保留', () => {
  const idx = read('integration/server/src/index.js');
  assert.ok(idx.split('\n').length < 6000, `index.js 仍过大：${idx.split('\n').length} 行`);
  for (const [file, fn] of [['ai-routes.js', 'registerAiRoutes'], ['notify-routes.js', 'registerNotifyRoutes'], ['recap-routes.js', 'registerRecapRoutes'], ['wrongbook-routes.js', 'registerWrongbookRoutes']]) {
    const mod = require(`../src/${file}`);
    assert.equal(typeof mod[fn], 'function', `${file} 缺少 ${fn}`);
    const src = read('integration/server/src', file);
    assert.ok(src.split('\n').length > 100, `${file} 内容异常`);
  }
  const all = ['index.js', 'ai-routes.js', 'notify-routes.js', 'recap-routes.js', 'wrongbook-routes.js'].map((f) => read('integration/server/src', f)).join('\n');
  const routes = all.match(/app\.(get|post|put|delete|patch|use)\(\s*['"`][^'"`]+/g) || [];
  assert.equal(routes.length, 200, `路由数量变化：${routes.length}`);
  assert.ok(!idx.includes("app.post('/api/assistant/chat'"), 'AI 路由仍留在 index.js');
  assert.ok(!idx.includes("app.get('/api/search'"), '搜索/通知路由仍留在 index.js');
  assert.ok(!idx.includes("app.post('/api/teacher/classes/:id/recap'"), '课堂复盘路由仍留在 index.js');
  assert.ok(!idx.includes("app.get('/api/student/wrong-book'"), '错题本路由仍留在 index.js');
  assert.ok(idx.includes("require('./ai-routes')") && idx.includes("require('./notify-routes')") && idx.includes("require('./recap-routes')") && idx.includes("require('./wrongbook-routes')"));
});

test('v1.6.0 旧版 .xls 题库导入：真实 BIFF8 文件解析与界面文案', () => {
  const XLSX = require('@e965/xlsx');
  const { parseXlsObjects } = require('../src/v12-routes');
  const ws = XLSX.utils.aoa_to_sheet([
    ['题型', '题干', '选项', '答案', '解析', '知识点', '难度'],
    ['单选', '旧版 xls 题目：1+1=?', 'A.1|B.2|C.3', 'B', '基础加法', '算术', 'easy'],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '题库');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'biff8' });
  assert.equal(buf.slice(0, 4).toString('hex'), 'd0cf11e0', '测试样本不是 OLE/BIFF .xls');
  const rows = parseXlsObjects(buf);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].type, '单选');
  assert.equal(rows[0].stem, '旧版 xls 题目：1+1=?');
  assert.equal(rows[0].answer, 'B');
  const v12 = read('integration/server/src/v12-routes.js');
  const web = read('integration/web/v12.js');
  assert.ok(v12.includes("if (ext === '.xls')") && !v12.includes('暂不支持旧版 .xls'));
  assert.ok(web.includes('.xls,') && web.includes('支持 xls / xlsx'));
  assert.ok(require('../package.json').dependencies['@e965/xlsx']);
});

test('v1.6.0 微信通知通道（企业微信群机器人）：未配置跳过、成功与失败路径', async () => {
  const { wechatWorkConfig, sendWeChatWork } = require('../src/notify-channels');
  assert.equal(wechatWorkConfig({}).configured, false);
  assert.equal(wechatWorkConfig({ WECHAT_WORK_WEBHOOK_URL: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=x' }).configured, true);
  const skip = await sendWeChatWork({ title: 't', body: 'b' }, { env: {}, fetchImpl: async () => { throw new Error('不应调用'); } });
  assert.equal(skip.skipped, true);
  let captured = null;
  const ok = await sendWeChatWork({ title: '学习提醒', body: '有 2 条待办', url: 'https://study.badhope.top/' }, {
    env: { WECHAT_WORK_WEBHOOK_URL: 'https://example.test/webhook' },
    fetchImpl: async (url, init) => { captured = { url, init, body: JSON.parse(init.body) }; return { ok: true, status: 200, json: async () => ({ errcode: 0, errmsg: 'ok' }) }; },
  });
  assert.equal(ok.ok, true);
  assert.equal(captured.body.msgtype, 'markdown');
  assert.ok(captured.body.markdown.content.includes('学习提醒') && captured.body.markdown.content.includes('https://study.badhope.top/'));
  const bad = await sendWeChatWork({ title: 't', body: 'b' }, {
    env: { WECHAT_WORK_WEBHOOK_URL: 'https://example.test/webhook' },
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ errcode: 93000, errmsg: 'invalid webhook' }) }),
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.error.includes('invalid webhook'));
  const notify = read('integration/server/src/notify-routes.js');
  assert.ok(notify.includes("require('./notify-channels')") && notify.includes('channels: { wechatWork: wechatWorkConfig().configured'));
  const ai = read('integration/server/src/ai-routes.js');
  assert.ok(ai.includes("require('./notify-channels')") && ai.includes('定时学习提醒'), '定时提醒未接入微信通道');
});

test('v1.6.0 Android 1.6.0 壳层：原生通知轮询、下载桥、离线缓存与签名产物一致', () => {
  const manifest = read('android/AndroidManifest.xml');
  assert.ok(manifest.includes('android:versionCode="1600"') && manifest.includes('android:versionName="1.6.0"'));
  assert.ok(manifest.includes('android.permission.POST_NOTIFICATIONS'));
  assert.ok(manifest.includes('android:name=".NativeNotify"'));
  const main = read('android/src/cn/badhope/studyflow/MainActivity.java');
  assert.ok(main.includes('StudyFlowAndroid/1.6.0'));
  for (const marker of ['syncSession()', 'downloadFile(', 'setCacheMode(WebSettings.LOAD_DEFAULT)', 'NativeNotify.schedule(this)', 'data-native-download']) assert.ok(main.includes(marker) || read('integration/web/app.js').includes(marker), `缺少 ${marker}`);
  const native = read('android/src/cn/badhope/studyflow/NativeNotify.java');
  for (const marker of ['/api/notifications', 'AlarmManager', 'INTERVAL_MS = 15 * 60 * 1000L', 'POST_NOTIFICATIONS', 'NotificationChannel']) assert.ok(native.includes(marker), `NativeNotify 缺少 ${marker}`);
  const meta = JSON.parse(read('integration/web/download/version.json'));
  const apk = fs.readFileSync(path.join(repo, 'integration/web/download/studyflow-android.apk'));
  assert.equal(meta.version, '1.6.0');
  assert.equal(meta.versionCode, 1600);
  assert.equal(meta.size, apk.length);
  assert.equal(meta.sha256, crypto.createHash('sha256').update(apk).digest('hex'));
});

test('v1.6.0 iOS PWA 收口与 CI（ESLint + Playwright）', () => {
  const html = read('integration/web/index.html');
  for (const marker of ['viewport-fit=cover', 'apple-mobile-web-app-capable', 'apple-mobile-web-app-status-bar-style', 'apple-touch-icon', 'application-name']) assert.ok(html.includes(marker), `index.html 缺少 ${marker}`);
  const manifest = JSON.parse(read('integration/web/manifest.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.display_override) && manifest.display_override.includes('standalone'));
  const app = read('integration/web/app.js');
  assert.ok(app.includes('添加到主屏幕') && app.includes('iPhone / iPad 请用 Safari'));
  const ci = read('.github/workflows/ci.yml');
  assert.ok(ci.includes('workflow_dispatch') && ci.includes('playwright install --with-deps chromium') && ci.includes('scripts/e2e-studyflow.py'));
  const ciSh = read('scripts/ci-studyflow.sh');
  assert.ok(ciSh.includes('eslint --config eslint.config.mjs') && ciSh.includes('ai-routes.js'));
  assert.ok(fs.existsSync(path.join(repo, 'eslint.config.mjs')));
  const sw = read('integration/web/sw.js');
  assert.ok(sw.includes("studyflow-v1.6.0-1"));
});
