'use strict';

/**
 * v0.0.28 编程题本地代码沙箱
 *
 * 零第三方依赖：把学员代码写入临时目录，按所选语言编译 / 运行，逐组喂入标准输入、
 * 比对标准输出。限制来源：临时目录隔离、受限环境变量、每组用例独立超时并杀进程组、
 * 输出长度上限；存在 prlimit 时追加地址空间 / 文件大小 / 句柄数 / CPU 时间限制。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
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
  outputBytes: 64 * 1024,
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
  };
}

function sandboxIsolationInfo() {
  const rt = resolveRuntimes();
  const requireIso = process.env.CODE_SANDBOX_REQUIRE_ISOLATION === '1';
  if (rt.bwrap && process.env.CODE_SANDBOX_USE_BWRAP === '1') {
    return { mode: 'bwrap+prlimit', namespaces: true, requireIsolation: requireIso, note: '已启用 bubblewrap 命名空间隔离 + prlimit 资源限制' };
  }
  return {
    mode: rt.prlimit ? 'prlimit' : 'basic', namespaces: false, requireIsolation: requireIso,
    note: rt.bwrap
      ? '检测到 bwrap，但当前容器未授权命名空间（需在部署环境确认可用并设置 CODE_SANDBOX_USE_BWRAP=1）；当前使用 prlimit 资源限制 + 临时目录隔离'
      : '当前环境未安装/未授权 bwrap 命名空间隔离；使用 prlimit 资源限制 + 临时目录隔离，并已限制 CPU / 内存 / 进程数 / 输出大小',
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
          PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
          HOME: cwd,
          TMPDIR: cwd,
          LANG: 'C.UTF-8',
          LC_ALL: 'C.UTF-8',
          NODE_NO_WARNINGS: '1',
          PYTHONIOENCODING: 'utf-8',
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
    return failBase('system_error', '代码沙箱未启用强命名空间隔离（当前仅 prlimit 资源限制），按 CODE_SANDBOX_REQUIRE_ISOLATION 策略拒绝评测不可信代码。');
  }
  const code = String(source == null ? '' : source);
  if (!code.trim()) return failBase('invalid_input', '代码不能为空');
  if (code.length > CODE_LIMITS.sourceMax) return failBase('invalid_input', `代码过长（最多 ${CODE_LIMITS.sourceMax} 字）`);
  if (!totalCount) return failBase('invalid_input', '没有配置测试用例');
  if (totalCount > CODE_LIMITS.testMax) return failBase('invalid_input', `测试用例过多（最多 ${CODE_LIMITS.testMax} 组）`);

  const tl = Math.min(CODE_LIMITS.timeMax, Math.max(CODE_LIMITS.timeMin, Number(timeLimitMs) || CODE_LIMITS.timeDefault));
  const ml = Math.min(CODE_LIMITS.memoryMax, Math.max(CODE_LIMITS.memoryMin, Number(memoryLimitMb) || CODE_LIMITS.memoryDefault));
  const root = process.env.CODE_SANDBOX_TMP_DIR || os.tmpdir();
  fs.mkdirSync(root, { recursive: true });
  const dir = fs.mkdtempSync(path.join(root, 'studyflow-code-'));
  const sourcePath = path.join(dir, lang.file);
  let execPath = runtime.cmd;
  let execArgs = [];
  let usePrlimit = !!rt.prlimit && language !== 'javascript';
  const started = Date.now();
  const scrub = (text, max = 800) => truncateMessage(
    String(text == null ? '' : text).split(dir + path.sep).join('').split(dir).join(''), max);
  try {
    await fs.promises.writeFile(sourcePath, code, { encoding: 'utf8', mode: 0o600 });
    // 1) 编译型语言先编译
    if (lang.compiled) {
      const compilerArgs = language === 'c'
        ? ['-O2', '-std=c11', '-pipe', lang.file, '-o', 'main']
        : ['-O2', '-std=c++17', '-pipe', lang.file, '-o', 'main'];
      const comp = await runProcess(runtime.cmd, compilerArgs, {
        cwd: dir, timeoutMs: CODE_LIMITS.compileTimeoutMs, maxOutput: CODE_LIMITS.outputBytes,
      });
      if (comp.error) {
        return { ...failBase('system_error', `无法启动编译器：${comp.error.message || comp.error}`), timeMs: Date.now() - started };
      }
      if (comp.timedOut) {
        return { ...failBase('compile_error', `编译超时（超过 ${Math.round(CODE_LIMITS.compileTimeoutMs / 1000)} 秒）`), timeMs: Date.now() - started };
      }
      if (comp.outputLimit) {
        return { ...failBase('compile_error', '编译器输出过多，已终止'), timeMs: Date.now() - started };
      }
      if (comp.code !== 0) {
        return { ...failBase('compile_error', scrub(comp.stderr || comp.stdout || `编译器退出码 ${comp.code}`)), timeMs: Date.now() - started };
      }
      execPath = path.join(dir, 'main');
      execArgs = [];
    } else if (language === 'python') {
      execArgs = ['-I', lang.file];
    } else if (language === 'javascript') {
      execArgs = [`--max-old-space-size=${ml}`, lang.file];
    }

    // 2) 逐组测试用例运行
    const cases = [];
    let passedCount = 0;
    for (let i = 0; i < totalCount; i++) {
      const tc = testCases[i] && typeof testCases[i] === 'object' ? testCases[i] : {};
      const input = String(tc.input == null ? '' : tc.input);
      const expected = String(tc.expectedOutput == null ? (tc.output == null ? '' : tc.output) : tc.expectedOutput);
      let cmd = execPath;
      let args = execArgs.slice();
      if (usePrlimit) {
        const asMb = language === 'javascript' ? Math.max(ml * 4, 1024) : ml;
        const cpuSec = Math.max(1, Math.ceil(tl / 1000) + 1);
        args = [
          `--as=${asMb * 1024 * 1024}`, '--fsize=67108864', '--nofile=64', '--core=0', `--cpu=${cpuSec}`, '--nproc=32', '--',
          execPath, ...args,
        ];
        cmd = rt.prlimit;
      }
      const r = await runProcess(cmd, args, { cwd: dir, input, timeoutMs: tl, maxOutput: CODE_LIMITS.outputBytes });
      let status = 'passed';
      let message = '';
      if (r.error) {
        status = 'system_error';
        message = truncateMessage(r.error.message || r.error, 200);
      } else if (r.timedOut) {
        status = 'timeout';
        message = `超过时间限制（${tl} ms）`;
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
        return { verdict: 'system_error', cases, passedCount, totalCount, timeMs: Date.now() - started, message };
      }
    }
    let verdict = 'accepted';
    if (passedCount === 0) {
      const first = cases.find((c) => c.status !== 'passed');
      verdict = first ? first.status : 'wrong_answer';
    } else if (passedCount < totalCount) {
      verdict = 'partial';
    }
    return { verdict, cases, passedCount, totalCount, timeMs: Date.now() - started };
  } catch (e) {
    return { ...failBase('system_error', `代码评测服务异常：${truncateMessage(e.message || e, 200)}`), timeMs: Date.now() - started };
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 清理失败不阻塞 */ }
  }
}

/**
 * 运行一段练习代码（不比对测试用例，返回标准输出 / 标准错误）。
 * 复用同一套临时目录、超时、内存与输出上限保护。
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
};