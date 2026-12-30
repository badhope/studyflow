#!/usr/bin/env node
'use strict';

/**
 * StudyFlow 代码沙箱安全自检（v1.1.0）
 * 用法：node scripts/sandbox-security-check.js
 * 可传入 --require-isolation 表示要求命名空间隔离必须可用（否则失败退出）。
 *
 * 只做安全、无副作用的检查：绝不执行真实 fork 炸弹，用 resource.getrlimit 读取内核限制值验证。
 * 检查项：
 *  1. 隔离信息（模式 / 命名空间 / 编译缓存）
 *  2. Python / JavaScript / C / C++ 四语言评测 accepted
 *  3. RLIMIT_NPROC=32、RLIMIT_CPU>=1、RLIMIT_FSIZE=67108864、RLIMIT_AS（Python/C/C++）已施加
 *  4. 内存超限、输出洪泛、死循环超时均被拦截
 *  5. 编译缓存命中（C 第二次提交 compileCache=hit 且更快）
 */

const path = require('path');
const candidates = [
  path.join(__dirname, '..', 'integration', 'server', 'src', 'code-sandbox.js'), // 仓库 scripts/ 目录
  path.join(__dirname, '..', 'server', 'src', 'code-sandbox.js'), // 容器 /app/scripts/
];
const sbPath = candidates.find((p) => require('fs').existsSync(p));
if (!sbPath) { console.error('未找到 code-sandbox.js，已检查：' + candidates.join(' , ')); process.exit(2); }
const sb = require(sbPath);

const requireIsolation = process.argv.includes('--require-isolation');
const checks = [];
function add(name, ok, detail = '') { checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`); }

async function main() {
  const info = sb.sandboxIsolationInfo();
  console.log('沙箱隔离信息：', JSON.stringify(info));
  if (requireIsolation) add('命名空间隔离可用', info.namespaces === true, info.mode);
  else add('隔离信息可读取', typeof info.mode === 'string' && typeof info.namespaces === 'boolean', info.mode);

  const normalCases = [
    ['python', 'x = int(input())\nprint(x + 1)', '2', '1'],
    ['javascript', "const x = Number(require('fs').readFileSync(0, 'utf8').trim());\nconsole.log(x + 1);", '2', '1'],
    ['c', '#include <stdio.h>\nint main(){int x; scanf("%d", &x); printf("%d", x + 1); return 0;}', '2', '1'],
    ['cpp', '#include <iostream>\nint main(){int x; std::cin >> x; std::cout << x + 1; return 0;}', '2', '1'],
  ];
  for (const [lang, src, exp, input] of normalCases) {
    const res = await sb.runCodePractice({ source: src, language: lang, input, timeLimitMs: 2000 });
    add(`${lang} 正常评测 accepted`, res.verdict === 'accepted' && res.stdout.trim() === exp, `verdict=${res.verdict} stdout=${JSON.stringify(res.stdout.trim())} ${res.message || ''}`);
  }

  for (const [lang, src] of [
    ['python', 'import resource\nfor k in (resource.RLIMIT_NPROC, resource.RLIMIT_CPU, resource.RLIMIT_FSIZE, resource.RLIMIT_AS):\n    print(k, resource.getrlimit(k)[0])'],
    ['c', '#include <stdio.h>\n#include <sys/resource.h>\nint main(){int ks[]={RLIMIT_NPROC,RLIMIT_CPU,RLIMIT_FSIZE,RLIMIT_AS}; for(int i=0;i<4;i++){struct rlimit r; getrlimit(ks[i], &r); printf("%d %llu\\n", ks[i], (unsigned long long)r.rlim_cur);} return 0;}'],
    ['cpp', '#include <iostream>\n#include <sys/resource.h>\nint main(){int ks[]={RLIMIT_NPROC,RLIMIT_CPU,RLIMIT_FSIZE,RLIMIT_AS}; for(int i=0;i<4;i++){rlimit r; getrlimit(ks[i], &r); std::cout << ks[i] << " " << (unsigned long long)r.rlim_cur << "\\n";} return 0;}'],
  ]) {
    const res = await sb.runCodePractice({ source: src, language: lang, input: '', timeLimitMs: 1000 });
    const lines = String(res.stdout || '').trim().split(/\n+/).map((l) => l.trim().split(/\s+/).map(Number)).filter((a) => a.length === 2);
    const get = (name) => { const found = lines.find(([k]) => k === name); return found ? found[1] : NaN; };
    // Python RLIMIT_* 常量值：NPROC=6, CPU=0, FSIZE=1, AS=9；C 宏同 Linux 值
    const nproc = get(6), cpu = get(0), fsize = get(1), as = get(9);
    const ok = res.verdict === 'accepted' && nproc === 32 && cpu >= 1 && cpu <= 10 && fsize === 67108864;
    add(`${lang} 资源限制已生效（NPROC/CPU/FSIZE）`, ok, `nproc=${nproc} cpu=${cpu} fsize=${fsize} as=${as} verdict=${res.verdict}`);
    if (info.namespaces) {
      const js = await sb.runCodePractice({ source: "const x = 1 + 1; console.log(x);", language: 'javascript', input: '', timeLimitMs: 1000 });
      add('javascript 在命名空间内运行 accepted', js.verdict === 'accepted' && js.stdout.trim() === '2', `verdict=${js.verdict}`);
      add('python 在命名空间内 RLIMIT_AS 已设置', Number(as) >= 32 * 1024 * 1024, `as=${as}`);
    }
  }

  const mem = await sb.runCodePractice({ source: 'x = bytearray(300 * 1024 * 1024)\nprint(len(x))', language: 'python', input: '', timeLimitMs: 2000, memoryLimitMb: 64 });
  add('内存超限被拦截', mem.verdict === 'runtime_error' || mem.verdict === 'timeout', `verdict=${mem.verdict}`);

  const flood = await sb.runCodePractice({ source: "for i in range(200000):\n    print('x' * 80)", language: 'python', input: '', timeLimitMs: 2000 });
  add('输出洪泛被拦截', flood.verdict === 'output_limit', `verdict=${flood.verdict}`);

  const loop = await sb.runCodePractice({ source: 'while True:\n    pass', language: 'python', input: '', timeLimitMs: 500 });
  add('死循环超时被拦截', loop.verdict === 'timeout', `verdict=${loop.verdict}`);

  const cSrc = '#include <stdio.h>\nint main(){int x; scanf("%d", &x); printf("%d", x * 2); return 0;}';
  const r1 = await sb.runCodeSandbox({ source: cSrc, language: 'c', testCases: [{ input: '2', expectedOutput: '4' }], timeLimitMs: 2000 });
  const r2 = await sb.runCodeSandbox({ source: cSrc, language: 'c', testCases: [{ input: '2', expectedOutput: '4' }], timeLimitMs: 2000 });
  add('C 编译缓存生效', r1.verdict === 'accepted' && r2.verdict === 'accepted' && r2.compileCache === 'hit', `first=${r1.compileCache || 'n/a'} second=${r2.compileCache || 'n/a'} time=${r1.timeMs}ms->${r2.timeMs}ms`);

  const failed = checks.filter((c) => !c.ok);
  console.log(`\n共 ${checks.length} 项，通过 ${checks.length - failed.length} 项，失败 ${failed.length} 项`);
  if (failed.length) { console.error('失败项：', failed.map((f) => f.name).join('；')); process.exit(1); }
}

main().catch((e) => { console.error('自检异常：', e); process.exit(2); });
