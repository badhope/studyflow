#!/usr/bin/env node
'use strict';
// v1.3.0 启动冒烟：逐个 require 服务端模块，校验关键工厂导出，防止部署期 require 写法错误
const fs = require('fs');
const path = require('path');
const srcDir = path.resolve(__dirname, '..', 'integration', 'server', 'src');
const files = fs.readdirSync(srcDir).filter((f) => f.endsWith('.js') && f !== 'index.js').sort();
const expected = {
  'schema.js': ['createSchema'],
  'session.js': ['createSession'],
  'v12-files.js': ['createV12Files'],
  'v12-routes.js': ['registerV12Routes'],
  'ai-routes.js': ['registerAiRoutes'],
  'notify-routes.js': ['registerNotifyRoutes'],
  'recap-routes.js': ['registerRecapRoutes'],
  'wrongbook-routes.js': ['registerWrongbookRoutes'],
  'virus-scan.js': ['scanAttachment', 'clamavHealth'],
  'question-utils.js': ['normalizeQuestionItem', 'examLocalAutoCorrect', 'questionTypeCounts'],
};
let n = 0;
for (const f of files) {
  const mod = require(path.join(srcDir, f));
  if (!mod || typeof mod !== 'object') throw new Error(`${f} 未导出对象`);
  for (const fn of expected[f] || []) {
    if (typeof mod[fn] !== 'function') throw new Error(`${f} 缺少导出函数 ${fn}`);
  }
  n += 1;
}
console.log(`smoke-modules: ${n} 个模块 require 与工厂导出校验通过`);
