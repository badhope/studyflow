#!/usr/bin/env node
/**
 * 学习不通 · 自研教学薄层服务（integration-hub）
 *
 * 定位：把 PlayEdu（课程 / 视频 / 进度）与 SurveyKing（题库 / 正式考试）粘成一个「学习不通 · AI 学习工作台」。
 * 覆盖：统一账号登录、班级与课程、任务点、课堂互动（签到 / 随机选人 / 分组 / 抢答 / 投票 / 讨论 / 投屏）、
 *       随堂测验、作业与附件、错题本与重练、正式考试（SurveyKing + 本地填空 / 计算 / 代码沙箱 / 人工阅卷）、
 *       学情分析与站内提醒、AI 助手（SSE 代理、StudyFlow 免费模型池、教师动作提案与二次确认）。
 * 边界：与 PlayEdu 同库不同表（integration_* / learn_event），不修改任何上游代码。
 * 运行：node src/index.js（默认 :9705）；环境变量见 deploy/.env.example 与 docs/runbook.md。
 */
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { Readable } = require('stream');
const express = require('express');
const mysql = require('mysql2/promise');
const QRCode = require('qrcode');
const multer = require('multer');
const helmet = require('helmet');
const cookie = require('cookie');
const contentDisposition = require('content-disposition');
const compression = require('compression');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const seedrandom = require('seedrandom');
const { customAlphabet } = require('nanoid');
const sanitizeFilename = require('sanitize-filename');
const mime = require('mime-types');
const { getPreciseDistance } = require('geolib');
const { createParser: createSseParser } = require('eventsource-parser');
const { stringify: csvStringify } = require('csv-stringify/sync');
const archiver = require('archiver');
const { CODE_LANGUAGES, CODE_LIMITS, availableCodeLanguages, languageAvailable, runCodeSandbox, runCodePractice, sandboxIsolationInfo } = require('./code-sandbox');
const { quizQuestionDisplayOrder } = require('./quiz-order');
const { storageConfig, storageInfo, fileKey, putFileObject, getFileObject, deleteFileObject, headFileObject } = require('./file-storage');
const { heuristicScan, scanAttachment, clamavInfo, clamavHealth } = require('./virus-scan');
const { ensureVapid, sendPushToUsers, claimDedupe, inQuietHours } = require('./push-service');
const { mailConfig, sendMail } = require('./mail');
const { searchExternal } = require('./external-search');
const { recognizeImage } = require('./ocr');
const { normalizeImportQuestion, parseQuestionText, questionsToRows } = require('./question-io');
const { registerV12Routes } = require('./v12-routes');
const {
  DEFAULT_COURSE_ID, GUIDANCE_MODES, normalizeTutorConfig, validateTutorConfigInput, rowToTutorConfig,
  COURSES, getCourse, courseOptions, computeTutorSnapshot, resolveFocus, buildStarterQuestions, buildTutorPromptBlock,
} = require('./tutor');
const { retrieveCourseContext } = require('./course-search');
const { composeLearnerMemory, buildLearnerMemoryPrompt } = require('./learner-memory');
const { composeKnowledgeTracing } = require('./knowledge-tracing');
const { composeMasteryPath } = require('./mastery-path');
const { normalizeCourseBlocks, BLOCK_TYPES } = require('./course-blocks');
const { extractResourceText, searchResourceChunks } = require('./resource-rag');
const { normalizeCompetitionQuestion, normalizeSelection, selectionToMask, maskToSelection, isSelectionCorrect } = require('./competition');
const HUB_VERSION = require('../package.json').version;
const SCHEMA_VERSION = '3';
const DEFAULT_SESSION_SECRET = 'studyflow-hub-local-secret-change-me';
dayjs.extend(utc);
const SH_UTC_OFFSET_MIN = 480; // 学习不通按北京时间展示与比较数据库时间

const PORT = Number(process.env.PORT || 9705);
const DB_NAME = process.env.DB_NAME || 'playedu';
const PLAYEDU_API = (process.env.PLAYEDU_API || 'http://127.0.0.1:9898').replace(/\/$/, '');
// 旧版 PlayEdu 课程视频页仅作为已绑定 PlayEdu 课程的外链兜底；主站课程统一走 #/learn 与教师自建课
const LEGACY_PLAYEDU_PC_URL = (process.env.PLAYEDU_PC_URL || 'http://study.localhost:8088').replace(/\/$/, '');
const S3_PUBLIC_ENDPOINT = (process.env.S3_PUBLIC_ENDPOINT || 'http://127.0.0.1:9000').replace(/\/$/, '');
const S3_BUCKET = process.env.S3_BUCKET || 'playedu';
const KKFILEVIEW_PUBLIC_URL = (process.env.KKFILEVIEW_PUBLIC_URL || 'https://preview.study.badhope.top').replace(/\/+$/, '');
const SRS_HTTP_PUBLIC_URL = (process.env.SRS_HTTP_PUBLIC_URL || 'https://srs.study.badhope.top').replace(/\/+$/, '');
const SRS_RTMP_PUBLIC_URL = (process.env.SRS_RTMP_PUBLIC_URL || 'rtmp://127.0.0.1:1935/live').replace(/\/+$/, '');
const SESSION_SECRET = process.env.SESSION_SECRET || DEFAULT_SESSION_SECRET;
if (process.env.NODE_ENV === 'production' && (!process.env.SESSION_SECRET || /change-me|local-secret/.test(SESSION_SECRET))) {
  throw new Error('生产环境必须设置独立的 SESSION_SECRET，不能使用默认或示例密钥');
}
const PUBLIC_HUB_URL = (process.env.PUBLIC_HUB_URL || 'http://portal.study.localhost:8088').replace(/\/$/, '');
const SURVEYKING_URL = (process.env.SURVEYKING_URL || 'http://127.0.0.1:1991').replace(/\/$/, '');
const SURVEYKING_ADMIN_USER = process.env.SURVEYKING_ADMIN_USER || 'admin';
const SURVEYKING_ADMIN_PASSWORD = process.env.SURVEYKING_ADMIN_PASSWORD || '123456';
// v0.0.15：学习不通 AI 引擎 StudyFlow（轻量 Node 服务，默认本机 3001，只经服务端调用）
const AI_ENGINE_URL = (process.env.AI_ENGINE_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
const ASSISTANT_NAME = '学习不通 AI 助手';
const displayTeacher = (name) => (!name || name === '超级管理员') ? '任课老师' : name;
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'));
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_TOTAL_UPLOAD = 20 * 1024 * 1024;
const MAX_FILES_PER_SUBMIT = 3;
const ALLOWED_UPLOAD_EXTS = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv', '.zip', '.rar', '.7z', '.png', '.jpg', '.jpeg', '.webp', '.gif']);
const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || 'playeduxyz',
  database: DB_NAME,
  waitForConnections: true,
  connectionLimit: 8,
  dateStrings: true,
});

const q = async (sql, params = []) => (await pool.query(sql, params))[0];
const q1 = async (sql, params = []) => (await q(sql, params))[0] || null;
// v1.2.1：建表/迁移逻辑独立成模块，index.js 只保留业务路由
const { createSchema } = require('./schema');
const { ensureSchema } = createSchema({ pool, q, q1, SCHEMA_VERSION });
async function withTx(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (e) {
    try { await conn.rollback(); } catch { /* ignore */ }
    throw e;
  } finally {
    conn.release();
  }
}

// ---------------------------------------------------------------------------
// 建表（与 PlayEdu 同库不同表，表名统一 integration_ / learn_event 前缀）
// ---------------------------------------------------------------------------

async function addEvent({ userId, role = 'student', classId = null, courseId = null, eventType, payload = null }) {
  try {
    await q(
      'INSERT INTO learn_event (class_id, course_id, user_id, actor_role, event_type, payload) VALUES (?,?,?,?,?,?)',
      [classId, courseId, userId, role, eventType, payload ? JSON.stringify(payload) : null]
    );
  } catch (e) {
    console.warn('[hub] addEvent failed:', e.message);
  }
}

const { createSession } = require('./session');
const { signSession, verifySession, parseCookies, setSessionCookie, clearSessionCookie, auth } = createSession({ jwt, cookie, SESSION_SECRET });

// ---------------------------------------------------------------------------
// 业务辅助
// ---------------------------------------------------------------------------
// 班级码 / 签到码：使用 nanoid customAlphabet（排除 0/O/1/I 等易混字符）
const randomCode = customAlphabet('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 6);

async function getUserProgress(userId, courseId) {
  const r = await q1(
    'SELECT hour_count, finished_count, progress, is_finished FROM user_course_records WHERE user_id=? AND course_id=? ORDER BY id DESC LIMIT 1',
    [userId, courseId]
  );
  return {
    hourCount: r ? r.hour_count : 0,
    finishedCount: r ? r.finished_count : 0,
    percent: r ? Math.min(100, Math.round(Number(r.progress || 0) / 100)) : 0, // PlayEdu progress 以万分比存储（10000 = 100%）
    isFinished: !!(r && r.is_finished),
  };
}

async function getCourseHours(courseId, userId = null) {
  const hours = await q(
    'SELECT id, title, type, duration, rid FROM course_hour WHERE course_id=? AND deleted=0 ORDER BY chapter_id, sort, id',
    [courseId]
  );
  if (userId == null) return hours.map((h) => ({ ...h, duration: Number(h.duration || 0), finished: null }));
  const recs = await q(
    'SELECT hour_id, is_finished, finished_duration, total_duration FROM user_course_hour_records WHERE user_id=? AND course_id=?',
    [userId, courseId]
  );
  const map = new Map(recs.map((r) => [r.hour_id, r]));
  return hours.map((h) => {
    const r = map.get(h.id);
    return {
      ...h,
      duration: Number(h.duration || 0),
      finished: !!(r && r.is_finished),
      watched: r ? Number(r.finished_duration || 0) : 0,
    };
  });
}

async function isTaskPointDone(userId, tp) {
  const sourceId = tp.sourceId;
  const courseId = tp.courseId;
  if (tp.source === 'playedu_hour') {
    const r = await q1(
      'SELECT is_finished FROM user_course_hour_records WHERE user_id=? AND hour_id=? AND course_id=? ORDER BY id DESC LIMIT 1',
      [userId, sourceId, courseId]
    );
    return !!(r && r.is_finished);
  }
  if (tp.source === 'playedu_course') {
    const r = await q1(
      'SELECT is_finished FROM user_course_records WHERE user_id=? AND course_id=? ORDER BY id DESC LIMIT 1',
      [userId, courseId]
    );
    return !!(r && r.is_finished);
  }
  if (tp.source === 'integration_quiz') {
    const quiz = await q1('SELECT pass_score FROM integration_quiz WHERE id=?', [sourceId]);
    if (!quiz) return false;
    const sub = await q1('SELECT MAX(score) AS best FROM integration_quiz_submission WHERE quiz_id=? AND user_id=?', [sourceId, userId]);
    return !!(sub && sub.best != null && Number(sub.best) >= Number(quiz.pass_score));
  }
  if (tp.source === 'integration_homework') {
    const hw = await q1('SELECT pass_score FROM integration_homework WHERE id=?', [sourceId]);
    if (!hw) return false;
    const sub = await q1('SELECT score FROM integration_homework_submission WHERE homework_id=? AND user_id=?', [sourceId, userId]);
    return !!(sub && sub.score != null && Number(sub.score) >= Number(hw.pass_score));
  }
  if (tp.source === 'integration_exam') {
    const sub = await q1('SELECT 1 AS x FROM integration_exam_submission WHERE exam_id=? AND user_id=? AND passed=1 LIMIT 1', [sourceId, userId]);
    return !!sub;
  }
  return false;
}

// 数据库 DATETIME 统一按北京时间解析/输出；兼容 Date 对象与带时区 ISO 字符串
function parseDateTime(v) {
  if (v == null || v === '') return null;
  if (dayjs.isDayjs(v)) return v.isValid() ? v : null;
  if (v instanceof Date) {
    const d = dayjs(v);
    return d.isValid() ? d : null;
  }
  let s = String(v).trim();
  if (!s) return null;
  const hasZone = /(?:[zZ]|[+-]\d\d:?\d\d)$/.test(s);
  if (!s.includes('T')) s = s.replace(' ', 'T');
  if (!hasZone && /^\d{4}-\d{2}-\d{2}$/.test(s)) s += 'T00:00:00';
  const d = dayjs(hasZone ? s : `${s}+08:00`);
  return d.isValid() ? d : null;
}
function dbTimeMs(v) {
  const d = parseDateTime(v);
  return d ? d.valueOf() : null;
}
function elapsedMsBetween(startMs, endValue) {
  const endMs = dbTimeMs(endValue);
  return startMs != null && endMs != null ? Math.max(0, endMs - startMs) : 0;
}

async function qrDataUrl(text) {
  try {
    return await QRCode.toDataURL(text, { margin: 1, width: 320, color: { dark: '#1f2a28', light: '#ffffff' } });
  } catch (e) {
    console.warn('[hub] qr failed:', e.message);
    return null;
  }
}
const signinUrl = (code) => `${PUBLIC_HUB_URL}/?signin=${encodeURIComponent(code)}`;
const signinQrToken = (signinId, slice = Math.floor(Date.now() / 10000)) => crypto.createHmac('sha256', SESSION_SECRET).update(`signin-qr:${Number(signinId)}:${slice}`).digest('base64url').slice(0, 16);
const verifySigninQrToken = (signinId, token) => {
  const t = String(token || '').trim();
  if (!/^[A-Za-z0-9_-]{12,24}$/.test(t)) return false;
  const cur = Math.floor(Date.now() / 10000);
  for (const s of [cur, cur - 1]) if (signinQrToken(signinId, s) === t) return true;
  return false;
};
const SIGNIN_MODE_LABEL = { code: '签到码', gesture: '手势', location: '定位', photo: '拍照' };

// v0.0.9：手势签到点序（0-8 九宫格，至少 4 个不重复点）、定位距离与随机分组解析
function normalizeGesture(input) {
  if (!Array.isArray(input) || input.length < 4 || input.length > 9) return null;
  const pts = input.map((n) => Number(n));
  if (pts.some((n) => !Number.isInteger(n) || n < 0 || n > 8)) return null;
  if (new Set(pts).size !== pts.length) return null;
  return pts;
}
const gestureFromStr = (s) => String(s || '').split('-').filter((x) => x !== '').map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 8);
function haversineMeters(lat1, lng1, lat2, lng2) {
  return Math.round(getPreciseDistance(
    { latitude: Number(lat1), longitude: Number(lng1) },
    { latitude: Number(lat2), longitude: Number(lng2) },
  ));
}
function parseGroups(raw) {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}
function groupSetShape(row) {
  const groups = parseGroups(row.groups_json);
  return {
    id: row.id, classId: row.class_id, title: row.title, groupCount: Number(row.group_count || groups.length),
    groups, createdAt: row.created_at,
    memberCount: groups.reduce((a, g) => a + (g.members?.length || 0), 0),
  };
}

const RISK_LABEL = { high: '重点关注', medium: '需要关注', ok: '正常' };

/**
 * 班级学情分析：任务点完成率 40% + 签到出勤率 30% + 课程平均进度 30%（按班级已有维度归一加权）。
 * 预警规则：任务点 <50% / 签到 <50%（至少 2 次签到）/ 进度 <30% 或零学习时长 → 重点关注；
 *           任务点 <80% / 签到 <70% / 进度 <60% → 需要关注。
 */
async function computeClassAnalytics(classId) {
  const members = await q(
    `SELECT u.id, u.name, u.email, m.joined_at FROM integration_class_member m JOIN users u ON u.id=m.user_id
      WHERE m.class_id=? ORDER BY m.joined_at, u.id`, [classId]);
  const courses = await q(
    `SELECT co.id FROM integration_class_course cc JOIN courses co ON co.id=cc.course_id
      WHERE cc.class_id=? AND co.deleted_at IS NULL`, [classId]);
  const tps = await listClassTaskPoints(classId, null);
  const signinTotal = Number((await q1('SELECT COUNT(*) AS n FROM integration_signin WHERE class_id=?', [classId]))?.n || 0);
  const quizzes = await q('SELECT id FROM integration_quiz WHERE class_id=?', [classId]);
  const exams = await q("SELECT id FROM integration_exam WHERE class_id=? AND status <> 'draft'", [classId]);
  const hasExamDim = exams.length > 0;
  // 班级有已发布考试时启用 4 维（考试 30%）；没有考试时保持 v0.0.4 的 3 维权重，避免指标无谓漂移
  const weights = hasExamDim ? { task: 30, signin: 20, progress: 20, exam: 30 } : { task: 40, signin: 30, progress: 30 };

  const students = [];
  for (const m of members) {
    let done = 0;
    for (const tp of tps) if (await isTaskPointDone(m.id, tp)) done += 1;
    let signinCount = 0;
    if (signinTotal) {
      signinCount = Number((await q1(
        `SELECT COUNT(*) AS n FROM integration_signin_record r JOIN integration_signin s ON s.id=r.signin_id
          WHERE s.class_id=? AND r.user_id=?`, [classId, m.id]))?.n || 0);
    }
    let progressSum = 0;
    for (const co of courses) progressSum += (await getUserProgress(m.id, co.id)).percent;
    const avgProgress = courses.length ? Math.round(progressSum / courses.length) : 0;
    const dur = await q1('SELECT COALESCE(SUM(duration),0) AS s FROM user_learn_duration_stats WHERE user_id=?', [m.id]);
    const durationSeconds = Math.round(Number(dur?.s || 0) / 1000);
    let quizPassed = 0;
    const quizCount = quizzes.length;
    for (const qz of quizzes) {
      const quiz = await q1('SELECT pass_score FROM integration_quiz WHERE id=?', [qz.id]);
      const sub = await q1('SELECT MAX(score) AS best FROM integration_quiz_submission WHERE quiz_id=? AND user_id=?', [qz.id, m.id]);
      if (sub && sub.best != null && Number(sub.best) >= Number(quiz.pass_score)) quizPassed += 1;
    }
    // 正式考试：只统计已批改完成的成绩，折算成百分制后取平均
    let examSum = 0;
    let examGradedCount = 0;
    let examPendingCount = 0;
    for (const ex of exams) {
      const subs = await q(
        'SELECT score, total_score, pending_grade FROM integration_exam_submission WHERE exam_id=? AND user_id=?', [ex.id, m.id]);
      if (!subs.length) continue;
      const finals = subs.filter((x) => Number(x.pending_grade) !== 1);
      if (!finals.length) { examPendingCount += 1; continue; }
      const best = finals.slice().sort((a, b) => Number(b.score) - Number(a.score))[0];
      const ts = Number(best.total_score || 0);
      if (ts > 0) {
        examSum += Math.max(0, Math.min(100, (Number(best.score) / ts) * 100));
        examGradedCount += 1;
      }
    }
    const examAvg = examGradedCount ? Math.round(examSum / examGradedCount) : null;

    const taskRate = tps.length ? Math.round((done / tps.length) * 100) : null;
    const signinRate = signinTotal ? Math.round((signinCount / signinTotal) * 100) : null;
    const progressRate = courses.length ? avgProgress : null;

    let sw = 0;
    let sv = 0;
    if (taskRate != null) { sw += weights.task; sv += weights.task * taskRate; }
    if (signinRate != null) { sw += weights.signin; sv += weights.signin * signinRate; }
    if (progressRate != null) { sw += weights.progress; sv += weights.progress * progressRate; }
    if (examAvg != null && weights.exam) { sw += weights.exam; sv += weights.exam * examAvg; }
    const score = sw ? Math.round(sv / sw) : 0;

    const reasons = [];
    let risk = 'ok';
    const raise = (lv) => { if (lv === 'high') risk = 'high'; else if (lv === 'medium' && risk !== 'high') risk = 'medium'; };
    if (taskRate != null) {
      if (taskRate < 50) { raise('high'); reasons.push(`任务点仅完成 ${done}/${tps.length}`); }
      else if (taskRate < 80) { raise('medium'); reasons.push(`任务点 ${done}/${tps.length} 未完成`); }
    }
    if (signinRate != null) {
      if (signinTotal >= 2 && signinRate < 50) { raise('high'); reasons.push(`签到 ${signinCount}/${signinTotal} 次，缺勤偏多`); }
      else if (signinRate < 70) { raise('medium'); reasons.push(`签到 ${signinCount}/${signinTotal} 次`); }
    }
    if (progressRate != null) {
      if (progressRate < 30) { raise('high'); reasons.push(`课程平均进度 ${progressRate}%`); }
      else if (progressRate < 60) { raise('medium'); reasons.push(`课程平均进度 ${progressRate}%`); }
      if (durationSeconds === 0 && progressRate === 0) { raise('high'); reasons.push('尚未产生学习时长'); }
    }
    if (examAvg != null) {
      if (examAvg < 40) { raise('high'); reasons.push(`考试平均 ${examAvg} 分`); }
      else if (examAvg < 60) { raise('medium'); reasons.push(`考试平均 ${examAvg} 分`); }
    }
    students.push({
      id: m.id, name: m.name, email: m.email, joined_at: m.joined_at,
      doneCount: done, taskTotal: tps.length, taskRate,
      signinCount, signinTotal, signinRate,
      avgProgress: progressRate, durationSeconds,
      quizPassed, quizCount,
      examAvg, examGradedCount, examPendingCount,
      score, risk, riskLabel: RISK_LABEL[risk], riskReasons: reasons,
    });
  }
  const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + Number(b || 0), 0) / arr.length) : 0);
  const examStudents = students.filter((s) => s.examAvg != null);
  const metrics = {
    avgScore: avg(students.map((s) => s.score)),
    avgTaskRate: tps.length ? avg(students.map((s) => s.taskRate || 0)) : null,
    avgSigninRate: signinTotal ? avg(students.map((s) => s.signinRate || 0)) : null,
    avgProgress: courses.length ? avg(students.map((s) => s.avgProgress || 0)) : null,
    avgExam: examStudents.length ? avg(examStudents.map((s) => s.examAvg)) : null,
    examCount: exams.length,
    examGradedCount: examStudents.length,
    riskHigh: students.filter((s) => s.risk === 'high').length,
    riskMedium: students.filter((s) => s.risk === 'medium').length,
    riskTotal: students.filter((s) => s.risk !== 'ok').length,
  };
  return { metrics, students, weights };
}

const {
  QUIZ_TYPES, WRONGBOOK_TYPES, WRONGBOOK_TEXT_TYPES, WRONGBOOK_ALL_TYPES,
  QUESTION_TYPES, QUESTION_TYPE_LABEL, EXAM_SK_TYPES, EXAM_LOCAL_AUTO_TYPES, EXAM_MANUAL_TYPES,
  CALC_DEFAULT_TOLERANCE, DIFFICULTY_VALUES, DIFFICULTY_LABELS,
  CODE_DEFAULT_LANGUAGE, CODE_DEFAULT_TIME_MS, CODE_DEFAULT_MEMORY_MB,
  normalizeDifficulty, normalizeTextAnswer, normalizeAcceptedAnswers, validateFillAnswers, validateCalcSpec,
  codeReferenceOf, isAutoCodeQuestion, isManualExamQuestion, codeLanguageLabel, sanitizeCodeConfig, validateCodeConfig,
  examLocalAutoCorrect, examReferenceText, normalizeStoredQuestion, normalizeQuestionItem, questionTypeCounts, quizTypeBreakdown,
} = require('./question-utils');

function mapQuestionBankRow(row) {
  let options = row.options;
  if (typeof options === 'string') options = safeJson(options) || [];
  let answer = row.answer;
  if (typeof answer === 'string' && /^[\[{"]/.test(answer.trim())) {
    try { answer = JSON.parse(answer); } catch { /* 保持原字符串 */ }
  }
  const q = normalizeStoredQuestion({ type: row.type, stem: row.stem, options, answer, analysis: row.analysis, knowledgePoint: row.knowledge_point || '', difficulty: row.difficulty || 'medium' });
  return {
    id: row.id, classId: row.class_id, ...q,
    createdAt: row.created_at, updatedAt: row.updated_at || row.created_at,
  };
}

// 选项乱序：同一场测验、同一学员、同一题的下标排列固定，刷新与重复作答顺序一致（seedrandom 生态实现）
function seededRand(seedStr) {
  return seedrandom(String(seedStr));
}
function optionDisplayOrder(quizId, userId, qIndex, count) {
  const order = Array.from({ length: count }, (_, i) => i);
  if (count <= 1) return order;
  const rand = seededRand(`${quizId}:${userId}:${qIndex}`);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (order.every((v, i) => v === i)) [order[0], order[1]] = [order[1], order[0]];
  return order;
}

// 正式考试选项乱序：同一场考试、同一学员、同一次作答的选项顺序固定，刷新页面不变
function examOptionDisplayOrder(examId, userId, attemptNo, qIndex, count) {
  const order = Array.from({ length: count }, (_, i) => i);
  if (count <= 1) return order;
  const rand = seededRand(`exam:${examId}:${userId}:${attemptNo}:${qIndex}`);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (order.every((v, i) => v === i)) [order[0], order[1]] = [order[1], order[0]];
  return order;
}

async function loadExamAttempts(examId, userId) {
  const rows = await q(
    `SELECT id, exam_id, attempt_no, answer_id, score, objective_score, subjective_score, total_score, passed,
            pending_grade, answers_json, detail_json, code_results_json, switch_count, duration_sec, graded_at, graded_by, submitted_at
       FROM integration_exam_submission WHERE exam_id=? AND user_id=? ORDER BY attempt_no ASC, id ASC`,
    [examId, userId]);
  return rows.map((s) => ({
    id: Number(s.id), attemptNo: Number(s.attempt_no || 1), answerId: s.answer_id,
    score: Number(s.score), objectiveScore: Number(s.objective_score || 0), subjectiveScore: Number(s.subjective_score || 0),
    totalScore: Number(s.total_score || 0), passed: Number(s.passed) === 1, pendingGrade: Number(s.pending_grade) === 1,
    switchCount: Number(s.switch_count || 0), durationSec: s.duration_sec == null ? null : Number(s.duration_sec),
    gradedAt: s.graded_at || null, submittedAt: s.submitted_at,
    answers: (typeof s.answers_json === 'string' ? safeJson(s.answers_json) : s.answers_json) || {},
    questionScore: (typeof s.detail_json === 'string' ? safeJson(s.detail_json) : s.detail_json) || {},
    codeResults: (typeof s.code_results_json === 'string' ? safeJson(s.code_results_json) : s.code_results_json) || {},
  }));
}

function pickBestExamAttempt(attempts) {
  if (!attempts.length) return null;
  const finalized = attempts.filter((a) => !a.pendingGrade);
  if (!finalized.length) {
    // 全部待批改时先展示最近一次作答，等教师批改后再按总分取最高
    return attempts.slice().sort((a, b) => b.attemptNo - a.attemptNo || Number(b.id || 0) - Number(a.id || 0))[0];
  }
  return finalized.slice().sort((a, b) => b.score - a.score || b.attemptNo - a.attemptNo)[0];
}

function mapExamAttemptSummary(a, bestId) {
  return {
    id: a.id, attemptNo: a.attemptNo, score: a.score, objectiveScore: a.objectiveScore,
    subjectiveScore: a.subjectiveScore, totalScore: a.totalScore, passed: a.passed,
    pendingGrade: a.pendingGrade, switchCount: a.switchCount, durationSec: a.durationSec,
    submittedAt: a.submittedAt, isBest: bestId != null && Number(a.id) === Number(bestId),
  };
}

function buildExamReview(questions, attempt) {
  const answers = attempt.answers || {};
  const detail = attempt.questionScore || {};
  const pendingGrade = !!attempt.pendingGrade;
  const codeResults = attempt.codeResults || {};
  return questions.map((qq) => {
    if (isAutoCodeQuestion(qq)) {
      const rawText = typeof answers[qq.id] === 'string' ? answers[qq.id] : '';
      const cr = codeResults[qq.id] && typeof codeResults[qq.id] === 'object' ? codeResults[qq.id] : null;
      const gotRaw = detail[qq.id] != null ? Number(detail[qq.id]) : (cr && cr.score != null ? Number(cr.score) : 0);
      const got = Number.isFinite(gotRaw) ? Math.round(gotRaw * 100) / 100 : 0;
      const totalCount = cr && cr.totalCount != null ? Number(cr.totalCount) : qq.testCases.length;
      const passedCount = cr && cr.passedCount != null ? Number(cr.passedCount) : 0;
      return {
        id: qq.id, type: qq.type, title: qq.title, score: qq.score, analysis: qq.analysis || '',
        knowledgePoint: qq.knowledgePoint || '',
        autoGraded: true,
        codeLanguage: cr && cr.language ? cr.language : (qq.language || CODE_DEFAULT_LANGUAGE),
        languageLabel: cr && cr.languageLabel ? cr.languageLabel : codeLanguageLabel(qq.language || CODE_DEFAULT_LANGUAGE),
        myText: rawText, referenceAnswer: qq.referenceAnswer || '',
        codeResult: cr, gotScore: got, pending: false, graded: true,
        correct: totalCount > 0 && passedCount >= totalCount,
        options: [], myOptionIds: [],
      };
    }
    if (isManualExamQuestion(qq)) {
      const rawText = typeof answers[qq.id] === 'string' ? answers[qq.id] : '';
      const graded = !pendingGrade && detail[qq.id] != null && Number.isFinite(Number(detail[qq.id]));
      const got = graded ? Math.round(Number(detail[qq.id]) * 100) / 100 : null;
      return {
        id: qq.id, type: qq.type, title: qq.title, score: qq.score, analysis: graded ? (qq.analysis || '') : '',
        knowledgePoint: qq.knowledgePoint || '',
        options: [], myOptionIds: [], myText: rawText, referenceAnswer: graded ? (qq.referenceAnswer || '') : '',
        gotScore: got, pending: pendingGrade && !graded, graded, correct: graded && got >= qq.score,
      };
    }
    if (EXAM_LOCAL_AUTO_TYPES.has(qq.type)) {
      const rawText = typeof answers[qq.id] === 'string' ? answers[qq.id] : (answers[qq.id] == null ? '' : String(answers[qq.id]));
      const ok = examLocalAutoCorrect(qq, rawText);
      return {
        id: qq.id, type: qq.type, title: qq.title, score: qq.score, analysis: qq.analysis || '',
        knowledgePoint: qq.knowledgePoint || '',
        options: [], myOptionIds: [], myText: rawText, referenceAnswer: examReferenceText(qq),
        gotScore: ok ? Number(qq.score) : 0, pending: false, graded: true, correct: ok,
      };
    }
    const myIds = Array.isArray(answers[qq.id]) ? answers[qq.id] : [];
    const gotRaw = detail[qq.id] != null ? Number(detail[qq.id]) : 0;
    const got = Number.isFinite(gotRaw) ? Math.round(gotRaw * 100) / 100 : 0;
    return {
      id: qq.id, type: qq.type, title: qq.title, score: qq.score, analysis: qq.analysis || '',
      knowledgePoint: qq.knowledgePoint || '',
      options: (qq.options || []).map((o) => ({ id: o.id, title: o.title, correct: !!o.correct })),
      myOptionIds: myIds, gotScore: got, correct: got >= qq.score, pending: false, graded: true,
    };
  });
}

function summarizeExamAttempts(rows) {
  const byUser = new Map();
  for (const r of rows) {
    const k = Number(r.user_id ?? r.userId);
    if (!byUser.has(k)) byUser.set(k, []);
    byUser.get(k).push({
      score: Number(r.score || 0), pendingGrade: Number(r.pending_grade ?? r.pendingGrade) === 1,
      passed: Number(r.passed ?? (r.passed === true ? 1 : 0)) === 1,
    });
  }
  const stats = { submittedCount: byUser.size, passedCount: 0, pendingGradeCount: 0, avgScore: null };
  let sum = 0;
  let graded = 0;
  for (const list of byUser.values()) {
    if (list.some((x) => x.passed)) stats.passedCount += 1;
    if (list.some((x) => x.pendingGrade)) stats.pendingGradeCount += 1;
    const finals = list.filter((x) => !x.pendingGrade);
    if (finals.length) {
      sum += Math.max(...finals.map((x) => x.score));
      graded += 1;
    }
  }
  stats.avgScore = graded ? Math.round((sum / graded) * 10) / 10 : null;
  return stats;
}

function mapQuiz(row) {
  let questions = row.questions;
  if (typeof questions === 'string') questions = safeJson(questions) || [];
  questions = (questions || []).map(normalizeStoredQuestion);
  return {
    id: row.id,
    classId: row.class_id,
    courseId: row.course_id,
    title: row.title,
    passScore: row.pass_score,
    maxAttempts: row.max_attempts == null ? 1 : Number(row.max_attempts),
    shuffleOptions: !!(Number(row.shuffle_options || 0)),
    shuffleQuestions: !!(Number(row.shuffle_questions || 0)),
    status: row.status,
    questions,
    questionCount: (questions || []).length,
    createdAt: row.created_at,
  };
}

// ---- v0.0.5 作业 / 课堂投票 / 主题讨论 辅助 ----
const normDeadline = (raw) => {
  const s = String(raw || '').trim();
  if (!s) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2})?$/.exec(s);
  if (!m) return undefined;
  return `${m[1]} ${m[2]}:00`;
};
const mapHomework = (row) => ({
  id: row.id, classId: row.class_id, courseId: row.course_id, title: row.title, content: row.content || '',
  deadline: row.deadline || null, passScore: row.pass_score, status: row.status, createdAt: row.created_at,
  rubric: row.rubric_json || '', groupMode: Number(row.group_mode || 0) === 1, latePolicy: row.late_policy || 'allow',
});

// ---- v0.0.11 作业附件：校验、落盘、读取与清理 ----
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function safeUploadName(raw) {
  let s = sanitizeFilename(String(raw || '附件').normalize('NFC'), { replacement: '_' }).replace(/\s+/g, ' ').trim();
  if (!s || s === '.' || s === '..') s = '附件';
  const ext = path.extname(s).slice(0, 12);
  const base = ext ? s.slice(0, -ext.length) : s;
  return (base.slice(0, Math.max(1, 120 - ext.length)) + ext) || '附件';
}
function prepareUploadedFiles(rawFiles) {
  const files = Array.isArray(rawFiles) ? rawFiles : [];
  if (files.length > MAX_FILES_PER_SUBMIT) throw new HttpError(400, `最多上传 ${MAX_FILES_PER_SUBMIT} 个附件`);
  let total = 0;
  return files.map((f, idx) => {
    if (!f || !f.buffer || !f.size) throw new HttpError(400, `第 ${idx + 1} 个附件是空文件`);
    if (f.size > MAX_FILE_SIZE) throw new HttpError(400, '单个附件不能超过 10MB');
    total += f.size;
    if (total > MAX_TOTAL_UPLOAD) throw new HttpError(400, '附件总大小不能超过 20MB');
    const originalName = safeUploadName(f.originalname || '附件');
    const ext = path.extname(originalName).toLowerCase();
    if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
      throw new HttpError(400, `不支持的文件类型：${originalName}（支持 PDF / Office / 文本 / 压缩包 / 图片）`);
    }
    // v0.31.0 / v1.1.0 病毒/恶意文件扫描：EICAR 测试特征 + 可执行文件魔数（MZ/ELF）+ 危险扩展名拦截
    const hscan = heuristicScan(f.buffer, originalName);
    if (!hscan.ok) throw new HttpError(400, `${hscan.reason}，已拒绝上传`);
    const mimeType = String(f.mimetype || 'application/octet-stream').slice(0, 100) || 'application/octet-stream';
    const storageName = crypto.randomBytes(16).toString('hex') + ext;
    return { originalName, ext, mimeType, size: f.size, buffer: f.buffer, storageName };
  });
}
const uploadMw = multer({ storage: multer.memoryStorage(), defParamCharset: 'utf8', limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES_PER_SUBMIT } })
  .array('files', MAX_FILES_PER_SUBMIT);
function parseHomeworkFiles(req, res, next) {
  if (!req.is('multipart/form-data')) return next();
  uploadMw(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: '单个附件不能超过 10MB' });
    if (err.code === 'LIMIT_FILE_COUNT') return res.status(400).json({ error: `最多上传 ${MAX_FILES_PER_SUBMIT} 个附件` });
    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      if (err.field === 'files') return res.status(400).json({ error: `最多上传 ${MAX_FILES_PER_SUBMIT} 个附件` });
      return res.status(400).json({ error: '附件字段不正确，请使用 files 字段上传' });
    }
    return res.status(400).json({ error: '附件上传失败：' + (err.message || '格式错误') });
  });
}
const uploadLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Math.max(1, Number(process.env.UPLOAD_RATE_LIMIT_PER_MIN || 20)),
  standardHeaders: 'draft-8', legacyHeaders: false,
  keyGenerator: (req) => (req.user && req.user.uid ? `up:u:${req.user.uid}` : `up:ip:${ipKeyGenerator(req.ip || '')}`),
  message: { error: '上传过于频繁，请稍后再试（每分钟最多 20 次，可用 UPLOAD_RATE_LIMIT_PER_MIN 调整）' },
});
const FILE_PREVIEW_EXTS = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv', '.png', '.jpg', '.jpeg', '.webp', '.gif']);
const filePreviewable = (name) => FILE_PREVIEW_EXTS.has(path.extname(String(name || '')).toLowerCase());
const fileShape = (r) => ({
  id: r.id, name: r.original_name, mime: r.mime_type, size: Number(r.size || 0), uploadedAt: r.created_at,
  previewUrl: filePreviewable(r.original_name) ? `/api/files/${r.id}/preview` : null,
});
async function classStorageUsedBytes(classId) {
  const a = Number((await q1('SELECT COALESCE(SUM(size),0) AS s FROM integration_file WHERE class_id=?', [classId]))?.s || 0);
  const b = Number((await q1('SELECT COALESCE(SUM(size),0) AS s FROM integration_class_resource WHERE class_id=?', [classId]))?.s || 0);
  return a + b;
}
async function storeUploadedFiles(files, meta) {
  if (!files || !files.length) return [];
  // 可选 ClamAV 扫描（配置 CLAMAV_HOST 后启用；CLAMAV_REQUIRED=1 时不可用即拒绝）
  for (const f of files) {
    const sc = await scanAttachment(f.buffer, f.originalName);
    if (!sc.ok) throw new HttpError(400, sc.reason || '附件未通过病毒扫描');
  }
  const quotaMb = Number(process.env.CLASS_STORAGE_QUOTA_MB || 500);
  const used = await classStorageUsedBytes(meta.classId);
  const incoming = files.reduce((a, f) => a + Number(f.size || 0), 0);
  if (quotaMb > 0 && used + incoming > quotaMb * 1024 * 1024) {
    throw new HttpError(413, `班级存储空间不足：已用 ${(used / 1024 / 1024).toFixed(1)} MB，上限 ${quotaMb} MB（可由管理员调整 CLASS_STORAGE_QUOTA_MB）`);
  }
  const cfg = storageConfig();
  const useS3 = cfg.driver === 's3';
  if (!useS3) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const writtenLocal = [];
  const uploadedKeys = [];
  const ids = [];
  try {
    for (const f of files) {
      let driver = 'local';
      let key = null;
      if (useS3) {
        const up = await putFileObject(f.storageName, f.buffer, f.mimeType);
        driver = 's3'; key = up.key;
        uploadedKeys.push(key);
      } else {
        const abs = path.join(UPLOAD_DIR, f.storageName);
        await fs.promises.writeFile(abs, f.buffer, { flag: 'wx' });
        writtenLocal.push(abs);
      }
      const r = await q(
        'INSERT INTO integration_file (class_id, homework_id, uploader_role, uploader_id, user_id, kind, original_name, mime_type, size, storage_name, storage_driver, storage_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
        [meta.classId, meta.homeworkId, meta.uploaderRole, meta.uploaderId, meta.userId == null ? null : meta.userId, meta.kind, f.originalName, f.mimeType, f.size, f.storageName, driver, key]
      );
      ids.push(r.insertId);
    }
    if (!ids.length) return [];
    const rows = await q(`SELECT * FROM integration_file WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ids);
    return rows.map(fileShape);
  } catch (e) {
    for (const abs of writtenLocal) { try { await fs.promises.unlink(abs); } catch { /* ignore */ } }
    for (const key of uploadedKeys) { try { await deleteFileObject(path.basename(key), key); } catch { /* ignore */ } }
    if (ids.length) {
      try { await q(`DELETE FROM integration_file WHERE id IN (${ids.map(() => '?').join(',')})`, ids); } catch { /* ignore */ }
    }
    if (e && !e.status && /对象存储/.test(String(e.message || ''))) throw new HttpError(502, e.message);
    throw e;
  }
}
async function deleteFileRecords(rows) {
  if (!rows || !rows.length) return;
  for (const r of rows) {
    const name = path.basename(String(r.storage_name || ''));
    if (!name) continue;
    if (r.storage_driver === 's3' && r.storage_key) {
      try { await deleteFileObject(name, r.storage_key); } catch (e) { console.warn('[hub] s3 delete failed:', e.message); }
    }
    try { await fs.promises.unlink(path.join(UPLOAD_DIR, name)); } catch (e) { if (e.code !== 'ENOENT') console.warn('[hub] unlink failed:', e.message); }
  }
  const ids = rows.map((r) => r.id).filter(Boolean);
  if (ids.length) await q(`DELETE FROM integration_file WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
}
/** 从 S3 或本地读取附件并流式输出；用于鉴权下载 / 公开预览 / kkFileView 抓取 */
async function streamStoredFile(res, f, { inline = false, cacheControl = 'private, no-store' } = {}) {
  const safeType = (() => {
    const ext = path.extname(String(f.original_name || '')).toLowerCase();
    if (['.txt', '.md', '.csv'].includes(ext)) return { type: 'text/plain; charset=utf-8', inlineOk: true };
    if (ext === '.pdf') return { type: 'application/pdf', inlineOk: true };
    if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) return { type: mime.contentType(ext) || 'application/octet-stream', inlineOk: true };
    return { type: 'application/octet-stream', inlineOk: false };
  })();
  const asInline = !!(inline && safeType.inlineOk);
  const headersCommon = {
    'Content-Type': safeType.type,
    'Content-Disposition': contentDisposition(f.original_name || '附件', { type: asInline ? 'inline' : 'attachment' }),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': cacheControl,
    'Content-Security-Policy': "default-src 'none'; sandbox",
  };
  if (f.storage_driver === 's3' && f.storage_key) {
    try {
      const out = await getFileObject(f.storage_name, f.storage_key);
      if (out && out.Body) {
        if (out.ContentLength != null) res.setHeader('Content-Length', String(out.ContentLength));
        Object.entries(headersCommon).forEach(([k, v]) => res.setHeader(k, v));
        const body = out.Body;
        if (typeof body.pipe === 'function') { body.on('error', () => { try { res.destroy(); } catch { /* ignore */ } }); body.pipe(res); return true; }
        const chunks = []; for await (const c of body) chunks.push(Buffer.from(c));
        res.end(Buffer.concat(chunks)); return true;
      }
    } catch (e) { console.warn('[hub] s3 read failed, try local fallback:', e.message); }
  }
  const abs = path.join(UPLOAD_DIR, path.basename(String(f.storage_name || '')));
  try { const st = await fs.promises.stat(abs); if (!st.isFile()) throw new Error('x'); } catch { return false; }
  Object.entries(headersCommon).forEach(([k, v]) => res.setHeader(k, v));
  if (asInline) res.sendFile(abs); else res.download(abs, f.original_name || '附件');
  return true;
}
async function listHomeworkRefFiles(homeworkId) {
  const rows = await q("SELECT * FROM integration_file WHERE homework_id=? AND kind='homework_ref' ORDER BY id", [homeworkId]);
  return rows.map(fileShape);
}
async function listSubmissionFileRows(homeworkId, userId = null) {
  const rows = userId == null
    ? await q("SELECT * FROM integration_file WHERE homework_id=? AND kind='homework_submission' ORDER BY id", [homeworkId])
    : await q("SELECT * FROM integration_file WHERE homework_id=? AND kind='homework_submission' AND user_id=? ORDER BY id", [homeworkId, userId]);
  return rows;
}
async function listSubmissionFiles(homeworkId, userId) {
  return (await listSubmissionFileRows(homeworkId, userId)).map(fileShape);
}
const mapDiscussion = (d) => ({
  id: d.id, classId: d.class_id, userId: d.user_id, authorRole: d.author_role,
  authorName: d.author_name || (d.author_role === 'teacher' ? '教师' : '学员'),
  title: d.title, content: d.content || '', createdAt: d.created_at, replyCount: Number(d.reply_count || 0),
  pinned: !!Number(d.pinned || 0), essence: !!Number(d.essence || 0),
  likeCount: Number(d.like_count || 0), liked: !!Number(d.liked || 0),
});
async function listDiscussions(classId, limit = 20, likerRole = 'student', userId = 0) {
  const rows = await q(
    `SELECT d.*, COALESCE(u.name, au.name) AS author_name,
            (SELECT COUNT(*) FROM integration_discussion_reply r WHERE r.discussion_id=d.id) AS reply_count,
            (SELECT COUNT(*) FROM integration_discussion_like l WHERE l.discussion_id=d.id) AS like_count,
            (SELECT COUNT(*) FROM integration_discussion_like l WHERE l.discussion_id=d.id AND l.liker_role=? AND l.user_id=?) AS liked
       FROM integration_discussion d
       LEFT JOIN users u ON d.author_role='student' AND u.id=d.user_id
       LEFT JOIN admin_users au ON d.author_role='teacher' AND au.id=d.user_id
      WHERE d.class_id=? ORDER BY d.pinned DESC, d.essence DESC, d.id DESC LIMIT ?`, [likerRole, Number(userId || 0), classId, Number(limit)]);
  return rows.map(mapDiscussion);
}
async function getDiscussionDetail(discussionId, role, uid) {
  const d = await q1(
    `SELECT d.*, COALESCE(u.name, au.name) AS author_name, 0 AS reply_count,
            (SELECT COUNT(*) FROM integration_discussion_like l WHERE l.discussion_id=d.id) AS like_count,
            (SELECT COUNT(*) FROM integration_discussion_like l WHERE l.discussion_id=d.id AND l.liker_role=? AND l.user_id=?) AS liked
       FROM integration_discussion d
       LEFT JOIN users u ON d.author_role='student' AND u.id=d.user_id
       LEFT JOIN admin_users au ON d.author_role='teacher' AND au.id=d.user_id
      WHERE d.id=?`, [role, Number(uid || 0), discussionId]);
  if (!d) return { status: 404, msg: '讨论不存在' };
  if (role === 'teacher') {
    const own = await classOwnedBy(d.class_id, uid);
    if (!own.ok) return own;
  } else {
    const m = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [d.class_id, uid]);
    if (!m) return { status: 403, msg: '你不在该班级中' };
  }
  const replies = await q(
    `SELECT r.*, COALESCE(u.name, au.name) AS author_name FROM integration_discussion_reply r
       LEFT JOIN users u ON r.author_role='student' AND u.id=r.user_id
       LEFT JOIN admin_users au ON r.author_role='teacher' AND au.id=r.user_id
      WHERE r.discussion_id=? ORDER BY r.id`, [discussionId]);
  const disc = mapDiscussion(d);
  disc.replies = replies.map((r) => ({
    id: r.id, userId: r.user_id, authorRole: r.author_role,
    authorName: r.author_name || (r.author_role === 'teacher' ? '教师' : '学员'),
    content: r.content, createdAt: r.created_at,
  }));
  disc.replyCount = disc.replies.length;
  return { ok: true, discussion: disc };
}
async function listPollsWithResults(classId, userId = null) {
  const polls = await q('SELECT * FROM integration_poll WHERE class_id=? ORDER BY id DESC', [classId]);
  const out = [];
  for (const p of polls) {
    let options = typeof p.options === 'string' ? safeJson(p.options) : p.options;
    if (!Array.isArray(options)) options = [];
    const vrows = await q('SELECT option_index, COUNT(*) AS n FROM integration_poll_vote WHERE poll_id=? GROUP BY option_index', [p.id]);
    const counts = {};
    let total = 0;
    vrows.forEach((v) => { counts[v.option_index] = Number(v.n); total += Number(v.n); });
    let myVote = null;
    let myVoted = false;
    if (userId != null) {
      const mv = await q1('SELECT option_index FROM integration_poll_vote WHERE poll_id=? AND user_id=?', [p.id, userId]);
      if (mv) { myVoted = true; myVote = Number(mv.option_index); }
    }
    const anonymous = !!Number(p.anonymous || 0);
    out.push({
      id: p.id, classId: p.class_id, question: p.question, status: p.status, createdAt: p.created_at,
      anonymous,
      options: options.map((text, i) => ({ text, votes: counts[i] || 0, percent: total ? Math.round(((counts[i] || 0) / total) * 100) : 0 })),
      totalVotes: total, myVote: anonymous ? null : myVote, myVoted,
    });
  }
  return out;
}

async function listRushesWithResponses(classId, limit = 5) {
  const rows = await q('SELECT * FROM integration_rush WHERE class_id=? ORDER BY id DESC LIMIT ?', [classId, Number(limit)]);
  const out = [];
  for (const r of rows) {
    const resp = await q(
      `SELECT rr.user_id, rr.rank_no, rr.responded_at, u.name FROM integration_rush_response rr
         JOIN users u ON u.id=rr.user_id WHERE rr.rush_id=? ORDER BY rr.rank_no`, [r.id]);
    const startMs = dbTimeMs(r.created_at);
    out.push({
      id: r.id, classId: r.class_id, question: r.question, status: r.status,
      createdAt: r.created_at, closedAt: r.closed_at || null,
      respondedCount: resp.length,
      responses: resp.map((x) => ({
        rank: x.rank_no, userId: x.user_id, name: x.name || `学员${x.user_id}`,
        respondedAt: x.responded_at,
        elapsedMs: elapsedMsBetween(startMs, x.responded_at),
      })),
    });
  }
  return out;
}

async function getRushDetail(rushId) {
  const r = await q1('SELECT * FROM integration_rush WHERE id=?', [rushId]);
  if (!r) return null;
  const resp = await q(
    `SELECT rr.user_id, rr.rank_no, rr.responded_at, u.name FROM integration_rush_response rr
       JOIN users u ON u.id=rr.user_id WHERE rr.rush_id=? ORDER BY rr.rank_no`, [rushId]);
  const startMs = dbTimeMs(r.created_at);
  return {
    id: r.id, classId: r.class_id, question: r.question, status: r.status,
    createdAt: r.created_at, closedAt: r.closed_at || null,
    respondedCount: resp.length,
    responses: resp.map((x) => ({
      rank: x.rank_no, userId: x.user_id, name: x.name || `学员${x.user_id}`,
      respondedAt: x.responded_at,
      elapsedMs: elapsedMsBetween(startMs, x.responded_at),
    })),
  };
}

async function listClassTaskPoints(classId, userId = null) {
  const rows = await q('SELECT * FROM integration_task_point WHERE class_id=? ORDER BY course_id, id', [classId]);
  const out = [];
  for (const tp of rows) {
    const item = {
      id: tp.id,
      classId: tp.class_id,
      courseId: tp.course_id,
      source: tp.source,
      sourceId: tp.source_id,
      title: tp.title,
      done: null,
    };
    if (userId != null) item.done = await isTaskPointDone(userId, item);
    out.push(item);
  }
  return out;
}

async function classOwnedBy(classId, teacherId) {
  const c = await q1('SELECT * FROM integration_class WHERE id=?', [classId]);
  if (!c) return { status: 404, msg: '班级不存在' };
  if (c.teacher_id !== teacherId) return { status: 403, msg: '只能管理自己创建的班级' };
  return { ok: true, cls: c };
}

// ---------------------------------------------------------------------------
// SurveyKing 考试引擎客户端（v0.0.6）
// 管理员通过 /api/system 取 RSA 公钥 → 加密密码登录 → Cookie(sk-token) 调管理接口；
// 学员答题走公开接口 /api/public/saveAnswer，由 SurveyKing 真实判分后再回流本地成绩。
// ---------------------------------------------------------------------------
const skOk = (code) => code === 200 || code === 0;
let skSession = { cookie: '', exp: 0 };
let skLoginPromise = null;

async function skLogin(force = false) {
  if (!force && skSession.cookie && skSession.exp > Date.now() + 30000) return skSession.cookie;
  if (skLoginPromise) return skLoginPromise;
  skLoginPromise = (async () => {
    let sysRes;
    try {
      sysRes = await fetch(`${SURVEYKING_URL}/api/system`, { headers: { Accept: 'application/json' } });
    } catch (e) {
      throw new Error('无法连接考试引擎（SurveyKing）');
    }
    const sysJson = await sysRes.json().catch(() => null);
    const publicKey = sysJson && skOk(sysJson.code) && sysJson.data ? sysJson.data.publicKey : null;
    if (!sysRes.ok || !publicKey) throw new Error('读取考试引擎公钥失败');
    const pemBody = String(publicKey).replace(/\s+/g, '').match(/.{1,64}/g).join('\n');
    const encrypted = crypto
      .publicEncrypt(
        { key: `-----BEGIN PUBLIC KEY-----\n${pemBody}\n-----END PUBLIC KEY-----`, padding: crypto.constants.RSA_PKCS1_PADDING },
        Buffer.from(SURVEYKING_ADMIN_PASSWORD, 'utf8')
      )
      .toString('base64');
    let loginRes;
    try {
      loginRes = await fetch(`${SURVEYKING_URL}/api/public/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ username: SURVEYKING_ADMIN_USER, password: encrypted }),
      });
    } catch (e) {
      throw new Error('无法连接考试引擎登录接口');
    }
    const loginJson = await loginRes.json().catch(() => null);
    const rawCookies = typeof loginRes.headers.getSetCookie === 'function'
      ? loginRes.headers.getSetCookie()
      : [loginRes.headers.get('set-cookie') || ''];
    const cookie = rawCookies.map((c) => String(c).split(';')[0].trim()).filter((c) => c.startsWith('sk-token=')).pop();
    if (!loginRes.ok || !cookie || (loginJson && typeof loginJson.code === 'number' && !skOk(loginJson.code))) {
      const msg = (loginJson && (loginJson.message || (loginJson.data && loginJson.data.message))) || '请检查考试引擎管理员账号密码';
      throw new Error(`考试引擎管理员登录失败：${msg}`);
    }
    skSession = { cookie, exp: Date.now() + 30 * 60 * 1000 };
    return cookie;
  })().finally(() => { skLoginPromise = null; });
  return skLoginPromise;
}

async function skRequest(path, { method = 'GET', body, retry = true } = {}) {
  const cookie = await skLogin();
  let res;
  try {
    res = await fetch(`${SURVEYKING_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        Cookie: cookie,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new Error('无法连接考试引擎（SurveyKing）');
  }
  const json = await res.json().catch(() => null);
  if ((res.status === 401 || (json && (json.code === 401 || json.code === 403))) && retry) {
    skSession.cookie = '';
    return skRequest(path, { method, body, retry: false });
  }
  if (!res.ok) throw new Error(`考试引擎请求失败（HTTP ${res.status}）`);
  if (json && typeof json.code === 'number' && !skOk(json.code)) {
    throw new Error(json.message || `考试引擎返回错误（code ${json.code}）`);
  }
  return json ? json.data : null;
}

async function skPublic(path, body) {
  let res;
  try {
    res = await fetch(`${SURVEYKING_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new Error('无法连接考试引擎（SurveyKing）');
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`考试引擎请求失败（HTTP ${res.status}）`);
  if (json && typeof json.code === 'number' && !skOk(json.code)) {
    throw new Error(json.message || `考试引擎处理失败（code ${json.code}）`);
  }
  return json ? json.data : null;
}

function buildSkExamSchema({ title, description, questions }) {
  const attr = (o) => o;
  const objective = questions.filter((qq) => EXAM_SK_TYPES.has(qq.type));
  return {
    id: 'root',
    title,
    description: description || '',
    type: 'Survey',
    attribute: { mode: 'exam' },
    children: objective.map((qq) => ({
      id: qq.id,
      title: qq.title,
      type: qq.type === 'multiple' ? 'Checkbox' : 'Radio',
      attribute: {
        mode: 'exam',
        required: true,
        examScore: qq.score,
        examAnswerMode: qq.type === 'multiple' ? 'selectAll' : 'onlyOne',
        examMatchRule: 'completeSame',
        // 多选题由各选项上的 examCorrectAnswer 标识正确项；单选题在题目上记录唯一正确项
        ...(qq.type === 'multiple' ? {} : { examCorrectAnswer: qq.options.find((o) => o.correct).id }),
        ...(qq.analysis ? { examAnalysis: qq.analysis } : {}),
      },
      children: qq.options.map((o) => attr({
        id: o.id,
        title: o.title,
        attribute: { examCorrectAnswer: o.correct ? o.id : null },
      })),
    })),
  };
}

function buildSkExamSetting(status) {
  return {
    status: status ? 1 : 0,
    mode: 'exam',
    answerSetting: {
      questionNumber: true,
      answerSheetVisible: true,
      loginRequired: false,
      progressBar: true,
      copyEnabled: true,
    },
    submittedSetting: {
      transcriptVisible: true,
      answerAnalysis: true,
      rankVisible: false,
      enableUpdate: false,
    },
    examSetting: { randomOrder: false },
  };
}

async function skCreateExamProject({ title, description, questions, publish }) {
  // 全主观题考试不依赖 SurveyKing：本地托管、教师人工阅卷
  if (!questions.some((qq) => EXAM_SK_TYPES.has(qq.type))) return null;
  const schema = buildSkExamSchema({ title, description, questions });
  const setting = buildSkExamSetting(publish);
  const data = await skRequest('/api/project/create', {
    method: 'POST',
    body: { name: title, mode: 'exam', survey: schema, setting, status: publish ? 1 : 0 },
  });
  if (!data || !data.id) throw new Error('考试引擎未返回项目 ID');
  return data.id;
}

async function skUpdateProjectStatus(projectId, status) {
  await skRequest('/api/project/update', {
    method: 'POST',
    body: { id: projectId, settingKey: 'status', settingValue: status ? 1 : 0 },
  });
}

async function skDeleteProject(projectId) {
  await skRequest('/api/project/delete', { method: 'POST', body: { id: projectId } });
}

function normalizeExamQuestions(raw) {
  if (!Array.isArray(raw) || raw.length < 1) return { error: '至少需要 1 道题' };
  if (raw.length > 50) return { error: '一次最多 50 道题' };
  const prefix = 'e' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const it = raw[i] || {};
    const no = i + 1;
    const type = String(it.type || 'single');
    if (!['single', 'multiple', 'judge', 'subjective', 'fill', 'calc', 'code'].includes(type)) return { error: `第 ${no} 题题型不支持（支持单选、多选、判断、填空、计算、简答、编程）` };
    const title = String(it.title || it.stem || '').trim().slice(0, 300);
    if (!title) return { error: `第 ${no} 题缺少题干` };
    const score = Number(it.score);
    if (!Number.isInteger(score) || score < 1 || score > 100) return { error: `第 ${no} 题分值需为 1–100 的整数` };
    const analysis = String(it.analysis || '').trim().slice(0, 500);
    const knowledgePoint = String(it.knowledgePoint || '').trim().slice(0, 40);
    const difficulty = normalizeDifficulty(it.difficulty);
    if (!difficulty) return { error: `第 ${no} 题难度只能为简单 / 中等 / 困难` };
    if (type === 'subjective') {
      const referenceAnswer = String(it.referenceAnswer || it.answerText || '').trim().slice(0, 1000);
      out.push({ id: `q_${prefix}_${no}`, type, title, score, analysis, knowledgePoint, difficulty, options: [], referenceAnswer });
      continue;
    }
    if (type === 'code') {
      const v = validateCodeConfig(it, `第 ${no} 题`);
      if (v.error) return v;
      out.push({ id: `q_${prefix}_${no}`, type, title, score, analysis, knowledgePoint, difficulty, options: [], ...v.config });
      continue;
    }
    if (type === 'fill') {
      const v = validateFillAnswers(it.acceptedAnswers && it.acceptedAnswers.length ? it.acceptedAnswers : it.answer, `第 ${no} 题`);
      if (v.error) return v;
      out.push({ id: `q_${prefix}_${no}`, type, title, score, analysis, knowledgePoint, difficulty, options: [], acceptedAnswers: v.acceptedAnswers, referenceAnswer: v.acceptedAnswers[0] });
      continue;
    }
    if (type === 'calc') {
      const v = validateCalcSpec(it, `第 ${no} 题`);
      if (v.error) return v;
      out.push({ id: `q_${prefix}_${no}`, type, title, score, analysis, knowledgePoint, difficulty, options: [], answer: v.answer, tolerance: v.tolerance, referenceAnswer: '' });
      continue;
    }

    let opts;
    if (type === 'judge') {
      opts = [
        { id: `o_${prefix}_${no}_1`, title: '正确', correct: false },
        { id: `o_${prefix}_${no}_2`, title: '错误', correct: false },
      ];
      const ans = Number(it.answer);
      if (ans !== 0 && ans !== 1) return { error: `第 ${no} 题请选择正确答案（正确 / 错误）` };
      opts[ans].correct = true;
    } else {
      const rawOpts = Array.isArray(it.options) ? it.options : [];
      const texts = rawOpts.map((o) => String(typeof o === 'string' ? o : (o && (o.text ?? o.title)) || '').trim().slice(0, 160));
      while (texts.length && !texts[texts.length - 1]) texts.pop();
      if (texts.length < 2 || texts.some((t) => !t)) return { error: `第 ${no} 题至少填写 2 个非空选项` };
      if (texts.length > 6) return { error: `第 ${no} 题最多 6 个选项` };
      opts = texts.map((text, j) => {
        const src = rawOpts[j] || {};
        const correct = typeof src === 'object' && src.correct != null
          ? !!src.correct
          : (type === 'single' ? Number(it.answer) === j : false);
        return { id: `o_${prefix}_${no}_${j + 1}`, title: text, correct };
      });
      const correctCount = opts.filter((o) => o.correct).length;
      if (type === 'single' && correctCount !== 1) return { error: `第 ${no} 题（单选）需要且只能设置 1 个正确选项` };
      if (type === 'multiple' && correctCount < 1) return { error: `第 ${no} 题（多选）至少设置 1 个正确选项` };
    }
    out.push({ id: `q_${prefix}_${no}`, type, title, score, analysis, knowledgePoint, difficulty, options: opts });
  }
  return { questions: out };
}

// v0.0.19 正式考试题库随机抽题：规则校验（按题型配额 + 每题分值）与题库题转试卷题
function normalizeExamDrawRules(raw) {
  if (raw == null) return { rules: [] };
  if (!Array.isArray(raw)) return { error: '随机抽题规则格式不正确' };
  if (raw.length > 6) return { error: '随机抽题规则最多 6 条' };
  const allowed = ['single', 'multiple', 'judge'];
  const rules = [];
  for (let i = 0; i < raw.length; i++) {
    const it = raw[i] || {};
    const type = String(it.type || '');
    if (!allowed.includes(type)) return { error: `随机抽题第 ${i + 1} 条题型不支持（仅支持单选、多选、判断）` };
    const count = Number(it.count == null ? 0 : it.count);
    if (!Number.isInteger(count) || count < 0 || count > 50) return { error: `随机抽题第 ${i + 1} 条抽题数量需为 0–50 的整数` };
    if (count === 0) continue;
    const score = Number(it.score);
    if (!Number.isInteger(score) || score < 1 || score > 100) return { error: `随机抽题第 ${i + 1} 条每题分值需为 1–100 的整数` };
    // v0.29.0：支持多知识点 + 难度区间 / 难度多选；兼容旧的单个 knowledgePoint / difficulty 字段
    let kps = [];
    if (Array.isArray(it.knowledgePoints)) kps = it.knowledgePoints.map((x) => String(x == null ? '' : x).trim().slice(0, 40)).filter((x) => x && x.toLowerCase() !== 'all');
    else if (it.knowledgePoint != null && String(it.knowledgePoint).trim() && String(it.knowledgePoint).toLowerCase() !== 'all') kps = [String(it.knowledgePoint).trim().slice(0, 40)];
    kps = [...new Set(kps)];
    if (kps.length > 12) return { error: `随机抽题第 ${i + 1} 条知识点最多 12 个` };
    let diffs = [];
    if (Array.isArray(it.difficulties)) diffs = it.difficulties.map((x) => normalizeDifficulty(x, '')).filter(Boolean);
    else if (it.difficulty != null && String(it.difficulty).trim() && String(it.difficulty).toLowerCase() !== 'all') {
      const d = normalizeDifficulty(it.difficulty, ''); if (!d) return { error: `随机抽题第 ${i + 1} 条难度只能为简单 / 中等 / 困难` }; diffs = [d];
    } else if (it.difficultyMin || it.difficultyMax) {
      const minD = it.difficultyMin ? normalizeDifficulty(it.difficultyMin, '') : 'easy';
      const maxD = it.difficultyMax ? normalizeDifficulty(it.difficultyMax, '') : 'hard';
      if (!minD || !maxD) return { error: `随机抽题第 ${i + 1} 条难度区间只能为简单 / 中等 / 困难` };
      const order = { easy: 0, medium: 1, hard: 2 };
      if (order[minD] > order[maxD]) return { error: `随机抽题第 ${i + 1} 条难度区间下限不能高于上限` };
      diffs = DIFFICULTY_VALUES.filter((d) => order[d] >= order[minD] && order[d] <= order[maxD]);
    }
    diffs = [...new Set(diffs)];
    rules.push({ type, count, score, ...(kps.length ? { knowledgePoints: kps } : {}), ...(diffs.length ? { difficulties: diffs, difficultyMin: diffs[0], difficultyMax: diffs[diffs.length - 1] } : {}) });
  }
  if (rules.reduce((a, r) => a + r.count, 0) > 50) return { error: '随机抽题总数不能超过 50 道' };
  return { rules };
}

function bankQuestionToExamInput(q, score) {
  const analysis = q.analysis || '';
  const knowledgePoint = q.knowledgePoint || '';
  const difficulty = normalizeDifficulty(q.difficulty) || 'medium';
  if (q.type === 'fill') return { type: 'fill', title: q.stem, score, analysis, knowledgePoint, difficulty, acceptedAnswers: q.acceptedAnswers || normalizeAcceptedAnswers(q.answer) };
  if (q.type === 'calc') {
    const rawAns = q.answer && typeof q.answer === 'object' ? q.answer.value : q.answer;
    const rawTol = q.tolerance != null ? q.tolerance : (q.answer && typeof q.answer === 'object' ? q.answer.tolerance : undefined);
    return { type: 'calc', title: q.stem, score, analysis, knowledgePoint, difficulty, answer: Number(rawAns), tolerance: rawTol == null ? CALC_DEFAULT_TOLERANCE : Number(rawTol) };
  }
  if (q.type === 'code') return { type: 'code', title: q.stem, score, analysis, knowledgePoint, difficulty, referenceAnswer: q.referenceAnswer || '', language: q.language || CODE_DEFAULT_LANGUAGE, testCases: Array.isArray(q.testCases) ? q.testCases : [], timeLimitMs: q.timeLimitMs || CODE_DEFAULT_TIME_MS, memoryLimitMb: q.memoryLimitMb || CODE_DEFAULT_MEMORY_MB };
  if (q.type === 'judge') {
    return { type: 'judge', title: q.stem, score, analysis, knowledgePoint, difficulty, answer: Number(q.answer) };
  }
  const ans = q.answer;
  if (q.type === 'multiple') {
    const ansArr = Array.isArray(ans) ? ans.map(Number) : [];
    return {
      type: 'multiple', title: q.stem, score, analysis, knowledgePoint, difficulty,
      options: q.options.map((text, i) => ({ text, correct: ansArr.includes(i) })),
    };
  }
  const ansIdx = Number(ans);
  return {
    type: 'single', title: q.stem, score, analysis, knowledgePoint, difficulty,
    options: q.options.map((text, i) => ({ text, correct: i === ansIdx })),
  };
}

const mapExam = (row, extra = {}) => {
  const questions = parseExamQuestions(row);
  const countType = (fn) => questions.filter((qq) => fn(qq.type)).length;
  return {
    id: row.id,
    classId: row.class_id,
    courseId: row.course_id,
    courseTitle: row.course_title || '',
    title: row.title,
    description: row.description || '',
    projectId: row.project_id,
    questionCount: Number(row.question_count || 0),
    subjectiveCount: countType((t) => t === 'subjective'),
    codeCount: countType((t) => t === 'code'),
    autoCodeCount: questions.filter((qq) => isAutoCodeQuestion(qq)).length,
    manualCodeCount: questions.filter((qq) => qq.type === 'code' && !isAutoCodeQuestion(qq)).length,
    manualCount: questions.filter((qq) => isManualExamQuestion(qq)).length,
    fillCount: countType((t) => t === 'fill'),
    calcCount: countType((t) => t === 'calc'),
    totalScore: Number(row.total_score || 0),
    passScore: Number(row.pass_score || 0),
    maxAttempts: row.max_attempts == null ? 1 : Number(row.max_attempts),
    shuffleOptions: !!(Number(row.shuffle_options || 0)),
    bankDrawCount: Number(row.bank_draw_count || 0),
    durationMin: Number(row.duration_min || 0),
    startAt: row.start_at || null,
    endAt: row.end_at || null,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at || null,
    ...extra,
  };
};

function parseExamQuestions(row) {
  const raw = typeof row.questions === 'string' ? safeJson(row.questions) : row.questions;
  return Array.isArray(raw) ? raw : [];
}

function examWindowState(exam, now = Date.now()) {
  const t = (s) => dbTimeMs(s);
  const start = t(exam.start_at ?? exam.startAt);
  const end = t(exam.end_at ?? exam.endAt);
  if (start && now < start) return 'not_started';
  if (end && now > end) return 'ended';
  return 'open';
}

async function listStudentExams(classId, userId) {
  const rows = await q(
    `SELECT e.*, COALESCE(co.title, '') AS course_title FROM integration_exam e
       LEFT JOIN courses co ON co.id=e.course_id
      WHERE e.class_id=? AND e.status <> 'draft' ORDER BY e.id DESC`, [classId]);
  const out = [];
  for (const row of rows) {
    const exam = mapExam(row);
    delete exam.projectId;
    const attempts = await loadExamAttempts(exam.id, userId);
    const used = attempts.length;
    const best = pickBestExamAttempt(attempts);
    const state = exam.status === 'closed' ? 'closed' : examWindowState(exam);
    const attemptsLeft = exam.maxAttempts === 0 ? null : Math.max(0, exam.maxAttempts - used);
    const canRetake = exam.status === 'published' && state === 'open' && (exam.maxAttempts === 0 || used < exam.maxAttempts);
    exam.state = state;
    exam.attemptsUsed = used;
    exam.attemptsLeft = attemptsLeft;
    exam.my = best
      ? {
          submitted: true, id: best.id, attemptNo: best.attemptNo, score: best.score,
          objectiveScore: best.objectiveScore, subjectiveScore: best.subjectiveScore,
          totalScore: best.totalScore || exam.totalScore, passed: best.passed, pendingGrade: best.pendingGrade,
          switchCount: best.switchCount, submittedAt: best.submittedAt, answerId: best.answerId,
          durationSec: best.durationSec, attemptsUsed: used, maxAttempts: exam.maxAttempts,
          attemptsLeft, canRetake, pendingCount: attempts.filter((a) => a.pendingGrade).length,
          attempts: attempts.map((a) => mapExamAttemptSummary(a, best.pendingGrade ? null : best.id)),
        }
      : null;
    out.push(exam);
  }
  return out;
}

async function listTeacherExams(classId) {
  const rows = await q(
    `SELECT e.*, COALESCE(co.title, '') AS course_title,
            (SELECT tp.id FROM integration_task_point tp WHERE tp.class_id=e.class_id AND tp.source='integration_exam' AND tp.source_id=e.id LIMIT 1) AS task_point_id
       FROM integration_exam e LEFT JOIN courses co ON co.id=e.course_id
      WHERE e.class_id=? ORDER BY e.id DESC`, [classId]);
  const subRows = await q(
    `SELECT s.exam_id, s.user_id, s.score, s.objective_score, s.pending_grade, s.passed
       FROM integration_exam_submission s JOIN integration_exam e ON e.id=s.exam_id
      WHERE e.class_id=?`, [classId]);
  const byExam = new Map();
  for (const r of subRows) {
    const k = Number(r.exam_id);
    if (!byExam.has(k)) byExam.set(k, []);
    byExam.get(k).push(r);
  }
  return rows.map((row) => {
    const stats = summarizeExamAttempts(byExam.get(Number(row.id)) || []);
    return mapExam(row, {
      ...stats,
      taskPointId: row.task_point_id || null,
      state: row.status === 'published' ? examWindowState(row) : row.status,
    });
  });
}

async function getExamRow(examId) {
  return q1(
    `SELECT e.*, COALESCE(co.title, '') AS course_title FROM integration_exam e
       LEFT JOIN courses co ON co.id=e.course_id WHERE e.id=?`, [Number(examId)]);
}

const mapEvent = (e) => ({
  id: e.id,
  eventType: e.event_type,
  actorRole: e.actor_role,
  userId: e.user_id,
  userName: e.user_name || null,
  classId: e.class_id,
  className: e.class_name || null,
  courseId: e.course_id,
  courseTitle: e.course_title || null,
  payload: typeof e.payload === 'string' ? safeJson(e.payload) : e.payload,
  occurredAt: e.occurred_at,
});
function safeJson(s) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

async function recentEvents({ where = '', params = [], limit = 20 } = {}) {
  const rows = await q(
    `SELECT e.*, COALESCE(u.name, au.name) AS user_name, c.name AS class_name, co.title AS course_title
       FROM learn_event e
       LEFT JOIN users u ON e.actor_role='student' AND u.id = e.user_id
       LEFT JOIN admin_users au ON e.actor_role='teacher' AND au.id = e.user_id
       LEFT JOIN integration_class c ON c.id = e.class_id
       LEFT JOIN courses co ON co.id = e.course_id
       ${where}
      ORDER BY e.id DESC LIMIT ?`,
    [...params, Number(limit)]
  );
  return rows.map(mapEvent);
}

// ---------------------------------------------------------------------------
// Express 应用
// ---------------------------------------------------------------------------
const app = express();
// 安全响应头交给 Helmet 生态维护：保留原 Referrer-Policy，关闭本地 HTTP 下会强制升级的 upgrade-insecure-requests
app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'upgrade-insecure-requests': null,
      'connect-src': ["'self'", 'https://srs.study.badhope.top'],
      'media-src': ["'self'", 'blob:', 'https://srs.study.badhope.top', 'https://playedu.s3.study.badhope.top'],
      'img-src': ["'self'", 'data:', 'blob:', 'https://playedu.s3.study.badhope.top'],
      'worker-src': ["'self'", 'blob:'],
    },
  },
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: 'same-origin' },
}));
// gzip 压缩静态资源与 JSON 响应；AI 流式接口保持不压缩，避免缓冲破坏逐字输出
app.use(compression({
  threshold: 1024,
  filter: (req, res) => (req.path.startsWith('/api/assistant/') ? false : compression.filter(req, res)),
}));
app.use(express.json({ limit: '1mb' }));
// Express 5 在无请求体时不再默认填充 {}，这里统一补空对象，避免旧处理函数读 req.body.* 报错
app.use((req, res, next) => { if (req.body == null) req.body = {}; next(); });
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: '登录尝试过于频繁，请稍后再试' },
});

// ---------------------------------------------------------------------------
// v0.4.0 班级资料 / 课程通知 / 直播课堂 / SRS 回调
// ---------------------------------------------------------------------------
const RESOURCE_PREVIEW_EXTS = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv', '.png', '.jpg', '.jpeg', '.webp', '.gif']);
const publicResourceUrl = (r) => `${PUBLIC_HUB_URL}/api/public/resources/${r.public_token}/${encodeURIComponent(r.original_name)}`;
const resourcePreviewUrl = (r) => {
  const ext = path.extname(String(r.original_name || '')).toLowerCase();
  if (!RESOURCE_PREVIEW_EXTS.has(ext)) return null;
  const encoded = Buffer.from(publicResourceUrl(r), 'utf8').toString('base64');
  return `${KKFILEVIEW_PUBLIC_URL}/onlinePreview?url=${encodeURIComponent(encoded)}`;
};
const mapResource = (r) => ({
  id: r.id, classId: r.class_id, title: r.title, name: r.original_name,
  mime: r.mime_type, size: Number(r.size || 0), createdAt: r.created_at,
  downloadUrl: `/api/resources/${r.id}/download`,
  previewUrl: resourcePreviewUrl(r),
  previewable: !!resourcePreviewUrl(r),
});
async function listClassResources(classId) {
  const rows = await q('SELECT * FROM integration_class_resource WHERE class_id=? ORDER BY id DESC', [classId]);
  return rows.map(mapResource);
}
const mapAnnouncement = (r, extra = {}) => ({
  id: r.id, classId: r.class_id, title: r.title, content: r.content,
  pinned: !!Number(r.pinned || 0), createdAt: r.created_at, ...extra,
});
async function listTeacherAnnouncements(classId) {
  const rows = await q('SELECT * FROM integration_announcement WHERE class_id=? ORDER BY pinned DESC, id DESC', [classId]);
  const total = Number((await q1('SELECT COUNT(*) AS n FROM integration_class_member WHERE class_id=?', [classId]))?.n || 0);
  const reads = await q('SELECT announcement_id, COUNT(*) AS n FROM integration_announcement_read r JOIN integration_announcement a ON a.id=r.announcement_id WHERE a.class_id=? GROUP BY announcement_id', [classId]);
  const readMap = new Map(reads.map((x) => [Number(x.announcement_id), Number(x.n || 0)]));
  return rows.map((r) => mapAnnouncement(r, { readCount: readMap.get(Number(r.id)) || 0, totalMembers: total }));
}
async function listStudentAnnouncements(classId, userId) {
  const rows = await q(
    `SELECT a.*, EXISTS(SELECT 1 FROM integration_announcement_read r WHERE r.announcement_id=a.id AND r.user_id=?) AS is_read
       FROM integration_announcement a WHERE a.class_id=? ORDER BY a.pinned DESC, a.id DESC`, [userId, classId]);
  return rows.map((r) => mapAnnouncement(r, { read: !!Number(r.is_read) }));
}
const liveRoomShape = (r, { teacher = false, className = '' } = {}) => {
  const key = String(r.stream_key || '');
  return {
    id: r.id, classId: r.class_id, title: r.title, status: r.status,
    createdAt: r.created_at, endedAt: r.ended_at || null,
    hlsUrl: `${SRS_HTTP_PUBLIC_URL}/live/${key}.m3u8`,
    flvUrl: `${SRS_HTTP_PUBLIC_URL}/live/${key}.flv`,
    ...(className ? { className } : {}),
    ...(teacher ? { streamKey: key, pushUrl: `${SRS_RTMP_PUBLIC_URL}/${key}`, rtmpUrl: `${SRS_RTMP_PUBLIC_URL}/${key}` } : {}),
  };
};
async function listLiveRooms(classId, { teacher = false, limit = 6 } = {}) {
  const rows = await q('SELECT * FROM integration_live_room WHERE class_id=? ORDER BY id DESC LIMIT ?', [classId, Number(limit)]);
  return rows.map((r) => liveRoomShape(r, { teacher }));
}
async function getActiveLive(classId, { teacher = false } = {}) {
  const r = await q1("SELECT * FROM integration_live_room WHERE class_id=? AND status='active' ORDER BY id DESC LIMIT 1", [classId]);
  return r ? liveRoomShape(r, { teacher }) : null;
}

// v0.5.0 班级群聊（班级内教师与学员均可发言；按用户记录最后已读消息 ID）
const CHAT_MAX_LEN = 1000;
const mapChatMessage = (r) => ({
  id: Number(r.id), classId: Number(r.class_id), role: r.sender_role, senderId: Number(r.sender_id),
  senderName: r.sender_role === 'teacher' ? displayTeacher(r.sender_name) : (r.sender_name || '学员'),
  content: r.content, createdAt: r.created_at,
});
const CHAT_SELECT_SQL = `SELECT m.*, COALESCE(u.name, au.name) AS sender_name
  FROM integration_chat_message m
  LEFT JOIN users u ON m.sender_role='student' AND u.id=m.sender_id
  LEFT JOIN admin_users au ON m.sender_role='teacher' AND au.id=m.sender_id`;
async function listChatMessages(classId, afterId = 0, limit = 60) {
  const rows = await q(`${CHAT_SELECT_SQL} WHERE m.class_id=? AND m.id > ? ORDER BY m.id ASC LIMIT ?`, [classId, Number(afterId) || 0, Number(limit) || 60]);
  return rows.map(mapChatMessage);
}
async function getChatMessage(id) {
  const row = await q1(`${CHAT_SELECT_SQL} WHERE m.id=?`, [Number(id)]);
  return row ? mapChatMessage(row) : null;
}
async function chatUnreadCount(classId, role, uid) {
  const r = await q1(
    `SELECT COUNT(*) AS n FROM integration_chat_message m
       LEFT JOIN integration_chat_read cr ON cr.class_id=m.class_id AND cr.user_role=? AND cr.user_id=?
      WHERE m.class_id=? AND m.id > COALESCE(cr.last_read_id, 0) AND NOT (m.sender_role=? AND m.sender_id=?)`,
    [role, uid, classId, role, uid]);
  return Number(r?.n || 0);
}
async function markChatRead(classId, role, uid, lastId) {
  const latestRow = await q1('SELECT COALESCE(MAX(id), 0) AS mx FROM integration_chat_message WHERE class_id=?', [classId]);
  const mx = Number(latestRow?.mx || 0);
  const target = lastId == null || lastId === '' ? mx : Math.min(mx, Math.max(0, Number(lastId) || 0));
  await q(
    `INSERT INTO integration_chat_read (class_id, user_role, user_id, last_read_id) VALUES (?,?,?,?)
     ON DUPLICATE KEY UPDATE last_read_id=GREATEST(last_read_id, VALUES(last_read_id)), updated_at=NOW(3)`,
    [classId, role, uid, target]);
  return target;
}
async function assertChatAccess(user, classId) {
  if (user.role === 'teacher') {
    const own = await classOwnedBy(classId, user.uid);
    if (!own.ok) return { ok: false, status: own.status, msg: own.msg };
    return { ok: true };
  }
  if (user.role === 'student') {
    const m = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [classId, user.uid]);
    if (!m) return { ok: false, status: 403, msg: '你不在该班级中' };
    return { ok: true };
  }
  return { ok: false, status: 403, msg: '没有权限访问班级群聊' };
}
const resourceUploadMw = multer({ storage: multer.memoryStorage(), defParamCharset: 'utf8', limits: { fileSize: MAX_FILE_SIZE, files: 1 } }).single('file');
function parseResourceUpload(req, res, next) {
  if (!req.is('multipart/form-data')) return next(new HttpError(400, '请选择要上传的文件'));
  resourceUploadMw(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(400, '单个资料不能超过 10MB'));
    if (err.code === 'LIMIT_UNEXPECTED_FILE') return next(new HttpError(400, '上传字段不正确，请使用 file 字段'));
    return next(new HttpError(400, '资料上传失败：' + (err.message || '格式错误')));
  });
}
const srsReply = (res, code, message = '') => {
  if (message) console.warn('[hub] srs hook reject:', message);
  res.status(code).type('text/plain').send(code === 200 ? '0' : '1');
};

// v0.7.0 内置课程进度同步（只接受结构化小 JSON，供个人画像与教师班级分析使用）
const BUILTIN_COURSE_RE = /^[a-z0-9-]{1,64}$/;
function sanitizeBuiltinProgress(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const intList = (arr) => [...new Set((Array.isArray(arr) ? arr : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 500))].sort((a, b) => a - b);
  const quiz = {};
  if (src.quiz && typeof src.quiz === 'object') {
    for (const [k, v] of Object.entries(src.quiz)) {
      const idx = Number(k);
      if (!Number.isInteger(idx) || idx < 0 || idx > 500) continue;
      if (v && typeof v === 'object') {
        const total = Math.max(0, Math.min(50, Number(v.total) || 0));
        const correct = Math.max(0, Math.min(total || 50, Number(v.correct) || 0));
        quiz[idx] = { correct, total };
      } else if (Number.isFinite(Number(v))) {
        quiz[idx] = { correct: Math.max(0, Math.min(50, Number(v) || 0)), total: 0 };
      }
    }
  }
  const last = Number(src.last);
  return {
    done: intList(src.done),
    visited: intList(src.visited),
    quiz,
    last: Number.isInteger(last) && last >= 0 && last <= 500 ? last : null,
  };
}

function mergeBuiltinProgress(a, b) {
  const A = sanitizeBuiltinProgress(a), B = sanitizeBuiltinProgress(b);
  const quiz = { ...A.quiz };
  for (const [k, v] of Object.entries(B.quiz || {})) {
    const old = quiz[k];
    if (!old) quiz[k] = v;
    else quiz[k] = { correct: Math.max(Number(old.correct) || 0, Number(v.correct) || 0), total: Math.max(Number(old.total) || 0, Number(v.total) || 0) };
  }
  return { done: [...new Set([...A.done, ...B.done])].sort((x, y) => x - y), visited: [...new Set([...A.visited, ...B.visited])].sort((x, y) => x - y), quiz, last: B.last != null ? B.last : A.last };
}
async function loadBuiltinQuizEvents(userId, limit = 300) {
  const rows = await q("SELECT id, payload, occurred_at FROM learn_event WHERE user_id=? AND event_type='builtin_quiz_submit' ORDER BY id DESC LIMIT ?", [userId, limit]);
  return rows.reverse();
}
function builtinEventInfo(row) {
  let p = {}; try { p = typeof row.payload === 'string' ? JSON.parse(row.payload) : (row.payload || {}); } catch { p = {}; }
  return { ...p, _ts: wrongBookTime(row.occurred_at), _id: row.id };
}

// ---- 鉴权 ----
app.post('/api/auth/login', loginLimiter, async (req, res) => {
  const { email = '', password = '' } = req.body || {};
  if (!email.trim() || !password) return res.status(400).json({ error: '请输入邮箱和密码' });
  // 先查本地账号表：管理员走后台登录接口，学员走前台登录接口，避免管理员登录误触学员接口的失败限速
  const admin = await q1('SELECT id, email, name FROM admin_users WHERE email=?', [email.trim()]);
  let payload = null;
  try {
    const ep = admin ? `${PLAYEDU_API}/backend/v1/auth/login` : `${PLAYEDU_API}/api/v1/auth/login/password`;
    const r = await fetch(ep, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), password }),
    });
    payload = await r.json();
  } catch (e) {
    return res.status(502).json({ error: '无法连接 PlayEdu 认证服务' });
  }
  if (!payload || payload.code !== 0) return res.status(401).json({ error: payload?.msg || '邮箱或密码错误' });

  let user;
  if (admin) {
    user = { id: Number(admin.id), role: 'teacher', name: admin.name, email: admin.email };
  } else {
    const u = await q1('SELECT id, email, name, avatar FROM users WHERE email=? AND deleted=0', [email.trim()]);
    if (!u) return res.status(401).json({ error: '账号不存在' });
    user = { id: Number(u.id), role: 'student', name: u.name || u.email.split('@')[0], email: u.email, avatar: u.avatar || 0 };
  }
  setSessionCookie(res, user, req);
  await addEvent({ userId: user.id, role: user.role, eventType: 'login', payload: { email: user.email } });
  res.json({ user });
});


// ---- v1.2.0 账号闭环：注册 / 教师邀请 / 找回密码 / 修改密码 ----
function md5Pw(password, salt) { return crypto.createHash('md5').update(String(password) + String(salt)).digest('hex'); }
function randSalt(n = 6) { return crypto.randomBytes(12).toString('base64url').replace(/[^A-Za-z0-9]/g, 'x').slice(0, n); }
function validEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 32; }
function passwordProblem(pw) {
  const v = String(pw || '');
  if (v.length < 8) return '密码至少 8 位';
  if (v.length > 64) return '密码最多 64 位';
  if (!/[A-Za-z]/.test(v) || !/[0-9]/.test(v)) return '密码需同时包含字母和数字';
  return '';
}
async function accountByEmail(email) {
  const admin = await q1('SELECT id, email, name FROM admin_users WHERE email=?', [email]);
  if (admin) return { role: 'teacher', id: Number(admin.id), email: admin.email, name: admin.name || '老师' };
  const u = await q1('SELECT id, email, name FROM users WHERE email=? AND deleted=0', [email]);
  if (u) return { role: 'student', id: Number(u.id), email: u.email, name: u.name || String(u.email).split('@')[0] };
  return null;
}
app.post('/api/auth/register', loginLimiter, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const name = String(req.body?.name || '').trim().slice(0, 24);
  const password = String(req.body?.password || '');
  const role = req.body?.role === 'teacher' ? 'teacher' : 'student';
  const agree = req.body?.agree === true || req.body?.agree === 'true' || req.body?.agree === 1;
  if (!agree) return res.status(400).json({ error: '请先阅读并同意《用户协议》和《隐私政策》' });
  if (!validEmail(email)) return res.status(400).json({ error: '请输入有效邮箱（不超过 32 个字符）' });
  if (!name) return res.status(400).json({ error: '请输入姓名或昵称' });
  const pp = passwordProblem(password);
  if (pp) return res.status(400).json({ error: pp });
  if (await accountByEmail(email)) return res.status(409).json({ error: '该邮箱已注册，请直接登录或找回密码' });
  let invite = null;
  if (role === 'teacher') {
    const code = String(req.body?.inviteCode || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ error: '教师注册需要管理员提供的邀请码' });
    invite = await q1('SELECT * FROM integration_teacher_invite WHERE code=? AND used_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())', [code]);
    if (!invite) return res.status(400).json({ error: '教师邀请码无效或已过期' });
  }
  const salt = randSalt(6);
  const hash = md5Pw(password, salt);
  const ip = String(req.ip || '').replace(/^::ffff:/, '').slice(0, 15) || '0.0.0.0';
  let user;
  try {
    if (role === 'teacher') {
      const r = await q('INSERT INTO admin_users (name, email, password, salt, login_ip, created_at, updated_at) VALUES (?,?,?,?,?,NOW(),NOW())', [name, email, hash, salt, ip]);
      user = { id: Number(r.insertId), role: 'teacher', name, email };
      await q('UPDATE integration_teacher_invite SET used_by=?, used_at=NOW() WHERE code=?', [user.id, invite.code]);
    } else {
      const r = await q(
        `INSERT INTO users (email, name, avatar, password, salt, id_card, credit1, create_ip, create_city, is_active, is_lock, is_verify, verify_at, is_set_password, created_at, updated_at, from_scene, deleted)
         VALUES (?,?,1,?,?,'',0,?, '',1,0,1,NOW(),1,NOW(),NOW(),0,0)`,
        [email, name, hash, salt, ip]);
      user = { id: Number(r.insertId), role: 'student', name, email, avatar: 1 };
    }
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: '该邮箱已注册，请直接登录' });
    throw e;
  }
  await q("INSERT INTO integration_audit_log (actor_id, actor_role, action, target_type, target_id, detail_json) VALUES (?,?,?,?,?,?)",
    [user.id, role, 'register', 'user', String(user.id), JSON.stringify({ email, role, invite: invite ? invite.code : null })]);
  setSessionCookie(res, user, req);
  await addEvent({ userId: user.id, role, eventType: 'register', payload: { email, role } });
  res.json({ ok: true, user });
});

app.post('/api/auth/forgot-password', loginLimiter, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const generic = { ok: true, message: '如果该邮箱已注册，我们已发送重置链接，15 分钟内有效' };
  if (!email || !validEmail(email)) return res.status(400).json({ error: '请输入有效邮箱' });
  const acc = await accountByEmail(email);
  if (!acc) return res.json(generic);
  const token = crypto.randomBytes(24).toString('hex');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  await q('UPDATE integration_password_reset SET used_at=NOW() WHERE role=? AND user_id=? AND used_at IS NULL', [acc.role, acc.id]);
  await q('INSERT INTO integration_password_reset (role, user_id, email, token_hash, expires_at) VALUES (?,?,?,?, DATE_ADD(NOW(), INTERVAL 15 MINUTE))', [acc.role, acc.id, acc.email, hash]);
  const base = (process.env.PUBLIC_HUB_URL || 'https://study.badhope.top').replace(/\/+$/, '');
  const link = `${base}/#/reset-password?token=${token}&role=${acc.role}`;
  const mail = await sendMail({
    to: acc.email,
    subject: '【学习不通】重置密码',
    text: `你好 ${acc.name}：\n\n请点击下面的链接重置学习不通密码（15 分钟内有效）：\n${link}\n\n如果这不是你本人操作，请忽略本邮件。`,
    key: 'reset',
    throttleMs: 30000,
  });
  if (!mail.ok && !mail.skipped) console.warn('[hub] reset mail failed:', mail.error || mail.reason);
  if (process.env.NODE_ENV !== 'production' && !mail.ok) return res.json({ ...generic, devResetUrl: link });
  res.json(generic);
});

app.post('/api/auth/reset-password', loginLimiter, async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const password = String(req.body?.password || '');
  if (!/^[a-f0-9]{48}$/.test(token)) return res.status(400).json({ error: '重置链接无效' });
  const pp = passwordProblem(password);
  if (pp) return res.status(400).json({ error: pp });
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const row = await q1('SELECT * FROM integration_password_reset WHERE token_hash=? AND used_at IS NULL AND expires_at > NOW() ORDER BY id DESC LIMIT 1', [hash]);
  if (!row) return res.status(400).json({ error: '重置链接已失效或已使用，请重新申请' });
  const salt = randSalt(6);
  const hashPw = md5Pw(password, salt);
  if (row.role === 'teacher') await q('UPDATE admin_users SET password=?, salt=?, updated_at=NOW() WHERE id=?', [hashPw, salt, row.user_id]);
  else await q('UPDATE users SET password=?, salt=?, updated_at=NOW() WHERE id=?', [hashPw, salt, row.user_id]);
  await q('UPDATE integration_password_reset SET used_at=NOW() WHERE id=?', [row.id]);
  await q("INSERT INTO integration_audit_log (actor_id, actor_role, action, target_type, target_id, detail_json) VALUES (?,?,?,?,?,?)",
    [row.user_id, row.role, 'password_reset', 'user', String(row.user_id), JSON.stringify({ email: row.email })]);
  res.json({ ok: true });
});

app.post('/api/auth/change-password', auth(), loginLimiter, async (req, res) => {
  const oldPassword = String(req.body?.oldPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  if (!oldPassword) return res.status(400).json({ error: '请输入当前密码' });
  const pp = passwordProblem(newPassword);
  if (pp) return res.status(400).json({ error: pp });
  if (oldPassword === newPassword) return res.status(400).json({ error: '新密码不能与当前密码相同' });
  const table = req.user.role === 'teacher' ? 'admin_users' : 'users';
  const row = await q1(`SELECT password, salt FROM ${table} WHERE id=?`, [req.user.uid]);
  if (!row) return res.status(404).json({ error: '账号不存在' });
  if (md5Pw(oldPassword, row.salt) !== String(row.password)) return res.status(400).json({ error: '当前密码不正确' });
  const salt = randSalt(6);
  await q(`UPDATE ${table} SET password=?, salt=?, updated_at=NOW() WHERE id=?`, [md5Pw(newPassword, salt), salt, req.user.uid]);
  await q("INSERT INTO integration_audit_log (actor_id, actor_role, action, target_type, target_id, detail_json) VALUES (?,?,?,?,?,?)",
    [req.user.uid, req.user.role, 'password_change', 'user', String(req.user.uid), null]);
  res.json({ ok: true });
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  const s = verifySession(parseCookies(req).hub_session);
  if (!s) return res.status(401).json({ error: '未登录' });
  const adminEmails = String(process.env.ADMIN_EMAILS || 'admin@playedu.xyz').split(',').map((x) => x.trim().toLowerCase());
  res.json({ user: { id: s.uid, role: s.role, name: s.name, email: s.email, isAdmin: s.role === 'teacher' && adminEmails.includes(String(s.email || '').toLowerCase()) } });
});

app.get('/api/health', async (req, res) => {
  res.json({ ok: true, service: 'integration-hub', version: HUB_VERSION, schemaVersion: SCHEMA_VERSION, time: new Date().toISOString() });
});
app.get('/api/health/details', auth('teacher'), async (req, res) => {
  const r = await q1('SELECT COUNT(*) AS n FROM integration_class');
  const clamav = await clamavHealth();
  res.json({ ok: true, service: 'integration-hub', version: HUB_VERSION, schemaVersion: SCHEMA_VERSION, classes: r ? r.n : 0, codeSandbox: availableCodeLanguages(), codeSandboxIsolation: sandboxIsolationInfo(), storage: { driver: storageInfo().driver, s3Configured: storageInfo().s3Configured }, virusScan: { ...clamav, heuristics: true }, mail: { configured: mailConfig().configured }, time: new Date().toISOString() });
});

// v0.0.28 代码沙箱支持的语言与当前服务器可用性
app.get('/api/code-languages', auth('teacher'), async (req, res) => {
  res.json({ languages: availableCodeLanguages(), limits: CODE_LIMITS });
});

// 课程封面/头像等媒体代理（避免浏览器跨域直连 S3）
app.get('/api/media/:rid', async (req, res) => {
  const r = await q1('SELECT path, extension FROM resource WHERE id=?', [req.params.rid]);
  if (!r) return res.status(404).end();
  const upstream = await fetch(`${S3_PUBLIC_ENDPOINT}/${S3_BUCKET}/${r.path}`);
  if (!upstream.ok) return res.status(404).end();
  const type = mime.lookup(String(r.extension || '').replace(/^\./, '')) || 'application/octet-stream';
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  const buf = Buffer.from(await upstream.arrayBuffer());
  res.end(buf);
});

// v0.31.0 附件在线预览：HMAC 短期公开链接供 kkFileView 抓取 + 权限校验后跳转
const FILE_PREVIEW_SECRET = process.env.FILE_PREVIEW_SECRET || SESSION_SECRET;
const signFilePreview = (id, exp) => crypto.createHmac('sha256', FILE_PREVIEW_SECRET).update(`${id}:${exp}`).digest('hex').slice(0, 32);
app.get('/api/public/files/:id', async (req, res) => {
  const id = Number(req.params.id); const exp = Number(req.query.exp || 0); const token = String(req.query.token || '');
  if (!Number.isInteger(id) || !Number.isFinite(exp) || exp < Date.now() || token !== signFilePreview(id, exp)) return res.status(403).end();
  const f = await q1('SELECT * FROM integration_file WHERE id=?', [id]);
  if (!f) return res.status(404).end();
  const ok = await streamStoredFile(res, f, { inline: true, cacheControl: 'private, max-age=60' });
  if (!ok && !res.headersSent) res.status(404).end();
});
app.get('/api/files/:id/preview', auth(), async (req, res) => {
  const id = Number(req.params.id);
  const f = await q1('SELECT * FROM integration_file WHERE id=?', [id]);
  if (!f) return res.status(404).json({ error: '附件不存在' });
  if (req.user.role === 'teacher') { const own = await classOwnedBy(f.class_id, req.user.uid); if (!own.ok) return res.status(own.status).json({ error: own.msg }); }
  else if (req.user.role === 'student') {
    const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [f.class_id, req.user.uid]);
    if (!member) return res.status(403).json({ error: '你不在该班级中' });
    if (f.kind !== 'homework_ref' && Number(f.user_id) !== Number(req.user.uid)) return res.status(403).json({ error: '只能预览自己的作业附件' });
  } else return res.status(403).json({ error: '没有权限预览该附件' });
  if (!filePreviewable(f.original_name)) return res.status(400).json({ error: '该附件类型不支持在线预览，请下载查看' });
  const exp = Date.now() + 10 * 60 * 1000;
  const publicUrl = `${PUBLIC_HUB_URL}/api/public/files/${id}?exp=${exp}&token=${signFilePreview(id, exp)}`;
  const ext = path.extname(String(f.original_name || '')).toLowerCase();
  if (['.txt', '.md', '.csv', '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) return res.redirect(publicUrl);
  const encoded = Buffer.from(publicUrl, 'utf8').toString('base64');
  res.redirect(`${KKFILEVIEW_PUBLIC_URL}/onlinePreview?url=${encodeURIComponent(encoded)}`);
});

// ---- v0.0.11 作业附件下载（教师需为班级所有者；学员仅可下载本班作业要求附件与自己的提交附件） ----
app.get('/api/files/:id', auth(), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: '附件不存在' });
  const f = await q1('SELECT * FROM integration_file WHERE id=?', [id]);
  if (!f) return res.status(404).json({ error: '附件不存在' });
  if (req.user.role === 'teacher') {
    const own = await classOwnedBy(f.class_id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
  } else if (req.user.role === 'student') {
    const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [f.class_id, req.user.uid]);
    if (!member) return res.status(403).json({ error: '你不在该班级中' });
    if (f.kind !== 'homework_ref' && Number(f.user_id) !== Number(req.user.uid)) return res.status(403).json({ error: '只能下载自己的作业附件' });
  } else {
    return res.status(403).json({ error: '没有权限下载该附件' });
  }
  const ok = await streamStoredFile(res, f, { inline: false, cacheControl: 'private, no-store' });
  if (!ok && !res.headersSent) return res.status(404).json({ error: '附件文件不存在或已被清理' });
});


// v1.2.0 课程资料存储统一走 file-storage（S3 或本地），支持 Range 流式播放/下载
async function resourceBuffer(r) {
  if (String(r.storage_driver || 'local') === 's3' && r.storage_key) {
    const obj = await getFileObject(r.storage_name, r.storage_key);
    if (!obj || !obj.Body) throw new Error('S3 对象不存在');
    return Buffer.from(await obj.Body.transformToByteArray());
  }
  return fs.promises.readFile(path.join(UPLOAD_DIR, path.basename(String(r.storage_name || ''))));
}
async function streamResourceObject(req, res, r, { inline = false } = {}) {
  const ext = path.extname(String(r.original_name || '')).toLowerCase();
  const textExt = ['.txt', '.md', '.csv'].includes(ext);
  const contentType = textExt ? 'text/plain; charset=utf-8' : (mime.contentType(String(r.original_name || '')) || r.mime_type || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', contentDisposition(r.original_name || 'resource', { type: inline ? 'inline' : 'attachment' }));
  if (String(r.storage_driver || 'local') === 's3' && r.storage_key) {
    try {
      const range = req && req.headers && req.headers.range ? String(req.headers.range) : undefined;
      const obj = await getFileObject(r.storage_name, r.storage_key, range ? { range } : {});
      if (!obj || !obj.Body) { res.status(404).end(); return false; }
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', obj.ContentType || contentType);
      res.setHeader('Cache-Control', inline ? 'private, max-age=300' : 'private, no-store');
      if (obj.ContentRange) { res.status(206); res.setHeader('Content-Range', obj.ContentRange); }
      if (obj.ContentLength) res.setHeader('Content-Length', String(obj.ContentLength));
      Readable.fromWeb(obj.Body).on('error', () => { try { res.destroy(); } catch { /* ignore */ } }).pipe(res);
      return true;
    } catch (e) { console.warn('[hub] resource s3 stream failed:', e.message); res.status(404).end(); return false; }
  }
  const abs = path.join(UPLOAD_DIR, path.basename(String(r.storage_name || '')));
  try { const st = await fs.promises.stat(abs); if (!st.isFile()) throw new Error('not a file'); } catch { res.status(404).end(); return false; }
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', inline ? 'private, max-age=300' : 'private, no-store');
  if (inline) { res.sendFile(abs); return true; }
  res.download(abs, r.original_name, (err) => { if (err && !res.headersSent) res.status(500).json({ error: '资料下载失败' }); });
  return true;
}

// ---- v0.4.0 班级资料（上传 / 下载 / kkFileView 在线预览） ----
app.get('/api/public/resources/:token/:name', async (req, res) => {
  const r = await q1('SELECT * FROM integration_class_resource WHERE public_token=?', [String(req.params.token || '')]);
  if (!r) return res.status(404).end();
  await streamResourceObject(req, res, r, { inline: true });
});

app.get('/api/resources/:id/download', auth(), async (req, res) => {
  const id = Number(req.params.id);
  const r = await q1('SELECT * FROM integration_class_resource WHERE id=?', [id]);
  if (!r) return res.status(404).json({ error: '资料不存在' });
  if (req.user.role === 'teacher') {
    const own = await classOwnedBy(r.class_id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
  } else if (req.user.role === 'student') {
    const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [r.class_id, req.user.uid]);
    if (!member) return res.status(403).json({ error: '你不在该班级中' });
  } else return res.status(403).json({ error: '没有权限下载该资料' });
  const streamed = await streamResourceObject(req, res, r, { inline: false });
  if (!streamed && !res.headersSent) return res.status(404).json({ error: '资料文件不存在或已被清理' });
});

async function indexResourceText(resource) {
  const r = typeof resource === 'object' && resource ? resource : await q1('SELECT * FROM integration_class_resource WHERE id=?', [Number(resource)]);
  if (!r) return { ok: false, status: 'failed', error: '资料不存在' };
  let out;
  try {
    const buf = await resourceBuffer(r);
    out = await extractResourceText(buf, { originalName: r.original_name, mimeType: r.mime_type });
  } catch (e) {
    out = { ok: false, text: '', engine: '', error: `读取文件失败：${String(e && e.message || e).slice(0, 160)}` };
  }
  const status = out.ok ? 'ok' : 'failed';
  await q(
    `INSERT INTO integration_resource_text (resource_id, status, engine, text, error) VALUES (?,?,?,?,?)
     ON DUPLICATE KEY UPDATE status=VALUES(status), engine=VALUES(engine), text=VALUES(text), error=VALUES(error)`,
    [r.id, status, out.engine || '', out.text || '', String(out.error || '').slice(0, 500)]);
  return { ok: !!out.ok, status, engine: out.engine || '', error: out.error || '', chars: (out.text || '').length };
}

async function retrieveResourceContextForStudent(user, requestedClassId, query) {
  const cid = Number(requestedClassId || 0);
  const rows = await q(
    `SELECT r.id AS resource_id, r.class_id, r.title, r.original_name, rt.text
       FROM integration_class_resource r
       JOIN integration_class_member m ON m.class_id=r.class_id AND m.user_id=?
       JOIN integration_resource_text rt ON rt.resource_id=r.id AND rt.status='ok'
      ${cid ? 'AND r.class_id=?' : ''}
      ORDER BY r.id DESC LIMIT 40`, cid ? [user.uid, cid] : [user.uid]);
  if (!rows.length) return { refs: [], block: '', matched: false };
  const resources = rows.map((r) => ({ resourceId: r.resource_id, classId: r.class_id, title: r.title, originalName: r.original_name, text: r.text }));
  return searchResourceChunks(resources, query, { limit: 2, maxContextChars: 1200 });
}

app.post('/api/teacher/classes/:id/resources', auth('teacher'), uploadLimiter, parseResourceUpload, async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  if (!req.file) return res.status(400).json({ error: '请选择要上传的资料文件' });
  const [f] = prepareUploadedFiles([req.file]);
  const rscan = await scanAttachment(f.buffer, f.originalName);
  if (!rscan.ok) return res.status(400).json({ error: rscan.reason || '资料未通过病毒扫描' });
  const quotaMb = Number(process.env.CLASS_STORAGE_QUOTA_MB || 500);
  const usedBytes = await classStorageUsedBytes(classId);
  if (quotaMb > 0 && usedBytes + Number(f.size || 0) > quotaMb * 1024 * 1024) {
    return res.status(413).json({ error: `班级存储空间不足：已用 ${(usedBytes / 1024 / 1024).toFixed(1)} MB，上限 ${quotaMb} MB（包含作业附件与课程资料）` });
  }
  const useS3 = storageConfig().driver === 's3';
  let storedKey = null; let abs = null;
  if (useS3) {
    const put = await putFileObject(f.storageName, f.buffer, f.mimeType);
    storedKey = put.key;
  } else {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    abs = path.join(UPLOAD_DIR, f.storageName);
    await fs.promises.writeFile(abs, f.buffer, { flag: 'wx' });
  }
  try {
    const title = String(req.body?.title || '').trim().slice(0, 160) || f.originalName.replace(/\.[^.]+$/, '').slice(0, 160) || '课程资料';
    const token = crypto.randomBytes(16).toString('hex');
    const r = await q(
      'INSERT INTO integration_class_resource (class_id, uploader_id, title, original_name, mime_type, size, storage_name, public_token, storage_driver, storage_key) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [classId, req.user.uid, title, f.originalName, f.mimeType, f.size, f.storageName, token, useS3 ? 's3' : 'local', storedKey]
    );
    const row = await q1('SELECT * FROM integration_class_resource WHERE id=?', [r.insertId]);
    let indexInfo = null;
    try { indexInfo = await indexResourceText(row); } catch (e) { indexInfo = { ok: false, status: 'failed', error: String(e && e.message || e).slice(0, 160) }; }
    await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'resource_upload', payload: { title: row.title, indexStatus: indexInfo.status, storage: useS3 ? 's3' : 'local' } });
    res.json({ resource: mapResource(row), index: indexInfo });
  } catch (e) {
    if (abs) { try { await fs.promises.unlink(abs); } catch { /* ignore */ } }
    if (storedKey) { try { await deleteFileObject(f.storageName, storedKey); } catch { /* ignore */ } }
    throw e;
  }
});

app.delete('/api/teacher/resources/:id', auth('teacher'), async (req, res) => {
  const r = await q1('SELECT * FROM integration_class_resource WHERE id=?', [Number(req.params.id)]);
  if (!r) return res.status(404).json({ error: '资料不存在' });
  const own = await classOwnedBy(r.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q('DELETE FROM integration_resource_text WHERE resource_id=?', [r.id]);
  await q('DELETE FROM integration_class_resource WHERE id=?', [r.id]);
  try {
    if (String(r.storage_driver || 'local') === 's3' && r.storage_key) await deleteFileObject(r.storage_name, r.storage_key);
    else await fs.promises.unlink(path.join(UPLOAD_DIR, path.basename(String(r.storage_name || ''))));
  } catch (e) { if (e.code !== 'ENOENT') console.warn('[hub] resource unlink failed:', e.message); }
  res.json({ ok: true });
});

// v0.28.0 课程资料索引状态与重新索引（教师）
app.get('/api/teacher/resources/:id/index', auth('teacher'), async (req, res) => {
  const r = await q1('SELECT * FROM integration_class_resource WHERE id=?', [Number(req.params.id)]);
  if (!r) return res.status(404).json({ error: '资料不存在' });
  const own = await classOwnedBy(r.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const st = await q1("SELECT resource_id, status, engine, error, CHAR_LENGTH(COALESCE(text, '')) AS chars, updated_at FROM integration_resource_text WHERE resource_id=?", [r.id]);
  res.json({ index: st ? { status: st.status, engine: st.engine, error: st.error, chars: Number(st.chars || 0), updatedAt: st.updated_at } : { status: 'pending', engine: '', error: '', chars: 0 } });
});
app.post('/api/teacher/resources/:id/index', auth('teacher'), async (req, res) => {
  const r = await q1('SELECT * FROM integration_class_resource WHERE id=?', [Number(req.params.id)]);
  if (!r) return res.status(404).json({ error: '资料不存在' });
  const own = await classOwnedBy(r.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const index = await indexResourceText(r);
  res.json({ ok: true, index });
});

// ---- v0.4.0 课程通知（教师发布 / 学员已读） ----
app.post('/api/teacher/classes/:id/announcements', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const title = String(req.body?.title || '').trim().slice(0, 100);
  const content = String(req.body?.content || '').trim().slice(0, 3000);
  if (!title) return res.status(400).json({ error: '请输入通知标题' });
  if (!content) return res.status(400).json({ error: '请输入通知内容' });
  const pinned = req.body?.pinned ? 1 : 0;
  const r = await q('INSERT INTO integration_announcement (class_id, teacher_id, title, content, pinned) VALUES (?,?,?,?,?)', [classId, req.user.uid, title, content, pinned]);
  const row = await q1('SELECT * FROM integration_announcement WHERE id=?', [r.insertId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'announcement_create', payload: { title } });
  res.json({ announcement: mapAnnouncement(row) });
});

app.delete('/api/teacher/announcements/:id', auth('teacher'), async (req, res) => {
  const row = await q1('SELECT * FROM integration_announcement WHERE id=?', [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: '通知不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q('DELETE FROM integration_announcement_read WHERE announcement_id=?', [row.id]);
  await q('DELETE FROM integration_announcement WHERE id=?', [row.id]);
  res.json({ ok: true });
});

app.post('/api/student/announcements/:id/read', auth('student'), async (req, res) => {
  const row = await q1('SELECT * FROM integration_announcement WHERE id=?', [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: '通知不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, req.user.uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  await q('INSERT IGNORE INTO integration_announcement_read (announcement_id, user_id) VALUES (?,?)', [row.id, req.user.uid]);
  res.json({ ok: true });
});

// ---- v0.5.0 班级群聊（师生共用接口，按班级成员身份校验） ----
app.get('/api/classes/:id/chat', auth(), async (req, res) => {
  const classId = Number(req.params.id);
  const acc = await assertChatAccess(req.user, classId);
  if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
  const afterId = Math.max(0, Number(req.query.afterId) || 0);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 60));
  const messages = await listChatMessages(classId, afterId, limit);
  const latestRow = await q1('SELECT COALESCE(MAX(id), 0) AS mx FROM integration_chat_message WHERE class_id=?', [classId]);
  res.json({
    messages,
    latestId: Number(latestRow?.mx || 0),
    unread: await chatUnreadCount(classId, req.user.role, req.user.uid),
  });
});

app.post('/api/classes/:id/chat', auth(), async (req, res) => {
  const classId = Number(req.params.id);
  const acc = await assertChatAccess(req.user, classId);
  if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
  const content = String(req.body?.content || '').replace(/\r\n?/g, '\n').trim();
  if (!content) return res.status(400).json({ error: '请输入消息内容' });
  if ([...content].length > CHAT_MAX_LEN) return res.status(400).json({ error: `消息不能超过 ${CHAT_MAX_LEN} 字` });
  const r = await q(
    'INSERT INTO integration_chat_message (class_id, sender_role, sender_id, content) VALUES (?,?,?,?)',
    [classId, req.user.role, req.user.uid, content]);
  const message = await getChatMessage(r.insertId);
  res.json({ message, latestId: Number(message?.id || 0) });
});

app.post('/api/classes/:id/chat/read', auth(), async (req, res) => {
  const classId = Number(req.params.id);
  const acc = await assertChatAccess(req.user, classId);
  if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
  const lastReadId = await markChatRead(classId, req.user.role, req.user.uid, req.body?.lastId);
  res.json({ ok: true, lastReadId });
});

// ---- v0.7.0 内置课程进度同步与学习画像 ----
app.get('/api/learn/progress', auth(), async (req, res) => {
  const rows = await q('SELECT course_id, progress_json, updated_at FROM integration_builtin_progress WHERE user_id=?', [req.user.uid]);
  const items = {};
  for (const row of rows) {
    let parsed = null;
    try { parsed = JSON.parse(row.progress_json || '{}'); } catch { parsed = null; }
    items[row.course_id] = { ...sanitizeBuiltinProgress(parsed), updatedAt: row.updated_at };
  }
  res.json({ items });
});

app.post('/api/learn/progress', auth(), async (req, res) => {
  const courseId = String(req.body?.courseId || '').trim();
  if (!BUILTIN_COURSE_RE.test(courseId)) return res.status(400).json({ error: '课程标识不合法' });
  const incoming = sanitizeBuiltinProgress(req.body?.progress);
  const incomingRev = Math.max(0, Number(req.body?.revision || 0));
  const existing = await q1('SELECT progress_json, revision FROM integration_builtin_progress WHERE user_id=? AND course_id=?', [req.user.uid, courseId]);
  let old = {};
  if (existing && existing.progress_json) { try { old = JSON.parse(existing.progress_json) || {}; } catch { old = {}; } }
  const merged = existing ? mergeBuiltinProgress(old, incoming) : incoming;
  const rev = Math.max(Number(existing?.revision || 0), incomingRev || Date.now());
  const json = JSON.stringify(merged);
  if (json.length > 20000) return res.status(400).json({ error: '课程进度数据过大' });
  await q(
    `INSERT INTO integration_builtin_progress (user_id, course_id, progress_json, revision) VALUES (?,?,?,?)
     ON DUPLICATE KEY UPDATE progress_json=VALUES(progress_json), revision=GREATEST(revision, VALUES(revision)), updated_at=NOW(3)`,
    [req.user.uid, courseId, json, rev]);
  res.json({ ok: true, courseId, progress: merged, revision: rev });
});

// v1.2.0 内置课自测逐题事件：写入统一学情事件，供 BKT / 错题本 / AI 记忆使用
app.post('/api/learn/quiz-event', auth('student'), async (req, res) => {
  const courseId = String(req.body?.courseId || '').trim();
  const lessonIndex = Number(req.body?.lessonIndex);
  const questionIndex = Number(req.body?.questionIndex);
  if (!BUILTIN_COURSE_RE.test(courseId)) return res.status(400).json({ error: '课程标识不合法' });
  const course = getCourse(courseId);
  const lesson = course && Array.isArray(course.lessons) ? course.lessons[lessonIndex] : null;
  const qq = lesson && Array.isArray(lesson.quiz) ? lesson.quiz[questionIndex] : null;
  if (!lesson || !qq) return res.status(400).json({ error: '题目不存在' });
  const rawSel = req.body?.selected;
  const selected = Array.isArray(rawSel) ? rawSel.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < (qq.options || []).length) : (Number.isInteger(Number(rawSel)) && Number(rawSel) >= 0 && Number(rawSel) < (qq.options || []).length ? [Number(rawSel)] : []);
  const correctIdx = Number(qq.answer);
  if (!Number.isInteger(correctIdx) || correctIdx < 0 || correctIdx >= (qq.options || []).length) return res.status(400).json({ error: '题目配置错误' });
  const isCorrect = selected.length === 1 && selected[0] === correctIdx;
  const node = Array.isArray(course.graph?.nodes) ? course.graph.nodes.find((n) => Number(n.lesson) === lessonIndex) : null;
  const kp = node ? node.name : (course.title || '未分类');
  const payload = {
    courseId, courseTitle: course.title || '', lessonIndex, questionIndex,
    lessonTitle: lesson.title || '', type: 'single', stem: qq.q || '',
    options: (qq.options || []).slice(), correctIndexes: [correctIdx], myIndexes: selected,
    analysis: qq.explain || '', knowledgePoint: kp, correct: isCorrect,
  };
  await addEvent({ userId: req.user.uid, role: 'student', classId: null, eventType: 'builtin_quiz_submit', payload });
  res.json({ ok: true, correct: isCorrect, knowledgePoint: kp });
});

// v1.2.0 学习时长上报（前端每 20 秒/离页上报一次）
app.post('/api/learn/time', auth(), async (req, res) => {
  const courseId = String(req.body?.courseId || '').trim();
  if (!BUILTIN_COURSE_RE.test(courseId)) return res.status(400).json({ error: '课程标识不合法' });
  const lessonIdx = Math.max(0, Math.min(500, Number(req.body?.lessonIndex) || 0));
  const seconds = Math.max(0, Math.min(3600, Math.round(Number(req.body?.seconds) || 0)));
  if (!seconds) return res.json({ ok: true, seconds: 0 });
  await q(
    `INSERT INTO integration_study_time (user_id, course_id, lesson_idx, seconds) VALUES (?,?,?,?)
     ON DUPLICATE KEY UPDATE seconds=seconds+VALUES(seconds), updated_at=NOW()`,
    [req.user.uid, courseId, lessonIdx, seconds]);
  res.json({ ok: true, seconds });
});

app.get('/api/learn/profile', auth(), async (req, res) => {
  const rows = await q('SELECT course_id, progress_json, updated_at FROM integration_builtin_progress WHERE user_id=?', [req.user.uid]);
  const items = {};
  for (const row of rows) {
    let parsed = null;
    try { parsed = JSON.parse(row.progress_json || '{}'); } catch { parsed = null; }
    items[row.course_id] = { ...sanitizeBuiltinProgress(parsed), updatedAt: row.updated_at };
  }
  res.json({ role: req.user.role, name: req.user.name, items });
});

// ---- v0.20.0 课程代码在线运行（复用代码沙箱，登录用户限频） ----
const codeRunBuckets = new Map();
function allowCodeRun(key) {
  const now = Date.now();
  const recent = (codeRunBuckets.get(key) || []).filter((t) => now - t < 60000);
  if (recent.length >= 20) {
    codeRunBuckets.set(key, recent);
    return false;
  }
  recent.push(now);
  codeRunBuckets.set(key, recent);
  if (codeRunBuckets.size > 500) {
    for (const [k, list] of codeRunBuckets) {
      if (!list.some((t) => now - t < 60000)) codeRunBuckets.delete(k);
    }
  }
  return true;
}

app.post('/api/learn/run-code', auth(), async (req, res) => {
  const language = String(req.body?.language || 'python').toLowerCase();
  if (!CODE_LANGUAGES[language]) return res.status(400).json({ error: '不支持的编程语言' });
  const code = String(req.body?.code == null ? '' : req.body.code);
  if (!code.trim()) return res.status(400).json({ error: '请先输入要运行的代码' });
  if (code.length > CODE_LIMITS.sourceMax) return res.status(400).json({ error: `代码过长（最多 ${CODE_LIMITS.sourceMax} 字）` });
  const stdin = String(req.body?.stdin == null ? '' : req.body.stdin);
  if (stdin.length > CODE_LIMITS.ioMax) return res.status(400).json({ error: `标准输入过长（最多 ${CODE_LIMITS.ioMax} 字）` });
  if (!allowCodeRun(`${req.user.role}:${req.user.uid}`)) return res.status(429).json({ error: '代码运行太频繁，请稍后再试' });
  const result = await runCodePractice({
    source: code,
    language,
    input: stdin,
    timeLimitMs: Math.min(CODE_LIMITS.timeMax, Math.max(CODE_LIMITS.timeMin, Number(req.body?.timeLimitMs) || 3000)),
    memoryLimitMb: CODE_LIMITS.memoryDefault,
  });
  res.json({ ok: true, language, languageLabel: CODE_LANGUAGES[language].label, ...result });
});

app.get('/api/teacher/classes/:id/learning-analysis', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const courseId = String(req.query.courseId || 'deep-learning').trim();
  if (!BUILTIN_COURSE_RE.test(courseId)) return res.status(400).json({ error: '课程标识不合法' });
  const analytics = await computeClassAnalytics(classId);
  const rows = await q(
    `SELECT p.user_id, p.progress_json, p.updated_at
       FROM integration_builtin_progress p
       JOIN integration_class_member m ON m.user_id=p.user_id AND m.class_id=?
      WHERE p.course_id=?`, [classId, courseId]);
  const map = new Map();
  for (const row of rows) {
    let parsed = null;
    try { parsed = JSON.parse(row.progress_json || '{}'); } catch { parsed = null; }
    map.set(Number(row.user_id), { ...sanitizeBuiltinProgress(parsed), updatedAt: row.updated_at });
  }
  const students = analytics.students.map((st) => ({
    ...st,
    builtin: map.get(Number(st.id)) || null,
  }));
  res.json({
    class: { id: classId, name: own.cls.name },
    courseId,
    students,
    metrics: analytics.metrics,
    weights: analytics.weights,
  });
});

// ---- v0.4.0 直播课堂（SRS RTMP 推流 + HLS/HTTP-FLV 观看 + 发布鉴权） ----
app.post('/api/srs/on_publish', async (req, res) => {
  const stream = String(req.body?.stream || req.query?.stream || '').trim();
  if (!stream) return srsReply(res, 403, 'missing stream');
  const room = await q1("SELECT id FROM integration_live_room WHERE stream_key=? AND status='active'", [stream]);
  if (!room) return srsReply(res, 403, `inactive stream ${stream.slice(0, 8)}`);
  return srsReply(res, 200);
});

app.post('/api/srs/on_unpublish', (req, res) => res.type('text/plain').send('0'));

// v0.30.0 SRS on_dvr 回调：直播录制完成后写入回放索引（文件仍在香港入口机 html/record）
app.post('/api/srs/on_dvr', async (req, res) => {
  try {
    const body = req.body || {};
    const stream = String(body.stream || req.query.stream || '');
    const file = String(body.file || req.query.file || '');
    if (!stream || !file) return res.json({ ok: true, ignored: true });
    const room = await q1('SELECT * FROM integration_live_room WHERE stream_key=? ORDER BY id DESC LIMIT 1', [stream]);
    if (!room) return res.json({ ok: true, ignored: true });
    const clean = file.replace(/\\/g, '/');
    const marker = '/html/';
    let rel = clean.includes(marker) ? clean.slice(clean.indexOf(marker) + marker.length) : clean.replace(/^.*?\/record\//, 'record/');
    rel = rel.replace(/^\/+/, '');
    const url = `${SRS_HTTP_PUBLIC_URL}/${rel}`;
    let size = null;
    try { const st = await fs.promises.stat(file); size = st.size; } catch { /* remote/unknown */ }
    const r = await pool.query(
      'INSERT INTO integration_live_recording (room_id, class_id, stream_key, title, replay_url, file_size) VALUES (?,?,?,?,?,?)',
      [room.id, room.class_id, stream, room.title || '直播回放', url, size]);
    res.json({ ok: true, id: Number(r[0].insertId), replayUrl: url });
  } catch (e) { console.warn('[hub] on_dvr failed:', e.message); res.json({ ok: true }); }
});

app.get('/api/public/live/:id', async (req, res) => {
  const row = await q1(
    `SELECT l.*, c.name AS class_name FROM integration_live_room l JOIN integration_class c ON c.id=l.class_id
      WHERE l.id=? AND l.status='active'`, [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: '直播已结束或不存在' });
  res.json({ live: liveRoomShape(row, { className: row.class_name }) });
});

app.post('/api/teacher/classes/:id/live', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const title = String(req.body?.title || '').trim().slice(0, 100) || '课堂直播';
  await q("UPDATE integration_live_room SET status='ended', ended_at=NOW() WHERE class_id=? AND status='active'", [classId]);
  const streamKey = crypto.randomBytes(12).toString('hex');
  const r = await q('INSERT INTO integration_live_room (class_id, teacher_id, title, stream_key, status) VALUES (?,?,?,?,?)', [classId, req.user.uid, title, streamKey, 'active']);
  const row = await q1('SELECT * FROM integration_live_room WHERE id=?', [r.insertId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'live_start', payload: { title } });
  res.json({ live: liveRoomShape(row, { teacher: true }) });
});

app.post('/api/teacher/live/:id/end', auth('teacher'), async (req, res) => {
  const row = await q1('SELECT * FROM integration_live_room WHERE id=?', [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: '直播不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q("UPDATE integration_live_room SET status='ended', ended_at=NOW() WHERE id=?", [row.id]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, eventType: 'live_end', payload: { title: row.title } });
  res.json({ ok: true });
});

// ---- 学员端 ----
app.get('/api/student/overview', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const classes = await q(
    `SELECT c.id, c.name, c.term, c.invite_code, au.name AS teacher_name, c.created_at
       FROM integration_class c JOIN integration_class_member m ON m.class_id=c.id
       LEFT JOIN admin_users au ON au.id=c.teacher_id
      WHERE m.user_id=? ORDER BY c.id DESC`, [uid]);
  const courseSet = new Set();
  for (const c of classes) {
    const cs = await q('SELECT course_id FROM integration_class_course WHERE class_id=?', [c.id]);
    cs.forEach((x) => courseSet.add(x.course_id));
  }
  let taskTotal = 0;
  let taskDone = 0;
  for (const c of classes) {
    const tps = await listClassTaskPoints(c.id, uid);
    taskTotal += tps.length;
    taskDone += tps.filter((t) => t.done).length;
  }
  let progressSum = 0;
  for (const cid of courseSet) progressSum += (await getUserProgress(uid, cid)).percent;
  const dur = await q1('SELECT COALESCE(SUM(duration),0) AS s FROM user_learn_duration_stats WHERE user_id=?', [uid]);
  const signin = await q1('SELECT COUNT(*) AS n FROM integration_signin_record WHERE user_id=?', [uid]);
  const active = await q(
    `SELECT s.id, s.class_id, s.title, s.expires_at, s.mode, s.place_name, s.radius_m, c.name AS class_name,
            (SELECT COUNT(*) FROM integration_signin_record r WHERE r.signin_id=s.id AND r.user_id=?) AS signed
       FROM integration_signin s
       JOIN integration_class c ON c.id=s.class_id
       JOIN integration_class_member m ON m.class_id=s.class_id AND m.user_id=?
      WHERE s.status='open' AND s.expires_at > NOW()
      ORDER BY s.id DESC`, [uid, uid]);
  const activeRushes = await q(
    `SELECT r.id, r.class_id, r.question, r.created_at, c.name AS class_name,
            (SELECT COUNT(*) FROM integration_rush_response rr WHERE rr.rush_id=r.id) AS responded_count,
            (SELECT rr.rank_no FROM integration_rush_response rr WHERE rr.rush_id=r.id AND rr.user_id=?) AS my_rank
       FROM integration_rush r
       JOIN integration_class c ON c.id=r.class_id
       JOIN integration_class_member m ON m.class_id=r.class_id AND m.user_id=?
      WHERE r.status='open' ORDER BY r.id DESC`, [uid, uid]);
  const pendingQuizzes = await q(
    `SELECT q.id, q.class_id, q.title, q.pass_score, c.name AS class_name
       FROM integration_quiz q
       JOIN integration_class c ON c.id=q.class_id
       JOIN integration_class_member m ON m.class_id=q.class_id AND m.user_id=?
      WHERE q.status='open'
        AND NOT EXISTS (SELECT 1 FROM integration_quiz_submission s WHERE s.quiz_id=q.id AND s.user_id=?)
      ORDER BY q.id DESC`, [uid, uid]);
  const pendingHomeworks = await q(
    `SELECT h.id, h.class_id, h.title, h.deadline, c.name AS class_name
       FROM integration_homework h
       JOIN integration_class c ON c.id=h.class_id
       JOIN integration_class_member m ON m.class_id=h.class_id AND m.user_id=?
      WHERE h.status='open' AND (h.deadline IS NULL OR h.deadline > NOW())
        AND NOT EXISTS (SELECT 1 FROM integration_homework_submission s WHERE s.homework_id=h.id AND s.user_id=?)
      ORDER BY h.id DESC`, [uid, uid]);
  const pendingExams = await q(
    `SELECT e.id, e.class_id, e.title, e.end_at, c.name AS class_name
       FROM integration_exam e
       JOIN integration_class c ON c.id=e.class_id
       JOIN integration_class_member m ON m.class_id=e.class_id AND m.user_id=?
      WHERE e.status='published'
        AND (e.start_at IS NULL OR e.start_at <= NOW())
        AND (e.end_at IS NULL OR e.end_at > NOW())
        AND NOT EXISTS (SELECT 1 FROM integration_exam_submission s WHERE s.exam_id=e.id AND s.user_id=?)
      ORDER BY e.id DESC`, [uid, uid]);
  const reminderRows = await q(
    `SELECT r.id, r.class_id, r.message, r.read_at, r.created_at, c.name AS class_name, au.name AS teacher_name
       FROM integration_reminder r
       JOIN integration_class c ON c.id=r.class_id
       LEFT JOIN admin_users au ON au.id=r.teacher_id
      WHERE r.student_id=?
      ORDER BY (r.read_at IS NULL) DESC, r.id DESC LIMIT 12`, [uid]);
  const reminders = reminderRows.map((r) => ({
    id: r.id, classId: r.class_id, className: r.class_name || '', message: r.message,
    readAt: r.read_at || null, createdAt: r.created_at,
    teacherName: displayTeacher(r.teacher_name),
  }));
  const unreadAnn = await q(
    `SELECT a.id, a.class_id, a.title, a.content, a.pinned, a.created_at, c.name AS class_name
       FROM integration_announcement a
       JOIN integration_class c ON c.id=a.class_id
       JOIN integration_class_member m ON m.class_id=a.class_id AND m.user_id=?
      WHERE NOT EXISTS (SELECT 1 FROM integration_announcement_read r WHERE r.announcement_id=a.id AND r.user_id=?)
      ORDER BY a.pinned DESC, a.id DESC LIMIT 6`, [uid, uid]);
  let chatUnreadTotal = 0;
  const unreadChats = [];
  for (const c of classes) {
    const n = await chatUnreadCount(c.id, 'student', uid);
    if (n > 0) {
      chatUnreadTotal += n;
      unreadChats.push({ classId: c.id, className: c.name, count: n });
    }
  }
  res.json({
    stats: {
      classCount: classes.length,
      courseCount: courseSet.size,
      taskTotal,
      taskDone,
      avgProgress: courseSet.size ? Math.round(progressSum / courseSet.size) : 0,
      durationSeconds: Math.round(Number(dur?.s || 0) / 1000), // PlayEdu 的 user_learn_duration_stats.duration 单位是毫秒
      signinCount: Number(signin?.n || 0),
      pendingQuizCount: pendingQuizzes.length,
      pendingHomeworkCount: pendingHomeworks.length,
      pendingExamCount: pendingExams.length,
    },
    activeSignins: active.map((a) => ({ id: a.id, classId: a.class_id, className: a.class_name, title: a.title, expiresAt: a.expires_at, signed: !!a.signed, mode: a.mode || 'code', placeName: a.place_name || '', radiusM: Number(a.radius_m || 100) })),
    activeRushes: activeRushes.map((r) => ({ id: r.id, classId: r.class_id, className: r.class_name, question: r.question, respondedCount: Number(r.responded_count || 0), myRank: r.my_rank == null ? null : Number(r.my_rank), myResponded: r.my_rank != null, startedAt: r.created_at })),
    pendingQuizzes: pendingQuizzes.map((z) => ({ id: z.id, classId: z.class_id, className: z.class_name, title: z.title, passScore: z.pass_score })),
    pendingHomeworks: pendingHomeworks.map((h) => ({ id: h.id, classId: h.class_id, className: h.class_name, title: h.title, deadline: h.deadline })),
    pendingExams: pendingExams.map((e) => ({ id: e.id, classId: e.class_id, className: e.class_name, title: e.title, endAt: e.end_at })),
    reminders,
    announcements: unreadAnn.map((a) => ({ id: a.id, classId: a.class_id, className: a.class_name, title: a.title, content: a.content, pinned: !!Number(a.pinned), createdAt: a.created_at })),
    chatUnread: { total: chatUnreadTotal, items: unreadChats },
    events: await recentEvents({ where: 'WHERE e.user_id=? AND e.actor_role="student"', params: [uid], limit: 8 }),
  });
});

app.post('/api/student/reminders/read-all', auth('student'), async (req, res) => {
  const [r] = await pool.query('UPDATE integration_reminder SET read_at=NOW() WHERE student_id=? AND read_at IS NULL', [req.user.uid]);
  res.json({ ok: true, count: Number(r.affectedRows || 0) });
});

app.post('/api/student/reminders/:id/read', auth('student'), async (req, res) => {
  const id = Number(req.params.id);
  const row = await q1('SELECT id, student_id FROM integration_reminder WHERE id=?', [id]);
  if (!row || Number(row.student_id) !== Number(req.user.uid)) return res.status(404).json({ error: '提醒不存在' });
  await pool.query('UPDATE integration_reminder SET read_at=COALESCE(read_at, NOW()) WHERE id=?', [id]);
  res.json({ ok: true });
});

app.get('/api/student/classes', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const classes = await q(
    `SELECT c.id, c.name, c.term, au.name AS teacher_name,
            (SELECT COUNT(*) FROM integration_class_member m2 WHERE m2.class_id=c.id) AS member_count,
            (SELECT COUNT(*) FROM integration_class_course cc WHERE cc.class_id=c.id) AS course_count
       FROM integration_class c
       JOIN integration_class_member m ON m.class_id=c.id AND m.user_id=?
       LEFT JOIN admin_users au ON au.id=c.teacher_id
      ORDER BY c.id DESC`, [uid]);
  for (const c of classes) {
    const tps = await listClassTaskPoints(c.id, uid);
    c.taskTotal = tps.length;
    c.taskDone = tps.filter((t) => t.done).length;
    c.teacher_name = displayTeacher(c.teacher_name);
    c.unreadChat = await chatUnreadCount(c.id, 'student', uid);
  }
  res.json({ classes });
});

app.get('/api/student/classes/:id', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const classId = Number(req.params.id);
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [classId, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  const cls = await q1(
    `SELECT c.id, c.name, c.term, au.name AS teacher_name,
            (SELECT COUNT(*) FROM integration_class_member m WHERE m.class_id=c.id) AS member_count
       FROM integration_class c LEFT JOIN admin_users au ON au.id=c.teacher_id WHERE c.id=?`, [classId]);
  if (cls) cls.teacher_name = displayTeacher(cls.teacher_name);
  const courses = await q(
    `SELECT co.id, co.title, co.short_desc, co.thumb, co.is_required, co.class_hour
       FROM integration_class_course cc JOIN courses co ON co.id=cc.course_id
      WHERE cc.class_id=? AND co.deleted_at IS NULL ORDER BY cc.created_at, co.id`, [classId]);
  const tps = await listClassTaskPoints(classId, uid);
  for (const co of courses) {
    co.progress = await getUserProgress(uid, co.id);
    co.hours = await getCourseHours(co.id, uid);
    if (!co.progress.hourCount) co.progress.hourCount = co.hours.length;
    co.taskPoints = tps.filter((t) => t.courseId === co.id);
    co.coverUrl = co.thumb ? `/api/media/${co.thumb}` : null;
    co.href = `${LEGACY_PLAYEDU_PC_URL}/course/${co.id}`;
  }
  const signins = await q(
    `SELECT s.id, s.title, s.status, s.duration_min, s.created_at, s.expires_at, s.mode, s.place_name, s.radius_m,
            (s.status='open' AND s.expires_at > NOW()) AS active,
            (SELECT COUNT(*) FROM integration_signin_record r WHERE r.signin_id=s.id AND r.user_id=?) AS signed
       FROM integration_signin s WHERE s.class_id=? ORDER BY s.id DESC LIMIT 10`, [uid, classId]);
  const quizRows = await q(
    `SELECT q.*, COALESCE(co.title, '') AS course_title FROM integration_quiz q
       LEFT JOIN courses co ON co.id=q.course_id
      WHERE q.class_id=? ORDER BY q.id DESC`, [classId]);
  const quizzes = [];
  for (const row of quizRows) {
    const quiz = mapQuiz(row);
    const sub = await q1('SELECT score, correct_count, total_count, submitted_at FROM integration_quiz_submission WHERE quiz_id=? AND user_id=?', [quiz.id, uid]);
    const usedRaw = Number((await q1('SELECT COUNT(*) AS n FROM integration_quiz_attempt WHERE quiz_id=? AND user_id=?', [quiz.id, uid]))?.n || 0);
    const used = Math.max(usedRaw, sub ? 1 : 0);
    const canRetake = quiz.status === 'open' && (quiz.maxAttempts === 0 || used < quiz.maxAttempts);
    quiz.courseTitle = row.course_title || '';
    quiz.my = sub
      ? {
        submitted: true, score: sub.score, correctCount: sub.correct_count, totalCount: sub.total_count, submittedAt: sub.submitted_at,
        passed: Number(sub.score) >= Number(quiz.passScore), attemptsUsed: used, maxAttempts: quiz.maxAttempts,
        attemptsLeft: quiz.maxAttempts === 0 ? null : Math.max(0, quiz.maxAttempts - used), canRetake,
      }
      : { submitted: false, attemptsUsed: used, maxAttempts: quiz.maxAttempts, canRetake };
    delete quiz.questions;
    quizzes.push(quiz);
  }
  const hwRows = await q(
    `SELECT h.*, COALESCE(co.title, '') AS course_title FROM integration_homework h
       LEFT JOIN courses co ON co.id=h.course_id WHERE h.class_id=? ORDER BY h.id DESC`, [classId]);
  const homeworks = [];
  const nowTs = Date.now();
  for (const row of hwRows) {
    const hw = mapHomework(row);
    hw.courseTitle = row.course_title || '';
    const sub = await q1('SELECT content, submitted_at, score, comment, graded_at FROM integration_homework_submission WHERE homework_id=? AND user_id=?', [hw.id, uid]);
    hw.my = sub
      ? { submitted: true, content: sub.content, submittedAt: sub.submitted_at, score: sub.score, comment: sub.comment || '', gradedAt: sub.graded_at || null, graded: sub.score != null, passed: sub.score != null && Number(sub.score) >= Number(hw.passScore) }
      : { submitted: false };
    hw.attachments = await listHomeworkRefFiles(hw.id);
    hw.my.attachments = sub ? await listSubmissionFiles(hw.id, uid) : [];
    hw.overdue = !!((dbTimeMs(hw.deadline) ?? Infinity) < nowTs);
    homeworks.push(hw);
  }
  const polls = await listPollsWithResults(classId, uid);
  const discussions = await listDiscussions(classId, 20, 'student', uid);
  const rushes = (await listRushesWithResponses(classId)).map((r) => {
    const mine = r.responses.find((x) => x.userId === uid);
    return { ...r, myRank: mine ? mine.rank : null, myResponded: !!mine };
  });
  const exams = await listStudentExams(classId, uid);
  // v0.0.9：最新一次随机分组（只读展示，含「我在哪一组」）
  const gsRow = await q1('SELECT * FROM integration_group_set WHERE class_id=? ORDER BY id DESC LIMIT 1', [classId]);
  let groups = null;
  if (gsRow) {
    const gs = groupSetShape(gsRow);
    const myGroup = gs.groups.find((g) => (g.members || []).some((m) => Number(m.id) === Number(uid)));
    groups = { id: gs.id, title: gs.title, groupCount: gs.groupCount, createdAt: gs.createdAt, groups: gs.groups, myGroupIndex: myGroup ? myGroup.index : null };
  }
  const resources = await listClassResources(classId);
  const announcements = await listStudentAnnouncements(classId, uid);
  const chatMessages = await listChatMessages(classId, 0, 60);
  const chatLatestRow = await q1('SELECT COALESCE(MAX(id), 0) AS mx FROM integration_chat_message WHERE class_id=?', [classId]);
  const chatUnread = await chatUnreadCount(classId, 'student', uid);
  const live = await getActiveLive(classId);
  const liveRecordings = await q('SELECT id, room_id, title, replay_url, file_size, created_at FROM integration_live_recording WHERE class_id=? ORDER BY id DESC LIMIT 20', [classId]).catch(() => []);
  res.json({
    cls,
    courses,
    quizzes,
    exams,
    homeworks,
    polls,
    discussions,
    rushes,
    groups,
    resources,
    announcements,
    chatMessages,
    chatLatestId: Number(chatLatestRow?.mx || 0),
    chatUnread,
    live,
    liveRecordings: liveRecordings.map((r) => ({ id: r.id, roomId: r.room_id, title: r.title, replayUrl: r.replay_url, fileSize: r.file_size, createdAt: r.created_at })),
    signins: signins.map((s) => ({ ...s, mode: s.mode || 'code', placeName: s.place_name || '', radiusM: Number(s.radius_m || 100), expiresAt: s.expires_at, active: !!Number(s.active), signed: !!Number(s.signed) })),
  });
});

app.post('/api/student/signin', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const code = String(req.body?.code || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ error: '请输入签到码' });
  const s = await q1(
    `SELECT s.*, c.name AS class_name FROM integration_signin s
      JOIN integration_class c ON c.id=s.class_id
      JOIN integration_class_member m ON m.class_id=s.class_id AND m.user_id=?
     WHERE s.code=? AND s.status='open' AND s.expires_at > NOW() ORDER BY s.id DESC LIMIT 1`, [uid, code]);
  if (!s) return res.status(404).json({ error: '签到码无效或已过期' });
  const mode = s.mode || 'code';
  if (mode !== 'code') return res.status(400).json({ error: `该签到为${SIGNIN_MODE_LABEL[mode] || ''}签到，请到班级页完成` });
  if (Number(s.qr_dynamic) === 1 && !verifySigninQrToken(s.id, req.body?.qrToken)) return res.status(400).json({ error: '该签到使用动态二维码，请刷新老师屏幕上的二维码后扫码签到', anomaly: 'qr_expired' });
  const existed = await q1('SELECT signed_at FROM integration_signin_record WHERE signin_id=? AND user_id=?', [s.id, uid]);
  if (!existed) {
    await q('INSERT INTO integration_signin_record (signin_id, user_id, method) VALUES (?,?,?)', [s.id, uid, 'code']);
    await addEvent({ userId: uid, role: 'student', classId: s.class_id, eventType: 'sign_in', payload: { signinId: s.id, title: s.title, method: 'code' } });
  }
  res.json({ ok: true, signinId: s.id, title: s.title, className: s.class_name, already: !!existed, method: 'code' });
});

// v1.1.0 手势签到短时挑战：打开签到页后领取 25 秒有效 token，超时/复用/过短绘制都会被拒绝
const GESTURE_WINDOW_SEC = Math.max(10, Math.min(60, Number(process.env.GESTURE_WINDOW_SEC || 25)));
app.post('/api/student/signins/:id/gesture-challenge', auth('student'), async (req, res) => {
  const uid = req.user.uid; const signinId = Number(req.params.id);
  const raw = await q1('SELECT * FROM integration_signin WHERE id=?', [signinId]);
  if (!raw) return res.status(404).json({ error: '签到不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [raw.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  if (raw.status !== 'open' || (dbTimeMs(raw.expires_at) ?? 0) <= Date.now()) return res.status(409).json({ error: '签到已结束或已过期' });
  if ((raw.mode || 'code') !== 'gesture') return res.status(400).json({ error: '当前签到不是手势签到' });
  const existed = await q1('SELECT 1 AS x FROM integration_signin_record WHERE signin_id=? AND user_id=?', [signinId, uid]);
  if (existed) return res.json({ already: true, token: '', windowSec: GESTURE_WINDOW_SEC, expiresAt: null });
  const token = crypto.randomBytes(24).toString('hex');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  await q('DELETE FROM integration_signin_challenge WHERE expires_at < DATE_SUB(NOW(3), INTERVAL 10 MINUTE)');
  await q('INSERT INTO integration_signin_challenge (token_hash, signin_id, user_id, expires_at) VALUES (?,?,?, DATE_ADD(NOW(3), INTERVAL ? SECOND))', [hash, signinId, uid, GESTURE_WINDOW_SEC]);
  const row = await q1('SELECT issued_at, expires_at FROM integration_signin_challenge WHERE token_hash=?', [hash]);
  res.json({ token, windowSec: GESTURE_WINDOW_SEC, issuedAt: row.issued_at, expiresAt: row.expires_at });
});

// v0.0.9：手势 / 定位签到（签到码模式不走这里，避免绕过）
app.post('/api/student/signins/:id/checkin', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const signinId = Number(req.params.id);
  const raw = await q1(
    `SELECT s.*, c.name AS class_name FROM integration_signin s
       JOIN integration_class c ON c.id=s.class_id WHERE s.id=?`, [signinId]);
  if (!raw) return res.status(404).json({ error: '签到不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [raw.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  if (raw.status !== 'open' || (dbTimeMs(raw.expires_at) ?? 0) <= Date.now()) return res.status(409).json({ error: '签到已结束或已过期' });
  const mode = raw.mode || 'code';
  if (mode === 'code') return res.status(400).json({ error: '该签到请使用签到码完成' });
  const existed = await q1('SELECT signed_at FROM integration_signin_record WHERE signin_id=? AND user_id=?', [signinId, uid]);
  if (existed) return res.json({ ok: true, signinId, title: raw.title, className: raw.class_name, already: true, method: mode });
  let lat = null;
  let lng = null;
  let distanceM = null;
  let gestureMs = null;
  if (mode === 'gesture') {
    const pts = normalizeGesture(req.body?.gesture);
    if (!pts) return res.status(400).json({ error: '请依次连接至少 4 个不重复的点完成手势' });
    const token = String(req.body?.challengeToken || '').trim();
    if (!token) return res.status(400).json({ error: '手势验证已失效，请刷新页面重新领取验证后绘制', anomaly: 'challenge_required' });
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    const ch = await q1('SELECT * FROM integration_signin_challenge WHERE token_hash=?', [hash]);
    if (!ch || Number(ch.signin_id) !== signinId || Number(ch.user_id) !== uid || ch.used_at) return res.status(400).json({ error: '手势验证已失效，请刷新页面后重新绘制', anomaly: 'challenge_invalid' });
    const expMs = dbTimeMs(ch.expires_at) ?? 0;
    const issMs = dbTimeMs(ch.issued_at) ?? Date.now();
    if (expMs <= Date.now()) return res.status(400).json({ error: `手势验证已超时（有效时间窗 ${GESTURE_WINDOW_SEC} 秒），请重新绘制`, anomaly: 'challenge_expired' });
    gestureMs = Date.now() - issMs;
    if (gestureMs < 450) return res.status(400).json({ error: '绘制耗时异常偏短，请按顺序逐点重新绘制', anomaly: 'too_fast' });
    if (pts.join('-') !== gestureFromStr(raw.gesture).join('-')) return res.status(400).json({ error: '手势不正确，请重新绘制' });
    const upd = await q('UPDATE integration_signin_challenge SET used_at=NOW(3) WHERE token_hash=? AND used_at IS NULL', [hash]);
    if (!upd || !upd.affectedRows) return res.status(400).json({ error: '手势验证已被使用，请刷新页面重新绘制', anomaly: 'challenge_used' });
  } else if (mode === 'location') {
    lat = Number(req.body?.lat);
    lng = Number(req.body?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ error: '无法获取当前位置，请允许浏览器定位后重试' });
    }
    if (raw.place_lat == null || raw.place_lng == null) return res.status(400).json({ error: '签到地点未配置，请联系教师' });
    distanceM = haversineMeters(Number(raw.place_lat), Number(raw.place_lng), lat, lng);
    const radius = Number(raw.radius_m || 100);
    if (distanceM > radius) {
      await addEvent({ userId: uid, role: 'student', classId: raw.class_id, eventType: 'signin_location_reject', payload: { signinId, title: raw.title, distanceM, radiusM: radius, ratio: Number((distanceM / Math.max(1, radius)).toFixed(2)) } });
      return res.status(400).json({ error: `定位异常：当前位置距离签到地点约 ${distanceM} 米，超出允许的 ${radius} 米范围（${(distanceM / radius).toFixed(1)} 倍）；请确认已到教室并开启高精度定位，切勿使用虚拟定位`, distanceM, radiusM: radius, anomaly: 'out_of_range', overRatio: Number((distanceM / radius).toFixed(2)) });
    }
  } else {
    return res.status(400).json({ error: '不支持的签到方式' });
  }
  await q('INSERT INTO integration_signin_record (signin_id, user_id, method, lat, lng, distance_m) VALUES (?,?,?,?,?,?)', [signinId, uid, mode, lat, lng, distanceM]);
  const evPayload = { signinId, title: raw.title, method: mode, ...(distanceM != null ? { distanceM } : {}), ...(gestureMs != null ? { gestureMs } : {}) };
  await addEvent({ userId: uid, role: 'student', classId: raw.class_id, eventType: 'sign_in', payload: evPayload });
  res.json({ ok: true, signinId, title: raw.title, className: raw.class_name, already: false, method: mode, distanceM, ...(gestureMs != null ? { gestureMs } : {}) });
});

app.post('/api/student/events', auth('student'), async (req, res) => {
  const { eventType = 'course_click', courseId = null, classId = null, payload = null } = req.body || {};
  const allowed = new Set(['course_click', 'video_open', 'page_view']);
  if (!allowed.has(eventType)) return res.status(400).json({ error: '不支持的事件类型' });
  await addEvent({ userId: req.user.uid, role: 'student', classId, courseId, eventType, payload });
  res.json({ ok: true });
});

async function loadQuizAttempts(quizId, userId) {
  const rows = await q(
    'SELECT attempt_no, answers, score, correct_count, total_count, submitted_at FROM integration_quiz_attempt WHERE quiz_id=? AND user_id=? ORDER BY attempt_no ASC',
    [quizId, userId]);
  return rows.map((a) => {
    const ans = typeof a.answers === 'string' ? safeJson(a.answers) : a.answers;
    return {
      attemptNo: Number(a.attempt_no), answers: ans || [], score: Number(a.score),
      correctCount: Number(a.correct_count), totalCount: Number(a.total_count), submittedAt: a.submitted_at,
    };
  }).sort((a, b) => a.attemptNo - b.attemptNo);
}

const { registerWrongbookRoutes } = require('./wrongbook-routes');
const { WRONG_BOOK_UNCLASSIFIED, buildQuestionKpLookup, buildStudentWrongBook, collectKpSamples, quizAnswerIndexes, quizAnswerIsCorrect, quizCorrectIndexes, resolveQuestionKp, sendCsvDownload, shuffleCopy, summarizeKpSamples, targetedPracticeCorrect, wrongBookTime, wrongTypeLabel } = registerWrongbookRoutes(app, { CALC_DEFAULT_TOLERANCE, CODE_DEFAULT_LANGUAGE, CODE_DEFAULT_MEMORY_MB, CODE_DEFAULT_TIME_MS, CODE_LIMITS, EXAM_SK_TYPES, SH_UTC_OFFSET_MIN, WRONGBOOK_ALL_TYPES, WRONGBOOK_TEXT_TYPES, auth, buildExamReview, builtinEventInfo, classOwnedBy, contentDisposition, csvStringify, dbTimeMs, examLocalAutoCorrect, languageAvailable, loadBuiltinQuizEvents, loadExamAttempts, loadQuizAttempts, mapExam, mapQuestionBankRow, mapQuiz, normalizeAcceptedAnswers, normalizeTextAnswer, parseDateTime, parseExamQuestions, pickBestExamAttempt, pool, q, q1, runCodeSandbox, safeJson });

const { registerRecapRoutes } = require('./recap-routes');
registerRecapRoutes(app, { CALC_DEFAULT_TOLERANCE, addEvent, auth, classOwnedBy, collectAiReply: (...args) => collectAiReply(...args), dayjs, getAiEngineStatus: (...args) => getAiEngineStatus(...args), loadQuizAttempts, mapQuiz, normalizeAcceptedAnswers, optionDisplayOrder, pool, q, q1, quizAnswerIsCorrect, quizQuestionDisplayOrder, sendPushToUsers });

// ---- 学员端：正式考试（SurveyKing 引擎，v0.0.6） ----
function publicExamQuestions(questions, shuffleCtx = null) {
  return questions.map((qq, i) => {
    let options = (qq.options || []).map((o) => ({ id: o.id, title: o.title }));
    if (shuffleCtx && shuffleCtx.shuffleOptions && qq.type !== 'judge' && options.length > 1) {
      options = examOptionDisplayOrder(shuffleCtx.examId, shuffleCtx.userId, shuffleCtx.attemptNo, i, options.length)
        .map((idx) => options[idx]);
    }
    const codeMeta = qq.type === 'code' ? {
      autoGraded: isAutoCodeQuestion(qq),
      language: qq.language || CODE_DEFAULT_LANGUAGE,
      languageLabel: codeLanguageLabel(qq.language || CODE_DEFAULT_LANGUAGE),
      testCaseCount: Array.isArray(qq.testCases) ? qq.testCases.length : 0,
      timeLimitMs: qq.timeLimitMs || CODE_DEFAULT_TIME_MS,
      memoryLimitMb: qq.memoryLimitMb || CODE_DEFAULT_MEMORY_MB,
    } : {};
    return {
      id: qq.id, type: qq.type, title: qq.title, score: qq.score, options,
      ...(qq.type === 'calc' ? { tolerance: Number(qq.tolerance == null ? CALC_DEFAULT_TOLERANCE : qq.tolerance) } : {}),
      ...codeMeta,
    };
  });
}

app.get('/api/student/exams/:id', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const row = await getExamRow(Number(req.params.id));
  if (!row || row.status === 'draft') return res.status(404).json({ error: '考试不存在或尚未发布' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  const cls = await q1('SELECT name FROM integration_class WHERE id=?', [row.class_id]);
  const exam = mapExam(row, { className: cls ? cls.name : '' });
  delete exam.projectId;
  const questions = parseExamQuestions(row);
  const attempts = await loadExamAttempts(exam.id, uid);
  const used = attempts.length;
  const maxAttempts = exam.maxAttempts;
  const attemptsLeft = maxAttempts === 0 ? null : Math.max(0, maxAttempts - used);
  const ws = examWindowState(exam);
  const canTake = exam.status === 'published' && ws === 'open' && (maxAttempts === 0 || used < maxAttempts);
  const best = pickBestExamAttempt(attempts);

  let my = null;
  if (best) {
    const review = buildExamReview(questions, best);
    my = {
      submitted: true, id: best.id, attemptNo: best.attemptNo, score: best.score,
      objectiveScore: best.objectiveScore, subjectiveScore: best.subjectiveScore,
      totalScore: best.totalScore || exam.totalScore, passed: best.passed,
      pendingGrade: best.pendingGrade, switchCount: best.switchCount, gradedAt: best.gradedAt,
      submittedAt: best.submittedAt, answerId: best.answerId, durationSec: best.durationSec, review,
      attemptsUsed: used, maxAttempts, attemptsLeft, canRetake: canTake,
      pendingCount: attempts.filter((a) => a.pendingGrade).length,
      attempts: attempts.map((a) => mapExamAttemptSummary(a, best.pendingGrade ? null : best.id)),
    };
  }

  let reason = '';
  if (exam.status === 'closed') reason = 'closed';
  else if (exam.status !== 'published') reason = 'draft';
  else if (ws !== 'open') reason = ws;
  else if (maxAttempts > 0 && used >= maxAttempts) reason = 'no_attempts';

  const att = await q1(
    'SELECT started_at, expires_at, switch_count, attempt_no FROM integration_exam_attempt WHERE exam_id=? AND user_id=?',
    [exam.id, uid]);
  let attempt = null;
  if (att) {
    const expMs = dbTimeMs(att.expires_at);
    let remainingSec = expMs ? Math.max(0, Math.ceil((expMs - Date.now()) / 1000)) : null;
    if (exam.endAt && ws === 'open') {
      const endSec = Math.max(0, Math.ceil(((dbTimeMs(exam.endAt) ?? 0) - Date.now()) / 1000));
      remainingSec = remainingSec == null ? endSec : Math.min(remainingSec, endSec);
    }
    const expired = expMs != null && expMs <= Date.now();
    attempt = {
      startedAt: att.started_at, expiresAt: att.expires_at, switchCount: Number(att.switch_count || 0),
      attemptNo: Number(att.attempt_no || used + 1), remainingSec, expired,
    };
  }

  const active = attempt && !attempt.expired && canTake ? attempt : null;
  const shuffleCtx = active || (canTake && !my)
    ? { examId: exam.id, userId: uid, attemptNo: active ? active.attemptNo : used + 1, shuffleOptions: exam.shuffleOptions }
    : null;

  const settings = await q1('SELECT auto_submit_switch, shuffle_questions FROM integration_exam_settings WHERE exam_id=?', [exam.id]);
  const eventRows = await q('SELECT event_type, count FROM integration_exam_integrity_event WHERE exam_id=? AND user_id=?', [exam.id, uid]);
  const integrity = {
    autoSubmitSwitch: settings ? Number(settings.auto_submit_switch || 0) : 0,
    shuffleQuestions: !!(settings && Number(settings.shuffle_questions || 0)),
    events: Object.fromEntries(eventRows.map((e) => [e.event_type, Number(e.count || 0)])),
  };
  exam.autoSubmitSwitch = integrity.autoSubmitSwitch;
  exam.shuffleQuestions = integrity.shuffleQuestions;
  let publicQs = publicExamQuestions(questions, shuffleCtx);
  if (shuffleCtx && settings && Number(settings.shuffle_questions || 0)) {
    const rng = seedrandom(`exam-q:${exam.id}:${uid}:${shuffleCtx.attemptNo}`);
    for (let i = publicQs.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [publicQs[i], publicQs[j]] = [publicQs[j], publicQs[i]];
    }
  }
  res.json({
    exam,
    questions: publicQs,
    my,
    attempt,
    canTake,
    reason,
    attemptsUsed: used,
    maxAttempts,
    attemptsLeft,
    integrity,
  });
});

app.post('/api/student/exams/:id/start', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const row = await getExamRow(Number(req.params.id));
  if (!row || row.status === 'draft') return res.status(404).json({ error: '考试不存在或尚未发布' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  if (row.status !== 'published') return res.status(409).json({ error: '考试已结束，无法作答' });
  const ws = examWindowState(row);
  if (ws === 'not_started') return res.status(409).json({ error: '考试尚未开始，请到开考时间后再进入' });
  if (ws === 'ended') return res.status(409).json({ error: '考试已截止，无法作答' });
  const used = Number((await q1('SELECT COUNT(*) AS n FROM integration_exam_submission WHERE exam_id=? AND user_id=?', [row.id, uid]))?.n || 0);
  const maxAttempts = row.max_attempts == null ? 1 : Number(row.max_attempts);
  if (maxAttempts > 0 && used >= maxAttempts) {
    return res.status(409).json({ error: `已达到作答次数上限（最多 ${maxAttempts} 次）` });
  }

  let att = await q1('SELECT * FROM integration_exam_attempt WHERE exam_id=? AND user_id=?', [row.id, uid]);
  const expired = att && att.expires_at ? (dbTimeMs(att.expires_at) ?? Infinity) <= Date.now() : false;
  if (att && expired) {
    // 上一次计时已耗尽且没有交卷（例如中途关闭页面）：重新开表并重新计时
    await q('DELETE FROM integration_exam_attempt WHERE exam_id=? AND user_id=?', [row.id, uid]);
    att = null;
  }
  if (!att) {
    const attemptNo = used + 1;
    const dur = Number(row.duration_min || 0);
    if (dur > 0) {
      await q(
        'INSERT INTO integration_exam_attempt (exam_id, user_id, attempt_no, started_at, expires_at) VALUES (?,?,?,NOW(), DATE_ADD(NOW(), INTERVAL ? MINUTE))',
        [row.id, uid, attemptNo, dur]);
    } else {
      await q('INSERT INTO integration_exam_attempt (exam_id, user_id, attempt_no, started_at, expires_at) VALUES (?,?,?,NOW(), NULL)', [row.id, uid, attemptNo]);
    }
    att = await q1('SELECT * FROM integration_exam_attempt WHERE exam_id=? AND user_id=?', [row.id, uid]);
    await addEvent({
      userId: uid, role: 'student', classId: row.class_id, courseId: row.course_id || null,
      eventType: 'exam_start', payload: { examId: row.id, title: row.title, attemptNo },
    });
  }
  const expMs = dbTimeMs(att.expires_at);
  let remainingSec = null;
  if (expMs != null) remainingSec = Math.max(0, Math.ceil((expMs - Date.now()) / 1000));
  if (row.end_at) {
    const endSec = Math.max(0, Math.ceil(((dbTimeMs(row.end_at) ?? 0) - Date.now()) / 1000));
    remainingSec = remainingSec == null ? endSec : Math.min(remainingSec, endSec);
  }
  res.json({
    ok: true, attemptNo: Number(att.attempt_no || used + 1), startedAt: att.started_at,
    expiresAt: att.expires_at, remainingSec,
  });
});

app.post('/api/student/exams/:id/integrity', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const row = await getExamRow(Number(req.params.id));
  if (!row || row.status !== 'published') return res.status(409).json({ error: '考试不在进行中' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  if (examWindowState(row) !== 'open') return res.status(409).json({ error: '不在考试时间窗内' });
  const att = await q1('SELECT * FROM integration_exam_attempt WHERE exam_id=? AND user_id=?', [row.id, uid]);
  if (!att) return res.status(400).json({ error: '请先开始考试' });
  if (att.expires_at) {
    const expMs = dbTimeMs(att.expires_at) ?? 0;
    if (Date.now() > expMs + 15000) return res.status(409).json({ error: '考试时间已到' });
  }
  const kind = String(req.body?.kind || 'visibility');
  const allowedKinds = ['visibility', 'blur', 'fullscreen_exit', 'copy', 'paste', 'contextmenu', 'offline'];
  if (!allowedKinds.includes(kind)) return res.status(400).json({ error: '不支持的监测类型' });
  const isSwitch = kind === 'visibility' || kind === 'blur';
  if (isSwitch) await q('UPDATE integration_exam_attempt SET switch_count=LEAST(switch_count+1, 99) WHERE exam_id=? AND user_id=?', [row.id, uid]);
  await q(
    'INSERT INTO integration_exam_integrity_event (exam_id, user_id, event_type, count) VALUES (?,?,?,1) ON DUPLICATE KEY UPDATE count=LEAST(count+1, 999)',
    [row.id, uid, kind]);
  const fresh = await q1('SELECT switch_count FROM integration_exam_attempt WHERE exam_id=? AND user_id=?', [row.id, uid]);
  const settings = await q1('SELECT auto_submit_switch FROM integration_exam_settings WHERE exam_id=?', [row.id]);
  const eventRows = await q('SELECT event_type, count FROM integration_exam_integrity_event WHERE exam_id=? AND user_id=?', [row.id, uid]);
  const switchCount = Number(fresh?.switch_count || 0);
  const threshold = settings ? Number(settings.auto_submit_switch || 0) : 0;
  const autoSubmit = threshold > 0 && isSwitch && switchCount >= threshold;
  res.json({ ok: true, switchCount, kind, autoSubmit, autoSubmitSwitch: threshold, events: Object.fromEntries(eventRows.map((e) => [e.event_type, Number(e.count || 0)])) });
});

app.post('/api/student/exams/:id/submit', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const row = await getExamRow(Number(req.params.id));
  if (!row || row.status === 'draft') return res.status(404).json({ error: '考试不存在或尚未发布' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  if (row.status !== 'published') return res.status(409).json({ error: '考试已结束，无法交卷' });
  const ws = examWindowState(row);
  if (ws === 'not_started') return res.status(409).json({ error: '考试尚未开始' });
  if (ws === 'ended') return res.status(409).json({ error: '考试已截止，无法交卷' });
  const used = Number((await q1('SELECT COUNT(*) AS n FROM integration_exam_submission WHERE exam_id=? AND user_id=?', [row.id, uid]))?.n || 0);
  const maxAttempts = row.max_attempts == null ? 1 : Number(row.max_attempts);
  if (maxAttempts > 0 && used >= maxAttempts) {
    return res.status(409).json({ error: `已达到作答次数上限（最多 ${maxAttempts} 次）` });
  }
  const att = await q1('SELECT * FROM integration_exam_attempt WHERE exam_id=? AND user_id=?', [row.id, uid]);
  if (!att) return res.status(400).json({ error: '请先开始考试再交卷' });
  if (att.expires_at) {
    const expMs = dbTimeMs(att.expires_at) ?? 0;
    if (Date.now() > expMs + 15000) {
      return res.status(409).json({ error: '考试时间已到，本次未能在时限内交卷，请联系教师重置后重考' });
    }
  }
  const questions = parseExamQuestions(row);
  const rawAns = req.body && typeof req.body.answers === 'object' && req.body.answers ? req.body.answers : {};
  const normalized = {};
  const skAnswer = {};
  for (let i = 0; i < questions.length; i++) {
    const qq = questions[i];
    const raw = rawAns[qq.id];
    if (qq.type === 'subjective' || qq.type === 'code') {
      const text = typeof raw === 'string' ? raw.trim() : '';
      const limit = qq.type === 'code' ? 5000 : 2000;
      if (text.length > limit) return res.status(400).json({ error: `第 ${i + 1} 题作答过长（最多 ${limit} 字）` });
      if (text) normalized[qq.id] = text;
      continue;
    }
    if (qq.type === 'fill' || qq.type === 'calc') {
      const text = typeof raw === 'string' ? raw.trim() : (raw == null ? '' : String(raw).trim());
      if (text.length > 200) return res.status(400).json({ error: `第 ${i + 1} 题作答过长（最多 200 字）` });
      if (text) normalized[qq.id] = text;
      continue;
    }
    let ids = [];
    if (qq.type === 'multiple') {
      if (Array.isArray(raw)) ids = raw.map((x) => String(x));
      else if (raw != null && raw !== '') ids = [String(raw)];
    } else if (Array.isArray(raw)) {
      ids = raw.map((x) => String(x));
    } else if (raw != null && raw !== '') {
      ids = [String(raw)];
    }
    ids = Array.from(new Set(ids));
    if (ids.length > 1 && qq.type !== 'multiple') return res.status(400).json({ error: `第 ${i + 1} 题只能选择 1 个选项` });
    const map = {};
    for (const oid of ids) {
      const opt = (qq.options || []).find((o) => o.id === oid);
      if (!opt) return res.status(400).json({ error: `第 ${i + 1} 题答案无效` });
      map[oid] = opt.title;
    }
    if (ids.length) {
      normalized[qq.id] = ids;
      skAnswer[qq.id] = map;
    }
  }

  const skQuestions = questions.filter((qq) => EXAM_SK_TYPES.has(qq.type));
  const localAutoQuestions = questions.filter((qq) => EXAM_LOCAL_AUTO_TYPES.has(qq.type));
  const autoCodeQuestions = questions.filter((qq) => isAutoCodeQuestion(qq));
  const manualQuestions = questions.filter((qq) => isManualExamQuestion(qq));
  const hasManual = manualQuestions.length > 0;
  let skScore = 0;
  let localAutoScore = 0;
  let autoCodeScore = 0;
  let answerId = null;
  let questionScore = {};
  const codeResults = {};
  if (skQuestions.length) {
    if (!row.project_id) return res.status(502).json({ error: '交卷失败：本场考试未绑定考试引擎项目' });
    let skRes;
    try {
      skRes = await skPublic('/api/public/saveAnswer', { projectId: row.project_id, answer: skAnswer, tempSave: 1 });
    } catch (e) {
      return res.status(502).json({ error: `交卷失败（考试引擎）：${e.message}` });
    }
    if (!skRes || skRes.examScore == null) return res.status(502).json({ error: '交卷失败：考试引擎未返回成绩' });
    const objRaw = Number(skRes.examScore);
    skScore = Number.isFinite(objRaw) ? Math.round(objRaw * 100) / 100 : 0;
    answerId = skRes.answerId || null;
    questionScore = skRes.questionScore && typeof skRes.questionScore === 'object' ? { ...skRes.questionScore } : {};
  } else {
    // 没有 SurveyKing 客观题：填空 / 计算与含测试用例的编程题本地自动判分，简答与未配置测试用例的编程题由教师人工阅卷
    answerId = 'local_' + crypto.randomBytes(8).toString('hex');
  }
  for (const qq of localAutoQuestions) {
    const ok = examLocalAutoCorrect(qq, normalized[qq.id]);
    const got = ok ? Number(qq.score) : 0;
    questionScore[qq.id] = got;
    localAutoScore += got;
  }
  localAutoScore = Math.round(localAutoScore * 100) / 100;
  // v0.0.28 编程题：带测试用例的题目交卷时进入本地代码沙箱逐组评测；通过组数占比给分
  for (const qq of autoCodeQuestions) {
    const language = qq.language || CODE_DEFAULT_LANGUAGE;
    const totalCount = Array.isArray(qq.testCases) ? qq.testCases.length : 0;
    const source = typeof normalized[qq.id] === 'string' ? normalized[qq.id] : '';
    let cr;
    if (!source) {
      cr = { verdict: 'empty', cases: [], passedCount: 0, totalCount, timeMs: 0, message: '' };
    } else {
      cr = await runCodeSandbox({
        source, language, testCases: qq.testCases,
        timeLimitMs: qq.timeLimitMs || CODE_DEFAULT_TIME_MS,
        memoryLimitMb: qq.memoryLimitMb || CODE_DEFAULT_MEMORY_MB,
      });
    }
    if (cr.verdict === 'system_error') {
      return res.status(503).json({ error: `代码题「${String(qq.title || '').slice(0, 30)}」暂时无法自动评测：${cr.message || '代码沙箱不可用'}，请稍后重试或联系教师` });
    }
    const passedCount = Number(cr.passedCount || 0);
    const got = totalCount > 0 ? Math.round((Number(qq.score) * passedCount / totalCount) * 100) / 100 : 0;
    cr.score = got;
    cr.questionScore = Number(qq.score);
    cr.language = language;
    cr.languageLabel = codeLanguageLabel(language);
    cr.passedCount = passedCount;
    cr.totalCount = totalCount;
    codeResults[qq.id] = cr;
    questionScore[qq.id] = got;
    autoCodeScore += got;
  }
  autoCodeScore = Math.round(autoCodeScore * 100) / 100;
  const objectiveScore = Math.round((skScore + localAutoScore + autoCodeScore) * 100) / 100;
  const detail = { ...questionScore };
  for (const qq of manualQuestions) detail[qq.id] = null;
  const pendingGrade = hasManual;
  const totalScore = Number(row.total_score || 0);
  const passScore = Number(row.pass_score || 0);
  const score = objectiveScore; // 主观题未批改前只记自动判分得分；批改后回写总分
  const passed = !pendingGrade && score >= passScore;
  const switchCount = Number(att.switch_count || 0);
  const startedMs = dbTimeMs(att.started_at);
  const durationSec = startedMs != null ? Math.max(1, Math.round((Date.now() - startedMs) / 1000)) : null;
  const attemptNo = used + 1;
  let insertId;
  try {
    const ins = await q(
      `INSERT INTO integration_exam_submission
         (exam_id, attempt_no, class_id, user_id, answer_id, score, total_score, passed, answers_json, detail_json,
          code_results_json, objective_score, subjective_score, pending_grade, switch_count, duration_sec, submitted_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NOW())`,
      [row.id, attemptNo, row.class_id, uid, answerId, score, totalScore, passed ? 1 : 0, JSON.stringify(normalized), JSON.stringify(detail),
        JSON.stringify(codeResults), objectiveScore, 0, pendingGrade ? 1 : 0, switchCount, durationSec]);
    insertId = Number(ins.insertId);
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: '本次作答已提交，请勿重复交卷' });
    throw e;
  }
  await q('DELETE FROM integration_exam_attempt WHERE exam_id=? AND user_id=?', [row.id, uid]);
  const attemptsAfter = await loadExamAttempts(row.id, uid);
  const bestAfter = pickBestExamAttempt(attemptsAfter);
  const bestScore = bestAfter ? bestAfter.score : score;
  const isBest = !!(bestAfter && Number(bestAfter.id) === insertId);
  const attemptsUsed = attemptsAfter.length;
  const canRetake = maxAttempts === 0 || attemptsUsed < maxAttempts;
  await addEvent({
    userId: uid, role: 'student', classId: row.class_id, courseId: row.course_id || null, eventType: 'exam_submit',
    payload: { examId: row.id, title: row.title, attemptNo, score, objectiveScore, localAutoScore, autoCodeScore, totalScore, passed, pendingGrade, answerId, switchCount, isBest, bestScore, attemptsUsed },
  });
  res.json({
    ok: true, id: insertId, attemptNo, score, objectiveScore, autoCodeScore, subjectiveScore: 0, totalScore, passScore,
    passed, pendingGrade, switchCount, answerId, questionScore: detail, codeResults,
    isBest, bestScore, attemptsUsed, maxAttempts, canRetake,
  });
});

// ---- 学员端：作业 / 投票 / 主题讨论（v0.0.5） ----
app.get('/api/student/homeworks/:id', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const hwId = Number(req.params.id);
  const row = await q1(
    `SELECT h.*, c.name AS class_name, COALESCE(co.title, '') AS course_title
       FROM integration_homework h JOIN integration_class c ON c.id=h.class_id
       LEFT JOIN courses co ON co.id=h.course_id WHERE h.id=?`, [hwId]);
  if (!row) return res.status(404).json({ error: '作业不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  const hw = mapHomework(row);
  let groupInfo = null; let ownerId = uid;
  if (hw.groupMode) {
    const gm = await q1('SELECT g.id, g.name FROM integration_class_group g JOIN integration_class_group_member m ON m.group_id=g.id WHERE g.class_id=? AND m.user_id=? LIMIT 1', [row.class_id, uid]);
    if (gm) {
      const members = await q('SELECT u.id, u.name FROM integration_class_group_member m JOIN users u ON u.id=m.user_id WHERE m.group_id=? ORDER BY u.id', [gm.id]);
      groupInfo = { id: Number(gm.id), name: gm.name, members: members.map((x) => ({ id: Number(x.id), name: x.name })) };
      const gsub = await q1('SELECT user_id FROM integration_homework_submission WHERE homework_id=? AND (group_id=? OR user_id IN (SELECT user_id FROM integration_class_group_member WHERE group_id=?)) ORDER BY submitted_at DESC LIMIT 1', [hwId, gm.id, gm.id]);
      if (gsub) ownerId = Number(gsub.user_id);
    }
  }
  const sub = await q1('SELECT content, submitted_at, score, comment, graded_at, late, user_id, rubric_scores_json, annotations_json FROM integration_homework_submission WHERE homework_id=? AND user_id=?', [hwId, ownerId]);
  const ext = await q1('SELECT deadline, reason FROM integration_homework_extension WHERE homework_id=? AND user_id=?', [hwId, uid]);
  const effDeadline = ext ? ext.deadline : hw.deadline;
  const my = sub
    ? { submitted: true, content: sub.content, submittedAt: sub.submitted_at, score: sub.score, comment: sub.comment || '', gradedAt: sub.graded_at || null, graded: sub.score != null, passed: sub.score != null && Number(sub.score) >= Number(hw.passScore), late: Number(sub.late || 0) === 1, submittedBy: ownerId === uid ? '' : String(ownerId), attachments: await listSubmissionFiles(hwId, ownerId), rubricScores: safeJson(sub.rubric_scores_json), annotations: safeJson(sub.annotations_json) || [] }
    : null;
  if (my) {
    const hist = await q('SELECT id, content, attachments_json, submitted_at FROM integration_homework_submission_history WHERE homework_id=? AND user_id=? ORDER BY id DESC LIMIT 10', [hwId, ownerId]);
    my.history = hist.map((h) => ({ id: h.id, content: h.content, submittedAt: h.submitted_at, attachments: safeJson(h.attachments_json) || [] }));
  }
  const overdue = !!((dbTimeMs(effDeadline) ?? Infinity) < Date.now());
  const lateAllowed = hw.latePolicy !== 'deny';
  res.json({
    homework: { ...hw, className: row.class_name, courseTitle: row.course_title || '', overdue, effectiveDeadline: effDeadline, extension: ext ? { deadline: ext.deadline, reason: ext.reason || '' } : null, attachments: await listHomeworkRefFiles(hwId) },
    my, group: groupInfo,
    canSubmit: hw.status === 'open' && !(my && my.graded) && (!overdue || lateAllowed) && (!my || !my.submitted || hw.latePolicy !== 'deny' || !overdue),
  });
});

app.post('/api/student/homeworks/:id/submit', auth('student'), uploadLimiter, parseHomeworkFiles, async (req, res) => {
  const uid = req.user.uid;
  const hwId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_homework WHERE id=?', [hwId]);
  if (!row) return res.status(404).json({ error: '作业不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  if (row.status !== 'open') return res.status(400).json({ error: '作业已结束，无法提交' });
  const extRow = await q1('SELECT deadline FROM integration_homework_extension WHERE homework_id=? AND user_id=?', [hwId, uid]);
  const effDeadline = extRow ? extRow.deadline : row.deadline;
  const isLate = !!effDeadline && (dbTimeMs(effDeadline) ?? Infinity) < Date.now();
  if (isLate && String(row.late_policy || 'allow') === 'deny') return res.status(400).json({ error: '作业已截止且该作业不允许迟交，无法提交' });
  let groupId = null;
  if (Number(row.group_mode || 0) === 1) {
    const gm = await q1('SELECT g.id FROM integration_class_group g JOIN integration_class_group_member m ON m.group_id=g.id WHERE g.class_id=? AND m.user_id=? LIMIT 1', [row.class_id, uid]);
    if (gm) groupId = Number(gm.id);
  }
  const content = String(req.body?.content || '').trim();
  if (content.length > 5000) return res.status(400).json({ error: '作业内容最多 5000 字' });
  let files;
  try { files = prepareUploadedFiles(req.files || []); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  if (!content && !files.length) return res.status(400).json({ error: '请填写作答内容或上传附件' });
  const existed = await q1('SELECT score FROM integration_homework_submission WHERE homework_id=? AND user_id=?', [hwId, uid]);
  if (existed && existed.score != null) return res.status(400).json({ error: '作业已批改，不能修改' });
  const oldFileRows = existed ? await listSubmissionFileRows(hwId, uid) : [];
  if (existed) {
    const oldSub = await q1('SELECT content, submitted_at FROM integration_homework_submission WHERE homework_id=? AND user_id=?', [hwId, uid]);
    if (oldSub) {
      await q('INSERT INTO integration_homework_submission_history (homework_id, user_id, content, attachments_json, submitted_at) VALUES (?,?,?,?,?)',
        [hwId, uid, oldSub.content || '', JSON.stringify(oldFileRows.map((f) => ({ name: f.original_name, size: Number(f.size || 0) }))), oldSub.submitted_at || new Date()]);
    }
    await q('UPDATE integration_homework_submission SET content=?, submitted_at=NOW(), score=NULL, comment=NULL, graded_at=NULL, late=?, group_id=? WHERE homework_id=? AND user_id=?', [content, isLate ? 1 : 0, groupId, hwId, uid]);
  } else {
    await q('INSERT INTO integration_homework_submission (homework_id, user_id, content, late, group_id) VALUES (?,?,?,?,?)', [hwId, uid, content, isLate ? 1 : 0, groupId]);
  }
  let newFiles = [];
  if (files.length) {
    newFiles = await storeUploadedFiles(files, { classId: row.class_id, homeworkId: hwId, uploaderRole: 'student', uploaderId: uid, userId: uid, kind: 'homework_submission' });
    if (oldFileRows.length) await deleteFileRecords(oldFileRows);
  }
  const finalFiles = files.length ? newFiles : oldFileRows.map(fileShape);
  await q('INSERT INTO integration_homework_submission_history (homework_id, user_id, content, attachments_json) VALUES (?,?,?,?)',
    [hwId, uid, content, JSON.stringify(finalFiles.map((f) => ({ name: f.name || f.original_name, size: Number(f.size || 0) })))]);
  await addEvent({ userId: uid, role: 'student', classId: row.class_id, courseId: row.course_id || null, eventType: 'homework_submit', payload: { homeworkId: hwId, title: row.title, resubmit: !!existed, late: isLate, groupId, attachmentCount: finalFiles.length } });
  res.json({ ok: true, resubmit: !!existed, late: isLate, attachments: finalFiles });
});

app.post('/api/student/polls/:id/vote', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const pollId = Number(req.params.id);
  const poll = await q1('SELECT * FROM integration_poll WHERE id=?', [pollId]);
  if (!poll) return res.status(404).json({ error: '投票不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [poll.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  if (poll.status !== 'open') return res.status(400).json({ error: '投票已结束' });
  let options = typeof poll.options === 'string' ? safeJson(poll.options) : poll.options;
  if (!Array.isArray(options)) options = [];
  const idx = Number(req.body?.optionIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= options.length) return res.status(400).json({ error: '请选择一个有效选项' });
  const existed = await q1('SELECT 1 AS x FROM integration_poll_vote WHERE poll_id=? AND user_id=?', [pollId, uid]);
  if (existed) return res.status(409).json({ error: '你已经投过票了' });
  await q('INSERT INTO integration_poll_vote (poll_id, user_id, option_index) VALUES (?,?,?)', [pollId, uid, idx]);
  const anonVote = !!Number(poll.anonymous || 0);
  await addEvent({
    userId: uid, role: 'student', classId: poll.class_id, eventType: 'poll_vote',
    payload: anonVote ? { pollId, question: poll.question, anonymous: true } : { pollId, question: poll.question, optionIndex: idx, optionText: options[idx] },
  });
  const results = (await listPollsWithResults(poll.class_id, uid)).find((x) => x.id === pollId);
  res.json({ ok: true, poll: results });
});

app.get('/api/student/discussions/:id', auth('student'), async (req, res) => {
  const r = await getDiscussionDetail(Number(req.params.id), 'student', req.user.uid);
  if (!r.ok) return res.status(r.status).json({ error: r.msg });
  res.json({ discussion: r.discussion });
});

app.post('/api/student/classes/:id/discussions', auth('student'), async (req, res) => {
  const classId = Number(req.params.id);
  const uid = req.user.uid;
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [classId, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  const title = String(req.body?.title || '').trim().slice(0, 80);
  const content = String(req.body?.content || '').trim().slice(0, 5000);
  if (!title) return res.status(400).json({ error: '请输入讨论标题' });
  const r = await q('INSERT INTO integration_discussion (class_id, user_id, author_role, title, content) VALUES (?,?,?,?,?)', [classId, uid, 'student', title, content]);
  await addEvent({ userId: uid, role: 'student', classId, eventType: 'discussion_create', payload: { discussionId: r.insertId, title } });
  res.json({ ok: true, id: r.insertId });
});

app.post('/api/student/discussions/:id/reply', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const discId = Number(req.params.id);
  const d = await q1('SELECT * FROM integration_discussion WHERE id=?', [discId]);
  if (!d) return res.status(404).json({ error: '讨论不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [d.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  const content = String(req.body?.content || '').trim().slice(0, 2000);
  if (!content) return res.status(400).json({ error: '请输入回复内容' });
  const r = await q('INSERT INTO integration_discussion_reply (discussion_id, user_id, author_role, content) VALUES (?,?,?,?)', [discId, uid, 'student', content]);
  await addEvent({ userId: uid, role: 'student', classId: d.class_id, eventType: 'discussion_reply', payload: { discussionId: discId, title: d.title } });
  res.json({ ok: true, id: r.insertId });
});

app.post('/api/student/discussions/:id/like', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const discId = Number(req.params.id);
  const d = await q1('SELECT * FROM integration_discussion WHERE id=?', [discId]);
  if (!d) return res.status(404).json({ error: '讨论不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [d.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  const ex = await q1("SELECT 1 AS x FROM integration_discussion_like WHERE discussion_id=? AND liker_role='student' AND user_id=?", [discId, uid]);
  if (ex) await q("DELETE FROM integration_discussion_like WHERE discussion_id=? AND liker_role='student' AND user_id=?", [discId, uid]);
  else {
    await q("INSERT INTO integration_discussion_like (discussion_id, liker_role, user_id) VALUES (?,?,?)", [discId, 'student', uid]);
    await addEvent({ userId: uid, role: 'student', classId: d.class_id, eventType: 'discussion_like', payload: { discussionId: discId, title: d.title } });
  }
  const cnt = await q1('SELECT COUNT(*) AS n FROM integration_discussion_like WHERE discussion_id=?', [discId]);
  res.json({ ok: true, liked: !ex, likeCount: Number(cnt?.n || 0) });
});

app.post('/api/student/rush/:id/respond', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const rushId = Number(req.params.id);
  const rush0 = await q1('SELECT * FROM integration_rush WHERE id=?', [rushId]);
  if (!rush0) return res.status(404).json({ error: '抢答不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [rush0.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  const result = await withTx(async (conn) => {
    const [[rush]] = await conn.query('SELECT * FROM integration_rush WHERE id=? FOR UPDATE', [rushId]);
    if (!rush) return { status: 404, msg: '抢答不存在' };
    if (rush.status !== 'open') return { status: 409, msg: '抢答已结束' };
    const [[dup]] = await conn.query('SELECT rank_no FROM integration_rush_response WHERE rush_id=? AND user_id=?', [rushId, uid]);
    if (dup) return { ok: true, already: true, rank: Number(dup.rank_no), question: rush.question, classId: rush.class_id };
    const [[mx]] = await conn.query('SELECT COALESCE(MAX(rank_no),0)+1 AS next FROM integration_rush_response WHERE rush_id=?', [rushId]);
    const next = Number(mx.next);
    await conn.query('INSERT INTO integration_rush_response (rush_id, user_id, rank_no) VALUES (?,?,?)', [rushId, uid, next]);
    return { ok: true, already: false, rank: next, question: rush.question, classId: rush.class_id };
  });
  if (result.status) return res.status(result.status).json({ error: result.msg });
  if (!result.already) {
    await addEvent({ userId: uid, role: 'student', classId: result.classId, eventType: 'rush_respond', payload: { rushId, question: result.question, rank: result.rank } });
  }
  res.json({ ok: true, rank: result.rank, already: !!result.already, rush: await getRushDetail(rushId) });
});

// ---- 教师端 ----
app.get('/api/teacher/overview', auth('teacher'), async (req, res) => {
  const tid = req.user.uid;
  const classes = await q(
    `SELECT c.id, c.name, c.term, c.invite_code, c.created_at,
            (SELECT COUNT(*) FROM integration_class_member m WHERE m.class_id=c.id) AS member_count,
            (SELECT COUNT(*) FROM integration_class_course cc WHERE cc.class_id=c.id) AS course_count,
            (SELECT COUNT(*) FROM integration_signin s WHERE s.class_id=c.id) AS signin_count
       FROM integration_class c WHERE c.teacher_id=? ORDER BY c.id DESC`, [tid]);
  const classIds = classes.map((c) => c.id);
  let studentCount = 0;
  let courseCount = 0;
  let signinCount = 0;
  let taskDoneTotal = 0;
  let taskAssignedTotal = 0;
  let riskCount = 0;
  let scoreSum = 0;
  let scoreN = 0;
  const classMeta = {};
  for (const c of classes) {
    const m = await q1('SELECT COUNT(*) AS n FROM integration_class_member WHERE class_id=?', [c.id]);
    const cc = await q1('SELECT COUNT(*) AS n FROM integration_class_course WHERE class_id=?', [c.id]);
    const sg = await q1('SELECT COUNT(*) AS n FROM integration_signin WHERE class_id=?', [c.id]);
    studentCount += Number(m?.n || 0);
    courseCount += Number(cc?.n || 0);
    signinCount += Number(sg?.n || 0);
    const an = await computeClassAnalytics(c.id);
    classMeta[c.id] = { avgScore: an.metrics.avgScore, riskTotal: an.metrics.riskTotal, riskHigh: an.metrics.riskHigh, riskMedium: an.metrics.riskMedium };
    riskCount += an.metrics.riskTotal;
    for (const s of an.students) {
      taskDoneTotal += s.doneCount;
      taskAssignedTotal += s.taskTotal;
      scoreSum += s.score;
      scoreN += 1;
    }
  }
  const signinToday = classIds.length
    ? await q1(
        `SELECT COUNT(*) AS n FROM integration_signin_record r JOIN integration_signin s ON s.id=r.signin_id
          WHERE s.class_id IN (?) AND DATE(r.signed_at)=CURDATE()`, [classIds])
    : { n: 0 };
  const chatUnreadMap = {};
  let chatUnreadTotal = 0;
  for (const c of classes) {
    const n = await chatUnreadCount(c.id, 'teacher', tid);
    chatUnreadMap[c.id] = n;
    chatUnreadTotal += n;
  }
  res.json({
    stats: {
      classCount: classes.length,
      studentCount,
      courseCount,
      signinCount,
      signinToday: Number(signinToday?.n || 0),
      taskCompletionRate: taskAssignedTotal ? Math.round((taskDoneTotal / taskAssignedTotal) * 100) : 0,
      avgScore: scoreN ? Math.round(scoreSum / scoreN) : 0,
      riskCount,
      chatUnread: chatUnreadTotal,
    },
    classes: classes.map((c) => ({
      id: c.id, name: c.name, term: c.term, inviteCode: c.invite_code, invite_code: c.invite_code,
      member_count: c.member_count, course_count: c.course_count, signin_count: c.signin_count, created_at: c.created_at,
      avgScore: classMeta[c.id]?.avgScore ?? 0, riskTotal: classMeta[c.id]?.riskTotal ?? 0,
      unreadChat: chatUnreadMap[c.id] || 0,
    })),
    events: await recentEvents({ where: "WHERE e.event_type <> 'login'", limit: 8 }),
  });
});

app.get('/api/teacher/users', auth('teacher'), async (req, res) => {
  const kw = String(req.query.keyword || '').trim();
  const rows = await q(
    `SELECT id, name, email, avatar FROM users WHERE deleted=0
      ${kw ? 'AND (name LIKE ? OR email LIKE ?)' : ''} ORDER BY id LIMIT 100`,
    kw ? [`%${kw}%`, `%${kw}%`] : []);
  res.json({ users: rows });
});

// ---------------------------------------------------------------------------
// v0.23.0 课堂互动补齐：共享白板、举手队列、课堂知识竞赛（参考 BigBlueButton / ClassQuiz，原创实现）
// ---------------------------------------------------------------------------
async function assertClassAccess(classId, user) {
  const cid = Number(classId);
  if (!Number.isFinite(cid) || cid <= 0) return { ok: false, status: 400, msg: '班级参数不正确' };
  const cls = await q1('SELECT * FROM integration_class WHERE id=?', [cid]);
  if (!cls) return { ok: false, status: 404, msg: '班级不存在' };
  if (user.role === 'teacher') {
    if (cls.teacher_id !== user.uid) return { ok: false, status: 403, msg: '只能访问自己创建的班级' };
    return { ok: true, cls, isTeacher: true };
  }
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [cid, user.uid]);
  if (!member) return { ok: false, status: 403, msg: '你不在该班级中' };
  return { ok: true, cls, isTeacher: false };
}
function sanitizeWhiteboardStrokes(raw) {
  if (!Array.isArray(raw)) return { error: 'strokes 必须是数组', strokes: [] };
  if (raw.length > 500) return { error: '白板笔画最多 500 条，请清空后再画', strokes: [] };
  const strokes = [];
  for (const st of raw) {
    if (!st || typeof st !== 'object' || !Array.isArray(st.points)) continue;
    const pts = [];
    for (const pt of st.points.slice(0, 1200)) {
      const x = Number(pt && pt[0] != null ? pt[0] : pt && pt.x);
      const y = Number(pt && pt[1] != null ? pt[1] : pt && pt.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      pts.push([Math.round(Math.max(0, Math.min(1, x)) * 10000) / 10000, Math.round(Math.max(0, Math.min(1, y)) * 10000) / 10000]);
    }
    if (pts.length < 2) continue;
    const color = /^#[0-9a-fA-F]{3,8}$/.test(String(st.color || '')) ? String(st.color) : '#0d9478';
    const width = Math.max(1, Math.min(24, Math.round(Number(st.width) || 4)));
    strokes.push({ points: pts, color, width });
  }
  return { error: '', strokes };
}
async function getWhiteboardState(classId) {
  const row = await q1('SELECT * FROM integration_whiteboard WHERE class_id=?', [Number(classId)]);
  let strokes = [];
  if (row && row.strokes_json) { try { strokes = JSON.parse(row.strokes_json); } catch { strokes = []; } }
  let updatedByName = '';
  if (row && row.updated_by) {
    const u = await q1('SELECT name FROM admin_users WHERE id=?', [row.updated_by]).catch(() => null);
    updatedByName = u ? u.name || '' : '';
  }
  return { strokes: Array.isArray(strokes) ? strokes : [], updatedAt: row ? row.updated_at : null, updatedByRole: row ? row.updated_by_role : '', updatedByName };
}
async function listHandsForClass(classId, { status = 'raised', currentUserId = null } = {}) {
  const rows = status === 'all'
    ? await q(`SELECT h.*, u.name AS student_name FROM integration_hand_raise h JOIN users u ON u.id=h.user_id WHERE h.class_id=? ORDER BY h.status='raised' DESC, h.created_at DESC LIMIT 30`, [Number(classId)])
    : await q(`SELECT h.*, u.name AS student_name FROM integration_hand_raise h JOIN users u ON u.id=h.user_id WHERE h.class_id=? AND h.status='raised' ORDER BY h.created_at`, [Number(classId)]);
  return rows.map((r) => ({
    id: r.id, userId: r.user_id, name: r.student_name || `学员${r.user_id}`, note: r.note || '',
    status: r.status, createdAt: r.created_at, handledAt: r.handled_at || null,
    mine: currentUserId != null && Number(r.user_id) === Number(currentUserId),
  }));
}
function compQuestionSnapshot(q) {
  return normalizeCompetitionQuestion(q);
}
async function competitionLeaderboard(compId) {
  const rows = await q(
    `SELECT a.user_id, u.name, COALESCE(SUM(a.score),0) AS total, COALESCE(SUM(a.correct),0) AS correct, COUNT(*) AS answered,
            MIN(a.answered_at) AS first_at
       FROM integration_competition_answer a JOIN users u ON u.id=a.user_id
      WHERE a.competition_id=? GROUP BY a.user_id, u.name
      ORDER BY total DESC, correct DESC, first_at ASC LIMIT 30`, [Number(compId)]);
  return rows.map((r, i) => ({ rank: i + 1, userId: r.user_id, name: r.name || `学员${r.user_id}`, score: Number(r.total) || 0, correct: Number(r.correct) || 0, answered: Number(r.answered) || 0 }));
}
async function competitionSummary(row, { includeQuestions = false } = {}) {
  if (!row) return null;
  let questions = [];
  try { questions = typeof row.questions_json === 'string' ? JSON.parse(row.questions_json) : (row.questions_json || []); } catch { questions = []; }
  const count = Array.isArray(questions) ? questions.length : 0;
  const startedMs = dbTimeMs(row.started_at) || Date.now();
  // 数据库 DATETIME 按北京时间存储，dbTimeMs 已处理时区；当前服务器时间与 DB NOW 可能有几秒偏差
  const nowMs = Date.now();
  const totalMs = count * Number(row.seconds_per_q || 20) * 1000;
  const elapsed = Math.max(0, nowMs - startedMs);
  const currentIdx = count ? Math.min(count, Math.floor(elapsed / (Number(row.seconds_per_q || 20) * 1000))) : 0;
  return {
    id: row.id, classId: row.class_id, title: row.title, quizId: row.quiz_id,
    status: row.status, secondsPerQ: Number(row.seconds_per_q) || 20, questionCount: count,
    startedAt: row.started_at, endedAt: row.ended_at || null,
    secondsLeftInQuestion: currentIdx < count ? Math.max(0, Math.ceil((Number(row.seconds_per_q || 20) * 1000 - (elapsed % (Number(row.seconds_per_q || 20) * 1000))) / 1000)) : 0,
    currentIdx, finished: currentIdx >= count,
    totalDurationSec: count * (Number(row.seconds_per_q) || 20),
    leaderboard: await competitionLeaderboard(row.id),
    questions: includeQuestions ? questions.map((q, i) => ({ idx: i, q: q.q, options: q.options, multi: !!q.multi })) : undefined,
  };
}

// ---- 课堂共享白板 ----
app.get('/api/classes/:id/whiteboard', auth(), async (req, res) => {
  const access = await assertClassAccess(req.params.id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  const state = await getWhiteboardState(access.cls.id);
  res.json({ classId: access.cls.id, ...state, canEdit: true });
});
app.put('/api/classes/:id/whiteboard', auth(), async (req, res) => {
  const access = await assertClassAccess(req.params.id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  const clean = sanitizeWhiteboardStrokes(req.body && req.body.strokes);
  if (clean.error) return res.status(400).json({ error: clean.error });
  await q(
    `INSERT INTO integration_whiteboard (class_id, strokes_json, updated_by, updated_by_role) VALUES (?,?,?,?)
     ON DUPLICATE KEY UPDATE strokes_json=VALUES(strokes_json), updated_by=VALUES(updated_by), updated_by_role=VALUES(updated_by_role)`,
    [access.cls.id, JSON.stringify(clean.strokes), req.user.uid, req.user.role]);
  const state = await getWhiteboardState(access.cls.id);
  res.json({ ok: true, ...state, message: `白板已保存（${clean.strokes.length} 条笔画）` });
});

// ---- 课堂举手队列 ----
app.get('/api/classes/:id/hands', auth(), async (req, res) => {
  const access = await assertClassAccess(req.params.id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  const status = req.query.status === 'all' ? 'all' : 'raised';
  // 教师 id 与学员 id 来自不同账号体系，不能直接按数字比较「我」；只有学员视角才传 currentUserId
  const viewerId = req.user.role === 'student' ? req.user.uid : null;
  const hands = await listHandsForClass(access.cls.id, { status, currentUserId: viewerId });
  res.json({ classId: access.cls.id, hands, myRaised: viewerId != null && hands.some((h) => h.mine && h.status === 'raised') });
});
app.post('/api/student/classes/:id/hands', auth('student'), async (req, res) => {
  const access = await assertClassAccess(req.params.id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  const note = String((req.body && req.body.note) || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const existing = await q1("SELECT * FROM integration_hand_raise WHERE class_id=? AND user_id=? AND status='raised' ORDER BY id DESC LIMIT 1", [access.cls.id, req.user.uid]);
  if (existing) {
    await q('UPDATE integration_hand_raise SET note=? WHERE id=?', [note || existing.note, existing.id]);
  } else {
    await q("INSERT INTO integration_hand_raise (class_id, user_id, note, status) VALUES (?,?,?,'raised')", [access.cls.id, req.user.uid, note]);
  }
  await addEvent({ userId: req.user.uid, role: 'student', classId: access.cls.id, eventType: 'hand_raise', payload: { note } });
  res.json({ ok: true, myRaised: true, hands: await listHandsForClass(access.cls.id, { currentUserId: req.user.uid }), message: '已举手，等待老师回应' });
});
app.post('/api/student/classes/:id/hands/lower', auth('student'), async (req, res) => {
  const access = await assertClassAccess(req.params.id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  await q("UPDATE integration_hand_raise SET status='lowered', handled_at=NOW() WHERE class_id=? AND user_id=? AND status='raised'", [access.cls.id, req.user.uid]);
  res.json({ ok: true, myRaised: false, hands: await listHandsForClass(access.cls.id, { currentUserId: req.user.uid }) });
});
app.post('/api/teacher/classes/:id/hands/:handId/handle', auth('teacher'), async (req, res) => {
  const access = await assertClassAccess(req.params.id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  const hand = await q1('SELECT * FROM integration_hand_raise WHERE id=? AND class_id=?', [Number(req.params.handId), access.cls.id]);
  if (!hand) return res.status(404).json({ error: '举手记录不存在' });
  await q("UPDATE integration_hand_raise SET status='handled', handled_by=?, handled_at=NOW() WHERE id=?", [req.user.uid, hand.id]);
  res.json({ ok: true, hands: await listHandsForClass(access.cls.id), message: '已回应这位学员的举手' });
});

// ---- 课堂知识竞赛（ClassQuiz 式倒计时 + 速度计分 + 实时排行榜） ----
app.post('/api/teacher/classes/:id/competitions', auth('teacher'), async (req, res) => {
  const access = await assertClassAccess(req.params.id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  const quizId = Number(req.body && req.body.quizId);
  const quizRow = await q1('SELECT * FROM integration_quiz WHERE id=? AND class_id=?', [quizId, access.cls.id]);
  if (!quizRow) return res.status(400).json({ error: '请选择本班的随堂测验' });
  let rawQuestions = [];
  try { rawQuestions = typeof quizRow.questions === 'string' ? JSON.parse(quizRow.questions) : (quizRow.questions || []); } catch { rawQuestions = []; }
  const questions = (Array.isArray(rawQuestions) ? rawQuestions : []).map(compQuestionSnapshot).filter(Boolean).slice(0, 12);
  if (!questions.length) return res.status(400).json({ error: '该测验没有可用于竞赛的题目（支持单选、多选与判断题）' });
  const secondsPerQ = Math.max(10, Math.min(60, Math.round(Number(req.body && req.body.secondsPerQ) || 20)));
  const title = String((req.body && req.body.title) || `知识竞赛 · ${quizRow.title}`).replace(/\s+/g, ' ').trim().slice(0, 120) || '课堂知识竞赛';
  await q("UPDATE integration_competition SET status='closed', ended_at=NOW() WHERE class_id=? AND status='open'", [access.cls.id]);
  const r = await q(
    "INSERT INTO integration_competition (class_id, teacher_id, quiz_id, title, questions_json, question_count, seconds_per_q, status) VALUES (?,?,?,?,?,?,?,'open')",
    [access.cls.id, req.user.uid, quizId, title, JSON.stringify(questions), questions.length, secondsPerQ]);
  const row = await q1('SELECT * FROM integration_competition WHERE id=?', [r.insertId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: access.cls.id, eventType: 'competition_create', payload: { competitionId: r.insertId, title, questionCount: questions.length, secondsPerQ } });
  res.json({ ok: true, competition: await competitionSummary(row), message: `竞赛「${title}」已开始（${questions.length} 题，每题 ${secondsPerQ} 秒）` });
});
app.get('/api/teacher/classes/:id/competitions', auth('teacher'), async (req, res) => {
  const access = await assertClassAccess(req.params.id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  const rows = await q('SELECT * FROM integration_competition WHERE class_id=? ORDER BY id DESC LIMIT 6', [access.cls.id]);
  const competitions = [];
  for (const row of rows) competitions.push(await competitionSummary(row));
  res.json({ classId: access.cls.id, competitions });
});
app.get('/api/student/classes/:id/competition', auth('student'), async (req, res) => {
  const access = await assertClassAccess(req.params.id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  // 返回最近一场竞赛（进行中或刚结束），关闭后学员仍能看到自己的总分与榜单
  const row = await q1("SELECT * FROM integration_competition WHERE class_id=? ORDER BY id DESC LIMIT 1", [access.cls.id]);
  if (!row) return res.json({ competition: null });
  const comp = await competitionSummary(row, { includeQuestions: true });
  const myAnswers = await q('SELECT question_idx, option_idx, correct, elapsed_ms, score FROM integration_competition_answer WHERE competition_id=? AND user_id=? ORDER BY question_idx', [row.id, req.user.uid]);
  comp.myAnswers = myAnswers.map((a) => ({ questionIdx: a.question_idx, optionIdx: a.option_idx, optionIdxs: maskToSelection(a.option_idx), correct: !!Number(a.correct), elapsedMs: a.elapsed_ms, score: a.score }));
  comp.myTotal = comp.myAnswers.reduce((s, a) => s + Number(a.score || 0), 0);
  comp.myUserId = req.user.uid;
  res.json({ competition: comp });
});
app.post('/api/student/classes/:id/competitions/:cid/answer', auth('student'), async (req, res) => {
  const access = await assertClassAccess(req.params.id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  const row = await q1('SELECT * FROM integration_competition WHERE id=? AND class_id=?', [Number(req.params.cid), access.cls.id]);
  if (!row) return res.status(404).json({ error: '竞赛不存在' });
  if (row.status !== 'open') return res.status(400).json({ error: '竞赛已结束' });
  let questions = [];
  try { questions = typeof row.questions_json === 'string' ? JSON.parse(row.questions_json) : (row.questions_json || []); } catch { questions = []; }
  const qIdx = Number(req.body && req.body.questionIdx);
  if (!Number.isInteger(qIdx) || qIdx < 0 || qIdx >= questions.length) return res.status(400).json({ error: '题号不正确' });
  const quizQuestion = questions[qIdx];
  const multi = !!quizQuestion.multi;
  const answers = Array.isArray(quizQuestion.answers) ? quizQuestion.answers : [Number(quizQuestion.answer)];
  const selection = normalizeSelection(req.body, quizQuestion.options.length, multi);
  if (selection.error) return res.status(400).json({ error: selection.error });
  const mask = selectionToMask(selection.optionIdxs);
  const answerPayload = multi ? answers : answers[0];
  const existing = await q1('SELECT * FROM integration_competition_answer WHERE competition_id=? AND user_id=? AND question_idx=?', [row.id, req.user.uid, qIdx]);
  if (existing) return res.json({ ok: true, already: true, correct: !!Number(existing.correct), score: existing.score, optionIdx: existing.option_idx, optionIdxs: maskToSelection(existing.option_idx), answer: answerPayload, answers, multi, explain: quizQuestion.explain || '', alreadyAnswered: true });
  const sec = Number(row.seconds_per_q) || 20;
  const startedMs = dbTimeMs(row.started_at) || Date.now();
  const nowMs = Date.now();
  const qStart = startedMs + qIdx * sec * 1000;
  const qEnd = qStart + sec * 1000;
  if (nowMs < qStart - 1500) return res.status(400).json({ error: '这道题还没有开始' });
  if (nowMs > qEnd + 1500) return res.status(400).json({ error: '这道题的作答时间已结束' });
  const elapsedMs = Math.max(0, Math.min(sec * 1000, nowMs - qStart));
  const correct = isSelectionCorrect(selection.optionIdxs, answers);
  const score = correct ? 100 + Math.round(50 * (1 - elapsedMs / (sec * 1000))) : 0;
  try {
    await q(
      'INSERT INTO integration_competition_answer (competition_id, user_id, question_idx, option_idx, correct, elapsed_ms, score) VALUES (?,?,?,?,?,?,?)',
      [row.id, req.user.uid, qIdx, mask, correct ? 1 : 0, elapsedMs, score]);
  } catch (e) {
    const dup = await q1('SELECT * FROM integration_competition_answer WHERE competition_id=? AND user_id=? AND question_idx=?', [row.id, req.user.uid, qIdx]);
    if (dup) return res.json({ ok: true, already: true, correct: !!Number(dup.correct), score: dup.score, optionIdx: dup.option_idx, optionIdxs: maskToSelection(dup.option_idx), answer: answerPayload, answers, multi, explain: quizQuestion.explain || '', alreadyAnswered: true });
    throw e;
  }
  const lb = await competitionLeaderboard(row.id);
  const total = await q1('SELECT COALESCE(SUM(score),0) AS total FROM integration_competition_answer WHERE competition_id=? AND user_id=?', [row.id, req.user.uid]);
  res.json({ ok: true, correct, score, elapsedMs, optionIdxs: selection.optionIdxs, optionIdx: mask, answer: answerPayload, answers, multi, explain: quizQuestion.explain || '', totalScore: Number(total && total.total) || 0, leaderboard: lb });
});
app.post('/api/teacher/competitions/:id/close', auth('teacher'), async (req, res) => {
  const rid = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_competition WHERE id=?', [rid]);
  if (!row) return res.status(404).json({ error: '竞赛不存在' });
  const access = await assertClassAccess(row.class_id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  await q("UPDATE integration_competition SET status='closed', ended_at=NOW() WHERE id=?", [rid]);
  const fresh = await q1('SELECT * FROM integration_competition WHERE id=?', [rid]);
  res.json({ ok: true, competition: await competitionSummary(fresh), message: '竞赛已结束，排行榜已保留' });
});

// ---------------------------------------------------------------------------
// v0.24.0 课堂分组讨论室（参考 BigBlueButton 的 breakout rooms，原创实现）
// 基于最近一次随机分组快照，支持话题、倒计时、组内消息与教师监控/关闭
// ---------------------------------------------------------------------------
function parseBreakoutGroups(raw) {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(v) ? v.filter((g) => g && Array.isArray(g.members)) : [];
  } catch { return []; }
}
function breakoutBase(row, nowMs = Date.now()) {
  const groups = parseBreakoutGroups(row.groups_json);
  const durationMin = Math.max(1, Math.min(60, Number(row.duration_min) || 10));
  const createdMs = dbTimeMs(row.created_at) || nowMs;
  const remainingSec = row.status === 'open' ? Math.max(0, Math.ceil((createdMs + durationMin * 60000 - nowMs) / 1000)) : 0;
  return {
    id: row.id, classId: row.class_id, groupSetId: Number(row.group_set_id) || 0,
    title: row.title || '分组讨论', topic: row.topic || '', durationMin, status: row.status || 'open',
    createdAt: row.created_at, closedAt: row.closed_at || null, remainingSec,
    totalGroups: groups.length, totalStudents: groups.reduce((n, g) => n + (g.members?.length || 0), 0),
  };
}
async function breakoutGroupMessages(breakoutId, groupIndex, limit = 80) {
  const rows = await q(
    `SELECT m.id, m.user_id, m.user_role, m.content, m.created_at, u.name AS user_name
       FROM integration_breakout_message m LEFT JOIN users u ON u.id=m.user_id
      WHERE m.breakout_id=? AND m.group_index=? ORDER BY m.id DESC LIMIT ?`,
    [Number(breakoutId), Number(groupIndex), Math.max(1, Math.min(120, Number(limit) || 80))]);
  return rows.reverse().map((m) => ({
    id: m.id, userId: m.user_id, name: m.user_name || (m.user_role === 'teacher' ? '教师' : '学员'),
    role: m.user_role === 'teacher' ? 'teacher' : 'student', content: m.content || '', createdAt: m.created_at,
  }));
}
async function teacherBreakoutView(row, nowMs = Date.now()) {
  const base = breakoutBase(row, nowMs);
  const groups = parseBreakoutGroups(row.groups_json);
  const rows = await q(
    `SELECT m.id, m.group_index, m.user_id, m.user_role, m.content, m.created_at, u.name AS user_name
       FROM integration_breakout_message m LEFT JOIN users u ON u.id=m.user_id
      WHERE m.breakout_id=? ORDER BY m.id DESC LIMIT 300`, [Number(row.id)]);
  const byGroup = new Map();
  for (const m of rows.reverse()) {
    if (!byGroup.has(Number(m.group_index))) byGroup.set(Number(m.group_index), []);
    byGroup.get(Number(m.group_index)).push({
      id: m.id, userId: m.user_id, name: m.user_name || (m.user_role === 'teacher' ? '教师' : '学员'),
      role: m.user_role === 'teacher' ? 'teacher' : 'student', content: m.content || '', createdAt: m.created_at,
    });
  }
  return {
    ...base,
    groups: groups.map((g) => {
      const list = byGroup.get(Number(g.index)) || [];
      return { index: Number(g.index), name: g.name || `第 ${g.index} 组`, members: g.members || [], messageCount: list.length, messages: list.slice(-30) };
    }),
  };
}
async function studentBreakoutView(row, uid, nowMs = Date.now()) {
  const base = breakoutBase(row, nowMs);
  const groups = parseBreakoutGroups(row.groups_json);
  const myGroup = groups.find((g) => (g.members || []).some((m) => Number(m.id) === Number(uid))) || null;
  const myGroupIndex = myGroup ? Number(myGroup.index) : null;
  return {
    ...base,
    myGroupIndex,
    myGroup: myGroup ? { index: myGroupIndex, name: myGroup.name || `第 ${myGroupIndex} 组`, members: myGroup.members || [] } : null,
    messages: myGroupIndex != null ? await breakoutGroupMessages(row.id, myGroupIndex, 80) : [],
    canPost: row.status === 'open' && myGroupIndex != null,
  };
}

app.get('/api/classes/:id/breakout', auth(), async (req, res) => {
  const access = await assertClassAccess(req.params.id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  const row = await q1('SELECT * FROM integration_breakout WHERE class_id=? ORDER BY id DESC LIMIT 1', [access.cls.id]);
  if (!row) return res.json({ breakout: null });
  if (req.user.role === 'teacher') return res.json({ breakout: await teacherBreakoutView(row) });
  res.json({ breakout: await studentBreakoutView(row, req.user.uid) });
});

app.post('/api/teacher/classes/:id/breakouts', auth('teacher'), async (req, res) => {
  const access = await assertClassAccess(req.params.id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  const gsRow = await q1('SELECT * FROM integration_group_set WHERE class_id=? ORDER BY id DESC LIMIT 1', [access.cls.id]);
  const groups = gsRow ? parseGroups(gsRow.groups_json) : [];
  if (!gsRow || !groups.length) return res.status(400).json({ error: '请先在「随机分组」里生成一次分组，再开启分组讨论' });
  const durationMin = Math.max(1, Math.min(60, Math.round(Number(req.body && req.body.durationMin) || 10)));
  const topic = String((req.body && req.body.topic) || '').replace(/\s+/g, ' ').trim().slice(0, 500) || '围绕本节知识点在小组内讨论，把结论发到组内消息。';
  const title = String((req.body && req.body.title) || `分组讨论 · ${groups.length} 组`).replace(/\s+/g, ' ').trim().slice(0, 120) || '分组讨论';
  await q("UPDATE integration_breakout SET status='closed', closed_at=NOW() WHERE class_id=? AND status='open'", [access.cls.id]);
  const r = await q(
    "INSERT INTO integration_breakout (class_id, teacher_id, group_set_id, title, topic, duration_min, groups_json, status) VALUES (?,?,?,?,?,?,?,'open')",
    [access.cls.id, req.user.uid, gsRow.id, title, topic, durationMin, JSON.stringify(groups)]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: access.cls.id, eventType: 'breakout_start', payload: { breakoutId: r.insertId, title, durationMin, groupCount: groups.length } });
  const row = await q1('SELECT * FROM integration_breakout WHERE id=?', [r.insertId]);
  res.json({ ok: true, breakout: await teacherBreakoutView(row), message: `分组讨论「${title}」已开启（${groups.length} 组，${durationMin} 分钟）` });
});

app.get('/api/teacher/classes/:id/breakouts', auth('teacher'), async (req, res) => {
  const access = await assertClassAccess(req.params.id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  const rows = await q('SELECT * FROM integration_breakout WHERE class_id=? ORDER BY id DESC LIMIT 6', [access.cls.id]);
  const breakouts = [];
  for (const row of rows) {
    const base = breakoutBase(row);
    const cnt = await q1('SELECT COUNT(*) AS n FROM integration_breakout_message WHERE breakout_id=?', [row.id]);
    breakouts.push({ ...base, messageCount: Number(cnt && cnt.n) || 0 });
  }
  res.json({ classId: access.cls.id, breakouts });
});

app.post('/api/classes/:id/breakout/:bid/messages', auth(), async (req, res) => {
  const access = await assertClassAccess(req.params.id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  const row = await q1('SELECT * FROM integration_breakout WHERE id=? AND class_id=?', [Number(req.params.bid), access.cls.id]);
  if (!row) return res.status(404).json({ error: '讨论室不存在' });
  if (row.status !== 'open') return res.status(400).json({ error: '这次讨论已结束，不能再发消息' });
  const content = String((req.body && req.body.content) || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!content) return res.status(400).json({ error: '消息不能为空' });
  const groups = parseBreakoutGroups(row.groups_json);
  let groupIndex;
  if (req.user.role === 'teacher') {
    groupIndex = Number(req.body && req.body.groupIndex);
    if (!groups.some((g) => Number(g.index) === groupIndex)) return res.status(400).json({ error: '请选择要查看或回复的讨论组' });
  } else {
    const mine = groups.find((g) => (g.members || []).some((m) => Number(m.id) === Number(req.user.uid)));
    if (!mine) return res.status(400).json({ error: '你不在这次分组名单里，暂时不能发言' });
    groupIndex = Number(mine.index);
  }
  await q(
    'INSERT INTO integration_breakout_message (breakout_id, group_index, user_id, user_role, content) VALUES (?,?,?,?,?)',
    [row.id, groupIndex, req.user.uid, req.user.role === 'teacher' ? 'teacher' : 'student', content]);
  res.json({ ok: true, groupIndex, messages: await breakoutGroupMessages(row.id, groupIndex, 80), message: '已发送' });
});

app.post('/api/teacher/breakouts/:id/close', auth('teacher'), async (req, res) => {
  const row = await q1('SELECT * FROM integration_breakout WHERE id=?', [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: '讨论室不存在' });
  const access = await assertClassAccess(row.class_id, req.user);
  if (!access.ok) return res.status(access.status).json({ error: access.msg });
  await q("UPDATE integration_breakout SET status='closed', closed_at=NOW() WHERE id=?", [row.id]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, eventType: 'breakout_close', payload: { breakoutId: row.id } });
  const fresh = await q1('SELECT * FROM integration_breakout WHERE id=?', [row.id]);
  res.json({ ok: true, breakout: await teacherBreakoutView(fresh), message: '分组讨论已结束，组内消息已保留' });
});

app.get('/api/teacher/courses', auth('teacher'), async (req, res) => {
  const rows = await q('SELECT id, title, short_desc, thumb, class_hour, is_required FROM courses WHERE deleted_at IS NULL ORDER BY id');
  for (const c of rows) c.hours = await getCourseHours(c.id, null);
  res.json({ courses: rows });
});

// ---------------------------------------------------------------------------
// v0.23.0 教师课程块编辑器与版本历史（参考 LearnHouse 的块式课程，原创实现）
// ---------------------------------------------------------------------------
function validateCourseLesson(courseId, lessonIdx) {
  // 注意：getCourse() 对未知 id 会回退到默认课程，这里必须用 courseOptions() 严格判断课程是否存在
  const known = courseOptions().some((c) => c.id === String(courseId));
  const course = known ? getCourse(courseId) : null;
  if (!course) return { error: '课程不存在' };
  const idx = Number(lessonIdx);
  const lessons = Array.isArray(course.lessons) ? course.lessons : [];
  if (!Number.isInteger(idx) || idx < 0 || idx >= lessons.length) return { error: '课时不存在' };
  return { course, lessonIdx: idx, lesson: lessons[idx] };
}
function parseBlockContent(row) {
  let content = {};
  try { content = typeof row.content_json === 'string' ? JSON.parse(row.content_json) : (row.content_json || {}); } catch { content = {}; }
  return { ...content, id: content.id || `b${row.id}`, type: row.block_type };
}
async function listCourseBlocks(courseId, lessonIdx) {
  const rows = await q(
    'SELECT id, block_type, position, content_json FROM integration_course_block WHERE course_id=? AND lesson_idx=? ORDER BY position, id',
    [String(courseId), Number(lessonIdx)]);
  return rows.map(parseBlockContent);
}
async function listCourseBlockVersions(courseId, lessonIdx) {
  const rows = await q(
    `SELECT v.id, v.version_no, v.note, v.published, v.created_by, v.created_at, u.name AS created_by_name
       FROM integration_course_block_version v LEFT JOIN admin_users u ON u.id=v.created_by
      WHERE v.course_id=? AND v.lesson_idx=? ORDER BY v.version_no DESC LIMIT 20`,
    [String(courseId), Number(lessonIdx)]);
  return rows.map((r) => ({
    id: r.id, versionNo: r.version_no, note: r.note || '', published: !!Number(r.published),
    createdBy: r.created_by, createdByName: r.created_by_name || '', createdAt: r.created_at,
  }));
}

app.get('/api/teacher/course-blocks/:courseId/:lessonIdx', auth('teacher'), async (req, res) => {
  const checked = validateCourseLesson(req.params.courseId, req.params.lessonIdx);
  if (checked.error) return res.status(400).json({ error: checked.error });
  const blocks = await listCourseBlocks(checked.course.id, checked.lessonIdx);
  const versions = await listCourseBlockVersions(checked.course.id, checked.lessonIdx);
  res.json({
    course: { id: checked.course.id, title: checked.course.title },
    lesson: { idx: checked.lessonIdx, title: checked.lesson.title, number: checked.lessonIdx + 1, total: checked.course.lessons.length },
    blockTypes: BLOCK_TYPES,
    blocks, versions,
  });
});

app.put('/api/teacher/course-blocks/:courseId/:lessonIdx', auth('teacher'), async (req, res) => {
  const checked = validateCourseLesson(req.params.courseId, req.params.lessonIdx);
  if (checked.error) return res.status(400).json({ error: checked.error });
  const normalized = normalizeCourseBlocks(req.body && req.body.blocks);
  if (normalized.error) return res.status(400).json({ error: normalized.error });
  const note = String((req.body && req.body.note) || '').replace(/\s+/g, ' ').trim().slice(0, 200) || `发布 ${normalized.blocks.length} 个课程块`;
  const courseId = checked.course.id, lessonIdx = checked.lessonIdx;
  await q('DELETE FROM integration_course_block WHERE course_id=? AND lesson_idx=?', [courseId, lessonIdx]);
  for (let i = 0; i < normalized.blocks.length; i++) {
    const b = normalized.blocks[i];
    await q(
      'INSERT INTO integration_course_block (course_id, lesson_idx, block_type, position, content_json, updated_by) VALUES (?,?,?,?,?,?)',
      [courseId, lessonIdx, b.type, i, JSON.stringify(b), req.user.uid]);
  }
  const last = await q1('SELECT COALESCE(MAX(version_no),0) AS v FROM integration_course_block_version WHERE course_id=? AND lesson_idx=?', [courseId, lessonIdx]);
  const versionNo = Number(last && last.v || 0) + 1;
  const vr = await q(
    'INSERT INTO integration_course_block_version (course_id, lesson_idx, version_no, blocks_json, note, published, created_by) VALUES (?,?,?,?,?,1,?)',
    [courseId, lessonIdx, versionNo, JSON.stringify(normalized.blocks), note, req.user.uid]);
  await addEvent({ userId: req.user.uid, role: 'teacher', eventType: 'course_blocks_publish', payload: { courseId, lessonIdx, versionNo, blockCount: normalized.blocks.length } });
  const blocks = await listCourseBlocks(courseId, lessonIdx);
  const versions = await listCourseBlockVersions(courseId, lessonIdx);
  res.json({ ok: true, versionNo, blocks, versions, message: `已发布第 ${versionNo} 版（${blocks.length} 个课程块）` });
});

app.post('/api/teacher/course-blocks/:courseId/:lessonIdx/versions/:versionId/restore', auth('teacher'), async (req, res) => {
  const checked = validateCourseLesson(req.params.courseId, req.params.lessonIdx);
  if (checked.error) return res.status(400).json({ error: checked.error });
  const courseId = checked.course.id, lessonIdx = checked.lessonIdx;
  const vrow = await q1(
    'SELECT * FROM integration_course_block_version WHERE id=? AND course_id=? AND lesson_idx=?',
    [Number(req.params.versionId), courseId, lessonIdx]);
  if (!vrow) return res.status(404).json({ error: '版本不存在' });
  let blocksRaw = [];
  try { blocksRaw = typeof vrow.blocks_json === 'string' ? JSON.parse(vrow.blocks_json) : (vrow.blocks_json || []); } catch { blocksRaw = []; }
  const normalized = normalizeCourseBlocks(blocksRaw);
  if (normalized.error) return res.status(400).json({ error: normalized.error });
  await q('DELETE FROM integration_course_block WHERE course_id=? AND lesson_idx=?', [courseId, lessonIdx]);
  for (let i = 0; i < normalized.blocks.length; i++) {
    const b = normalized.blocks[i];
    await q(
      'INSERT INTO integration_course_block (course_id, lesson_idx, block_type, position, content_json, updated_by) VALUES (?,?,?,?,?,?)',
      [courseId, lessonIdx, b.type, i, JSON.stringify(b), req.user.uid]);
  }
  const last = await q1('SELECT COALESCE(MAX(version_no),0) AS v FROM integration_course_block_version WHERE course_id=? AND lesson_idx=?', [courseId, lessonIdx]);
  const versionNo = Number(last && last.v || 0) + 1;
  await q(
    'INSERT INTO integration_course_block_version (course_id, lesson_idx, version_no, blocks_json, note, published, created_by) VALUES (?,?,?,?,?,1,?)',
    [courseId, lessonIdx, versionNo, JSON.stringify(normalized.blocks), `恢复自 v${vrow.version_no}`, req.user.uid]);
  const blocks = await listCourseBlocks(courseId, lessonIdx);
  const versions = await listCourseBlockVersions(courseId, lessonIdx);
  res.json({ ok: true, versionNo, blocks, versions, message: `已恢复 v${vrow.version_no} 的内容并发布为 v${versionNo}` });
});

app.get('/api/learn/course-blocks/:courseId/:lessonIdx', async (req, res) => {
  const checked = validateCourseLesson(req.params.courseId, req.params.lessonIdx);
  if (checked.error) return res.status(400).json({ error: checked.error });
  const blocks = await listCourseBlocks(checked.course.id, checked.lessonIdx);
  const lastVersion = await q1(
    'SELECT version_no, created_at FROM integration_course_block_version WHERE course_id=? AND lesson_idx=? ORDER BY version_no DESC LIMIT 1',
    [checked.course.id, checked.lessonIdx]);
  res.json({ blocks, versionNo: lastVersion ? Number(lastVersion.version_no) : 0 });
});

app.post('/api/teacher/classes', auth('teacher'), async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const term = String(req.body?.term || '').trim();
  if (!name) return res.status(400).json({ error: '请输入班级名称' });
  let code;
  for (let i = 0; i < 10; i++) {
    code = randomCode(6);
    const dup = await q1('SELECT 1 AS x FROM integration_class WHERE invite_code=?', [code]);
    if (!dup) break;
  }
  const r = await q('INSERT INTO integration_class (name, term, teacher_id, invite_code) VALUES (?,?,?,?)', [name, term, req.user.uid, code]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: r.insertId, eventType: 'class_create', payload: { name, term } });
  const cls = await q1('SELECT * FROM integration_class WHERE id=?', [r.insertId]);
  res.json({ class: { id: cls.id, name: cls.name, term: cls.term, inviteCode: cls.invite_code } });
});

app.get('/api/teacher/classes', auth('teacher'), async (req, res) => {
  const tid = req.user.uid;
  const classes = await q(
    `SELECT c.id, c.name, c.term, c.invite_code, c.created_at,
            (SELECT COUNT(*) FROM integration_class_member m WHERE m.class_id=c.id) AS member_count,
            (SELECT COUNT(*) FROM integration_class_course cc WHERE cc.class_id=c.id) AS course_count,
            (SELECT COUNT(*) FROM integration_signin s WHERE s.class_id=c.id) AS signin_count
       FROM integration_class c WHERE c.teacher_id=? ORDER BY c.id DESC`, [tid]);
  res.json({ classes });
});

app.get('/api/teacher/classes/:id', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const cls = own.cls;
  const members = await q(
    `SELECT u.id, u.name, u.email, u.avatar, m.joined_at
       FROM integration_class_member m JOIN users u ON u.id=m.user_id
      WHERE m.class_id=? ORDER BY m.joined_at, u.id`, [classId]);
  const courses = await q(
    `SELECT co.id, co.title, co.short_desc, co.thumb, co.class_hour
       FROM integration_class_course cc JOIN courses co ON co.id=cc.course_id
      WHERE cc.class_id=? AND co.deleted_at IS NULL ORDER BY cc.created_at, co.id`, [classId]);
  const tps = await listClassTaskPoints(classId, null);
  for (const co of courses) {
    co.hours = await getCourseHours(co.id, null);
    co.taskPoints = tps.filter((t) => t.courseId === co.id);
    co.coverUrl = co.thumb ? `/api/media/${co.thumb}` : null;
  }
  const analytics = await computeClassAnalytics(classId);
  const anMap = new Map(analytics.students.map((s) => [s.id, s]));
  const enrichedMembers = members.map((m) => ({ ...m, ...(anMap.get(m.id) || {}) }));

  const signins = await q('SELECT * FROM integration_signin WHERE class_id=? ORDER BY id DESC LIMIT 10', [classId]);
  for (const s of signins) {
    const recs = await q(
      `SELECT r.user_id, u.name, r.signed_at, r.method, r.distance_m FROM integration_signin_record r
         JOIN users u ON u.id=r.user_id WHERE r.signin_id=? ORDER BY r.signed_at`, [s.id]);
    s.records = recs.map((r) => ({ ...r, method: r.method || 'code', distanceM: r.distance_m == null ? null : Number(r.distance_m) }));
    s.mode = s.mode || 'code';
    s.gesture = gestureFromStr(s.gesture);
    s.radiusM = Number(s.radius_m || 100);
    s.placeName = s.place_name || '';
    s.placeLat = s.place_lat == null ? null : Number(s.place_lat);
    s.placeLng = s.place_lng == null ? null : Number(s.place_lng);
    s.active = s.status === 'open' && (dbTimeMs(s.expires_at) ?? 0) > Date.now();
    s.signedCount = recs.length;
    if (s.active && s.mode === 'code') {
      s.signinUrl = signinUrl(s.code);
      s.qrDataUrl = await qrDataUrl(s.signinUrl);
    }
  }

  const quizRows = await q(
    `SELECT q.*, COALESCE(co.title, '') AS course_title FROM integration_quiz q
       LEFT JOIN courses co ON co.id=q.course_id WHERE q.class_id=? ORDER BY q.id DESC`, [classId]);
  const quizzes = [];
  for (const row of quizRows) {
    const quiz = mapQuiz(row);
    quiz.typeCounts = questionTypeCounts(quiz.questions);
    delete quiz.questions;
    quiz.courseTitle = row.course_title || '';
    const subs = await q(
      `SELECT s.user_id, u.name, s.score, s.correct_count, s.total_count, s.submitted_at,
              (SELECT COUNT(*) FROM integration_quiz_attempt a WHERE a.quiz_id=s.quiz_id AND a.user_id=s.user_id) AS attempts_used
         FROM integration_quiz_submission s JOIN users u ON u.id=s.user_id
        WHERE s.quiz_id=? ORDER BY s.score DESC, s.submitted_at`, [quiz.id]);
    quiz.submissions = subs.map((x) => ({
      userId: x.user_id, name: x.name, score: x.score, correctCount: x.correct_count, totalCount: x.total_count,
      submittedAt: x.submitted_at, passed: Number(x.score) >= Number(quiz.passScore),
      attemptsUsed: Math.max(Number(x.attempts_used || 0), 1),
    }));
    quiz.attemptCount = Number((await q1('SELECT COUNT(*) AS n FROM integration_quiz_attempt WHERE quiz_id=?', [quiz.id]))?.n || 0);
    quiz.submittedCount = subs.length;
    quiz.avgScore = subs.length ? Math.round(subs.reduce((a, x) => a + Number(x.score), 0) / subs.length) : null;
    quiz.passCount = subs.filter((x) => Number(x.score) >= Number(quiz.passScore)).length;
    quizzes.push(quiz);
  }
  const hwRows = await q(
    `SELECT h.*, COALESCE(co.title, '') AS course_title FROM integration_homework h
       LEFT JOIN courses co ON co.id=h.course_id WHERE h.class_id=? ORDER BY h.id DESC`, [classId]);
  const homeworks = [];
  for (const row of hwRows) {
    const hw = mapHomework(row);
    hw.courseTitle = row.course_title || '';
    hw.attachments = await listHomeworkRefFiles(hw.id);
    const subs = await q(
      `SELECT s.user_id, u.name, s.content, s.submitted_at, s.score, s.comment, s.graded_at
         FROM integration_homework_submission s JOIN users u ON u.id=s.user_id
        WHERE s.homework_id=? ORDER BY s.submitted_at`, [hw.id]);
    const subFiles = await listSubmissionFileRows(hw.id);
    const subFileMap = new Map();
    for (const f of subFiles) {
      if (!subFileMap.has(f.user_id)) subFileMap.set(f.user_id, []);
      subFileMap.get(f.user_id).push(fileShape(f));
    }
    hw.submissions = subs.map((x) => ({
      userId: x.user_id, name: x.name, content: x.content, submittedAt: x.submitted_at,
      score: x.score, comment: x.comment || '', gradedAt: x.graded_at || null,
      graded: x.score != null, passed: x.score != null && Number(x.score) >= Number(hw.passScore),
      attachments: subFileMap.get(x.user_id) || [],
    }));
    hw.submittedCount = subs.length;
    const graded = hw.submissions.filter((s) => s.graded);
    hw.gradedCount = graded.length;
    hw.avgScore = graded.length ? Math.round(graded.reduce((a, s) => a + Number(s.score), 0) / graded.length) : null;
    hw.passCount = graded.filter((s) => s.passed).length;
    hw.overdue = !!((dbTimeMs(hw.deadline) ?? 0) < Date.now());
    homeworks.push(hw);
  }
  const polls = await listPollsWithResults(classId, null);
  const discussions = await listDiscussions(classId, 20, 'teacher', req.user.uid);
  const rushes = await listRushesWithResponses(classId);
  const exams = await listTeacherExams(classId);
  const remRows = await q(
    `SELECT r.id, r.student_id, r.message, r.read_at, r.created_at, u.name
       FROM integration_reminder r JOIN users u ON u.id=r.student_id
      WHERE r.class_id=? ORDER BY r.id DESC LIMIT 12`, [classId]);
  const reminders = remRows.map((r) => ({
    id: r.id, userId: r.student_id, name: r.name, message: r.message,
    readAt: r.read_at || null, createdAt: r.created_at,
  }));
  const groupSetRows = await q('SELECT * FROM integration_group_set WHERE class_id=? ORDER BY id DESC LIMIT 5', [classId]);
  const groupSets = groupSetRows.map(groupSetShape);
  const bankRows = await q('SELECT * FROM integration_question WHERE class_id=? ORDER BY id DESC', [classId]);
  const questionBank = bankRows.map(mapQuestionBankRow);
  const questionBankCounts = questionTypeCounts(questionBank);
  const resources = await listClassResources(classId);
  const announcements = await listTeacherAnnouncements(classId);
  const chatMessages = await listChatMessages(classId, 0, 60);
  const chatLatestRow = await q1('SELECT COALESCE(MAX(id), 0) AS mx FROM integration_chat_message WHERE class_id=?', [classId]);
  const chatUnread = await chatUnreadCount(classId, 'teacher', req.user.uid);
  const liveRooms = await listLiveRooms(classId, { teacher: true });
  const live = liveRooms.find((r) => r.status === 'active') || null;
  const liveRecordings = await q('SELECT id, room_id, title, replay_url, file_size, created_at FROM integration_live_recording WHERE class_id=? ORDER BY id DESC LIMIT 20', [classId]).catch(() => []);
  const events = await recentEvents({ where: 'WHERE e.class_id=?', params: [classId], limit: 20 });
  res.json({
    cls: { id: cls.id, name: cls.name, term: cls.term, inviteCode: cls.invite_code },
    members: enrichedMembers,
    analytics: { metrics: analytics.metrics, weights: analytics.weights },
    courses,
    taskPoints: tps,
    quizzes,
    questionBank,
    questionBankCounts,
    exams,
    homeworks,
    reminders,
    polls,
    discussions,
    rushes,
    groupSets,
    signins,
    resources,
    announcements,
    chatMessages,
    chatLatestId: Number(chatLatestRow?.mx || 0),
    chatUnread,
    liveRooms,
    live,
    liveRecordings: liveRecordings.map((r) => ({ id: r.id, roomId: r.room_id, title: r.title, replayUrl: r.replay_url, fileSize: r.file_size, createdAt: r.created_at })),
    events,
  });
});

app.post('/api/teacher/classes/:id/reminders', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const custom = String(req.body?.message || '').trim().slice(0, 300);
  const analytics = await computeClassAnalytics(classId);
  const anMap = new Map(analytics.students.map((x) => [Number(x.id), x]));
  let targets = [];
  if (req.body?.allRisk) {
    targets = analytics.students.filter((x) => x.risk && x.risk !== 'ok');
    if (!targets.length) return res.status(400).json({ error: '当前没有需要提醒的预警学员' });
  } else {
    const raw = Array.isArray(req.body?.userIds) ? req.body.userIds : [];
    const ids = [...new Set(raw.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) return res.status(400).json({ error: '请选择要提醒的学员' });
    const members = await q('SELECT user_id FROM integration_class_member WHERE class_id=?', [classId]);
    const memberSet = new Set(members.map((x) => Number(x.user_id)));
    const bad = ids.filter((x) => !memberSet.has(x));
    if (bad.length) return res.status(400).json({ error: '所选学员中有不属于本班的账号' });
    targets = ids.map((uid) => ({ id: uid, name: '', score: null, riskReasons: [] }));
  }
  const cls = own.cls;
  let sent = 0;
  const sentIds = [];
  for (const t of targets) {
    const uid = Number(t.id);
    const info = anMap.get(uid);
    const reasons = info && Array.isArray(info.riskReasons) ? info.riskReasons.filter(Boolean) : [];
    const fallback = `老师提醒你关注「${cls.name}」的学习情况：${reasons.length ? reasons.slice(0, 3).join('；') + '。' : '请及时查看并补齐未完成的课程任务。'}有困难可以随时找老师。`;
    const msg = (custom || fallback).slice(0, 300);
    await q('INSERT INTO integration_reminder (class_id, student_id, teacher_id, message) VALUES (?,?,?,?)', [classId, uid, req.user.uid, msg]);
    sent += 1;
    sentIds.push(uid);
  }
  await addEvent({
    userId: req.user.uid, role: 'teacher', classId, eventType: 'reminder_send',
    payload: { count: sent, allRisk: !!req.body?.allRisk, userIds: sentIds },
  });
  let pushResult = null;
  try { pushResult = await sendPushToUsers(sentIds, { title: `老师提醒 · ${cls.name}`, body: custom || '老师发来新的学习提醒，请及时查看学习工作台。', url: `#/student/class/${classId}`, tag: `reminder-${classId}` }, { q }); } catch (e) { console.warn('[hub] push reminder failed:', e.message); }
  res.json({ ok: true, sent, userIds: sentIds, push: pushResult });
});

app.post('/api/teacher/classes/:id/members', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const ids = Array.isArray(req.body?.userIds) ? req.body.userIds.map(Number).filter(Boolean) : [];
  if (!ids.length) return res.status(400).json({ error: '请选择要添加的学员' });
  for (const uid of ids) await q('INSERT IGNORE INTO integration_class_member (class_id, user_id) VALUES (?,?)', [classId, uid]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'member_add', payload: { userIds: ids } });
  res.json({ ok: true, added: ids.length });
});

app.delete('/api/teacher/classes/:id/members/:uid', auth('teacher'), async (req, res) => {
  const own = await classOwnedBy(Number(req.params.id), req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q('DELETE FROM integration_class_member WHERE class_id=? AND user_id=?', [Number(req.params.id), Number(req.params.uid)]);
  res.json({ ok: true });
});

app.post('/api/teacher/classes/:id/courses', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const courseId = Number(req.body?.courseId);
  const course = await q1('SELECT id, title FROM courses WHERE id=? AND deleted_at IS NULL', [courseId]);
  if (!course) return res.status(404).json({ error: '课程不存在' });
  await q('INSERT IGNORE INTO integration_class_course (class_id, course_id) VALUES (?,?)', [classId, courseId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, courseId, eventType: 'course_bind', payload: { courseId, title: course.title } });
  res.json({ ok: true });
});

app.delete('/api/teacher/classes/:id/courses/:cid', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q('DELETE FROM integration_class_course WHERE class_id=? AND course_id=?', [classId, Number(req.params.cid)]);
  await q('DELETE FROM integration_task_point WHERE class_id=? AND course_id=?', [classId, Number(req.params.cid)]);
  res.json({ ok: true });
});

app.post('/api/teacher/classes/:id/task-points', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const courseId = Number(req.body?.courseId);
  const source = String(req.body?.source || 'playedu_hour');
  const sourceId = Number(req.body?.sourceId || 0);
  if (!['playedu_hour', 'playedu_course', 'integration_quiz', 'integration_homework', 'integration_exam'].includes(source)) return res.status(400).json({ error: '不支持的任务点类型' });
  const bound = await q1('SELECT 1 AS x FROM integration_class_course WHERE class_id=? AND course_id=?', [classId, courseId]);
  if (!bound) return res.status(400).json({ error: '该课程尚未加入本班级' });
  let title;
  if (source === 'playedu_hour') {
    const h = await q1('SELECT id, title FROM course_hour WHERE id=? AND course_id=? AND deleted=0', [sourceId, courseId]);
    if (!h) return res.status(404).json({ error: '课时不存在' });
    title = `看完视频：${h.title}`;
  } else if (source === 'integration_quiz') {
    const qz = await q1('SELECT id, title FROM integration_quiz WHERE id=? AND class_id=? AND course_id=?', [sourceId, classId, courseId]);
    if (!qz) return res.status(404).json({ error: '测验不存在或未关联该课程' });
    title = `测验及格：${qz.title}`;
  } else if (source === 'integration_homework') {
    const hw = await q1('SELECT id, title FROM integration_homework WHERE id=? AND class_id=? AND course_id=?', [sourceId, classId, courseId]);
    if (!hw) return res.status(404).json({ error: '作业不存在或未关联该课程' });
    title = `作业及格：${hw.title}`;
  } else if (source === 'integration_exam') {
    const ex = await q1('SELECT id, title FROM integration_exam WHERE id=? AND class_id=? AND course_id=?', [sourceId, classId, courseId]);
    if (!ex) return res.status(404).json({ error: '考试不存在或未关联该课程' });
    title = `考试及格：${ex.title}`;
  } else {
    const c = await q1('SELECT id, title FROM courses WHERE id=?', [courseId]);
    if (!c) return res.status(404).json({ error: '课程不存在' });
    title = `完成整门课程：${c.title}`;
  }
  const r = await q(
    'INSERT IGNORE INTO integration_task_point (class_id, course_id, source, source_id, title) VALUES (?,?,?,?,?)',
    [classId, courseId, source, sourceId, title]);
  if (r.affectedRows > 0) {
    await addEvent({ userId: req.user.uid, role: 'teacher', classId, courseId, eventType: 'task_point_create', payload: { source, sourceId, title } });
  }
  const tps = await listClassTaskPoints(classId, null);
  res.json({ ok: true, taskPoints: tps });
});

app.delete('/api/teacher/task-points/:id', auth('teacher'), async (req, res) => {
  const tp = await q1('SELECT * FROM integration_task_point WHERE id=?', [Number(req.params.id)]);
  if (!tp) return res.status(404).json({ error: '任务点不存在' });
  const own = await classOwnedBy(tp.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q('DELETE FROM integration_task_point WHERE id=?', [tp.id]);
  res.json({ ok: true });
});

function normalizeQuestions(raw) {
  if (!Array.isArray(raw) || raw.length < 1) return { error: '至少需要 1 道题' };
  if (raw.length > 20) return { error: '一次最多 20 道题' };
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const r = normalizeQuestionItem(raw[i], `第 ${i + 1} 题`);
    if (r.error) return r;
    if (!QUIZ_TYPES.has(r.question.type)) return { error: `第 ${i + 1} 题：随堂测验目前支持单选、多选、判断、填空、计算题；编程 / 简答题可在正式考试中使用` };
    out.push(r.question);
  }
  return { questions: out };
}

// ---- 教师端：班级题库（v0.0.10） ----
app.get('/api/teacher/classes/:id/questions', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const rows = await q('SELECT * FROM integration_question WHERE class_id=? ORDER BY id DESC', [classId]);
  const questions = rows.map(mapQuestionBankRow);
  res.json({ questions, counts: questionTypeCounts(questions) });
});

app.post('/api/teacher/classes/:id/questions', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const norm = normalizeQuestionItem(req.body || {}, '题目');
  if (norm.error) return res.status(400).json({ error: norm.error });
  const qq = norm.question;
  const r = await q(
    'INSERT INTO integration_question (class_id, teacher_id, type, stem, options, answer, analysis, knowledge_point, difficulty) VALUES (?,?,?,?,?,?,?,?,?)',
    [classId, req.user.uid, qq.type, qq.stem, JSON.stringify(qq.options), JSON.stringify(qq.answer), qq.analysis, qq.knowledgePoint || '', qq.difficulty || 'medium']);
  await addEvent({
    userId: req.user.uid, role: 'teacher', classId, eventType: 'question_create',
    payload: { questionId: r.insertId, type: qq.type, stem: qq.stem.slice(0, 60), difficulty: qq.difficulty || 'medium' },
  });
  const row = await q1('SELECT * FROM integration_question WHERE id=?', [r.insertId]);
  res.json({ ok: true, question: mapQuestionBankRow(row) });
});

app.put('/api/teacher/questions/:id', auth('teacher'), async (req, res) => {
  const qid = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_question WHERE id=?', [qid]);
  if (!row) return res.status(404).json({ error: '题目不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const norm = normalizeQuestionItem(req.body || {}, '题目', row.difficulty || 'medium');
  if (norm.error) return res.status(400).json({ error: norm.error });
  const qq = norm.question;
  await q(
    'UPDATE integration_question SET type=?, stem=?, options=?, answer=?, analysis=?, knowledge_point=?, difficulty=? WHERE id=?',
    [qq.type, qq.stem, JSON.stringify(qq.options), JSON.stringify(qq.answer), qq.analysis, qq.knowledgePoint || '', qq.difficulty || row.difficulty || 'medium', qid]);
  await addEvent({
    userId: req.user.uid, role: 'teacher', classId: row.class_id, eventType: 'question_update',
    payload: { questionId: qid, type: qq.type, stem: qq.stem.slice(0, 60), difficulty: qq.difficulty || 'medium' },
  });
  const updated = await q1('SELECT * FROM integration_question WHERE id=?', [qid]);
  res.json({ ok: true, question: mapQuestionBankRow(updated) });
});

app.delete('/api/teacher/questions/:id', auth('teacher'), async (req, res) => {
  const qid = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_question WHERE id=?', [qid]);
  if (!row) return res.status(404).json({ error: '题目不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q('DELETE FROM integration_question WHERE id=?', [qid]);
  await addEvent({
    userId: req.user.uid, role: 'teacher', classId: row.class_id, eventType: 'question_delete',
    payload: { questionId: qid, stem: String(row.stem || '').slice(0, 60) },
  });
  res.json({ ok: true });
});

app.post('/api/teacher/classes/:id/quizzes', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const title = String(req.body?.title || '').trim().slice(0, 60);
  if (!title) return res.status(400).json({ error: '请输入测验标题' });
  const courseId = Number(req.body?.courseId || 0);
  const bound = await q1('SELECT 1 AS x FROM integration_class_course WHERE class_id=? AND course_id=?', [classId, courseId]);
  if (!bound) return res.status(400).json({ error: '请选择本班级已绑定的课程' });
  const rawPass = Number(req.body?.passScore);
  const passScore = Number.isFinite(rawPass) ? Math.min(100, Math.max(0, Math.round(rawPass))) : 60;
  const maxRaw = req.body?.maxAttempts == null ? 1 : Number(req.body.maxAttempts);
  if (!Number.isInteger(maxRaw) || maxRaw < 0 || maxRaw > 9) return res.status(400).json({ error: '作答次数应为 0–9 次（0 表示不限）' });
  const maxAttempts = maxRaw;
  const shuffleOptions = req.body?.shuffleOptions ? 1 : 0;
  const shuffleQuestions = req.body?.shuffleQuestions ? 1 : 0;
  const drawRaw = req.body?.drawCount == null ? 0 : Number(req.body.drawCount);
  if (!Number.isInteger(drawRaw) || drawRaw < 0 || drawRaw > 20) return res.status(400).json({ error: '抽题数量应为 0–20 的整数' });

  const manualRaw = Array.isArray(req.body?.questions) ? req.body.questions : [];
  let manual = [];
  if (manualRaw.length) {
    const norm = normalizeQuestions(manualRaw);
    if (norm.error) return res.status(400).json({ error: norm.error });
    manual = norm.questions;
  }
  let drawn = [];
  if (drawRaw > 0) {
    const bankRows = await q('SELECT * FROM integration_question WHERE class_id=?', [classId]);
    const pool = bankRows.map(mapQuestionBankRow).filter((it) => QUIZ_TYPES.has(it.type));
    if (pool.length < drawRaw) return res.status(400).json({ error: `题库当前可用于随堂测验的题目只有 ${pool.length} 道（单选 / 多选 / 判断 / 填空 / 计算），无法抽取 ${drawRaw} 道` });
    for (let i = pool.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    drawn = pool.slice(0, drawRaw).map((it) => ({
      type: it.type, stem: it.stem, options: it.options, answer: it.answer,
      ...(it.type === 'fill' ? { acceptedAnswers: it.acceptedAnswers } : {}),
      ...(it.type === 'calc' ? { tolerance: it.tolerance } : {}),
      analysis: it.analysis || '', knowledgePoint: it.knowledgePoint || '',
    }));
  }
  const questions = [...manual, ...drawn];
  if (questions.length < 1) return res.status(400).json({ error: '至少需要 1 道题（可手动出题或从题库抽题）' });
  if (questions.length > 20) return res.status(400).json({ error: '一次最多 20 道题' });
  const typeCounts = questionTypeCounts(questions);
  const r = await q(
    'INSERT INTO integration_quiz (class_id, course_id, teacher_id, title, pass_score, max_attempts, shuffle_options, shuffle_questions, questions) VALUES (?,?,?,?,?,?,?,?,?)',
    [classId, courseId, req.user.uid, title, passScore, maxAttempts, shuffleOptions, shuffleQuestions, JSON.stringify(questions)]);
  const quizId = r.insertId;
  await q(
    'INSERT IGNORE INTO integration_task_point (class_id, course_id, source, source_id, title) VALUES (?,?,?,?,?)',
    [classId, courseId, 'integration_quiz', quizId, `测验及格：${title}`]);
  await addEvent({
    userId: req.user.uid, role: 'teacher', classId, courseId, eventType: 'quiz_create',
    payload: { quizId, title, questionCount: questions.length, passScore, maxAttempts, shuffleOptions: !!shuffleOptions, shuffleQuestions: !!shuffleQuestions, drawnFromBank: drawn.length, typeCounts },
  });
  const row = await q1('SELECT * FROM integration_quiz WHERE id=?', [quizId]);
  const quiz = mapQuiz(row);
  quiz.typeCounts = typeCounts;
  delete quiz.questions;
  try {
    const members = await q('SELECT user_id FROM integration_class_member WHERE class_id=?', [classId]);
    sendPushToUsers(members.map((m) => m.user_id), { title: `新随堂测验 · ${title}`, body: `共 ${questions.length} 道题，及格线 ${passScore} 分，点击进入作答。`, url: `#/student/quiz/${quizId}`, tag: `quiz-${quizId}` }, { q }).catch(() => {});
  } catch { /* ignore */ }
  res.json({ ok: true, quiz });
});

// v0.0.20 教师测验逐题分析：按每位学员最高分答卷统计每题正确率、选项分布与答错名单
app.get('/api/teacher/quizzes/:id/analysis', auth('teacher'), async (req, res) => {
  const quizId = Number(req.params.id);
  const row = await q1(
    `SELECT q.*, c.name AS class_name, COALESCE(co.title, '') AS course_title
       FROM integration_quiz q
       JOIN integration_class c ON c.id=q.class_id
       LEFT JOIN courses co ON co.id=q.course_id
      WHERE q.id=?`, [quizId]);
  if (!row) return res.status(404).json({ error: '测验不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const quiz = mapQuiz(row);
  const bankRows = await q('SELECT * FROM integration_question WHERE class_id=?', [quiz.classId]);
  const kpLookup = buildQuestionKpLookup(bankRows.map(mapQuestionBankRow));
  const memberRow = await q1('SELECT COUNT(*) AS n FROM integration_class_member WHERE class_id=?', [quiz.classId]);
  const memberCount = Number(memberRow?.n || 0);
  const subRows = await q(
    `SELECT s.user_id, u.name, s.answers, s.score, s.correct_count, s.total_count, s.submitted_at,
            (SELECT COUNT(*) FROM integration_quiz_attempt a WHERE a.quiz_id=s.quiz_id AND a.user_id=s.user_id) AS attempts_used
       FROM integration_quiz_submission s JOIN users u ON u.id=s.user_id
      WHERE s.quiz_id=? ORDER BY s.submitted_at ASC, s.user_id ASC`, [quizId]);
  const subs = subRows.map((x) => ({
    name: x.name || '学员',
    answers: typeof x.answers === 'string' ? (safeJson(x.answers) || []) : (x.answers || []),
    score: Number(x.score || 0),
    attemptsUsed: Math.max(1, Number(x.attempts_used || 0)),
  }));
  const submittedCount = subs.length;
  const attemptCount = subs.reduce((a, x) => a + x.attemptsUsed, 0);
  const avgScore = submittedCount ? Math.round((subs.reduce((a, x) => a + x.score, 0) / submittedCount) * 10) / 10 : null;
  const passCount = subs.filter((x) => x.score >= Number(quiz.passScore)).length;
  const questions = quiz.questions.map((qq, i) => {
    const isChoice = WRONGBOOK_TYPES.has(qq.type);
    const optionCounts = isChoice ? qq.options.map(() => 0) : [];
    let correctCount = 0;
    const wrongStudents = [];
    subs.forEach((sub) => {
      const given = Array.isArray(sub.answers) ? sub.answers[i] : undefined;
      if (quizAnswerIsCorrect(qq, given)) correctCount += 1;
      else wrongStudents.push(sub.name);
      if (isChoice) quizAnswerIndexes(qq, given).forEach((idx) => { optionCounts[idx] += 1; });
    });
    return {
      index: i, type: qq.type, stem: qq.stem, options: qq.options.slice(),
      answer: qq.answer, correctIndexes: quizCorrectIndexes(qq),
      acceptedAnswers: qq.type === 'fill' ? ((Array.isArray(qq.acceptedAnswers) && qq.acceptedAnswers.length) ? qq.acceptedAnswers : normalizeAcceptedAnswers(qq.answer)) : [],
      tolerance: qq.type === 'calc' ? (qq.tolerance == null ? CALC_DEFAULT_TOLERANCE : qq.tolerance) : null,
      analysis: qq.analysis || '',
      knowledgePoint: resolveQuestionKp(qq, kpLookup),
      correctCount, wrongCount: submittedCount - correctCount,
      accuracy: submittedCount ? Math.round((correctCount / submittedCount) * 100) : 0,
      optionCounts, wrongStudents,
    };
  });
  res.json({
    quiz: {
      id: quiz.id, classId: quiz.classId, className: row.class_name || '', courseTitle: row.course_title || '',
      title: quiz.title, passScore: quiz.passScore, maxAttempts: quiz.maxAttempts,
      shuffleOptions: quiz.shuffleOptions, status: quiz.status, questionCount: quiz.questionCount,
      createdAt: quiz.createdAt,
    },
    summary: { submittedCount, memberCount, attemptCount, avgScore, passCount },
    questions,
  });
});

app.post('/api/teacher/quizzes/:id/status', auth('teacher'), async (req, res) => {
  const quizId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_quiz WHERE id=?', [quizId]);
  if (!row) return res.status(404).json({ error: '测验不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const status = String(req.body?.status || '');
  if (!['open', 'closed'].includes(status)) return res.status(400).json({ error: '状态不正确' });
  await q('UPDATE integration_quiz SET status=? WHERE id=?', [status, quizId]);
  if (status === 'open') {
    // 草稿（closed）从 AI 助手创建时不带任务点；开放时幂等补齐任务点
    await q(
      'INSERT IGNORE INTO integration_task_point (class_id, course_id, source, source_id, title) VALUES (?,?,?,?,?)',
      [row.class_id, row.course_id, 'integration_quiz', quizId, `测验及格：${row.title}`]);
  }
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, courseId: row.course_id || null, eventType: status === 'closed' ? 'quiz_close' : 'quiz_reopen', payload: { quizId, title: row.title } });
  res.json({ ok: true, status });
});

app.delete('/api/teacher/quizzes/:id', auth('teacher'), async (req, res) => {
  const quizId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_quiz WHERE id=?', [quizId]);
  if (!row) return res.status(404).json({ error: '测验不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const n = Number((await q1('SELECT COUNT(*) AS n FROM integration_quiz_submission WHERE quiz_id=?', [quizId]))?.n || 0);
  if (n > 0) return res.status(400).json({ error: '已有学员提交本次测验，不能删除，可选择结束测验' });
  await q('DELETE FROM integration_quiz_attempt WHERE quiz_id=?', [quizId]);
  await q('DELETE FROM integration_quiz WHERE id=?', [quizId]);
  await q("DELETE FROM integration_task_point WHERE class_id=? AND source='integration_quiz' AND source_id=?", [row.class_id, quizId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, eventType: 'quiz_delete', payload: { quizId, title: row.title } });
  res.json({ ok: true });
});

// ---- 教师端：正式考试（SurveyKing 引擎，v0.0.6） ----
app.post('/api/teacher/classes/:id/exams', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const title = String(req.body?.title || '').trim().slice(0, 120);
  if (!title) return res.status(400).json({ error: '请输入考试标题' });
  const courseId = Number(req.body?.courseId || 0);
  const bound = await q1('SELECT 1 AS x FROM integration_class_course WHERE class_id=? AND course_id=?', [classId, courseId]);
  if (!bound) return res.status(400).json({ error: '请选择本班级已绑定的课程' });
  const description = String(req.body?.description || '').trim().slice(0, 2000);
  const manualRaw = Array.isArray(req.body?.questions) ? req.body.questions : [];
  if (manualRaw.length > 50) return res.status(400).json({ error: '一次最多 50 道题' });
  const drawNorm = normalizeExamDrawRules(req.body?.drawRules);
  if (drawNorm.error) return res.status(400).json({ error: drawNorm.error });
  const drawRules = drawNorm.rules;
  let drawnRaw = [];
  if (drawRules.length) {
    const bankRows = await q('SELECT * FROM integration_question WHERE class_id=?', [classId]);
    const pool = bankRows.map(mapQuestionBankRow);
    const typeLabels = { single: '单选题', multiple: '多选题', judge: '判断题' };
    const usedDrawKeys = new Set();
    for (const rule of drawRules) {
      const kps = Array.isArray(rule.knowledgePoints) && rule.knowledgePoints.length ? rule.knowledgePoints : [];
      const diffs = Array.isArray(rule.difficulties) && rule.difficulties.length ? rule.difficulties : [];
      const candidates = pool.filter((qq) => qq.type === rule.type
        && !usedDrawKeys.has(`${qq.type}:${qq.stem}`)
        && (!kps.length || kps.includes(qq.knowledgePoint || ''))
        && (!diffs.length || diffs.includes(normalizeDifficulty(qq.difficulty, 'medium'))));
      if (candidates.length < rule.count) {
        const cond = [];
        if (kps.length) cond.push(`知识点「${kps.join(' / ')}」`);
        if (diffs.length) cond.push(`${diffs.map((d) => `${DIFFICULTY_LABELS[d]}难度`).join(' / ')}`);
        return res.status(400).json({ error: `题库中${typeLabels[rule.type]}${cond.length ? `（${cond.join('、')}）` : ''}只有 ${candidates.length} 道，无法抽取 ${rule.count} 道` });
      }
      if (rule.count > 0) {
        const usedIds = new Set(drawnRaw.map((q) => q.bankQuestionId).filter(Boolean));
        if (usedIds.size) { /* 多规则同一场尽量不重复抽同一题库题（按题干 + 题型去重） */ }
      }
      for (let i = candidates.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
      }
      candidates.slice(0, rule.count).forEach((qq) => { usedDrawKeys.add(`${qq.type}:${qq.stem}`); drawnRaw.push(bankQuestionToExamInput(qq, rule.score)); });
    }
  }
  const combinedRaw = [...manualRaw, ...drawnRaw];
  if (combinedRaw.length < 1) return res.status(400).json({ error: '至少需要 1 道题（可手动出题或从班级题库随机抽题）' });
  if (combinedRaw.length > 50) return res.status(400).json({ error: '一次最多 50 道题（手动题 + 随机抽题合计）' });
  const norm = normalizeExamQuestions(combinedRaw);
  if (norm.error) return res.status(400).json({ error: norm.error });
  const totalScore = norm.questions.reduce((a, qq) => a + qq.score, 0);
  const rawPass = req.body?.passScore;
  const passScore = rawPass === '' || rawPass == null ? Math.min(60, totalScore) : Number(rawPass);
  if (!Number.isFinite(passScore) || passScore < 0 || passScore > totalScore) {
    return res.status(400).json({ error: `及格线需在 0–${totalScore} 之间` });
  }
  const passScoreR = Math.round(passScore * 100) / 100;
  const rawMaxAttempts = req.body?.maxAttempts;
  const maxAttempts = rawMaxAttempts === '' || rawMaxAttempts == null ? 1 : Number(rawMaxAttempts);
  if (!Number.isInteger(maxAttempts) || maxAttempts < 0 || maxAttempts > 99) {
    return res.status(400).json({ error: '作答次数需为 0–99 的整数（0 表示不限）' });
  }
  const shuffleOptions = req.body?.shuffleOptions ? 1 : 0;
  const autoSubmitRaw = req.body?.autoSubmitSwitch == null || req.body?.autoSubmitSwitch === '' ? 0 : Number(req.body.autoSubmitSwitch);
  if (!Number.isInteger(autoSubmitRaw) || autoSubmitRaw < 0 || autoSubmitRaw > 9) return res.status(400).json({ error: '切屏自动交卷次数需为 0–9 的整数（0 表示仅记录）' });
  const autoSubmitSwitch = autoSubmitRaw;
  const shuffleQuestions = req.body?.shuffleQuestions ? 1 : 0;
  const durationMin = Number(req.body?.durationMin || 0);
  if (!Number.isInteger(durationMin) || durationMin < 0 || durationMin > 600) {
    return res.status(400).json({ error: '考试时长需为 0–600 的整数分钟（0 表示不限时）' });
  }
  const startAt = normDeadline(req.body?.startAt);
  const endAt = normDeadline(req.body?.endAt);
  if (startAt === undefined || endAt === undefined) return res.status(400).json({ error: '考试时间格式不正确' });
  if (startAt && endAt && (dbTimeMs(startAt) ?? 0) >= (dbTimeMs(endAt) ?? 0)) {
    return res.status(400).json({ error: '结束时间必须晚于开始时间' });
  }
  const bindTaskPoint = req.body?.bindTaskPoint !== false;
  const publish = !!req.body?.publish;

  let projectId = null;
  try {
    projectId = await skCreateExamProject({ title, description, questions: norm.questions, publish });
  } catch (e) {
    return res.status(502).json({ error: `考试引擎（SurveyKing）创建失败：${e.message}` });
  }
  let examId;
  try {
    const r = await q(
      `INSERT INTO integration_exam
         (class_id, course_id, teacher_id, title, description, project_id, questions, question_count, total_score, pass_score, max_attempts, shuffle_options, bank_draw_count, duration_min, start_at, end_at, status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [classId, courseId, req.user.uid, title, description, projectId, JSON.stringify(norm.questions), norm.questions.length,
        totalScore, passScoreR, maxAttempts, shuffleOptions, drawnRaw.length, durationMin, startAt, endAt, publish ? 'published' : 'draft']);
    examId = r.insertId;
    await q('INSERT INTO integration_exam_settings (exam_id, auto_submit_switch, shuffle_questions) VALUES (?,?,?) ON DUPLICATE KEY UPDATE auto_submit_switch=VALUES(auto_submit_switch), shuffle_questions=VALUES(shuffle_questions)', [examId, autoSubmitSwitch, shuffleQuestions]);
  } catch (e) {
    if (projectId) { try { await skDeleteProject(projectId); } catch (e2) { console.warn('[hub] cleanup surveyking project failed:', e2.message); } }
    throw e;
  }
  if (bindTaskPoint) {
    await q(
      'INSERT IGNORE INTO integration_task_point (class_id, course_id, source, source_id, title) VALUES (?,?,?,?,?)',
      [classId, courseId, 'integration_exam', examId, `考试及格：${title}`]);
  }
  await addEvent({
    userId: req.user.uid, role: 'teacher', classId, courseId, eventType: 'exam_create',
    payload: { examId, title, questionCount: norm.questions.length, subjectiveCount: norm.questions.filter((qq) => qq.type === 'subjective').length, codeCount: norm.questions.filter((qq) => qq.type === 'code').length, autoCodeCount: norm.questions.filter((qq) => isAutoCodeQuestion(qq)).length, fillCount: norm.questions.filter((qq) => qq.type === 'fill').length, calcCount: norm.questions.filter((qq) => qq.type === 'calc').length, totalScore, passScore: passScoreR, maxAttempts, shuffleOptions: !!shuffleOptions, bankDrawCount: drawnRaw.length, bankDrawRules: drawRules, autoSubmitSwitch, projectId, publish },
  });
  const row = await getExamRow(examId);
  const tp = await q1("SELECT id FROM integration_task_point WHERE class_id=? AND source='integration_exam' AND source_id=? LIMIT 1", [classId, examId]);
  res.json({ ok: true, exam: mapExam(row, { taskPointId: tp ? tp.id : null, submittedCount: 0, passedCount: 0 }) });
});

app.get('/api/teacher/exams/:id', auth('teacher'), async (req, res) => {
  const row = await getExamRow(Number(req.params.id));
  if (!row) return res.status(404).json({ error: '考试不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const cls = await q1('SELECT name FROM integration_class WHERE id=?', [row.class_id]);
  const questions = parseExamQuestions(row);
  const examSettings = await q1('SELECT auto_submit_switch FROM integration_exam_settings WHERE exam_id=?', [row.id]);
  const subRows = await q(
    `SELECT s.*, u.name, u.email FROM integration_exam_submission s JOIN users u ON u.id=s.user_id
      WHERE s.exam_id=? ORDER BY s.user_id ASC, s.attempt_no ASC, s.id ASC`, [row.id]);
  const parsed = subRows.map((s) => ({
    id: Number(s.id), attemptNo: Number(s.attempt_no || 1), userId: s.user_id, name: s.name, email: s.email,
    answerId: s.answer_id, score: Number(s.score), objectiveScore: Number(s.objective_score || 0),
    subjectiveScore: Number(s.subjective_score || 0), totalScore: Number(s.total_score),
    passed: Number(s.passed) === 1, pendingGrade: Number(s.pending_grade) === 1,
    switchCount: Number(s.switch_count || 0), gradedAt: s.graded_at || null,
    submittedAt: s.submitted_at, durationSec: s.duration_sec == null ? null : Number(s.duration_sec),
    answers: (typeof s.answers_json === 'string' ? safeJson(s.answers_json) : s.answers_json) || {},
    questionScore: (typeof s.detail_json === 'string' ? safeJson(s.detail_json) : s.detail_json) || {},
    codeResults: (typeof s.code_results_json === 'string' ? safeJson(s.code_results_json) : s.code_results_json) || {},
  }));
  const byUser = new Map();
  for (const item of parsed) {
    if (!byUser.has(item.userId)) byUser.set(item.userId, []);
    byUser.get(item.userId).push(item);
  }
  const bestIds = new Set([...byUser.values()].map((list) => pickBestExamAttempt(list)).filter((x) => x && !x.pendingGrade).map((x) => x.id));
  const submissions = parsed.map((item) => ({ ...item, isBest: bestIds.has(item.id) }));
  const memberCount = Number((await q1('SELECT COUNT(*) AS n FROM integration_class_member WHERE class_id=?', [row.class_id]))?.n || 0);
  const tp = await q1("SELECT id FROM integration_task_point WHERE class_id=? AND source='integration_exam' AND source_id=? LIMIT 1", [row.class_id, row.id]);
  const exam = mapExam(row, { className: cls ? cls.name : '', taskPointId: tp ? tp.id : null, autoSubmitSwitch: examSettings ? Number(examSettings.auto_submit_switch || 0) : 0 });
  res.json({
    exam,
    questions,
    submissions,
    stats: { memberCount, ...summarizeExamAttempts(subRows) },
  });
});

// 教师人工阅卷：给某一次作答的简答题逐题打分，回写总分 / 及格 / 任务点（可重复改分）
app.post('/api/teacher/exams/:id/grade', auth('teacher'), async (req, res) => {
  const row = await getExamRow(Number(req.params.id));
  if (!row) return res.status(404).json({ error: '考试不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const questions = parseExamQuestions(row);
  const subjectiveQs = questions.filter((qq) => isManualExamQuestion(qq));
  if (!subjectiveQs.length) return res.status(400).json({ error: '本场考试没有需要人工阅卷的题目' });
  const attemptId = Number(req.body?.attemptId || 0);
  if (!Number.isInteger(attemptId) || attemptId <= 0) return res.status(400).json({ error: '缺少作答记录 attemptId' });
  const scores = req.body?.scores && typeof req.body.scores === 'object' ? req.body.scores : {};
  const sub = await q1('SELECT * FROM integration_exam_submission WHERE id=? AND exam_id=?', [attemptId, row.id]);
  if (!sub) return res.status(404).json({ error: '作答记录不存在或不属于本场考试' });
  const subUserId = Number(sub.user_id);
  const attemptNo = Number(sub.attempt_no || 1);
  const detail = (typeof sub.detail_json === 'string' ? safeJson(sub.detail_json) : sub.detail_json) || {};
  let subjectiveTotal = 0;
  for (const qq of subjectiveQs) {
    const no = questions.findIndex((x) => x.id === qq.id) + 1;
    const raw = scores[qq.id];
    if (raw === undefined || raw === null || raw === '') return res.status(400).json({ error: `请给第 ${no} 题（${QUESTION_TYPE_LABEL[qq.type] || '主观题'}）打分` });
    const sc = Number(raw);
    if (!Number.isFinite(sc) || sc < 0 || sc > qq.score) return res.status(400).json({ error: `第 ${no} 题得分需在 0–${qq.score} 分之间` });
    const scR = Math.round(sc * 100) / 100;
    detail[qq.id] = scR;
    subjectiveTotal += scR;
  }
  const objectiveScore = Math.round(Number(sub.objective_score || 0) * 100) / 100;
  const subjectiveScore = Math.round(subjectiveTotal * 100) / 100;
  const score = Math.round((objectiveScore + subjectiveScore) * 100) / 100;
  const passed = score >= Number(row.pass_score || 0);
  await q(
    `UPDATE integration_exam_submission
        SET subjective_score=?, score=?, passed=?, pending_grade=0, graded_at=NOW(), graded_by=?, detail_json=?
      WHERE id=? AND exam_id=?`,
    [subjectiveScore, score, passed ? 1 : 0, req.user.uid, JSON.stringify(detail), sub.id, row.id]);
  const u = await q1('SELECT name FROM users WHERE id=?', [subUserId]);
  await addEvent({
    userId: req.user.uid, role: 'teacher', classId: row.class_id, courseId: row.course_id || null, eventType: 'exam_grade',
    payload: { examId: row.id, title: row.title, userId: subUserId, userName: u ? u.name : '', attemptId: Number(sub.id), attemptNo, objectiveScore, subjectiveScore, score, totalScore: Number(row.total_score || 0), passed },
  });
  res.json({ ok: true, attemptId: Number(sub.id), attemptNo, score, objectiveScore, subjectiveScore, totalScore: Number(row.total_score || 0), passed, detail });
});

// 导出成绩 CSV（全员：未交 / 待批改 / 已批改；多次作答取最高分，附作答次数与待批改次数）
app.get('/api/teacher/exams/:id/export.csv', auth('teacher'), async (req, res) => {
  const row = await getExamRow(Number(req.params.id));
  if (!row) return res.status(404).json({ error: '考试不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const questions = parseExamQuestions(row);
  const rawRows = await q(
    `SELECT u.id AS user_id, u.name, u.email, s.id AS submission_id, s.attempt_no,
            s.score, s.objective_score, s.subjective_score, s.total_score, s.passed,
            s.pending_grade, s.switch_count, s.duration_sec, s.submitted_at, s.detail_json
       FROM integration_class_member m JOIN users u ON u.id=m.user_id
       LEFT JOIN integration_exam_submission s ON s.exam_id=? AND s.user_id=u.id
      WHERE m.class_id=? ORDER BY u.id, s.attempt_no, s.id`, [row.id, row.class_id]);
  const byUser = new Map();
  for (const r of rawRows) {
    if (!byUser.has(r.user_id)) byUser.set(r.user_id, { name: r.name, email: r.email, attempts: [] });
    if (r.submission_id != null) byUser.get(r.user_id).attempts.push(r);
  }
  const header = ['姓名', '邮箱', '状态', '作答次数', '待批改次数', '总分', '满分', '客观题得分', '主观题得分', '是否及格', '用时(秒)', '切屏次数', '交卷时间', '逐题得分'];
  const rows = [header];
  for (const r of byUser.values()) {
    const attempts = r.attempts;
    const finalized = attempts.filter((a) => Number(a.pending_grade) !== 1);
    const pendingCount = attempts.filter((a) => Number(a.pending_grade) === 1).length;
    const best = finalized.length
      ? finalized.slice().sort((a, b) => Number(b.score) - Number(a.score) || Number(b.attempt_no) - Number(a.attempt_no))[0]
      : (attempts.length ? attempts[attempts.length - 1] : null);
    const submitted = !!best;
    const status = !submitted ? '未交卷' : (finalized.length ? '已批改' : '待批改');
    const detail = best ? ((typeof best.detail_json === 'string' ? safeJson(best.detail_json) : best.detail_json) || {}) : {};
    const perQ = submitted ? questions.map((qq, i) => `${i + 1}:${detail[qq.id] == null ? '待批改' : detail[qq.id]}/${qq.score}`).join('；') : '';
    rows.push([
      r.name, r.email, status, attempts.length, pendingCount,
      submitted ? best.score : '', Number(row.total_score || 0),
      submitted ? best.objective_score : '', submitted ? best.subjective_score : '',
      submitted && Number(best.pending_grade) !== 1 ? (Number(best.passed) === 1 ? '及格' : '未及格') : '',
      submitted ? best.duration_sec : '', submitted ? best.switch_count : '',
      submitted ? best.submitted_at : '', perQ,
    ]);
  }
  const fn = `${row.title}-成绩.csv`;
  sendCsvDownload(res, `exam-${row.id}-scores.csv`, fn, rows);
});

app.get('/api/teacher/classes/:id/exams-summary.csv', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const members = await q(
    `SELECT u.id, u.name, u.email FROM integration_class_member m JOIN users u ON u.id=m.user_id
      WHERE m.class_id=? ORDER BY u.id`, [classId]);
  const exams = await q(
    `SELECT id, title, total_score, pass_score, status FROM integration_exam WHERE class_id=? ORDER BY id ASC`, [classId]);
  if (!exams.length) return res.status(400).json({ error: '本班还没有正式考试' });
  const subs = await q(
    `SELECT s.exam_id, s.user_id, s.attempt_no, s.score, s.objective_score, s.pending_grade, s.passed
       FROM integration_exam_submission s JOIN integration_exam e ON e.id=s.exam_id WHERE e.class_id=?`, [classId]);
  const map = new Map();
  for (const x of subs) {
    const k = `${x.exam_id}:${x.user_id}`;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(x);
  }
  const header = ['姓名', '邮箱', ...exams.map((e) => `${e.title}（满分${Number(e.total_score)}）`), '已交卷', '平均分'];
  const rows = [header];
  for (const m of members) {
    let submitted = 0;
    let graded = 0;
    let sum = 0;
    const cells = exams.map((e) => {
      const list = map.get(`${e.id}:${m.id}`) || [];
      if (!list.length) return '未交卷';
      submitted += 1;
      const finals = list.filter((x) => Number(x.pending_grade) !== 1);
      if (!finals.length) {
        const last = list.slice().sort((a, b) => Number(b.attempt_no) - Number(a.attempt_no))[0];
        return `待批改（客观题 ${Number(last.objective_score || 0)} 分${list.length > 1 ? ` · 作答${list.length}次` : ''}）`;
      }
      const best = finals.slice().sort((a, b) => Number(b.score) - Number(a.score) || Number(b.attempt_no) - Number(a.attempt_no))[0];
      graded += 1;
      sum += Number(best.score);
      return `${Number(best.score)} / ${Number(e.total_score)}（${Number(best.passed) ? '及格' : '未及格'}${list.length > 1 ? ` · 作答${list.length}次` : ''}）`;
    });
    rows.push([m.name, m.email, ...cells, `${submitted}/${exams.length}`, graded ? Math.round((sum / graded) * 10) / 10 : '—']);
  }
  const fn = `${own.cls.name}-考试成绩汇总.csv`;
  sendCsvDownload(res, `class-${classId}-exam-summary.csv`, fn, rows);
});

app.patch('/api/teacher/exams/:id/integrity', auth('teacher'), async (req, res) => {
  const row = await getExamRow(Number(req.params.id));
  if (!row) return res.status(404).json({ error: '考试不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const v = Number(req.body?.autoSubmitSwitch);
  if (!Number.isInteger(v) || v < 0 || v > 9) return res.status(400).json({ error: '切屏自动交卷次数需为 0–9 的整数（0 表示仅记录）' });
  await q('INSERT INTO integration_exam_settings (exam_id, auto_submit_switch) VALUES (?,?) ON DUPLICATE KEY UPDATE auto_submit_switch=VALUES(auto_submit_switch)', [row.id, v]);
  res.json({ ok: true, autoSubmitSwitch: v });
});

// v0.29.0 编程题代码相似度提示（只提示疑似，不自动判作弊）
function codeTokenSet(src) {
  const tokens = String(src || '').toLowerCase().match(/[a-z_][a-z0-9_]*|\d+|==|!=|<=|>=|\+\+|--|&&|\|\||[{}()\[\];,.]/g) || [];
  return new Set(tokens.filter((t) => !['{', '}', '(', ')', '[', ']', ';', ',', '.'].includes(t)));
}
app.get('/api/teacher/exams/:id/similarity', auth('teacher'), async (req, res) => {
  const row = await getExamRow(Number(req.params.id));
  if (!row) return res.status(404).json({ error: '考试不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const questions = parseExamQuestions(row);
  const codeQs = questions.filter((q) => q.type === 'code');
  if (!codeQs.length) return res.json({ questions: [], pairs: [], note: '本场考试没有编程题' });
  const subs = await q(
    `SELECT s.*, u.name FROM integration_exam_submission s JOIN users u ON u.id=s.user_id
      WHERE s.exam_id=? AND s.pending_grade=0 ORDER BY s.user_id, s.attempt_no, s.id`, [row.id]);
  const bestByUser = new Map();
  for (const s of subs) {
    const cur = bestByUser.get(Number(s.user_id));
    if (!cur || Number(s.score) > Number(cur.score)) bestByUser.set(Number(s.user_id), s);
  }
  const out = [];
  for (const qq of codeQs) {
    const answers = [];
    for (const s of bestByUser.values()) {
      const ans = (typeof s.answers_json === 'string' ? safeJson(s.answers_json) : s.answers_json) || {};
      const code = typeof ans[qq.id] === 'string' ? ans[qq.id].trim() : '';
      if (code.length >= 20) answers.push({ userId: Number(s.user_id), name: s.name || '学员', code, tokens: codeTokenSet(code) });
    }
    for (let i = 0; i < answers.length; i += 1) for (let j = i + 1; j < answers.length; j += 1) {
      const a = answers[i], b = answers[j];
      const union = new Set([...a.tokens, ...b.tokens]).size;
      const inter = [...a.tokens].filter((t) => b.tokens.has(t)).length;
      const score = union ? inter / union : 0;
      if (score >= 0.72) out.push({ questionId: qq.id, questionTitle: qq.title, a: { userId: a.userId, name: a.name }, b: { userId: b.userId, name: b.name }, similarity: Math.round(score * 100) });
    }
  }
  out.sort((a, b) => b.similarity - a.similarity);
  res.json({ questions: codeQs.map((q) => ({ id: q.id, title: q.title })), pairs: out.slice(0, 20), note: out.length ? '相似度基于代码 token 集合的 Jaccard 近似，仅作人工复核线索，不自动判定作弊。' : '未发现达到提示阈值的相似提交。' });
});

app.post('/api/teacher/exams/:id/publish', auth('teacher'), async (req, res) => {
  const row = await getExamRow(Number(req.params.id));
  if (!row) return res.status(404).json({ error: '考试不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  if (row.status === 'published') return res.status(400).json({ error: '考试已经是发布状态' });
  if (row.end_at && (dbTimeMs(row.end_at) ?? 0) <= Date.now()) {
    return res.status(400).json({ error: '考试结束时间已过，不能发布，请新建一场考试' });
  }
  if (row.project_id) {
    try {
      await skUpdateProjectStatus(row.project_id, 1);
    } catch (e) {
      return res.status(502).json({ error: `发布失败（考试引擎未响应）：${e.message}` });
    }
  }
  await q("UPDATE integration_exam SET status='published' WHERE id=?", [row.id]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, courseId: row.course_id || null, eventType: 'exam_publish', payload: { examId: row.id, title: row.title } });
  try {
    const members = await q('SELECT user_id FROM integration_class_member WHERE class_id=?', [row.class_id]);
    const when = row.start_at ? `开考时间：${row.start_at}` : (row.end_at ? `截止时间：${row.end_at}` : '请按课程安排参加考试。');
    sendPushToUsers(members.map((m) => m.user_id), { title: `考试已发布 · ${row.title}`, body: when, url: `#/student/exam/${row.id}`, tag: `exam-${row.id}` }, { q }).catch(() => {});
  } catch { /* ignore */ }
  res.json({ ok: true, status: 'published' });
});

app.post('/api/teacher/exams/:id/close', auth('teacher'), async (req, res) => {
  const row = await getExamRow(Number(req.params.id));
  if (!row) return res.status(404).json({ error: '考试不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  if (row.status !== 'published') return res.status(400).json({ error: '只有进行中的考试可以结束' });
  await q("UPDATE integration_exam SET status='closed' WHERE id=?", [row.id]);
  let engineSynced = true;
  if (row.project_id) {
    try { await skUpdateProjectStatus(row.project_id, 0); } catch (e) { engineSynced = false; console.warn('[hub] close exam sync failed:', e.message); }
  }
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, courseId: row.course_id || null, eventType: 'exam_close', payload: { examId: row.id, title: row.title } });
  res.json({ ok: true, status: 'closed', engineSynced });
});

app.post('/api/teacher/exams/:id/reset', auth('teacher'), async (req, res) => {
  const row = await getExamRow(Number(req.params.id));
  if (!row) return res.status(404).json({ error: '考试不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const userId = Number(req.body?.userId || 0);
  if (!userId) return res.status(400).json({ error: '缺少学员' });
  const sub = await q1('SELECT 1 AS x FROM integration_exam_submission WHERE exam_id=? AND user_id=?', [row.id, userId]);
  if (!sub) return res.status(404).json({ error: '该学员尚未提交本场考试' });
  await q('DELETE FROM integration_exam_submission WHERE exam_id=? AND user_id=?', [row.id, userId]);
  await q('DELETE FROM integration_exam_attempt WHERE exam_id=? AND user_id=?', [row.id, userId]);
  const u = await q1('SELECT name FROM users WHERE id=?', [userId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, courseId: row.course_id || null, eventType: 'exam_reset', payload: { examId: row.id, title: row.title, userId, userName: u ? u.name : '' } });
  res.json({ ok: true });
});

app.delete('/api/teacher/exams/:id', auth('teacher'), async (req, res) => {
  const row = await getExamRow(Number(req.params.id));
  if (!row) return res.status(404).json({ error: '考试不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const n = Number((await q1('SELECT COUNT(*) AS n FROM integration_exam_submission WHERE exam_id=?', [row.id]))?.n || 0);
  if (n > 0) return res.status(409).json({ error: '已有学员提交本场考试，不能删除，可选择结束考试' });
  let engineSynced = true;
  if (row.project_id) {
    try { await skDeleteProject(row.project_id); } catch (e) { engineSynced = false; console.warn('[hub] delete surveyking project failed:', e.message); }
  }
  await q('DELETE FROM integration_exam_attempt WHERE exam_id=?', [row.id]);
  await q("DELETE FROM integration_task_point WHERE class_id=? AND source='integration_exam' AND source_id=?", [row.class_id, row.id]);
  await q('DELETE FROM integration_exam WHERE id=?', [row.id]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, eventType: 'exam_delete', payload: { examId: row.id, title: row.title } });
  res.json({ ok: true, engineSynced });
});

// ---- 教师端：作业 / 课堂投票 / 主题讨论（v0.0.5） ----
app.post('/api/teacher/classes/:id/homeworks', auth('teacher'), uploadLimiter, parseHomeworkFiles, async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const title = String(req.body?.title || '').trim().slice(0, 60);
  if (!title) return res.status(400).json({ error: '请输入作业标题' });
  const courseId = Number(req.body?.courseId || 0);
  const bound = await q1('SELECT 1 AS x FROM integration_class_course WHERE class_id=? AND course_id=?', [classId, courseId]);
  if (!bound) return res.status(400).json({ error: '请选择本班级已绑定的课程' });
  const rawPass = Number(req.body?.passScore);
  const passScore = Number.isFinite(rawPass) ? Math.min(100, Math.max(0, Math.round(rawPass))) : 60;
  const deadline = normDeadline(req.body?.deadline);
  if (deadline === undefined) return res.status(400).json({ error: '截止时间格式不正确' });
  const content = String(req.body?.content || '').trim().slice(0, 5000);
  const rubric = String(req.body?.rubric || '').trim().slice(0, 2000);
  const groupMode = (req.body?.groupMode === true || req.body?.groupMode === 'true' || Number(req.body?.groupMode) === 1) ? 1 : 0;
  const latePolicy = String(req.body?.latePolicy || 'allow') === 'deny' ? 'deny' : 'allow';
  let files;
  try { files = prepareUploadedFiles(req.files || []); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  const r = await q(
    'INSERT INTO integration_homework (class_id, course_id, teacher_id, title, content, deadline, pass_score, rubric_json, group_mode, late_policy) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [classId, courseId, req.user.uid, title, content, deadline, passScore, rubric, groupMode, latePolicy]);
  const hwId = r.insertId;
  await q(
    'INSERT IGNORE INTO integration_task_point (class_id, course_id, source, source_id, title) VALUES (?,?,?,?,?)',
    [classId, courseId, 'integration_homework', hwId, `作业及格：${title}`]);
  let attachments = [];
  try {
    attachments = await storeUploadedFiles(files, { classId, homeworkId: hwId, uploaderRole: 'teacher', uploaderId: req.user.uid, userId: null, kind: 'homework_ref' });
  } catch (e) {
    await q('DELETE FROM integration_homework WHERE id=?', [hwId]);
    await q("DELETE FROM integration_task_point WHERE class_id=? AND source='integration_homework' AND source_id=?", [classId, hwId]);
    throw e;
  }
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, courseId, eventType: 'homework_create', payload: { homeworkId: hwId, title, passScore, deadline, attachmentCount: attachments.length } });
  const row = await q1('SELECT * FROM integration_homework WHERE id=?', [hwId]);
  try {
    const members = await q('SELECT user_id FROM integration_class_member WHERE class_id=?', [classId]);
    sendPushToUsers(members.map((m) => m.user_id), { title: `新作业 · ${title}`, body: deadline ? `截止时间：${deadline}，请及时完成提交。` : '老师发布了新作业，请及时完成提交。', url: `#/student/homework/${hwId}`, tag: `homework-${hwId}` }, { q }).catch(() => {});
  } catch { /* ignore */ }
  res.json({ ok: true, homework: { ...mapHomework(row), attachments } });
});

app.post('/api/teacher/homeworks/:id/status', auth('teacher'), async (req, res) => {
  const hwId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_homework WHERE id=?', [hwId]);
  if (!row) return res.status(404).json({ error: '作业不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const status = String(req.body?.status || '');
  if (!['open', 'closed'].includes(status)) return res.status(400).json({ error: '状态不正确' });
  await q('UPDATE integration_homework SET status=? WHERE id=?', [status, hwId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, courseId: row.course_id || null, eventType: status === 'closed' ? 'homework_close' : 'homework_reopen', payload: { homeworkId: hwId, title: row.title } });
  res.json({ ok: true, status });
});

// v0.31.0 作业多次提交历史（教师查看单个学员的全部版本）
app.get('/api/teacher/homeworks/:id/submissions/:uid/history', auth('teacher'), async (req, res) => {
  const hwId = Number(req.params.id); const uid = Number(req.params.uid);
  const row = await q1('SELECT * FROM integration_homework WHERE id=?', [hwId]);
  if (!row) return res.status(404).json({ error: '作业不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const cur = await q1('SELECT content, submitted_at, score, comment, graded_at FROM integration_homework_submission WHERE homework_id=? AND user_id=?', [hwId, uid]);
  const rows = await q('SELECT id, content, attachments_json, submitted_at FROM integration_homework_submission_history WHERE homework_id=? AND user_id=? ORDER BY id DESC LIMIT 20', [hwId, uid]);
  res.json({
    current: cur ? { content: cur.content, submittedAt: cur.submitted_at, score: cur.score, comment: cur.comment || '', gradedAt: cur.graded_at } : null,
    history: rows.map((h) => ({ id: h.id, content: h.content, submittedAt: h.submitted_at, attachments: safeJson(h.attachments_json) || [] })),
  });
});

// v0.31.0 批量打包下载：每位学员一个文件夹（文字作答 + 全部附件），流式 zip
app.get('/api/teacher/homeworks/:id/submissions.zip', auth('teacher'), async (req, res) => {
  const hwId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_homework WHERE id=?', [hwId]);
  if (!row) return res.status(404).json({ error: '作业不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const subs = await q('SELECT s.user_id, u.name, s.content, s.submitted_at FROM integration_homework_submission s JOIN users u ON u.id=s.user_id WHERE s.homework_id=? ORDER BY s.user_id', [hwId]);
  const files = await listSubmissionFileRows(hwId);
  const byUser = new Map();
  for (const f of files) { if (!byUser.has(Number(f.user_id))) byUser.set(Number(f.user_id), []); byUser.get(Number(f.user_id)).push(f); }
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', contentDisposition(`${row.title || '作业'}-提交附件.zip`, { type: 'attachment' }));
  const archive = archiver('zip', { zlib: { level: 6 } });
  archive.on('warning', (err) => console.warn('[hub] zip warning:', err.message));
  archive.on('error', (err) => { console.warn('[hub] zip error:', err.message); try { res.end(); } catch { /* ignore */ } });
  archive.pipe(res);
  const used = new Set();
  for (const s of subs) {
    let folder = `${sanitizeFilename(String(s.name || `学员${s.user_id}`)).slice(0, 40) || `学员${s.user_id}`}`;
    let k = 2; const base = folder; while (used.has(folder)) folder = `${base}_${k++}`; used.add(folder);
    archive.append(`学员：${s.name || s.user_id}\n提交时间：${s.submitted_at || ''}\n\n${s.content || '（未填写文字内容）'}\n`, { name: `${folder}/作答.txt` });
    for (const f of (byUser.get(Number(s.user_id)) || [])) {
      const abs = path.join(UPLOAD_DIR, path.basename(String(f.storage_name || '')));
      if (fs.existsSync(abs)) archive.file(abs, { name: `${folder}/${sanitizeFilename(String(f.original_name || '附件'))}` });
    }
  }
  await archive.finalize();
});

// v0.31.0 主观题 AI 批改建议（只给教师参考，不自动写分）
app.post('/api/teacher/homeworks/:id/ai-suggest', auth('teacher'), async (req, res) => {
  const hwId = Number(req.params.id); const uid = Number(req.body?.userId || 0);
  const row = await q1('SELECT * FROM integration_homework WHERE id=?', [hwId]);
  if (!row) return res.status(404).json({ error: '作业不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const sub = await q1('SELECT content, submitted_at FROM integration_homework_submission WHERE homework_id=? AND user_id=?', [hwId, uid]);
  if (!sub) return res.status(404).json({ error: '该学员尚未提交' });
  const st = await getAiEngineStatus();
  if (!st.online) return res.status(503).json({ error: 'AI 引擎当前未在线，无法生成批改建议' });
  const files = (await listSubmissionFileRows(hwId, uid)).map((f) => f.original_name).join('、') || '无';
  const prompt = `你是课程助教。请根据作业要求与评分标准，为下面这份学员提交给出 0-100 的整数建议分数与 60-200 字的中文评语。\n只输出 JSON，格式：{"score": 85, "comment": "..."}\n\n作业标题：${row.title}\n作业要求：${row.content || '（无）'}\n评分标准：${row.rubric_json || '（无，请按作答完整度、准确性与表达评分）'}\n学员作答：${sub.content || '（未填写文字内容，仅有附件）'}\n附件列表：${files}`;
  try {
    const reply = await collectAiReply({ message: prompt, platformContext: `## 作业评分参考\n课程：${row.title}\n及格线：${row.pass_score} 分` });
    const m = String(reply.text || '').match(/\{[\s\S]*\}/);
    let score = null, comment = '';
    if (m) { try { const j = JSON.parse(m[0]); score = Math.round(Number(j.score)); comment = String(j.comment || '').slice(0, 400); } catch { /* ignore */ } }
    if (!comment) comment = String(reply.text || '').slice(0, 400);
    if (Number.isFinite(score)) score = Math.min(100, Math.max(0, score));
    res.json({ ok: true, score: Number.isFinite(score) ? score : null, comment, raw: String(reply.text || '').slice(0, 1200), model: reply.model || '' });
  } catch (e) { res.status(502).json({ error: 'AI 批改建议生成失败：' + String(e.message || e).slice(0, 120) }); }
});

app.post('/api/teacher/homeworks/:id/grade', auth('teacher'), async (req, res) => {
  const hwId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_homework WHERE id=?', [hwId]);
  if (!row) return res.status(404).json({ error: '作业不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const userId = Number(req.body?.userId || 0);
  const score = Number(req.body?.score);
  if (!userId) return res.status(400).json({ error: '缺少学员' });
  if (!Number.isInteger(score) || score < 0 || score > 100) return res.status(400).json({ error: '分数需为 0–100 的整数' });
  const comment = String(req.body?.comment || '').trim().slice(0, 500);
  const rubricScores = req.body?.rubricScores && typeof req.body.rubricScores === 'object' ? JSON.stringify(req.body.rubricScores).slice(0, 4000) : null;
  const annotations = Array.isArray(req.body?.annotations) ? JSON.stringify(req.body.annotations.slice(0, 30)).slice(0, 6000) : null;
  const sub = await q1('SELECT 1 AS x FROM integration_homework_submission WHERE homework_id=? AND user_id=?', [hwId, userId]);
  if (!sub) return res.status(404).json({ error: '该学员尚未提交作业' });
  await q('UPDATE integration_homework_submission SET score=?, comment=?, graded_at=NOW(), rubric_scores_json=COALESCE(?, rubric_scores_json), annotations_json=COALESCE(?, annotations_json) WHERE homework_id=? AND user_id=?', [score, comment, rubricScores, annotations, hwId, userId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, courseId: row.course_id || null, eventType: 'homework_grade', payload: { homeworkId: hwId, title: row.title, userId, score, passed: score >= Number(row.pass_score), rubric: !!rubricScores, annotated: !!annotations } });
  res.json({ ok: true, score, passed: score >= Number(row.pass_score) });
});

app.post('/api/teacher/homeworks/:id/grade-batch', auth('teacher'), async (req, res) => {
  const hwId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_homework WHERE id=?', [hwId]);
  if (!row) return res.status(404).json({ error: '作业不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const userIds = [...new Set((Array.isArray(req.body?.userIds) ? req.body.userIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!userIds.length) return res.status(400).json({ error: '请先勾选要批改的提交' });
  if (userIds.length > 200) return res.status(400).json({ error: '一次最多批量批改 200 份' });
  const score = Number(req.body?.score);
  if (!Number.isInteger(score) || score < 0 || score > 100) return res.status(400).json({ error: '分数需为 0–100 的整数' });
  const comment = String(req.body?.comment || '').trim().slice(0, 500);
  const placeholders = userIds.map(() => '?').join(',');
  const submitted = await q(`SELECT user_id FROM integration_homework_submission WHERE homework_id=? AND user_id IN (${placeholders})`, [hwId, ...userIds]);
  if (submitted.length !== userIds.length) {
    const okSet = new Set(submitted.map((x) => Number(x.user_id)));
    const missing = userIds.filter((u) => !okSet.has(u));
    return res.status(400).json({ error: `所选学员中有 ${missing.length} 人尚未提交作业，请刷新后重试` });
  }
  await pool.query(
    `UPDATE integration_homework_submission SET score=?, comment=?, graded_at=NOW() WHERE homework_id=? AND user_id IN (${placeholders})`,
    [score, comment, hwId, ...userIds]);
  const passed = score >= Number(row.pass_score);
  await addEvent({
    userId: req.user.uid, role: 'teacher', classId: row.class_id, courseId: row.course_id || null,
    eventType: 'homework_grade_batch', payload: { homeworkId: hwId, title: row.title, count: userIds.length, score, passed, userIds },
  });
  res.json({ ok: true, count: userIds.length, score, passed });
});

app.get('/api/teacher/classes/:id/homeworks/export.csv', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const members = await q(
    `SELECT u.id, u.name, u.email FROM integration_class_member m JOIN users u ON u.id=m.user_id
      WHERE m.class_id=? ORDER BY u.id`, [classId]);
  const hws = await q('SELECT id, title, pass_score, status FROM integration_homework WHERE class_id=? ORDER BY id ASC', [classId]);
  const subs = await q(
    `SELECT s.homework_id, s.user_id, s.score FROM integration_homework_submission s
       JOIN integration_homework h ON h.id=s.homework_id WHERE h.class_id=?`, [classId]);
  const map = new Map(subs.map((x) => [`${x.homework_id}:${x.user_id}`, x.score]));
  const header = ['姓名', '邮箱', ...hws.map((h) => `${h.title}（${Number(h.pass_score)}分及格）`), '已批改', '作业平均分'];
  const rows = [header];
  for (const m of members) {
    let graded = 0;
    let sum = 0;
    const cells = hws.map((h) => {
      const key = `${h.id}:${m.id}`;
      if (!map.has(key)) return '未提交';
      const sc = map.get(key);
      if (sc == null) return '待批改';
      graded += 1;
      sum += Number(sc);
      return `${Number(sc)}（${Number(sc) >= Number(h.pass_score) ? '及格' : '未及格'}）`;
    });
    rows.push([m.name, m.email, ...cells, `${graded}/${hws.length}`, graded ? Math.round((sum / graded) * 10) / 10 : '—']);
  }
  const fn = `${own.cls.name}-作业成绩汇总.csv`;
  sendCsvDownload(res, `class-${classId}-homework-scores.csv`, fn, rows);
});

app.delete('/api/teacher/homeworks/:id', auth('teacher'), async (req, res) => {
  const hwId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_homework WHERE id=?', [hwId]);
  if (!row) return res.status(404).json({ error: '作业不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const n = Number((await q1('SELECT COUNT(*) AS n FROM integration_homework_submission WHERE homework_id=?', [hwId]))?.n || 0);
  if (n > 0) return res.status(400).json({ error: '已有学员提交本次作业，不能删除，可选择结束作业' });
  const fileRows = await q('SELECT * FROM integration_file WHERE homework_id=?', [hwId]);
  await q('DELETE FROM integration_homework WHERE id=?', [hwId]);
  await q("DELETE FROM integration_task_point WHERE class_id=? AND source='integration_homework' AND source_id=?", [row.class_id, hwId]);
  await deleteFileRecords(fileRows);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, eventType: 'homework_delete', payload: { homeworkId: hwId, title: row.title } });
  res.json({ ok: true });
});

app.post('/api/teacher/classes/:id/polls', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const question = String(req.body?.question || '').trim().slice(0, 200);
  if (!question) return res.status(400).json({ error: '请输入投票问题' });
  let options = Array.isArray(req.body?.options) ? req.body.options.map((o) => String(o == null ? '' : o).trim().slice(0, 120)) : [];
  while (options.length && !options[options.length - 1]) options.pop();
  if (options.length < 2 || options.some((o) => !o)) return res.status(400).json({ error: '至少填写 2 个非空选项' });
  if (options.length > 6) return res.status(400).json({ error: '最多 6 个选项' });
  const anonymous = req.body?.anonymous === true || req.body?.anonymous === 1 || req.body?.anonymous === '1' ? 1 : 0;
  const r = await q('INSERT INTO integration_poll (class_id, teacher_id, question, options, anonymous) VALUES (?,?,?,?,?)', [classId, req.user.uid, question, JSON.stringify(options), anonymous]);
  const pollId = r.insertId;
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'poll_create', payload: { pollId, question, options: options.length, anonymous: !!anonymous } });
  res.json({ ok: true, poll: { id: pollId, classId, question, status: 'open', anonymous: !!anonymous, options: options.map((text) => ({ text, votes: 0, percent: 0 })), totalVotes: 0, myVote: null, myVoted: false } });
});

app.post('/api/teacher/polls/:id/status', auth('teacher'), async (req, res) => {
  const pollId = Number(req.params.id);
  const poll = await q1('SELECT * FROM integration_poll WHERE id=?', [pollId]);
  if (!poll) return res.status(404).json({ error: '投票不存在' });
  const own = await classOwnedBy(poll.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const status = String(req.body?.status || '');
  if (!['open', 'closed'].includes(status)) return res.status(400).json({ error: '状态不正确' });
  await q('UPDATE integration_poll SET status=? WHERE id=?', [status, pollId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: poll.class_id, eventType: status === 'closed' ? 'poll_close' : 'poll_reopen', payload: { pollId, question: poll.question } });
  res.json({ ok: true, status });
});

app.delete('/api/teacher/polls/:id', auth('teacher'), async (req, res) => {
  const pollId = Number(req.params.id);
  const poll = await q1('SELECT * FROM integration_poll WHERE id=?', [pollId]);
  if (!poll) return res.status(404).json({ error: '投票不存在' });
  const own = await classOwnedBy(poll.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const n = Number((await q1('SELECT COUNT(*) AS n FROM integration_poll_vote WHERE poll_id=?', [pollId]))?.n || 0);
  if (n > 0) return res.status(400).json({ error: '已有学员参与投票，不能删除，可选择结束投票' });
  await q('DELETE FROM integration_poll WHERE id=?', [pollId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: poll.class_id, eventType: 'poll_delete', payload: { pollId, question: poll.question } });
  res.json({ ok: true });
});

app.post('/api/teacher/classes/:id/discussions', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const title = String(req.body?.title || '').trim().slice(0, 80);
  const content = String(req.body?.content || '').trim().slice(0, 5000);
  if (!title) return res.status(400).json({ error: '请输入讨论标题' });
  const r = await q('INSERT INTO integration_discussion (class_id, user_id, author_role, title, content) VALUES (?,?,?,?,?)', [classId, req.user.uid, 'teacher', title, content]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'discussion_create', payload: { discussionId: r.insertId, title } });
  res.json({ ok: true, id: r.insertId });
});

app.get('/api/teacher/discussions/:id', auth('teacher'), async (req, res) => {
  const r = await getDiscussionDetail(Number(req.params.id), 'teacher', req.user.uid);
  if (!r.ok) return res.status(r.status).json({ error: r.msg });
  res.json({ discussion: r.discussion });
});

app.post('/api/teacher/discussions/:id/reply', auth('teacher'), async (req, res) => {
  const discId = Number(req.params.id);
  const d = await q1('SELECT * FROM integration_discussion WHERE id=?', [discId]);
  if (!d) return res.status(404).json({ error: '讨论不存在' });
  const own = await classOwnedBy(d.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const content = String(req.body?.content || '').trim().slice(0, 2000);
  if (!content) return res.status(400).json({ error: '请输入回复内容' });
  const r = await q('INSERT INTO integration_discussion_reply (discussion_id, user_id, author_role, content) VALUES (?,?,?,?)', [discId, req.user.uid, 'teacher', content]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: d.class_id, eventType: 'discussion_reply', payload: { discussionId: discId, title: d.title } });
  res.json({ ok: true, id: r.insertId });
});

app.post('/api/teacher/discussions/:id/like', auth('teacher'), async (req, res) => {
  const uid = req.user.uid;
  const discId = Number(req.params.id);
  const d = await q1('SELECT * FROM integration_discussion WHERE id=?', [discId]);
  if (!d) return res.status(404).json({ error: '讨论不存在' });
  const own = await classOwnedBy(d.class_id, uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const ex = await q1("SELECT 1 AS x FROM integration_discussion_like WHERE discussion_id=? AND liker_role='teacher' AND user_id=?", [discId, uid]);
  if (ex) await q("DELETE FROM integration_discussion_like WHERE discussion_id=? AND liker_role='teacher' AND user_id=?", [discId, uid]);
  else {
    await q("INSERT INTO integration_discussion_like (discussion_id, liker_role, user_id) VALUES (?,?,?)", [discId, 'teacher', uid]);
    await addEvent({ userId: uid, role: 'teacher', classId: d.class_id, eventType: 'discussion_like', payload: { discussionId: discId, title: d.title } });
  }
  const cnt = await q1('SELECT COUNT(*) AS n FROM integration_discussion_like WHERE discussion_id=?', [discId]);
  res.json({ ok: true, liked: !ex, likeCount: Number(cnt?.n || 0) });
});

app.post('/api/teacher/discussions/:id/mark', auth('teacher'), async (req, res) => {
  const discId = Number(req.params.id);
  const d = await q1('SELECT * FROM integration_discussion WHERE id=?', [discId]);
  if (!d) return res.status(404).json({ error: '讨论不存在' });
  const own = await classOwnedBy(d.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const { pinned, essence } = req.body || {};
  if (pinned !== undefined && typeof pinned !== 'boolean') return res.status(400).json({ error: '置顶参数不正确' });
  if (essence !== undefined && typeof essence !== 'boolean') return res.status(400).json({ error: '精华参数不正确' });
  if (pinned === undefined && essence === undefined) return res.status(400).json({ error: '请提供要修改的标记' });
  const nextPinned = pinned === undefined ? Number(d.pinned || 0) : (pinned ? 1 : 0);
  const nextEssence = essence === undefined ? Number(d.essence || 0) : (essence ? 1 : 0);
  await q('UPDATE integration_discussion SET pinned=?, essence=? WHERE id=?', [nextPinned, nextEssence, discId]);
  if (pinned !== undefined && nextPinned !== Number(d.pinned || 0)) {
    await addEvent({ userId: req.user.uid, role: 'teacher', classId: d.class_id, eventType: 'discussion_pin', payload: { discussionId: discId, title: d.title, pinned: !!nextPinned } });
  }
  if (essence !== undefined && nextEssence !== Number(d.essence || 0)) {
    await addEvent({ userId: req.user.uid, role: 'teacher', classId: d.class_id, eventType: 'discussion_essence', payload: { discussionId: discId, title: d.title, essence: !!nextEssence } });
  }
  res.json({ ok: true, pinned: !!nextPinned, essence: !!nextEssence });
});

app.delete('/api/teacher/discussions/:id', auth('teacher'), async (req, res) => {
  const discId = Number(req.params.id);
  const d = await q1('SELECT * FROM integration_discussion WHERE id=?', [discId]);
  if (!d) return res.status(404).json({ error: '讨论不存在' });
  const own = await classOwnedBy(d.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q('DELETE FROM integration_discussion_reply WHERE discussion_id=?', [discId]);
  await q('DELETE FROM integration_discussion_like WHERE discussion_id=?', [discId]);
  await q('DELETE FROM integration_discussion WHERE id=?', [discId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: d.class_id, eventType: 'discussion_delete', payload: { discussionId: discId, title: d.title } });
  res.json({ ok: true });
});

app.post('/api/teacher/classes/:id/signins', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const title = String(req.body?.title || '课堂签到').trim().slice(0, 60) || '课堂签到';
  const durationMin = Math.min(60, Math.max(1, Number(req.body?.durationMin || 5)));
  const mode = String(req.body?.mode || 'code');
  if (!['code', 'gesture', 'location', 'photo'].includes(mode)) return res.status(400).json({ error: '不支持的签到方式' });
  const qrDynamic = mode === 'code' && (req.body?.qrDynamic === true || req.body?.qrDynamic === 'true' || Number(req.body?.qrDynamic) === 1) ? 1 : 0;
  let gestureStr = '';
  if (mode === 'gesture') {
    const pts = normalizeGesture(req.body?.gesture);
    if (!pts) return res.status(400).json({ error: '手势至少需要依次连接 4 个不重复的点（3×3 九宫格）' });
    gestureStr = pts.join('-');
  }
  let radiusM = 100;
  let placeLat = null;
  let placeLng = null;
  let placeName = '';
  if (mode === 'location') {
    placeLat = Number(req.body?.lat ?? req.body?.placeLat);
    placeLng = Number(req.body?.lng ?? req.body?.placeLng);
    if (!Number.isFinite(placeLat) || !Number.isFinite(placeLng) || placeLat < -90 || placeLat > 90 || placeLng < -180 || placeLng > 180) {
      return res.status(400).json({ error: '请填写有效的签到地点经纬度' });
    }
    radiusM = Math.round(Math.min(5000, Math.max(20, Number(req.body?.radiusM || req.body?.radius || 100) || 100)));
    placeName = String(req.body?.placeName || '课堂地点').trim().slice(0, 60) || '课堂地点';
  }
  let code;
  for (let i = 0; i < 20; i++) {
    code = randomCode(4);
    const dup = await q1("SELECT 1 AS x FROM integration_signin WHERE code=? AND status='open' AND expires_at > NOW()", [code]);
    if (!dup) break;
  }
  // 同一班级同时只保留一场进行中的签到（新发起自动结束旧签到）
  await q("UPDATE integration_signin SET status='closed', closed_at=NOW(3) WHERE class_id=? AND status='open'", [classId]);
  const r = await q(
    `INSERT INTO integration_signin (class_id, teacher_id, title, code, mode, gesture, radius_m, place_lat, place_lng, place_name, duration_min, expires_at, qr_dynamic)
     VALUES (?,?,?,?,?,?,?,?,?,?,?, DATE_ADD(NOW(), INTERVAL ? MINUTE), ?)`,
    [classId, req.user.uid, title, code, mode, gestureStr, radiusM, placeLat, placeLng, placeName, durationMin, durationMin, qrDynamic]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'signin_start', payload: { signinId: r.insertId, title, code, durationMin, mode } });
  const s = await q1('SELECT * FROM integration_signin WHERE id=?', [r.insertId]);
  const sUrl = mode === 'code' ? signinUrl(s.code) : null;
  res.json({
    signin: {
      id: s.id, title: s.title, code: s.code, status: s.status, mode, qrDynamic: !!qrDynamic,
      durationMin: s.duration_min, createdAt: s.created_at, expiresAt: s.expires_at,
      radiusM, placeName, ...(mode === 'gesture' ? { gesture: gestureFromStr(s.gesture) } : {}),
      ...(mode === 'location' ? { placeLat, placeLng } : {}),
      records: [], signedCount: 0, active: true,
      signinUrl: sUrl, qrDataUrl: sUrl ? await qrDataUrl(sUrl) : null,
    },
  });
});

app.post('/api/teacher/signins/:id/close', auth('teacher'), async (req, res) => {
  const s = await q1('SELECT * FROM integration_signin WHERE id=?', [Number(req.params.id)]);
  if (!s) return res.status(404).json({ error: '签到不存在' });
  const own = await classOwnedBy(s.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q("UPDATE integration_signin SET status='closed', closed_at=NOW() WHERE id=?", [s.id]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: s.class_id, eventType: 'signin_close', payload: { signinId: s.id, count: (await q1('SELECT COUNT(*) AS n FROM integration_signin_record WHERE signin_id=?', [s.id])).n } });
  res.json({ ok: true });
});

app.get('/api/teacher/signins/:id', auth('teacher'), async (req, res) => {
  const s = await q1('SELECT * FROM integration_signin WHERE id=?', [Number(req.params.id)]);
  if (!s) return res.status(404).json({ error: '签到不存在' });
  const own = await classOwnedBy(s.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const records = await q(
    `SELECT r.user_id, u.name, u.email, r.signed_at, r.method, r.distance_m FROM integration_signin_record r
       JOIN users u ON u.id=r.user_id WHERE r.signin_id=? ORDER BY r.signed_at`, [s.id]);
  const mode = s.mode || 'code';
  const anomalyRows = await q("SELECT COUNT(*) AS n FROM learn_event WHERE event_type='signin_location_reject' AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.signinId'))=?", [String(s.id)]).catch(() => [{ n: 0 }]);
  const anomalyRejects = Number((anomalyRows && anomalyRows[0] && anomalyRows[0].n) || 0);
  res.json({
    signin: {
      id: s.id, title: s.title, code: s.code, status: s.status, classId: s.class_id, mode, qrDynamic: Number(s.qr_dynamic) === 1, anomalyRejects,
      durationMin: s.duration_min, createdAt: s.created_at, expiresAt: s.expires_at,
      radiusM: Number(s.radius_m || 100), placeName: s.place_name || '',
      ...(mode === 'gesture' ? { gesture: gestureFromStr(s.gesture) } : {}),
      ...(mode === 'location' ? { placeLat: s.place_lat == null ? null : Number(s.place_lat), placeLng: s.place_lng == null ? null : Number(s.place_lng) } : {}),
      active: s.status === 'open' && (dbTimeMs(s.expires_at) ?? 0) > Date.now(),
      records: records.map((r) => ({ ...r, method: r.method || 'code', distanceM: r.distance_m == null ? null : Number(r.distance_m) })),
      signedCount: records.length,
    },
  });
});

app.post('/api/teacher/classes/:id/pick', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const count = Math.min(5, Math.max(1, Number(req.body?.count || 1)));
  const members = await q('SELECT u.id, u.name, u.email FROM integration_class_member m JOIN users u ON u.id=m.user_id WHERE m.class_id=?', [classId]);
  if (!members.length) return res.status(400).json({ error: '班级里还没有学员' });
  const shuffled = [...members].sort(() => Math.random() - 0.5).slice(0, Math.min(count, members.length));
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'random_pick', payload: { picked: shuffled.map((p) => p.name) } });
  res.json({ picked: shuffled });
});

// v0.0.9：随机分组（按组数或每组人数，Fisher–Yates 洗牌后轮流分配，组间人数差不超过 1）
app.post('/api/teacher/classes/:id/groups', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const members = await q(
    `SELECT u.id, u.name FROM integration_class_member m JOIN users u ON u.id=m.user_id
      WHERE m.class_id=? ORDER BY u.id`, [classId]);
  if (members.length < 2) return res.status(400).json({ error: '班级至少需要 2 名学员才能分组' });
  let groupCount;
  let mode;
  if (req.body?.groupCount != null) {
    mode = 'count';
    groupCount = Number(req.body.groupCount);
    if (!Number.isInteger(groupCount) || groupCount < 2 || groupCount > 20) return res.status(400).json({ error: '组数需为 2–20 的整数' });
    if (groupCount > members.length) return res.status(400).json({ error: `组数不能超过学员人数（${members.length} 人）` });
  } else if (req.body?.groupSize != null) {
    mode = 'size';
    const size = Number(req.body.groupSize);
    if (!Number.isInteger(size) || size < 2 || size > 20) return res.status(400).json({ error: '每组人数需为 2–20 的整数' });
    groupCount = Math.ceil(members.length / size);
    if (groupCount > 20) return res.status(400).json({ error: '分组过多（超过 20 组），请调大每组人数' });
  } else {
    return res.status(400).json({ error: '请提供 groupCount（按组数）或 groupSize（按每组人数）' });
  }
  const shuffled = [...members];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const groups = Array.from({ length: groupCount }, (_, i) => ({ index: i + 1, name: `第 ${i + 1} 组`, members: [] }));
  shuffled.forEach((m, i) => groups[i % groupCount].members.push({ id: m.id, name: m.name }));
  const title = String(req.body?.title || '').trim().slice(0, 60) || `随机分组 · ${groupCount} 组`;
  const r = await q(
    'INSERT INTO integration_group_set (class_id, teacher_id, title, group_count, groups_json) VALUES (?,?,?,?,?)',
    [classId, req.user.uid, title, groupCount, JSON.stringify(groups)]);
  const row = await q1('SELECT * FROM integration_group_set WHERE id=?', [r.insertId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'group_create', payload: { setId: r.insertId, title, groupCount, memberCount: members.length, mode } });
  res.json({ ok: true, groupSet: groupSetShape(row) });
});

app.delete('/api/teacher/group-sets/:id', auth('teacher'), async (req, res) => {
  const row = await q1('SELECT * FROM integration_group_set WHERE id=?', [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: '分组记录不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q('DELETE FROM integration_group_set WHERE id=?', [row.id]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, eventType: 'group_delete', payload: { setId: row.id, groupCount: row.group_count } });
  res.json({ ok: true });
});

app.get('/api/teacher/events', auth('teacher'), async (req, res) => {
  const limit = Math.min(100, Number(req.query.limit || 30));
  res.json({ events: await recentEvents({ limit }) });
});

// ---- 课堂抢答（v0.0.8） ----
app.post('/api/teacher/classes/:id/rush', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const question = String(req.body?.question || '').trim().slice(0, 240);
  if (!question) return res.status(400).json({ error: '请输入抢答题目' });
  await q("UPDATE integration_rush SET status='closed', closed_at=NOW(3) WHERE class_id=? AND status='open'", [classId]);
  const r = await q('INSERT INTO integration_rush (class_id, teacher_id, question) VALUES (?,?,?)', [classId, req.user.uid, question]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'rush_create', payload: { rushId: r.insertId, question } });
  res.json({ ok: true, id: r.insertId, rush: await getRushDetail(r.insertId) });
});

app.get('/api/teacher/rush/:id', auth('teacher'), async (req, res) => {
  const rush = await getRushDetail(Number(req.params.id));
  if (!rush) return res.status(404).json({ error: '抢答不存在' });
  const own = await classOwnedBy(rush.classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  res.json({ rush });
});

app.post('/api/teacher/rush/:id/close', auth('teacher'), async (req, res) => {
  const rushId = Number(req.params.id);
  const rush = await getRushDetail(rushId);
  if (!rush) return res.status(404).json({ error: '抢答不存在' });
  const own = await classOwnedBy(rush.classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  if (rush.status === 'open') {
    await q("UPDATE integration_rush SET status='closed', closed_at=NOW(3) WHERE id=?", [rushId]);
    await addEvent({ userId: req.user.uid, role: 'teacher', classId: rush.classId, eventType: 'rush_close', payload: { rushId, question: rush.question } });
  }
  res.json({ ok: true, rush: await getRushDetail(rushId) });
});

app.delete('/api/teacher/rush/:id', auth('teacher'), async (req, res) => {
  const rushId = Number(req.params.id);
  const rush = await getRushDetail(rushId);
  if (!rush) return res.status(404).json({ error: '抢答不存在' });
  const own = await classOwnedBy(rush.classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  if (rush.respondedCount > 0) return res.status(400).json({ error: '已有学员参与抢答，不能删除' });
  await q('DELETE FROM integration_rush WHERE id=?', [rushId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: rush.classId, eventType: 'rush_delete', payload: { rushId, question: rush.question } });
  res.json({ ok: true });
});

// ---- 课堂投屏只读端（v0.0.8，凭班级码只读访问） ----
app.get('/api/screen/:classId', async (req, res) => {
  const classId = Number(req.params.classId);
  const key = String(req.query.key || '').trim().toUpperCase();
  const cls = await q1(
    `SELECT c.id, c.name, c.term, c.invite_code, au.name AS teacher_name
       FROM integration_class c LEFT JOIN admin_users au ON au.id=c.teacher_id WHERE c.id=?`, [classId]);
  if (!cls) return res.status(404).json({ error: '班级不存在' });
  if (!key || key !== String(cls.invite_code || '').toUpperCase()) return res.status(403).json({ error: '投屏口令错误' });
  const totalMembers = Number((await q1('SELECT COUNT(*) AS n FROM integration_class_member WHERE class_id=?', [classId]))?.n || 0);
  const s = await q1("SELECT * FROM integration_signin WHERE class_id=? AND status='open' AND expires_at > NOW() ORDER BY id DESC LIMIT 1", [classId]);
  let signin = null;
  if (s) {
    const recs = await q('SELECT r.user_id, u.name, r.signed_at FROM integration_signin_record r JOIN users u ON u.id=r.user_id WHERE r.signin_id=? ORDER BY r.signed_at', [s.id]);
    const mode = s.mode || 'code';
    signin = {
      id: s.id, title: s.title, code: s.code, mode, expiresAt: s.expires_at,
      signedCount: recs.length, records: recs.map((x) => ({ name: x.name, signedAt: x.signed_at })).slice(0, 30),
    };
    if (mode === 'gesture') {
      signin.gesture = gestureFromStr(s.gesture);
    } else if (mode === 'location') {
      signin.placeName = s.place_name || '课堂地点';
      signin.radiusM = Number(s.radius_m || 100);
    } else {
      const url = signinUrl(s.code);
      signin.signinUrl = url;
      signin.qrDataUrl = await qrDataUrl(url);
    }
  }
  const rushes = await listRushesWithResponses(classId, 6);
  let rush = rushes.find((r) => r.status === 'open') || rushes[0] || null;
  const polls = await listPollsWithResults(classId, null);
  let poll = polls.find((p) => p.status === 'open') || polls[0] || null;
  const qzRecent = await q("SELECT * FROM integration_quiz WHERE class_id=? AND status<>'draft' ORDER BY id DESC LIMIT 6", [classId]).catch(() => []);
  let qz = qzRecent.find((x) => x.status === 'open') || qzRecent[0] || null;
  const quizShape = async (row) => {
    if (!row) return null;
    const stats = await q1('SELECT COUNT(*) AS n, AVG(score) AS avg_score FROM integration_quiz_submission WHERE quiz_id=?', [row.id]);
    const passed = await q1('SELECT COUNT(*) AS n FROM integration_quiz_submission WHERE quiz_id=? AND score>=?', [row.id, row.pass_score]);
    return { id: row.id, title: row.title, passScore: row.pass_score, questionCount: mapQuiz(row).questionCount, submittedCount: Number(stats?.n || 0), avgScore: stats && stats.n ? Math.round(Number(stats.avg_score)) : null, passCount: Number(passed?.n || 0), status: row.status };
  };
  let quiz = await quizShape(qz);
  // E3：投屏历史场次（?hist=s:12 / r:3 / p:4 / q:5），历史签到不再展示可复用签到码与二维码
  const histKey = String(req.query.hist || '').trim();
  if (/^s:\d+$/.test(histKey)) {
    const hs = await q1('SELECT * FROM integration_signin WHERE id=? AND class_id=?', [Number(histKey.slice(2)), classId]);
    if (hs) {
      const recs = await q('SELECT r.user_id, u.name, r.signed_at FROM integration_signin_record r JOIN users u ON u.id=r.user_id WHERE r.signin_id=? ORDER BY r.signed_at', [hs.id]);
      const mode = hs.mode || 'code';
      signin = { id: hs.id, title: hs.title, code: '', mode, expiresAt: hs.expires_at, ended: true, signedCount: recs.length, records: recs.map((x) => ({ name: x.name, signedAt: x.signed_at })).slice(0, 30), gesture: mode === 'gesture' ? gestureFromStr(hs.gesture) : null, placeName: hs.place_name || '', radiusM: Number(hs.radius_m || 100) };
    }
  } else if (/^r:\d+$/.test(histKey)) {
    rush = rushes.find((x) => Number(x.id) === Number(histKey.slice(2))) || rush;
  } else if (/^p:\d+$/.test(histKey)) {
    poll = polls.find((x) => Number(x.id) === Number(histKey.slice(2))) || poll;
  } else if (/^q:\d+$/.test(histKey)) {
    const hq = await q1('SELECT * FROM integration_quiz WHERE id=? AND class_id=?', [Number(histKey.slice(2)), classId]);
    if (hq) quiz = await quizShape(hq);
  }
  const signinHists = await q("SELECT s.id, s.title, s.mode, s.created_at, (SELECT COUNT(*) FROM integration_signin_record r WHERE r.signin_id=s.id) AS signed_count FROM integration_signin s WHERE s.class_id=? ORDER BY s.id DESC LIMIT 5", [classId]).catch(() => []);
  res.json({
    className: cls.name, term: cls.term || '本学期', teacherName: cls.teacher_name || '任课教师',
    serverTime: new Date().toISOString(), totalMembers, histKey,
    history: {
      signins: signinHists.map((x) => ({ key: `s:${x.id}`, id: x.id, title: x.title || '课堂签到', mode: x.mode || 'code', createdAt: x.created_at, signedCount: Number(x.signed_count || 0) })),
      rushes: rushes.slice(0, 5).map((x) => ({ key: `r:${x.id}`, id: x.id, title: x.question || '课堂抢答', createdAt: x.createdAt, status: x.status })),
      polls: polls.slice(0, 5).map((x) => ({ key: `p:${x.id}`, id: x.id, title: x.question || '课堂投票', createdAt: x.createdAt, status: x.status })),
      quizzes: qzRecent.slice(0, 5).map((x) => ({ key: `q:${x.id}`, id: x.id, title: x.title || '随堂测验', createdAt: x.created_at, status: x.status })),
    },
    signin, rush, poll, quiz,
    discussions: await listDiscussions(classId, 4, 'student', 0),
  });
});

const { registerNotifyRoutes } = require('./notify-routes');
registerNotifyRoutes(app, { HUB_VERSION, auth, displayTeacher, ensureVapid, fs, path, q, q1, sendPushToUsers });

const { registerAiRoutes } = require('./ai-routes');
const { getAiEngineStatus, collectAiReply, runPushScheduler } = registerAiRoutes(app, { AI_ENGINE_URL, ASSISTANT_NAME, CODE_DEFAULT_LANGUAGE, CODE_DEFAULT_MEMORY_MB, CODE_DEFAULT_TIME_MS, COURSES, DEFAULT_COURSE_ID, GUIDANCE_MODES, HttpError, QUIZ_TYPES, SH_UTC_OFFSET_MIN, WRONGBOOK_TEXT_TYPES, WRONGBOOK_TYPES, WRONG_BOOK_UNCLASSIFIED, addEvent, auth, bankQuestionToExamInput, buildLearnerMemoryPrompt, buildStarterQuestions, buildStudentWrongBook, buildTutorPromptBlock, claimDedupe, classOwnedBy, codeLanguageLabel, collectKpSamples, composeKnowledgeTracing, composeLearnerMemory, composeMasteryPath, computeClassAnalytics, computeTutorSnapshot, courseOptions, createSseParser, dayjs, dbTimeMs, displayTeacher, examWindowState, getCourse, getUserProgress, inQuietHours, isAutoCodeQuestion, listClassTaskPoints, listStudentExams, mapQuestionBankRow, normalizeExamQuestions, normalizeQuestionItem, normalizeTutorConfig, parseDateTime, pool, q, q1, questionTypeCounts, quizTypeBreakdown, resolveFocus, retrieveCourseContext, retrieveResourceContextForStudent, rowToTutorConfig, safeJson, searchExternal, sendPushToUsers, shuffleCopy, skCreateExamProject, skDeleteProject, summarizeKpSamples, targetedPracticeCorrect, validateTutorConfigInput, wrongTypeLabel });

// ---- v1.2.0 扩展路由 ----
registerV12Routes(app, {
  q, q1, pool, auth, classOwnedBy, addEvent, uploadLimiter, prepareUploadedFiles, scanAttachment,
  sendCsvDownload, storageConfig, putFileObject, getFileObject, deleteFileObject, storageInfo,
  mailConfig, UPLOAD_DIR, PUBLIC_HUB_URL, SESSION_SECRET, signinQrToken, signinUrl, getCourse,
  sendPushToUsers, displayTeacher, sendMail, parseDateTime, dbTimeMs,
});

// ---- 静态前端（仅支持全新的 hash 路由入口 /）----
app.use('/api', (req, res) => res.status(404).json({ error: '接口不存在' }));
const WEB_DIR = path.join(__dirname, '..', '..', 'web');
app.use(express.static(WEB_DIR, {
  index: 'index.html',
  maxAge: 0,
  cacheControl: false,
  setHeaders(res, filePath) {
    const posix = String(filePath || '').replace(/\\/g, '/');
    if (posix.includes('/vendor/') || posix.includes('/assets/') || posix.includes('/icons/')) {
      res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
    } else {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));
app.get('/', (req, res) => res.sendFile(path.join(WEB_DIR, 'index.html')));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: '请求内容不是合法的 JSON' });
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: '请求内容过大' });
  const status = Number(err && err.status) || 500;
  if (status >= 500) console.error('[hub] error:', err);
  res.status(status).json({ error: status >= 500 ? '服务器内部错误，请稍后重试' : (err.message || '请求不正确') });
});

(async () => {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  await ensureSchema();
  const server = http.createServer(app);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[hub] integration service listening on :${PORT}`);
  });
  if (process.env.PUSH_SCHEDULER !== '0') {
    const every = Math.max(60000, Number(process.env.PUSH_SCHEDULER_INTERVAL_MS || 10 * 60 * 1000));
    setTimeout(() => { runPushScheduler().catch((e) => console.warn('[hub] push scheduler:', e.message)); }, Math.min(60000, every)).unref();
    setInterval(() => { runPushScheduler().catch((e) => console.warn('[hub] push scheduler:', e.message)); }, every).unref();
  }
  const shutdown = (signal) => {
    console.log(`[hub] received ${signal}, shutting down...`);
    server.close(async () => {
      try { await pool.end(); } catch { /* ignore */ }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
})().catch((e) => {
  console.error('[hub] start failed:', e);
  process.exit(1);
});