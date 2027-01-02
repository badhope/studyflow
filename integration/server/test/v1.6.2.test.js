'use strict';
// v1.6.2 回归：v1.6.0 路由拆分漏 require('crypto') 导致 ai/notify/wrongbook 三个模块运行时报错
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const repo = path.resolve(__dirname, '..', '..', '..');
const srcDir = path.join(repo, 'integration', 'server', 'src');

test('v1.6.2 服务端所有使用 crypto 哈希/随机能力的源码都必须显式 require', () => {
  const files = fs.readdirSync(srcDir).filter((f) => f.endsWith('.js'));
  const offenders = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(srcDir, f), 'utf8');
    if (/\bcrypto\.(createHash|randomBytes|randomInt|createHmac|constants)\b/.test(src) && !/require\(['"](?:node:)?crypto['"]\)/.test(src)) offenders.push(f);
  }
  assert.deepEqual(offenders, [], `以下模块使用了 crypto 但未显式 require：${offenders.join(', ')}`);
  for (const f of ['ai-routes.js', 'notify-routes.js', 'wrongbook-routes.js']) {
    const src = fs.readFileSync(path.join(srcDir, f), 'utf8');
    assert.ok(/^const crypto = require\('crypto'\);$/m.test(src), `${f} 顶部未 require crypto`);
  }
});

test('v1.6.2 ESLint 禁用 Node 全局 crypto，防止再漏 require', () => {
  const cfg = fs.readFileSync(path.join(repo, 'eslint.config.mjs'), 'utf8');
  assert.ok(cfg.includes("crypto: 'off'"));
});

test('v1.6.2 版本全链路：1.6.2、SW 缓存与 Android 1602', () => {
  const read = (...p) => fs.readFileSync(path.join(repo, ...p), 'utf8');
  assert.equal(JSON.parse(read('integration/server/package.json')).version, '1.7.0');
  assert.equal(JSON.parse(read('apps/ai-engine/package.json')).version, '1.7.0');
  assert.ok(read('apps/ai-engine/src/server.js').includes("ENGINE_VERSION = '1.7.0'"));
  assert.ok(read('integration/web/sw.js').includes('studyflow-v1.7.0-1'));
  assert.ok(read('scripts/studyflow-healthcheck.sh').includes('STUDYFLOW_EXPECT_VERSION:-1.7.0'));
  assert.ok(read('android/AndroidManifest.xml').includes('android:versionCode="1700"') && read('android/AndroidManifest.xml').includes('android:versionName="1.7.0"'));
});
