// v1.7.0 收尾项回归：Android 前台通知服务、iOS PWA 推送提示、版本链路
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('v1.7.0 版本全链路：package、AI、SW 缓存、健康检查与 Android 1700', () => {
  assert.equal(JSON.parse(read('integration/server/package.json')).version, '1.7.0');
  assert.equal(JSON.parse(read('apps/ai-engine/package.json')).version, '1.7.0');
  assert.ok(read('apps/ai-engine/src/server.js').includes("ENGINE_VERSION = '1.7.0'"));
  assert.ok(read('integration/web/sw.js').includes('studyflow-v1.7.0-1'));
  assert.ok(read('scripts/studyflow-healthcheck.sh').includes('STUDYFLOW_EXPECT_VERSION:-1.7.0'));
  const manifest = read('android/AndroidManifest.xml');
  assert.ok(manifest.includes('android:versionCode="1700"') && manifest.includes('android:versionName="1.7.0"'));
  assert.ok(read('android/build.sh').includes('VERSION:-1.7.0') && read('android/build.sh').includes('VERSION_CODE:-1700'));
});

test('v1.7.0 Android 原生近实时通知：dataSync 前台服务 + 权限 + 20 秒轮询 + 15 分钟兜底', () => {
  const manifest = read('android/AndroidManifest.xml');
  assert.ok(manifest.includes('android:name=".NotifyService"'));
  assert.ok(manifest.includes('android:foregroundServiceType="dataSync"'));
  assert.ok(manifest.includes('android.permission.FOREGROUND_SERVICE"'));
  assert.ok(manifest.includes('android.permission.FOREGROUND_SERVICE_DATA_SYNC"'));
  const svc = read('android/src/cn/badhope/studyflow/NotifyService.java');
  assert.ok(svc.includes('POLL_MS = 20 * 1000L'));
  assert.ok(svc.includes('FOREGROUND_SERVICE_TYPE_DATA_SYNC'));
  assert.ok(svc.includes('onTimeout(int startId, int fgsType)'));
  assert.ok(svc.includes('NativeNotify.poll(NotifyService.this)'));
  const notify = read('android/src/cn/badhope/studyflow/NativeNotify.java');
  assert.ok(notify.includes('INTERVAL_MS = 15 * 60 * 1000L'));
  assert.ok(notify.includes('static void poll(Context ctx)'));
  assert.ok(notify.includes('StudyFlowAndroid/1.7.0'));
  assert.ok(notify.includes('REQUEST_CODE = 1700'));
  const main = read('android/src/cn/badhope/studyflow/MainActivity.java');
  assert.ok(main.includes('NotifyService.start(this)'));
  assert.ok(main.includes('StudyFlowAndroid/1.7.0'));
});

test('v1.7.0 iOS PWA 推送：区分未安装到主屏幕并给出明确指引，SW 保留 push/click 处理', () => {
  const app = read('integration/web/app.js');
  assert.ok(app.includes('iosNeedsInstall'));
  assert.ok(app.includes('添加到主屏幕'));
  assert.ok(app.includes('iOS 16.4+'));
  assert.ok(app.includes('display-mode: standalone'));
  const sw = read('integration/web/sw.js');
  assert.ok(sw.includes("addEventListener('push'"));
  assert.ok(sw.includes("addEventListener('notificationclick'"));
  assert.ok(read('integration/web/index.html').includes('apple-mobile-web-app-capable'));
});

test('v1.7.0 企业微信群机器人通道真实 HTTP 发送（本地模拟群机器人端点）', async () => {
  const http = require('node:http');
  const { sendWeChatWork } = require('../src/notify-channels');
  let got = null;
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      got = { method: req.method, url: req.url, body: JSON.parse(body) };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ errcode: 0, errmsg: 'ok' }));
    });
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;
  try {
    const ok = await sendWeChatWork(
      { title: '学习提醒', body: '待交作业 1 份', url: 'https://study.badhope.top/' },
      { env: { WECHAT_WORK_WEBHOOK_URL: `http://127.0.0.1:${port}/cgi-bin/webhook/send?key=test` } },
    );
    assert.equal(ok.ok, true);
    assert.equal(got.method, 'POST');
    assert.ok(got.url.includes('/cgi-bin/webhook/send?key=test'));
    assert.equal(got.body.msgtype, 'markdown');
    assert.ok(got.body.markdown.content.includes('学习提醒'));
    assert.ok(got.body.markdown.content.includes('待交作业 1 份'));
    assert.ok(got.body.markdown.content.includes('https://study.badhope.top/'));
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});
