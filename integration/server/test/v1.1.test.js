const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const web = (f) => path.join(root, '..', 'web', f);
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');

test('A5 网络层配置器：形状推导、参数量、显存估算与层操作', async () => {
  const m = await import(web('arch-estimator.js'));
  const cfg = m.cloneArchConfig(m.DEFAULT_ARCH_CONFIG);
  const est = m.estimateArchitecture(cfg);
  assert.equal(est.ok, true);
  assert.equal(m.shapeLabel(est.outShape), '[8, 10]');
  assert.ok(est.params > 1000000 && est.params < 200000000);
  assert.ok(est.flopsPerSample > 0);
  assert.ok(est.totalGB > 0.05 && est.totalGB < 10);
  assert.ok(est.contributions.length >= 4);
  assert.ok(est.fitCandidates.some((c) => c.gb === 8));
  assert.ok(est.recommendedGb >= 8);
  assert.ok(est.suggestions.some((s) => s.includes('AMP')));
  // AMP 参数量不变，显存更小
  cfg.precision = 'amp'; const amp = m.estimateArchitecture(cfg); cfg.precision = 'fp32';
  assert.equal(amp.params, est.params);
  assert.ok(amp.totalBytes < est.totalBytes);
  // 形状错误：输出维度大于输入特征
  const bad = m.cloneArchConfig(m.DEFAULT_ARCH_CONFIG);
  bad.input = { kind: 'vector', batch: 4, features: 16 };
  bad.layers = [{ type: 'conv', outChannels: 8, kernel: 3, stride: 1, padding: 1 }];
  const badEst = m.estimateArchitecture(bad);
  assert.equal(badEst.ok, false);
  assert.ok(badEst.errors.length >= 1);
  // 层操作
  let added = m.addArchLayer([], 'conv'); assert.equal(added.ok, true);
  let layers = m.addArchLayer(added.layers, 'linear').layers;
  assert.equal(layers.length, 2);
  layers = m.moveArchLayer(layers, 1, -1);
  assert.equal(layers[0].type, 'linear');
  layers = m.removeArchLayer(layers, 0);
  assert.equal(layers.length, 1);
  // 序列 + 注意力
  const seq = m.estimateArchitecture({ input: { kind: 'sequence', batch: 2, seqLen: 16, hidden: 32 }, layers: [{ type: 'attention', numHeads: 4, bias: true }, { type: 'linear', outFeatures: 2 }] });
  assert.equal(seq.ok, true);
  assert.equal(m.shapeLabel(seq.outShape), '[2, 16, 2]');
});

test('D4 随堂测验题序乱序：确定、可复现、按用户与次数区分', () => {
  const { deterministicShuffle, quizQuestionDisplayOrder } = require('../src/quiz-order');
  const a = Array.from({ length: 8 }, (_, i) => i);
  const s1 = deterministicShuffle(8, 'seed-1');
  assert.deepEqual([...s1].sort((x, y) => x - y), a, '乱序必须是排列');
  assert.notDeepEqual(s1, a, '不应与原顺序完全相同');
  assert.deepEqual(deterministicShuffle(8, 'seed-1'), s1, '同种子结果稳定');
  assert.notDeepEqual(deterministicShuffle(8, 'seed-2'), s1, '不同种子应不同');
  const q1 = quizQuestionDisplayOrder('quiz1', 'u1', 1, 8);
  const q2 = quizQuestionDisplayOrder('quiz1', 'u1', 2, 8);
  const q3 = quizQuestionDisplayOrder('quiz1', 'u2', 1, 8);
  assert.deepEqual([...q1].sort((x, y) => x - y), a);
  assert.notDeepEqual(q1, q2, '同一学员不同次尝试题序应不同');
  assert.notDeepEqual(q1, q3, '不同学员题序应不同');
});

test('E4 签到防代签：手势挑战表、原子消费、定位异常事件与前端计数', () => {
  const src = read('src', 'index.js');
  for (const marker of [
    'integration_signin_challenge', '/api/student/signins/:id/gesture-challenge',
    'GESTURE_WINDOW_SEC', 'challenge_expired', 'challenge_used', 'used_at IS NULL',
    'signin_location_reject', 'out_of_range', 'anomalyRejects', 'gestureMs',
  ]) assert.ok(src.includes(marker), `缺少 ${marker}`);
  const app = read('..', 'web', 'app.js');
  for (const marker of ['gesture-challenge', 'signin-anomaly-tip', 'challengeToken', 'signin-gesture-random', 'out_of_range']) assert.ok(app.includes(marker), `前端缺少 ${marker}`);
});

