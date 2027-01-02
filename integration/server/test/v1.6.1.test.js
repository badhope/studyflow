'use strict';
// v1.6.2 复检修复回归：Android 会话清理/开机恢复/通知去重、通知中心微信通道展示、通道返回校验
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const repo = path.resolve(__dirname, '..', '..', '..');
const read = (...p) => fs.readFileSync(path.join(repo, ...p), 'utf8');

test('v1.6.2 Android：退出清 Cookie/取消通知、开机与升级后恢复轮询、RTC_WAKEUP 与批次去重', () => {
  const manifest = read('android/AndroidManifest.xml');
  assert.ok(manifest.includes('android:versionCode="1603"') && manifest.includes('android:versionName="1.6.3"'));
  assert.ok(manifest.includes('RECEIVE_BOOT_COMPLETED'));
  assert.ok(manifest.includes('android:name=".BootReceiver"'));
  assert.ok(manifest.includes('android.intent.action.BOOT_COMPLETED') && manifest.includes('android.intent.action.MY_PACKAGE_REPLACED'));
  const boot = read('android/src/cn/badhope/studyflow/BootReceiver.java');
  assert.ok(boot.includes('NativeNotify.ensureChannel(context)') && boot.includes('NativeNotify.schedule(context)'));

  const native = read('android/src/cn/badhope/studyflow/NativeNotify.java');
  assert.ok(native.includes('StudyFlowAndroid/1.6.3'));
  assert.ok(native.includes('AlarmManager.RTC_WAKEUP'));
  assert.ok(native.includes('private static final int REQUEST_CODE = 1603;'));
  for (const marker of ['public static void cancel(Context ctx)', 'remove(KEY_LAST_KEY)', 'if (next.isEmpty()) cancel(ctx);', 'if (code == 401 || code == 403)', 'String signature =', 'ids.append(id)']) {
    assert.ok(native.includes(marker), `NativeNotify 缺少 ${marker}`);
  }

  const main = read('android/src/cn/badhope/studyflow/MainActivity.java');
  assert.ok(main.includes('StudyFlowAndroid/1.6.3'));
  assert.ok(main.includes('NativeNotify.saveCookie(MainActivity.this, CookieManager.getInstance().getCookie(HOME_URL));'), 'onPageFinished 必须无条件同步 Cookie（含空 Cookie）');
  const syncBlock = main.slice(main.indexOf('public void syncSession()'), main.indexOf('public void downloadFile('));
  assert.ok(syncBlock.includes('NativeNotify.saveCookie(MainActivity.this, ck);'));
  assert.ok(!syncBlock.includes('if (ck != null && !ck.trim().isEmpty()) {\n                        NativeNotify.saveCookie'), 'syncSession 不能在 Cookie 为空时跳过清理');
});

test('v1.6.2 通知中心：展示企业微信群通道状态，仅配置微信时也允许测试', () => {
  const app = read('integration/web/app.js');
  for (const marker of ['push-wechat-status', 'wxReady', 'canTest', 'st.channels && st.channels.wechatWork', '企业微信群提醒：未配置', '测试通知已发送到企业微信群']) {
    assert.ok(app.includes(marker), `前端缺少 ${marker}`);
  }
  const btnLine = app.split('\n').find((l) => l.includes('id="push-test-btn"')) || '';
  assert.ok(btnLine.includes("canTest ? '' : 'disabled'"), '测试按钮应同时受 Web Push 订阅或微信通道控制');
});

test('v1.6.2 微信通道：200 非 JSON / 空响应不当作成功', async () => {
  const { sendWeChatWork } = require('../src/notify-channels');
  const env = { WECHAT_WORK_WEBHOOK_URL: 'https://example.test/webhook' };
  const bad = await sendWeChatWork({ title: 't', body: 'b' }, {
    env,
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new Error('not json'); } }),
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.error.includes('格式异常'));
  const empty = await sendWeChatWork({ title: 't', body: 'b' }, {
    env,
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => null }),
  });
  assert.equal(empty.ok, false);
});

test('v1.6.2 版本全链路与 SW 缓存', () => {
  assert.equal(JSON.parse(read('integration/server/package.json')).version, '1.6.3');
  assert.equal(JSON.parse(read('apps/ai-engine/package.json')).version, '1.6.3');
  assert.ok(read('apps/ai-engine/src/server.js').includes("ENGINE_VERSION = '1.6.3'"));
  assert.ok(read('integration/web/sw.js').includes('studyflow-v1.6.3-1'));
  assert.ok(read('scripts/studyflow-healthcheck.sh').includes('STUDYFLOW_EXPECT_VERSION:-1.6.3'));
  assert.ok(read('android/build.sh').includes('VERSION:-1.6.3') && read('android/build.sh').includes('VERSION_CODE:-1603'));
});
