'use strict';

/**
 * StudyFlow 编程题代码沙箱（v1.1.0）
 *
 * 隔离层级：
 *  - 命名空间（需容器允许 unshare，生产通过 compose seccomp=unconfined 开启）：
 *    user namespace 把代码进程映射为容器内 nobody（uid 1 -> 外层 65534），失去所有容器权限；
 *    pid / net / ipc / uts 命名空间隔离进程树、网络（仅 loopback，无外网）、IPC 与主机名；
 *    外部再叠加 prlimit：地址空间 / 文件大小 / 句柄数 / CPU 时间 / 进程数（--nproc=32）。
 *  - 无命名空间时退回 prlimit 资源限制 + 临时目录隔离；生产设置 CODE_SANDBOX_REQUIRE_ISOLATION=1
 *    后若命名空间不可用则拒绝评测，而不是静默降级。
 *  - 编译型语言（C/C++）增加按源码 + 编译器指纹的编译缓存（默认 os.tmpdir()/studyflow-compile-cache）。
 *  - 单次评测总时长上限（默认 30s）、单用例超时、输出 64KB 上限；超限杀进程组。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const CODE_LANGUAGES = Object.freeze({
  python: Object.freeze({ id: 'python', label: 'Python 3', file: 'main.py' }),
  javascript: Object.freeze({ id: 'javascript', label: 'JavaScript (Node)', file: 'main.js' }),
  c: Object.freeze({ id: 'c', label: 'C (GCC)', file: 'main.c', compiled: true }),
  cpp: Object.freeze({ id: 'cpp', label: 'C++ (G++)', file: 'main.cpp', compiled: true }),
});

const CODE_LIMITS = Object.freeze({
  testMax: 6,
  sourceMax: 5000,
  ioMax: 2000,
  timeMin: 200,
  timeMax: 5000,
  timeDefault: 2000,
  memoryMin: 32,
  memoryMax: 512,
  memoryDefault: 256,
  compileTimeoutMs: 10000,
  compileMemoryMb: 1024,
  totalMaxMs: 30000,
  outputBytes: 64 * 1024,
  nprocMax: 32,
  compileCacheMaxEntries: 120,
  compileCacheMaxBytes: 64 * 1024 * 1024,
});

function isExecutableFile(p) {
  try {
    const st = fs.statSync(p);
    if (!st.isFile()) return false;
    fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findOnPath(name) {
  if (!name) return null;
  if (name.includes(path.sep)) return isExecutableFile(name) ? name : null;
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir, name);
    if (isExecutableFile(p)) return p;
  }
  return null;
}

function resolveRuntimes() {
  return {
    python: findOnPath(process.env.CODE_SANDBOX_PYTHON || 'python3') || findOnPath('python'),
    node: isExecutableFile(process.execPath) ? process.execPath : findOnPath('node'),
    gcc: findOnPath(process.env.CODE_SANDBOX_GCC || 'gcc'),
    gpp: findOnPath(process.env.CODE_SANDBOX_GPP || 'g++'),
    prlimit: findOnPath('prlimit'),
    bwrap: findOnPath(process.env.CODE_SANDBOX_BWRAP || 'bwrap'),
    unshare: findOnPath(process.env.CODE_SANDBOX_UNSHARE || 'unshare'),
    setpriv: findOnPath(process.env.CODE_SANDBOX_SETPRIV || 'setpriv'),
    sh: findOnPath('sh') || '/bin/sh',
  };
}

function namespacesRequested() {
  return process.env.CODE_SANDBOX_USE_NAMESPACES === '1';
}

function namespacesAvailable(rt = resolveRuntimes()) {
  return !!(namespacesRequested() && rt.unshare && rt.setpriv && rt.prlimit && rt.sh);
}

function sandboxIsolationInfo() {
  const rt = resolveRuntimes();
  const requireIso = process.env.CODE_SANDBOX_REQUIRE_ISOLATION === '1';
  if (namespacesAvailable(rt)) {
    return {
      mode: 'userns+pid+net+ipc+uts+prlimit',
      namespaces: true,
      requireIsolation: requireIso,
      compileCache: !!compileCacheDir(),
      note: '命名空间隔离已启用：代码进程映射为容器内 nobody，独立 PID / 网络 / IPC / UTS 命名空间，无外网；叠加 prlimit 地址空间 / CPU / 文件大小 / 进程数 / 输出限制与总时长上限',
    };
  }
  if (rt.bwrap && process.env.CODE_SANDBOX_USE_BWRAP === '1') {
    return {
      mode: 'bwrap+prlimit', namespaces: true, requireIsolation: requireIso, compileCache: !!compileCacheDir(),
      note: '已配置 bubblewrap（bwrap+prlimit）；部署后请执行 scripts/sandbox-security-check.js 验证可用性',
    };
  }
  return {
    mode: rt.prlimit ? 'prlimit' : 'basic',
    namespaces: false,
    requireIsolation: requireIso,
    compileCache: !!compileCacheDir(),
    note: namespacesRequested()
      ? '已请求命名空间隔离，但容器缺少 unshare / setpriv / prlimit，或容器 seccomp 未允许 unshare；当前退回 prlimit 资源限制模式'
      : '当前未启用命名空间隔离（CODE_SANDBOX_USE_NAMESPACES≠1）；仅使用 prlimit 资源限制 + 临时目录隔离',
  };
}

function runtimeForLanguage(language, rt = resolveRuntimes()) {
  if (language === 'python') return { cmd: rt.python, missing: 'Python 3（python3）' };
  if (language === 'javascript') return { cmd: rt.node, missing: 'Node.js' };
  if (language === 'c') return { cmd: rt.gcc, missing: 'C 编译器（gcc）' };
  if (language === 'cpp') return { cmd: rt.gpp, missing: 'C++ 编译器（g++）' };
  return { cmd: null, missing: '未知语言' };
}

function availableCodeLanguages() {
  const rt = resolveRuntimes();
  return Object.values(CODE_LANGUAGES).map((lang) => {
    const r = runtimeForLanguage(lang.id, rt);
    return { id: lang.id, label: lang.label, available: !!r.cmd, reason: r.cmd ? '' : `服务器未安装 ${r.missing}` };
  });
}

function languageAvailable(language) {
  const lang = CODE_LANGUAGES[language];
  if (!lang) return false;
  return !!runtimeForLanguage(language).cmd;
}

function normalizeOutput(s) {
  return String(s == null ? '' : s)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/^\n+|\n+$/g, '');
}

function shellQuote(value) {
  const s = String(value);
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * 构造带命名空间隔离的 shell 命令字符串。
 * 外层 unshare -U 建立 user namespace：uid 0→0（用于创建后续命名空间），uid 1→65534（nobody）；
 * 内层 unshare -n -p -f -i -u 建立网络 / PID / IPC / UTS 命名空间；
 * 最后 setpriv 降权到 uid 1（外层 nobody）+ no-new-privs，并用 prlimit 限制资源。
 */