test('F1 附件对象存储：驱动选择、key 规范化、S3 分片与扫描/预览路由', () => {
  const prev = { ...process.env };
  try {
    delete process.env.FILE_STORAGE_DRIVER; delete process.env.S3_ENDPOINT; delete process.env.S3_PUBLIC_ENDPOINT; delete process.env.S3_ACCESS_KEY; delete process.env.S3_SECRET_KEY;
    const fsMod = require('../src/file-storage');
    assert.equal(fsMod.storageConfig().driver, 'local');
    process.env.S3_ENDPOINT = 'http://s3:9000/'; process.env.S3_ACCESS_KEY = 'ak'; process.env.S3_SECRET_KEY = 'sk'; process.env.S3_BUCKET = 'playedu';
    const c = fsMod.storageConfig();
    assert.equal(c.driver, 's3'); assert.equal(c.endpoint, 'http://s3:9000'); assert.equal(c.forcePathStyle, true);
    assert.equal(fsMod.fileKey('../../evil name.png'), 'studyflow/files/evil name.png');
    process.env.FILE_STORAGE_DRIVER = 'local';
    assert.equal(fsMod.storageConfig().driver, 'local');
    assert.equal(fsMod.storageInfo().driver, 'local');
  } finally { process.env = prev; }

  const vs = require('../src/virus-scan');
  assert.equal(vs.heuristicScan(Buffer.from('hello world'), 'notes.txt').ok, true);
  assert.equal(vs.heuristicScan(Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'), 'x.txt').ok, false);
  assert.equal(vs.heuristicScan(Buffer.from([0x4d, 0x5a, 0x90, 0x00]), 'a.bin').ok, false);
  assert.equal(vs.heuristicScan(Buffer.from([0x7f, 0x45, 0x4c, 0x46]), 'a.bin').ok, false);
  assert.equal(vs.heuristicScan(Buffer.from('alert(1)'), 'page.html').ok, false);
  assert.equal(vs.clamavInfo().enabled, false);

  const src = read('src', 'index.js');
  for (const marker of ['streamStoredFile', 'classStorageUsedBytes', 'uploadLimiter', 'storage_driver', 'storageInfo', '/api/files/:id/preview']) assert.ok(src.includes(marker), `缺少 ${marker}`);
  const mig = read('..', '..', 'scripts', 'migrate-files-to-s3.js');
  for (const marker of ['--dry-run', '--verify', '--rollback', 'storage_driver', 'uploadLocalFileToS3']) assert.ok(mig.includes(marker), `迁移脚本缺少 ${marker}`);
  const app = read('..', 'web', 'app.js');
  assert.ok(app.includes('apiUploadRetry') && app.includes('file-chip-row') && app.includes('file-preview-btn'));
});

test('G2 Web Push：静音时段跨午夜、通知中心与订阅/偏好 API', () => {
  const { inQuietHours } = require('../src/push-service');
  // 北京时间 = UTC+8
  assert.equal(inQuietHours({ quiet_enabled: 1, quiet_start: 22, quiet_end: 8 }, new Date('2026-01-01T15:30:00Z')), true, '北京 23:30 应在静音');
  assert.equal(inQuietHours({ quiet_enabled: 1, quiet_start: 22, quiet_end: 8 }, new Date('2026-01-01T23:00:00Z')), true, '北京 07:00 应在静音');
  assert.equal(inQuietHours({ quiet_enabled: 1, quiet_start: 22, quiet_end: 8 }, new Date('2026-01-01T01:00:00Z')), false, '北京 09:00 不应静音');
  assert.equal(inQuietHours({ quiet_enabled: 0, quiet_start: 22, quiet_end: 8 }, new Date('2026-01-01T15:30:00Z')), false, '关闭静音后不生效');
  assert.equal(inQuietHours({ quiet_enabled: 1, quiet_start: 8, quiet_end: 8 }, new Date('2026-01-01T15:30:00Z')), false, '起止相同视为关闭');
  assert.equal(inQuietHours({ quiet_enabled: 1, quiet_start: 12, quiet_end: 14 }, new Date('2026-01-01T05:00:00Z')), true, '北京 13:00 白天静音');
  assert.equal(inQuietHours({ quiet_enabled: 1, quiet_start: 12, quiet_end: 14 }, new Date('2026-01-01T07:00:00Z')), false, '北京 15:00 已过静音');

  const src = fs.readdirSync(path.join(__dirname, '..', 'src')).filter((f) => f.endsWith('.js')).map((f) => read('src', f)).join('\n') + read('src', 'schema.js');
  for (const marker of [
    'integration_push_subscription', 'integration_notification_pref', 'integration_notification_state', 'integration_push_log',
    '/api/notifications/read', '/api/push/public-key', '/api/push/status', '/api/push/subscribe', '/api/push/unsubscribe', '/api/push/prefs', '/api/push/test',
    'runPushScheduler', 'sendPushToUsers', 'claimDedupe',
  ]) assert.ok(src.includes(marker), `缺少 ${marker}`);
  const sw = read('..', 'web', 'sw.js');
  assert.ok(sw.includes("addEventListener('push'") && sw.includes("addEventListener('notificationclick'") && sw.includes('showNotification'));
  const app = read('..', 'web', 'app.js');
  for (const marker of ['openNotifCenter', 'loadPush', 'pushManager.subscribe', 'notif-push-panel', 'push-pref-save', '/api/push/status']) assert.ok(app.includes(marker), `前端缺少 ${marker}`);
});

test('D3 代码沙箱强隔离：命名空间 shell、资源上限与编译缓存接口', () => {
  const sb = require('../src/code-sandbox');
  const info = sb.sandboxIsolationInfo();
  assert.ok(['userns+pid+net+ipc+uts+prlimit', 'bwrap+prlimit', 'prlimit', 'basic'].includes(info.mode));
  assert.equal(typeof info.namespaces, 'boolean');
  assert.ok(sb.CODE_LIMITS.totalMaxMs >= 5000);
  assert.equal(sb.CODE_LIMITS.nprocMax, 32);
  assert.equal(sb.CODE_LIMITS.compileMemoryMb, 1024);
  const shell = sb.buildNamespaceShell({ unshare: '/usr/bin/unshare', setpriv: '/usr/bin/setpriv', prlimit: '/usr/bin/prlimit', sh: '/bin/sh' }, { execPath: '/usr/bin/python3', args: ['-c', 'print(1)'], asMb: 512, cpuSec: 2 });
  assert.ok(shell.includes('-U') && shell.includes('--map-users=0:0:1 --map-users=1:65534:1'));
  assert.ok(shell.includes('-n -p -f -i -u') && shell.includes('setpriv') && shell.includes('--reuid=1') && shell.includes('--no-new-privs'));
  assert.ok(shell.includes('--as=536870912') && shell.includes('--fsize=67108864') && shell.includes('--nproc=32') && shell.includes('--cpu=2'));
  assert.equal(typeof sb.clearCompileCache, 'function');
  const src = read('src', 'code-sandbox.js');
  assert.ok(src.includes('compileCache') && src.includes('totalTimeout') && src.includes('CODE_SANDBOX_REQUIRE_ISOLATION'));
});

test('H4 新课程与 2D 机器学习实验室：课程结构、误解反馈与数学内核', async () => {
  const { BUILTIN_COURSES } = await import(web('builtin-courses.js'));
  const ml = await import(web('ml-labs.js'));
  for (const id of ['ml-basics', 'data-science']) {
    const c = BUILTIN_COURSES.find((x) => x.id === id);
    assert.ok(c, `缺少课程 ${id}`);
    assert.equal(c.lessons.length, 7);
    assert.ok(c.graph && c.graph.nodes.length >= 7 && c.graph.edges.length >= 6);
    assert.ok(ml.countMlLabs(id) >= 1, `${id} 至少 1 个 2D 实验`);
    for (const l of c.lessons) {
      assert.ok(l.quiz.length >= 2, `${id}/${l.title} 至少 2 道自测`);
      assert.ok(l.sections.some((s) => s.code), `${id}/${l.title} 缺少可运行代码`);
      for (const q of l.quiz) {
        assert.equal(q.optionFeedback.length, q.options.length);
        assert.equal(q.optionFeedback[q.answer], '');
        assert.ok(q.hints.length >= 1);
      }
    }
  }
  assert.equal(ml.countMlLabs('ml-basics'), 3);
  assert.equal(ml.countMlLabs('data-science'), 2);
  assert.ok(ml.labsForMlCourse('ml-basics', 1).some((l) => l.key === 'linreg'));
  assert.ok(ml.labsForMlCourse('data-science', 4).some((l) => l.key === 'abtest'));

  const step = ml.linregGradientStep(0, 0, [{ x: -1, y: -1.2 }, { x: 0, y: 0.4 }, { x: 1, y: 2 }], 0.1);
  assert.ok(step.w > 0 && step.b > 0);
  const lg = ml.logregGradientStep(0, 0, 0, [{ x: -1, y: -1, label: 0 }, { x: 1, y: 1, label: 1 }], 0.5);
  assert.equal(lg.accuracy, 1);
  const km = ml.kmeansStep([{ x: -1, y: -1 }, { x: 1, y: 1 }], [{ x: -1.1, y: -1 }, { x: 1, y: 1.1 }, { x: 0.9, y: 1 }]);
  assert.ok(km.inertia < 0.05 && km.centers.length === 2);
  const d = ml.describeDataset([1, 2, 3, 4, 100]);
  assert.equal(d.n, 5); assert.equal(d.mean, 22); assert.equal(d.median, 3);
  const ab = ml.twoProportionTest(1000, 100, 1000, 120);
  assert.ok(ab.pValue > 0.1 && ab.diff > 0.019);
  const abSig = ml.twoProportionTest(5000, 400, 5000, 500);
  assert.equal(abSig.significant, true);
  const app = read('..', 'web', 'app.js');
  assert.ok(app.includes("from './ml-labs.js'") && app.includes('mountMlViz') && app.includes('labsForAnyCourse'));
});
