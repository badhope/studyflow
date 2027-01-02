// 防回归：package-lock 顶层版本需与 package.json 一致，且历史版本号替换不能污染依赖版本/解析地址
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..', '..');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));

test('server/ai-engine 的 package-lock 顶层版本与 package.json 一致', () => {
  for (const dir of ['integration/server', 'apps/ai-engine']) {
    const pkg = readJson(`${dir}/package.json`);
    const lock = readJson(`${dir}/package-lock.json`);
    assert.equal(lock.version, pkg.version, `${dir} lock.version`);
    assert.equal(lock.packages[''].version, pkg.version, `${dir} lock.packages[""].version`);
  }
});

test('npm registry 真实存在的关键传递依赖未被历史版本号替换脚本污染', () => {
  const lock = readJson('integration/server/package-lock.json');
  const pkgs = lock.packages;
  const busboy = pkgs['node_modules/busboy'];
  assert.ok(busboy, 'busboy 条目存在');
  assert.equal(busboy.version, '1.6.0');
  assert.match(busboy.resolved, /busboy-1\.6\.0\.tgz$/);
  assert.equal(pkgs['node_modules/multer'].dependencies.busboy, '^1.6.0');
  const typeIs = pkgs['node_modules/type-is'];
  assert.ok(typeIs, 'type-is 条目存在');
  assert.equal(typeIs.version, '1.6.18');
  assert.match(typeIs.resolved, /type-is-1\.6\.18\.tgz$/);
  const bigInt = pkgs['node_modules/big-integer'];
  assert.ok(bigInt, 'big-integer 条目存在');
  assert.equal(bigInt.version, '1.6.52');
  assert.match(bigInt.resolved, /big-integer-1\.6\.52\.tgz$/);
  assert.equal(pkgs['node_modules/unzipper'].dependencies['big-integer'], '^1.6.17');
});