function buildNamespaceShell(rt, { execPath, args = [], asMb, cpuSec, nproc = CODE_LIMITS.nprocMax }) {
  const asBytes = Math.max(32, Math.round(asMb)) * 1024 * 1024;
  const prlimitArgs = [
    ...(Number(asMb) > 0 ? [`--as=${asBytes}`] : []), '--fsize=67108864', '--nofile=64', '--core=0', `--cpu=${cpuSec}`, `--nproc=${nproc}`,
    '--', shellQuote(execPath), ...args.map(shellQuote),
  ].join(' ');
  const inner = `exec ${shellQuote(rt.setpriv)} --reuid=1 --regid=1 --clear-groups --no-new-privs ${shellQuote(rt.prlimit)} ${prlimitArgs}`;
  const mid = `exec ${shellQuote(rt.unshare)} -n -p -f -i -u ${shellQuote(rt.sh)} -c ${shellQuote(inner)}`;
  return `${shellQuote(rt.unshare)} -U --map-users=0:0:1 --map-users=1:65534:1 --map-groups=0:0:1 --map-groups=1:65534:1 ${shellQuote(rt.sh)} -c ${shellQuote(mid)}`;
}

function runProcess(cmd, args, { cwd, input = '', timeoutMs = 2000, maxOutput = CODE_LIMITS.outputBytes, env = null } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    let stdout = '';
    let stderr = '';
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timedOut = false;
    let outputLimit = false;
    let settled = false;
    let child;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ stdout, stderr, timeMs: Date.now() - started, timedOut, outputLimit, ...payload });
    };
    const killTree = () => {
      if (!child || !child.pid) return;
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* 进程组可能已退出 */ }
      try { child.kill('SIGKILL'); } catch { /* 已退出 */ }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree();
    }, Math.max(50, timeoutMs));
    try {
      child = spawn(cmd, args, {
        cwd,
        env: env || {
          PATH: process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
          HOME: cwd,
          TMPDIR: cwd,
          LANG: 'C.UTF-8',
          LC_ALL: 'C.UTF-8',
          NODE_NO_WARNINGS: '1',
          PYTHONIOENCODING: 'utf-8',
          PYTHONDONTWRITEBYTECODE: '1',
          OPENBLAS_NUM_THREADS: '1',
          OMP_NUM_THREADS: '1',
          MKL_NUM_THREADS: '1',
          NUMEXPR_NUM_THREADS: '1',
        },
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
    } catch (e) {
      clearTimeout(timer);
      resolve({ stdout: '', stderr: '', timeMs: 0, timedOut: false, outputLimit: false, code: null, signal: null, error: e });
      return;
    }
    const append = (which, chunk) => {
      if (outputLimit) return;
      const buf = Buffer.from(chunk);
      if (which === 'out') {
        stdoutBytes += buf.length;
        if (stdoutBytes > maxOutput) { outputLimit = true; killTree(); return; }
        stdout += buf.toString('utf8');
      } else {
        stderrBytes += buf.length;
        if (stderrBytes > maxOutput) { outputLimit = true; killTree(); return; }
        stderr += buf.toString('utf8');
      }
    };
    child.stdout.on('data', (c) => append('out', c));
    child.stderr.on('data', (c) => append('err', c));
    child.on('error', (e) => finish({ code: null, signal: null, error: e }));
    child.on('close', (code, signal) => finish({ code, signal, error: null }));
    child.stdin.on('error', () => { /* 子进程提前退出时的 EPIPE 忽略 */ });
    try {
      child.stdin.end(input == null ? '' : String(input));
    } catch { /* 忽略 */ }
  });
}

function truncateMessage(s, max = 800) {
  const text = String(s == null ? '' : s).replace(/\r\n?/g, '\n').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/* ---------------- 编译缓存（C/C++） ---------------- */
function compileCacheDir() {
  if (process.env.CODE_SANDBOX_COMPILE_CACHE === '0') return null;
  return process.env.CODE_SANDBOX_COMPILE_CACHE_DIR || path.join(os.tmpdir(), 'studyflow-compile-cache');
}

function compilerFingerprint(compilerPath) {
  try {
    const st = fs.statSync(compilerPath);
    return `${st.size}:${Math.round(st.mtimeMs)}`;
  } catch { return 'unknown'; }
}

function compileCacheKey(language, compilerPath, code) {
  return crypto.createHash('sha256').update(`${language}\n${compilerFingerprint(compilerPath)}\n${code}`).digest('hex');
}

function readCompileCache(key, destPath) {
  const dir = compileCacheDir();
  if (!dir) return false;
  try {
    const src = path.join(dir, `${key}.bin`);
    const st = fs.statSync(src);
    if (!st.isFile() || st.size <= 0) return false;
    fs.copyFileSync(src, destPath);
    fs.chmodSync(destPath, 0o755);
    try { const now = new Date(); fs.utimesSync(src, now, now); } catch { /* ignore */ }
    return true;
  } catch { return false; }
}

function writeCompileCache(key, binaryPath) {
  const dir = compileCacheDir();
  if (!dir) return false;
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    let buf;
    try { buf = fs.readFileSync(binaryPath); } catch { return false; }
    if (!buf.length || buf.length > 16 * 1024 * 1024) return false;
    const target = path.join(dir, `${key}.bin`);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, buf, { mode: 0o700 });
    fs.renameSync(tmp, target);
    pruneCompileCache(dir);
    return true;
  } catch { return false; }
}

function pruneCompileCache(dir) {
  try {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.bin')).map((f) => {
      const p = path.join(dir, f);
      const st = fs.statSync(p);
      return { p, size: st.size, mtime: st.mtimeMs };
    }).sort((a, b) => b.mtime - a.mtime);
    let total = 0;
    files.forEach((f, i) => {
      total += f.size;
      if (i >= CODE_LIMITS.compileCacheMaxEntries || total > CODE_LIMITS.compileCacheMaxBytes) {
        try { fs.unlinkSync(f.p); } catch { /* ignore */ }
      }
    });
  } catch { /* ignore */ }
}

function clearCompileCache() {
  const dir = compileCacheDir();
  if (!dir) return 0;
  let n = 0;
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.bin')) continue;
      try { fs.unlinkSync(path.join(dir, f)); n += 1; } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  return n;
}

/**
 * 执行一次代码题评测。
 * @returns {Promise<{verdict:string, cases:Array, passedCount:number, totalCount:number, timeMs:number, compileError?:string, message?:string}>}
 */
async function runCodeSandbox({ source, language = 'python', testCases = [], timeLimitMs = CODE_LIMITS.timeDefault, memoryLimitMb = CODE_LIMITS.memoryDefault, captureOutput = false } = {}) {
  const lang = CODE_LANGUAGES[language];
  const totalCount = Array.isArray(testCases) ? testCases.length : 0;
  const failBase = (verdict, message) => ({ verdict, cases: [], passedCount: 0, totalCount, timeMs: 0, message });
  if (!lang) return failBase('system_error', '不支持的编程语言');
  const rt = resolveRuntimes();
  const runtime = runtimeForLanguage(language, rt);
  if (!runtime.cmd) return failBase('system_error', `代码沙箱暂不可用：服务器未安装 ${runtime.missing}`);
  const iso = sandboxIsolationInfo();
  if (iso.requireIsolation && !iso.namespaces) {
    return failBase('system_error', '代码沙箱未启用命名空间隔离，按 CODE_SANDBOX_REQUIRE_ISOLATION 策略拒绝评测不可信代码。');
  }
  const useNs = namespacesAvailable(rt);
  const code = String(source == null ? '' : source);
  if (!code.trim()) return failBase('invalid_input', '代码不能为空');
  if (code.length > CODE_LIMITS.sourceMax) return failBase('invalid_input', `代码过长（最多 ${CODE_LIMITS.sourceMax} 字）`);
  if (!totalCount) return failBase('invalid_input', '没有配置测试用例');
  if (totalCount > CODE_LIMITS.testMax) return failBase('invalid_input', `测试用例过多（最多 ${CODE_LIMITS.testMax} 组）`);

  const tl = Math.min(CODE_LIMITS.timeMax, Math.max(CODE_LIMITS.timeMin, Number(timeLimitMs) || CODE_LIMITS.timeDefault));
  const ml = Math.min(CODE_LIMITS.memoryMax, Math.max(CODE_LIMITS.memoryMin, Number(memoryLimitMb) || CODE_LIMITS.memoryDefault));
  const totalMaxMs = Math.max(2000, Math.min(60000, Number(process.env.CODE_SANDBOX_TOTAL_MAX_MS || CODE_LIMITS.totalMaxMs)));
  const root = process.env.CODE_SANDBOX_TMP_DIR || os.tmpdir();
  fs.mkdirSync(root, { recursive: true });
  const dir = fs.mkdtempSync(path.join(root, 'studyflow-code-'));
  if (useNs) { try { fs.chmodSync(dir, 0o777); } catch { /* ignore */ } }
  const sourcePath = path.join(dir, lang.file);
  let execPath = runtime.cmd;
  let execArgs = [];
  const started = Date.now();
  const deadline = started + totalMaxMs;
  let compileCache = null;
  const scrub = (text, max = 800) => truncateMessage(
    String(text == null ? '' : text).split(dir + path.sep).join('').split(dir).join(''), max);
  const runIsolated = (exec, args, { asMb, cpuSec, timeoutMs, input = '', env = null }) => {
    if (useNs) {
      const shell = buildNamespaceShell(rt, { execPath: exec, args, asMb, cpuSec });
      return runProcess(rt.sh, ['-c', shell], { cwd: dir, input, timeoutMs, env });
    }
    if (rt.prlimit && language !== 'javascript') {
      const asBytes = Math.max(32, Math.round(asMb)) * 1024 * 1024;
      const plArgs = [`--as=${asBytes}`, '--fsize=67108864', '--nofile=64', '--core=0', `--cpu=${cpuSec}`, `--nproc=${CODE_LIMITS.nprocMax}`, '--', exec, ...args];
      return runProcess(rt.prlimit, plArgs, { cwd: dir, input, timeoutMs, env });
    }
    return runProcess(exec, args, { cwd: dir, input, timeoutMs, env });
  };
  try {
    await fs.promises.writeFile(sourcePath, code, { encoding: 'utf8', mode: useNs ? 0o644 : 0o600 });
    // 1) 编译型语言先编译（带编译缓存）
    if (lang.compiled) {
      const compilerArgs = language === 'c'
        ? ['-O2', '-std=c11', '-pipe', lang.file, '-o', 'main']
        : ['-O2', '-std=c++17', '-pipe', lang.file, '-o', 'main'];
      const cacheKey = compileCacheKey(language, runtime.cmd, code);
      const dest = path.join(dir, 'main');
      if (readCompileCache(cacheKey, dest)) {
        compileCache = 'hit';
      } else {
        compileCache = compileCacheDir() ? 'miss' : 'off';
        const compCpu = Math.max(2, Math.ceil(CODE_LIMITS.compileTimeoutMs / 1000) + 1);
        const compTimeout = Math.min(CODE_LIMITS.compileTimeoutMs, Math.max(500, deadline - Date.now()));
        const comp = useNs
          ? await runIsolated(runtime.cmd, compilerArgs, { asMb: Math.max(CODE_LIMITS.compileMemoryMb, ml * 2), cpuSec: compCpu, timeoutMs: compTimeout })
          : await runProcess(runtime.cmd, compilerArgs, { cwd: dir, timeoutMs: compTimeout, maxOutput: CODE_LIMITS.outputBytes });
        if (comp.error) {
          return { ...failBase('system_error', `无法启动编译器：${comp.error.message || comp.error}`), timeMs: Date.now() - started, compileCache };
        }
        if (comp.timedOut) {
          return { ...failBase('compile_error', `编译超时（超过 ${Math.round(CODE_LIMITS.compileTimeoutMs / 1000)} 秒）`), timeMs: Date.now() - started, compileCache };
        }
        if (comp.outputLimit) {
          return { ...failBase('compile_error', '编译器输出过多，已终止'), timeMs: Date.now() - started, compileCache };
        }
        if (comp.code !== 0) {
          return { ...failBase('compile_error', scrub(comp.stderr || comp.stdout || `编译器退出码 ${comp.code}`)), timeMs: Date.now() - started, compileCache };
        }
        if (writeCompileCache(cacheKey, dest)) compileCache = 'stored';
        else if (compileCache === 'miss') compileCache = 'miss';
      }
      if (!fs.existsSync(dest)) return { ...failBase('compile_error', '编译未生成可执行文件'), timeMs: Date.now() - started, compileCache };
      execPath = dest;
      execArgs = [];
    } else if (language === 'python') {
      execArgs = ['-I', lang.file];
    } else if (language === 'javascript') {
      execArgs = [`--max-old-space-size=${ml}`, lang.file];
    }

    // 2) 逐组测试用例运行
    const cases = [];
    let passedCount = 0;
    let totalTimeout = false;
    for (let i = 0; i < totalCount; i++) {
      const remaining = deadline - Date.now();
      if (remaining <= 60) {
        totalTimeout = true;
        for (let k = i; k < totalCount; k++) {
          const q = testCases[k] && typeof testCases[k] === 'object' ? testCases[k] : {};
          cases.push({ index: k + 1, status: 'timeout', timeMs: 0, message: `超过单次评测总时长限制（${Math.round(totalMaxMs / 1000)} 秒）`, ...(captureOutput ? { stdout: '', stderr: '' } : {}) });
        }
        break;
      }
      const tc = testCases[i] && typeof testCases[i] === 'object' ? testCases[i] : {};
      const input = String(tc.input == null ? '' : tc.input);
      const expected = String(tc.expectedOutput == null ? (tc.output == null ? '' : tc.output) : tc.expectedOutput);
      const asMb = language === 'javascript' ? 0 : ml;
      const cpuSec = Math.max(1, Math.ceil(tl / 1000) + 1);
      const caseTimeout = Math.min(tl, Math.max(50, remaining));
      const r = await runIsolated(execPath, execArgs.slice(), { asMb, cpuSec, timeoutMs: caseTimeout, input });
      let status = 'passed';
      let message = '';
      if (r.error) {
        status = 'system_error';
        message = truncateMessage(r.error.message || r.error, 200);
      } else if (r.timedOut) {
        status = 'timeout';
        message = remaining < tl ? `超过单次评测总时长限制（${Math.round(totalMaxMs / 1000)} 秒）` : `超过时间限制（${tl} ms）`;
        if (remaining < tl) totalTimeout = true;
      } else if (r.outputLimit) {
        status = 'output_limit';
        message = '输出超过 64KB 限制';
      } else if (r.code !== 0) {
        status = 'runtime_error';
        message = scrub(r.stderr || r.stdout || `程序退出码 ${r.code}${r.signal ? ` / 信号 ${r.signal}` : ''}`, 200);
      } else if (!captureOutput && normalizeOutput(r.stdout) !== normalizeOutput(expected)) {
        status = 'wrong_answer';
      }
      if (status === 'passed') passedCount += 1;
      const item = { index: i + 1, status, timeMs: r.timeMs, ...(message ? { message } : {}) };
      if (captureOutput) {
        item.stdout = scrub(r.stdout, 8000);
        item.stderr = scrub(r.stderr, 8000);
      }
      cases.push(item);
      if (status === 'system_error') {
        return { verdict: 'system_error', cases, passedCount, totalCount, timeMs: Date.now() - started, message, compileCache, isolation: iso.mode };
      }
    }
    let verdict = 'accepted';
    if (passedCount === 0) {
      const first = cases.find((c) => c.status !== 'passed');
      verdict = first ? first.status : 'wrong_answer';
    } else if (passedCount < totalCount) {
      verdict = totalTimeout && cases.some((c) => c.status === 'timeout') ? 'timeout' : 'partial';
    }
    return { verdict, cases, passedCount, totalCount, timeMs: Date.now() - started, compileCache, isolation: iso.mode, ...(totalTimeout ? { totalTimeout: true } : {}) };
  } catch (e) {
    return { ...failBase('system_error', `代码评测服务异常：${truncateMessage(e.message || e, 200)}`), timeMs: Date.now() - started, compileCache, isolation: iso.mode };
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 清理失败不阻塞 */ }
  }
}

/**
 * 运行一段练习代码（不比对测试用例，返回标准输出 / 标准错误）。
 */
async function runCodePractice({ source, language = 'python', input = '', timeLimitMs = CODE_LIMITS.timeDefault, memoryLimitMb = CODE_LIMITS.memoryDefault } = {}) {
  const res = await runCodeSandbox({
    source,
    language,
    testCases: [{ input: String(input == null ? '' : input), expectedOutput: '' }],
    timeLimitMs,
    memoryLimitMb,
    captureOutput: true,
  });
  const c = (res.cases && res.cases[0]) || {};
  return {
    verdict: res.verdict,
    timeMs: res.timeMs,
    stdout: c.stdout || '',
    stderr: c.stderr || '',
    message: res.message || c.message || '',
  };
}

module.exports = {
  CODE_LANGUAGES,
  CODE_LIMITS,
  availableCodeLanguages,
  languageAvailable,
  normalizeOutput,
  runCodeSandbox,
  runCodePractice,
  sandboxIsolationInfo,
  clearCompileCache,
  compileCacheDir,
  buildNamespaceShell,
};
