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
const { heuristicScan, scanAttachment, clamavInfo } = require('./virus-scan');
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
const SCHEMA_VERSION = '2';
const DEFAULT_SESSION_SECRET = 'studyflow-hub-local-secret-change-me';
dayjs.extend(utc);
const SH_UTC_OFFSET_MIN = 480; // 学习不通按北京时间展示与比较数据库时间

const PORT = Number(process.env.PORT || 9705);
const DB_NAME = process.env.DB_NAME || 'playedu';
const PLAYEDU_API = (process.env.PLAYEDU_API || 'http://127.0.0.1:9898').replace(/\/$/, '');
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
const LINKS = {
  pc: process.env.PLAYEDU_PC_URL || 'http://study.localhost:8088',
  admin: process.env.PLAYEDU_ADMIN_URL || 'http://admin.study.localhost:8088',
  h5: process.env.PLAYEDU_H5_URL || 'http://h5.study.localhost:8088',
  exam: process.env.EXAM_URL || 'http://exam.localhost:8088',
};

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
async function ensureSchema() {
  const tables = [
    `CREATE TABLE IF NOT EXISTS integration_class (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(80) NOT NULL,
      term VARCHAR(32) NOT NULL DEFAULT '',
      teacher_id INT NOT NULL,
      invite_code CHAR(6) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_invite_code (invite_code),
      KEY idx_teacher (teacher_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·班级'`,
    `CREATE TABLE IF NOT EXISTS integration_class_member (
      class_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      joined_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (class_id, user_id),
      KEY idx_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·班级成员'`,
    `CREATE TABLE IF NOT EXISTS integration_class_course (
      class_id INT UNSIGNED NOT NULL,
      course_id INT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (class_id, course_id),
      KEY idx_course (course_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·班级课程'`,
    `CREATE TABLE IF NOT EXISTS integration_task_point (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      course_id INT NOT NULL,
      source VARCHAR(32) NOT NULL DEFAULT 'playedu_hour' COMMENT 'playedu_hour / playedu_course',
      source_id INT NOT NULL,
      title VARCHAR(160) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_tp (class_id, course_id, source, source_id),
      KEY idx_class (class_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·任务点规则'`,
    `CREATE TABLE IF NOT EXISTS integration_signin (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      teacher_id INT NOT NULL,
      title VARCHAR(80) NOT NULL DEFAULT '课堂签到',
      code CHAR(6) NOT NULL,
      mode VARCHAR(16) NOT NULL DEFAULT 'code' COMMENT 'code / gesture / location',
      gesture VARCHAR(64) NOT NULL DEFAULT '' COMMENT '手势签到点序，如 0-1-4-7',
      radius_m INT NOT NULL DEFAULT 100 COMMENT '定位签到半径（米）',
      place_lat DECIMAL(10,7) NULL COMMENT '定位签到中心纬度',
      place_lng DECIMAL(10,7) NULL COMMENT '定位签到中心经度',
      place_name VARCHAR(80) NOT NULL DEFAULT '' COMMENT '定位签到地点名',
      duration_min INT NOT NULL DEFAULT 5,
      status VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open / closed',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NOT NULL,
      closed_at DATETIME NULL,
      KEY idx_class (class_id),
      KEY idx_code (code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·课堂签到'`,
    `CREATE TABLE IF NOT EXISTS integration_signin_challenge (
      token_hash CHAR(64) NOT NULL PRIMARY KEY,
      signin_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      issued_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      expires_at DATETIME(3) NOT NULL,
      used_at DATETIME(3) NULL,
      KEY idx_ch_sig (signin_id, user_id, expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·手势签到短时挑战（v1.1.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_signin_record (
      signin_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      signed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      method VARCHAR(16) NOT NULL DEFAULT 'code' COMMENT 'code / gesture / location',
      lat DECIMAL(10,7) NULL,
      lng DECIMAL(10,7) NULL,
      distance_m INT NULL,
      PRIMARY KEY (signin_id, user_id),
      KEY idx_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·签到记录'`,
    `CREATE TABLE IF NOT EXISTS integration_group_set (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      teacher_id INT NOT NULL,
      title VARCHAR(80) NOT NULL DEFAULT '随机分组',
      group_count INT NOT NULL,
      groups_json JSON NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_class (class_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·随机分组快照'`,
    `CREATE TABLE IF NOT EXISTS learn_event (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      tenant_id INT NOT NULL DEFAULT 1,
      class_id INT NULL,
      course_id INT NULL,
      user_id INT NOT NULL,
      actor_role VARCHAR(16) NOT NULL DEFAULT 'student',
      event_type VARCHAR(32) NOT NULL,
      payload JSON NULL,
      occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_course_user_time (course_id, user_id, occurred_at),
      KEY idx_event_type_time (event_type, occurred_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·统一学情事件表'`,
    `CREATE TABLE IF NOT EXISTS integration_quiz (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      course_id INT NOT NULL DEFAULT 0,
      teacher_id INT NOT NULL,
      title VARCHAR(120) NOT NULL,
      pass_score INT NOT NULL DEFAULT 60,
      max_attempts INT NOT NULL DEFAULT 1 COMMENT '最多作答次数，0 表示不限',
      shuffle_options TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 表示学员端打乱选项顺序',
      shuffle_questions TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'v1.1.0 学员端按人/按次打乱题序',
      questions JSON NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open / closed',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_class (class_id),
      KEY idx_course (course_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·随堂测验'`,
    `CREATE TABLE IF NOT EXISTS integration_quiz_submission (
      quiz_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      answers JSON NOT NULL,
      score INT NOT NULL DEFAULT 0,
      correct_count INT NOT NULL DEFAULT 0,
      total_count INT NOT NULL DEFAULT 0,
      submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (quiz_id, user_id),
      KEY idx_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·随堂测验最高分答卷'`,
    `CREATE TABLE IF NOT EXISTS integration_quiz_attempt (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      quiz_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      attempt_no INT NOT NULL DEFAULT 1,
      answers JSON NOT NULL,
      score INT NOT NULL DEFAULT 0,
      correct_count INT NOT NULL DEFAULT 0,
      total_count INT NOT NULL DEFAULT 0,
      submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_quiz_user_attempt (quiz_id, user_id, attempt_no),
      KEY idx_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·随堂测验每次作答记录（v0.0.10）'`,
    `CREATE TABLE IF NOT EXISTS integration_question (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      teacher_id INT NOT NULL,
      type VARCHAR(12) NOT NULL DEFAULT 'single' COMMENT 'single / multiple / judge',
      stem VARCHAR(300) NOT NULL,
      options JSON NOT NULL,
      answer JSON NOT NULL,
      analysis VARCHAR(500) NOT NULL DEFAULT '',
      knowledge_point VARCHAR(40) NOT NULL DEFAULT '' COMMENT '知识点（v0.0.21）',
      difficulty VARCHAR(12) NOT NULL DEFAULT 'medium' COMMENT '难度：easy / medium / hard（v0.0.30）',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_class_type (class_id, type)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·班级题库（v0.0.10）'`,
    `CREATE TABLE IF NOT EXISTS integration_homework (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      course_id INT NOT NULL DEFAULT 0,
      teacher_id INT NOT NULL,
      title VARCHAR(120) NOT NULL,
      content TEXT NULL,
      deadline DATETIME NULL,
      pass_score INT NOT NULL DEFAULT 60,
      status VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open / closed',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_class (class_id),
      KEY idx_course (course_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·作业'`,
    `CREATE TABLE IF NOT EXISTS integration_homework_submission (
      homework_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      content TEXT NOT NULL,
      submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      score INT NULL,
      comment VARCHAR(500) NULL,
      graded_at DATETIME NULL,
      PRIMARY KEY (homework_id, user_id),
      KEY idx_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·作业提交与批改'`,
    `CREATE TABLE IF NOT EXISTS integration_file (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      homework_id INT UNSIGNED NOT NULL,
      uploader_role VARCHAR(10) NOT NULL DEFAULT 'student' COMMENT 'teacher / student',
      uploader_id INT NOT NULL,
      user_id INT NULL COMMENT '学员提交附件归属学员；教师参考附件为空',
      kind VARCHAR(20) NOT NULL COMMENT 'homework_ref / homework_submission',
      original_name VARCHAR(200) NOT NULL,
      mime_type VARCHAR(100) NOT NULL DEFAULT 'application/octet-stream',
      size INT UNSIGNED NOT NULL,
      storage_name VARCHAR(80) NOT NULL,
      storage_driver VARCHAR(16) NOT NULL DEFAULT 'local' COMMENT 'local / s3（v1.1.0）',
      storage_key VARCHAR(255) NULL COMMENT '对象存储 key（v1.1.0）',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_storage_name (storage_name),
      KEY idx_hw_kind (homework_id, kind),
      KEY idx_hw_user (homework_id, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·作业附件元数据（v0.0.11）'`,
    `CREATE TABLE IF NOT EXISTS integration_poll (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      teacher_id INT NOT NULL,
      question VARCHAR(200) NOT NULL,
      options JSON NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open / closed',
      anonymous TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 表示匿名投票',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_class (class_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·课堂投票'`,
    `CREATE TABLE IF NOT EXISTS integration_poll_vote (
      poll_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      option_index INT NOT NULL,
      voted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (poll_id, user_id),
      KEY idx_option (poll_id, option_index)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·投票记录'`,
    `CREATE TABLE IF NOT EXISTS integration_discussion (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      author_role VARCHAR(16) NOT NULL DEFAULT 'student' COMMENT 'teacher / student',
      title VARCHAR(160) NOT NULL,
      content TEXT NULL,
      pinned TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 表示置顶',
      essence TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 表示精华',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_class (class_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·主题讨论'`,
    `CREATE TABLE IF NOT EXISTS integration_discussion_reply (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      discussion_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      author_role VARCHAR(16) NOT NULL DEFAULT 'student' COMMENT 'teacher / student',
      content TEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_discussion (discussion_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·讨论回复'`,
    `CREATE TABLE IF NOT EXISTS integration_discussion_like (
      discussion_id INT UNSIGNED NOT NULL,
      liker_role VARCHAR(16) NOT NULL DEFAULT 'student' COMMENT 'student / teacher',
      user_id INT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (discussion_id, liker_role, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·讨论点赞'`,
    `CREATE TABLE IF NOT EXISTS integration_rush (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      teacher_id INT NOT NULL,
      question VARCHAR(240) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open / closed',
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      closed_at DATETIME(3) NULL,
      KEY idx_class (class_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·课堂抢答'`,
    `CREATE TABLE IF NOT EXISTS integration_rush_response (
      rush_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      rank_no INT NOT NULL,
      responded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (rush_id, user_id),
      UNIQUE KEY uk_rank (rush_id, rank_no)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·抢答记录'`,
    `CREATE TABLE IF NOT EXISTS integration_exam (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      course_id INT NOT NULL DEFAULT 0,
      teacher_id INT NOT NULL,
      title VARCHAR(120) NOT NULL,
      description TEXT NULL,
      project_id VARCHAR(32) NULL COMMENT 'SurveyKing 项目 ID（全主观题考试为空）',
      questions JSON NOT NULL COMMENT '题目快照（含正确答案，仅服务端与教师端可见）',
      question_count INT NOT NULL DEFAULT 0,
      total_score DECIMAL(7,2) NOT NULL DEFAULT 0,
      pass_score DECIMAL(7,2) NOT NULL DEFAULT 60,
      max_attempts INT NOT NULL DEFAULT 1 COMMENT '最多作答次数，0 表示不限',
      shuffle_options TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 表示学员端打乱选项顺序',
      bank_draw_count INT NOT NULL DEFAULT 0 COMMENT 'v0.0.19 建卷时从班级题库随机抽取的题数',
      duration_min INT NOT NULL DEFAULT 0 COMMENT '0 表示不限时',
      start_at DATETIME NULL,
      end_at DATETIME NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'draft' COMMENT 'draft / published / closed',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uk_project (project_id),
      KEY idx_class (class_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·正式考试（绑定 SurveyKing 项目）'`,
    `CREATE TABLE IF NOT EXISTS integration_exam_attempt (
      exam_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      attempt_no INT NOT NULL DEFAULT 1 COMMENT '当前第几次作答',
      started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NULL,
      switch_count INT NOT NULL DEFAULT 0 COMMENT '切屏 / 离开页面次数',
      PRIMARY KEY (exam_id, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·考试作答计时'`,
    `CREATE TABLE IF NOT EXISTS integration_exam_submission (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      exam_id INT UNSIGNED NOT NULL,
      attempt_no INT NOT NULL DEFAULT 1 COMMENT '第几次作答',
      class_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      answer_id VARCHAR(64) NULL COMMENT 'SurveyKing 答卷 ID',
      score DECIMAL(7,2) NOT NULL DEFAULT 0,
      total_score DECIMAL(7,2) NOT NULL DEFAULT 0,
      passed TINYINT(1) NOT NULL DEFAULT 0,
      answers_json JSON NOT NULL,
      detail_json JSON NULL COMMENT '逐题得分（客观题来自 SurveyKing，主观题来自人工阅卷）',
      code_results_json JSON NULL COMMENT 'v0.0.28 编程题代码沙箱逐题评测结果（仅状态与通过数）',
      objective_score DECIMAL(7,2) NOT NULL DEFAULT 0 COMMENT '客观题得分',
      subjective_score DECIMAL(7,2) NOT NULL DEFAULT 0 COMMENT '主观题得分',
      pending_grade TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 表示含主观题待人工阅卷',
      graded_at DATETIME NULL,
      graded_by INT NULL,
      switch_count INT NOT NULL DEFAULT 0 COMMENT '切屏 / 离开页面次数',
      duration_sec INT NULL,
      submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_exam_user_attempt (exam_id, user_id, attempt_no),
      KEY idx_user (user_id),
      KEY idx_class (class_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·考试作答记录（每次作答一行，取最高分）'`,
    `CREATE TABLE IF NOT EXISTS integration_ai_conversation (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      user_role VARCHAR(16) NOT NULL DEFAULT 'student',
      title VARCHAR(120) NOT NULL DEFAULT '新的对话',
      class_id INT UNSIGNED NULL COMMENT '回答聚焦的班级，空表示全部班级',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_ai_conv_owner (user_role, user_id, updated_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·AI 助手会话（v0.0.13）'`,
    `CREATE TABLE IF NOT EXISTS integration_ai_message (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      conversation_id INT UNSIGNED NOT NULL,
      role VARCHAR(16) NOT NULL COMMENT 'user / assistant',
      content MEDIUMTEXT NOT NULL,
      meta JSON NULL COMMENT '模型、Mock 模式、是否中止等元信息',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_ai_msg_conv (conversation_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·AI 助手消息（v0.0.13）'`,
    `CREATE TABLE IF NOT EXISTS integration_reminder (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      student_id INT NOT NULL,
      teacher_id INT NOT NULL,
      message VARCHAR(500) NOT NULL,
      read_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_rem_student (student_id, read_at, created_at),
      KEY idx_rem_class (class_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·学情提醒（v0.0.14）'`,
    `CREATE TABLE IF NOT EXISTS integration_ai_action (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      conversation_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      user_role VARCHAR(16) NOT NULL DEFAULT 'teacher',
      class_id INT UNSIGNED NOT NULL,
      action_type VARCHAR(32) NOT NULL COMMENT 'remind_students / grade_homework_batch / create_quiz_draft / create_exam_draft',
      summary VARCHAR(500) NOT NULL,
      details_json JSON NULL,
      payload_json JSON NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT 'pending / executing / executed / cancelled / failed / expired',
      result_json JSON NULL,
      expires_at DATETIME NOT NULL,
      executed_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_ai_action_conv (conversation_id, id),
      KEY idx_ai_action_owner (user_role, user_id, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·AI 教师动作提案（v0.0.16，须二次确认才执行）'`,
    `CREATE TABLE IF NOT EXISTS integration_wrong_mastery (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      question_hash CHAR(40) NOT NULL COMMENT '错题去重键的 SHA-1',
      mastered TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 表示已掌握',
      mastered_at DATETIME(3) NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uk_wrong_user_hash (user_id, question_hash),
      KEY idx_wrong_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·学员错题掌握状态（v0.0.21）'`,
    `CREATE TABLE IF NOT EXISTS integration_wrong_practice (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      title VARCHAR(120) NOT NULL DEFAULT '',
      question_count INT NOT NULL DEFAULT 0,
      questions_json JSON NOT NULL,
      answers_json JSON NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open / submitted',
      score INT NULL,
      correct_count INT NULL,
      submitted_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_wp_user (user_id, created_at),
      KEY idx_wp_user_status (user_id, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·学员错题重练卷（v0.0.22）'`,
    `CREATE TABLE IF NOT EXISTS integration_wrong_removal (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      question_hash CHAR(40) NOT NULL COMMENT '错题去重键的 SHA-1',
      removed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      UNIQUE KEY uk_wrong_removal_user_hash (user_id, question_hash),
      KEY idx_wrong_removal_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·学员手动移出错题本记录（v0.0.23）'`,
    `CREATE TABLE IF NOT EXISTS integration_class_recap (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      teacher_id INT NOT NULL,
      title VARCHAR(160) NOT NULL,
      summary_json JSON NOT NULL,
      text MEDIUMTEXT NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'draft',
      published_at DATETIME NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_recap_class (class_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·课堂 AI 复盘（v0.30.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_live_recording (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      room_id INT UNSIGNED NULL,
      class_id INT UNSIGNED NOT NULL,
      stream_key VARCHAR(80) NOT NULL DEFAULT '',
      title VARCHAR(160) NOT NULL DEFAULT '',
      replay_url VARCHAR(600) NOT NULL DEFAULT '',
      file_size BIGINT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'ready',
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_rec_class (class_id, id),
      KEY idx_rec_stream (stream_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·直播回放索引（v0.30.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_exam_settings (
      exam_id INT UNSIGNED NOT NULL PRIMARY KEY,
      auto_submit_switch INT NOT NULL DEFAULT 0 COMMENT '切屏达到 N 次自动交卷，0=仅记录',
      shuffle_questions TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'v0.29.0 按学员/按次打乱题序',
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·考试防作弊设置（v0.29.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_exam_integrity_event (
      exam_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      event_type VARCHAR(24) NOT NULL,
      count INT NOT NULL DEFAULT 0,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (exam_id, user_id, event_type)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·考试完整性事件计数（v0.29.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_targeted_practice (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      knowledge_point VARCHAR(60) NOT NULL DEFAULT '',
      title VARCHAR(160) NOT NULL DEFAULT '',
      source VARCHAR(24) NOT NULL DEFAULT 'bank',
      questions_json JSON NOT NULL,
      answers_json JSON NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'open',
      score INT NULL,
      correct_count INT NULL,
      submitted_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_tp_user (user_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·AI 针对性练习（v0.28.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_ai_favorite (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      conversation_id INT UNSIGNED NULL,
      message_id INT UNSIGNED NULL,
      title VARCHAR(160) NOT NULL DEFAULT '',
      content MEDIUMTEXT NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_fav_user (user_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·AI 回答收藏笔记（v0.28.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_resource_text (
      resource_id INT UNSIGNED NOT NULL PRIMARY KEY,
      status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT 'ok / failed / pending',
      engine VARCHAR(32) NOT NULL DEFAULT '',
      text MEDIUMTEXT NULL,
      error VARCHAR(500) NOT NULL DEFAULT '',
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·课程资料抽取文本（v0.28.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_study_plan_check (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      item_key VARCHAR(120) NOT NULL,
      day_key CHAR(10) NOT NULL,
      done_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_plan_user_item_day (user_id, item_key, day_key),
      KEY idx_plan_user_day (user_id, day_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·今日学习计划完成勾选（v0.27.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_memory_snapshot (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      class_id INT NOT NULL DEFAULT 0,
      fingerprint CHAR(40) NOT NULL,
      summary_json JSON NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_mem_snap_user (user_id, class_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·导师记忆变化快照（v0.27.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_class_resource (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      uploader_id INT NOT NULL,
      title VARCHAR(200) NOT NULL,
      original_name VARCHAR(200) NOT NULL,
      mime_type VARCHAR(100) NOT NULL DEFAULT 'application/octet-stream',
      size INT UNSIGNED NOT NULL DEFAULT 0,
      storage_name VARCHAR(80) NOT NULL,
      public_token CHAR(32) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_resource_storage (storage_name),
      UNIQUE KEY uk_resource_token (public_token),
      KEY idx_resource_class (class_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·班级课程资料（v0.4.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_announcement (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      teacher_id INT NOT NULL,
      title VARCHAR(120) NOT NULL,
      content TEXT NOT NULL,
      pinned TINYINT NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_ann_class (class_id, pinned, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·班级课程通知（v0.4.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_announcement_read (
      announcement_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      read_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (announcement_id, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·课程通知已读（v0.4.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_live_room (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      teacher_id INT NOT NULL,
      title VARCHAR(120) NOT NULL DEFAULT '课堂直播',
      stream_key VARCHAR(40) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'active',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      ended_at DATETIME NULL,
      UNIQUE KEY uk_live_stream (stream_key),
      KEY idx_live_class (class_id, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·班级直播课堂（v0.4.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_chat_message (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      sender_role VARCHAR(16) NOT NULL,
      sender_id INT NOT NULL,
      content VARCHAR(1000) NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_chat_class (class_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·班级群聊消息（v0.5.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_chat_read (
      class_id INT UNSIGNED NOT NULL,
      user_role VARCHAR(16) NOT NULL,
      user_id INT NOT NULL,
      last_read_id INT UNSIGNED NOT NULL DEFAULT 0,
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (class_id, user_role, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·班级群聊已读游标（v0.5.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_builtin_progress (
      user_id INT NOT NULL,
      course_id VARCHAR(64) NOT NULL,
      progress_json MEDIUMTEXT NOT NULL,
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (user_id, course_id),
      KEY idx_builtin_course (course_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·内置课程学习进度（v0.7.0，同步自学员本地进度）'`,
    `CREATE TABLE IF NOT EXISTS integration_ai_teaching_config (
      class_id INT UNSIGNED NOT NULL PRIMARY KEY,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      course_id VARCHAR(64) NOT NULL DEFAULT 'deep-learning',
      guidance_mode VARCHAR(20) NOT NULL DEFAULT 'socratic',
      persona VARCHAR(40) NOT NULL DEFAULT '耐心助教',
      custom_prompt VARCHAR(800) NOT NULL DEFAULT '',
      welcome_message VARCHAR(240) NOT NULL DEFAULT '',
      starter_questions_json TEXT NULL,
      updated_by INT NULL,
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·教师为班级配置的 AI 学习导师（v0.11.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_course_block (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      course_id VARCHAR(64) NOT NULL,
      lesson_idx INT NOT NULL,
      block_type VARCHAR(24) NOT NULL DEFAULT 'paragraph',
      position INT NOT NULL DEFAULT 0,
      content_json JSON NOT NULL,
      updated_by INT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_course_lesson (course_id, lesson_idx),
      KEY idx_updated_by (updated_by)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·教师课程补充块（v0.23.0，原创块结构）'`,
    `CREATE TABLE IF NOT EXISTS integration_course_block_version (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      course_id VARCHAR(64) NOT NULL,
      lesson_idx INT NOT NULL,
      version_no INT NOT NULL,
      blocks_json JSON NOT NULL,
      note VARCHAR(200) NOT NULL DEFAULT '',
      published TINYINT(1) NOT NULL DEFAULT 1,
      created_by INT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_course_lesson_ver (course_id, lesson_idx, version_no),
      KEY idx_created_by (created_by)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·教师课程块版本历史（v0.23.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_whiteboard (
      class_id INT UNSIGNED NOT NULL PRIMARY KEY,
      strokes_json MEDIUMTEXT NOT NULL,
      updated_by INT NOT NULL,
      updated_by_role VARCHAR(16) NOT NULL DEFAULT 'teacher',
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·课堂共享白板（v0.23.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_hand_raise (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      note VARCHAR(120) NOT NULL DEFAULT '',
      status VARCHAR(16) NOT NULL DEFAULT 'raised' COMMENT 'raised / handled / lowered',
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      handled_by INT NULL,
      handled_at DATETIME(3) NULL,
      KEY idx_class_status (class_id, status),
      KEY idx_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·课堂举手队列（v0.23.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_competition (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      teacher_id INT NOT NULL,
      quiz_id INT UNSIGNED NOT NULL DEFAULT 0,
      title VARCHAR(120) NOT NULL,
      questions_json JSON NOT NULL,
      question_count INT NOT NULL DEFAULT 0,
      seconds_per_q INT NOT NULL DEFAULT 20,
      status VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open / closed',
      started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      ended_at DATETIME(3) NULL,
      KEY idx_class (class_id),
      KEY idx_teacher (teacher_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·课堂知识竞赛（v0.23.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_competition_answer (
      competition_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      question_idx INT NOT NULL,
      option_idx INT NOT NULL,
      correct TINYINT(1) NOT NULL DEFAULT 0,
      elapsed_ms INT NOT NULL DEFAULT 0,
      score INT NOT NULL DEFAULT 0,
      answered_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (competition_id, user_id, question_idx),
      KEY idx_comp_user (competition_id, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·课堂知识竞赛作答（v0.23.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_breakout (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      teacher_id INT NOT NULL,
      group_set_id INT UNSIGNED NOT NULL DEFAULT 0,
      title VARCHAR(120) NOT NULL,
      topic VARCHAR(500) NOT NULL DEFAULT '',
      duration_min INT NOT NULL DEFAULT 10,
      groups_json JSON NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open / closed',
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      closed_at DATETIME(3) NULL,
      KEY idx_class_status (class_id, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·课堂分组讨论室（v0.24.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_breakout_message (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      breakout_id INT UNSIGNED NOT NULL,
      group_index INT NOT NULL,
      user_id INT NOT NULL,
      user_role VARCHAR(16) NOT NULL DEFAULT 'student',
      content VARCHAR(500) NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_breakout_group (breakout_id, group_index, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·分组讨论组内消息（v0.24.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_homework_submission_history (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      homework_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      content MEDIUMTEXT NOT NULL,
      attachments_json TEXT NULL,
      submitted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_hwh (homework_id, user_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·作业多次提交历史（v0.31.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_push_config (
      k VARCHAR(64) NOT NULL PRIMARY KEY,
      v TEXT NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·Web Push VAPID 配置（v1.1.0，不入代码仓）'`,
    `CREATE TABLE IF NOT EXISTS integration_push_subscription (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      role VARCHAR(16) NOT NULL DEFAULT 'student',
      endpoint_hash CHAR(64) NOT NULL,
      endpoint VARCHAR(600) NOT NULL,
      p256dh VARCHAR(255) NOT NULL,
      auth VARCHAR(128) NOT NULL,
      user_agent VARCHAR(255) NOT NULL DEFAULT '',
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      last_seen_at DATETIME(3) NULL,
      UNIQUE KEY uk_push_endpoint (endpoint_hash),
      KEY idx_push_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·Web Push 浏览器订阅（v1.1.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_notification_pref (
      user_id INT NOT NULL PRIMARY KEY,
      push_enabled TINYINT(1) NOT NULL DEFAULT 1,
      quiet_enabled TINYINT(1) NOT NULL DEFAULT 1,
      quiet_start SMALLINT NOT NULL DEFAULT 22,
      quiet_end SMALLINT NOT NULL DEFAULT 8,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·通知偏好与免打扰（v1.1.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_notification_state (
      user_id INT NOT NULL,
      notif_key VARCHAR(64) NOT NULL,
      read_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (user_id, notif_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·通知中心已读状态（v1.1.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_push_log (
      dedupe_key VARCHAR(180) NOT NULL PRIMARY KEY,
      sent_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·Web Push 去重日志（v1.1.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_password_reset (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      role VARCHAR(16) NOT NULL DEFAULT 'student',
      user_id INT NOT NULL,
      email VARCHAR(80) NOT NULL,
      token_hash CHAR(64) NOT NULL,
      expires_at DATETIME NOT NULL,
      used_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_pr_token (token_hash),
      KEY idx_pr_user (role, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·密码找回令牌（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_teacher_invite (
      code VARCHAR(16) NOT NULL PRIMARY KEY,
      created_by INT NOT NULL,
      note VARCHAR(120) NOT NULL DEFAULT '',
      expires_at DATETIME NULL,
      used_by INT NULL,
      used_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·教师邀请码（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_department (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(80) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_dept_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·院系（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_user_meta (
      role VARCHAR(16) NOT NULL,
      user_id INT NOT NULL,
      department_id INT UNSIGNED NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (role, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·用户扩展信息（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_audit_log (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      actor_id INT NOT NULL,
      actor_role VARCHAR(16) NOT NULL DEFAULT 'teacher',
      action VARCHAR(64) NOT NULL,
      target_type VARCHAR(32) NOT NULL DEFAULT '',
      target_id VARCHAR(64) NOT NULL DEFAULT '',
      detail_json TEXT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_audit_time (created_at),
      KEY idx_audit_action (action)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·审计日志（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_teacher_course (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      title VARCHAR(120) NOT NULL,
      subtitle VARCHAR(200) NOT NULL DEFAULT '',
      description TEXT NULL,
      category VARCHAR(40) NOT NULL DEFAULT '机器学习',
      cover_color VARCHAR(20) NOT NULL DEFAULT '#155e75',
      created_by INT NOT NULL,
      published TINYINT(1) NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_tc_class (class_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·教师自建课程（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_teacher_chapter (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      course_id INT UNSIGNED NOT NULL,
      title VARCHAR(120) NOT NULL,
      sort INT NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_ch_course (course_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·自建课程章节（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_teacher_lesson (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      course_id INT UNSIGNED NOT NULL,
      chapter_id INT UNSIGNED NOT NULL,
      title VARCHAR(160) NOT NULL,
      content MEDIUMTEXT NULL,
      video_url VARCHAR(500) NOT NULL DEFAULT '',
      video_driver VARCHAR(16) NULL,
      video_key VARCHAR(255) NULL,
      video_original VARCHAR(200) NULL,
      video_size BIGINT UNSIGNED NULL,
      subtitle_text MEDIUMTEXT NULL,
      duration_min INT NOT NULL DEFAULT 0,
      sort INT NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_lesson_course (course_id),
      KEY idx_lesson_chapter (chapter_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·自建课程课时（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_course_question (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      course_id VARCHAR(64) NOT NULL,
      lesson_idx INT NOT NULL DEFAULT 0,
      user_id INT NOT NULL,
      user_name VARCHAR(60) NOT NULL DEFAULT '',
      content VARCHAR(1000) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_cq_course (course_id, lesson_idx)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·课程问答（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_course_answer (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      question_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      user_name VARCHAR(60) NOT NULL DEFAULT '',
      is_teacher TINYINT(1) NOT NULL DEFAULT 0,
      content VARCHAR(1500) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_ca_q (question_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·课程问答回复（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_lesson_note (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      course_id VARCHAR(64) NOT NULL,
      lesson_idx INT NOT NULL DEFAULT 0,
      quote VARCHAR(500) NOT NULL DEFAULT '',
      note VARCHAR(1000) NOT NULL DEFAULT '',
      color VARCHAR(16) NOT NULL DEFAULT 'yellow',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_ln_user_course (user_id, course_id, lesson_idx)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·内置课笔记与高亮（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_study_time (
      user_id INT NOT NULL,
      course_id VARCHAR(64) NOT NULL,
      lesson_idx INT NOT NULL DEFAULT 0,
      seconds INT UNSIGNED NOT NULL DEFAULT 0,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, course_id, lesson_idx)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·学习时长（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_certificate (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      code CHAR(16) NOT NULL,
      user_id INT NOT NULL,
      course_id VARCHAR(64) NOT NULL,
      user_name VARCHAR(60) NOT NULL,
      course_title VARCHAR(160) NOT NULL,
      issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_cert_code (code),
      UNIQUE KEY uk_cert_user_course (user_id, course_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·结课证书（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_class_group (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      name VARCHAR(60) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_group_name (class_id, name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·持久分组（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_class_group_member (
      group_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      PRIMARY KEY (group_id, user_id),
      KEY idx_gm_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·分组作业成员（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_homework_extension (
      homework_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      deadline DATETIME NOT NULL,
      reason VARCHAR(200) NOT NULL DEFAULT '',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (homework_id, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·作业按人延期（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_homework_review (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      homework_id INT UNSIGNED NOT NULL,
      target_user_id INT NOT NULL,
      reviewer_id INT NOT NULL,
      mode VARCHAR(10) NOT NULL DEFAULT 'peer',
      scores_json JSON NULL,
      comment VARCHAR(1000) NOT NULL DEFAULT '',
      total_score INT NULL,
      submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_review (homework_id, target_user_id, reviewer_id, mode)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·作业互评与自评（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_live_message (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      room_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      user_role VARCHAR(16) NOT NULL DEFAULT 'student',
      user_name VARCHAR(60) NOT NULL DEFAULT '',
      content VARCHAR(1000) NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_lm_room (room_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·直播聊天（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_live_attendance (
      room_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      user_role VARCHAR(16) NOT NULL DEFAULT 'student',
      first_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      seconds INT UNSIGNED NOT NULL DEFAULT 0,
      PRIMARY KEY (room_id, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·直播观看时长（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_live_question (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      room_id INT UNSIGNED NOT NULL,
      teacher_id INT NOT NULL,
      question VARCHAR(300) NOT NULL,
      options_json JSON NOT NULL,
      answer_idx TINYINT NOT NULL DEFAULT 0,
      status VARCHAR(12) NOT NULL DEFAULT 'open',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_lq_room (room_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·直播答题（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_live_answer (
      question_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      option_idx TINYINT NOT NULL,
      answered_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (question_id, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·直播答题作答（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_direct_message (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      from_role VARCHAR(16) NOT NULL,
      from_id INT NOT NULL,
      to_role VARCHAR(16) NOT NULL,
      to_id INT NOT NULL,
      content VARCHAR(2000) NOT NULL DEFAULT '',
      attachment_id INT UNSIGNED NULL,
      read_at DATETIME NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_dm_to (to_role, to_id, id),
      KEY idx_dm_from (from_role, from_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·私信（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_ai_usage (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      user_role VARCHAR(16) NOT NULL DEFAULT 'student',
      conversation_id INT NULL,
      model VARCHAR(100) NOT NULL DEFAULT '',
      prompt_chars INT NOT NULL DEFAULT 0,
      completion_chars INT NOT NULL DEFAULT 0,
      est_tokens INT NOT NULL DEFAULT 0,
      est_cost_usd DECIMAL(12,6) NOT NULL DEFAULT 0,
      latency_ms INT NOT NULL DEFAULT 0,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_aiu_time (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·AI 用量与成本估算（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_teacher_lesson_progress (
      user_id INT NOT NULL,
      lesson_id INT UNSIGNED NOT NULL,
      course_id INT UNSIGNED NOT NULL,
      done TINYINT(1) NOT NULL DEFAULT 0,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, lesson_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·自建课程学习进度（v1.2.0）'`,
    `CREATE TABLE IF NOT EXISTS integration_schema_meta (
      k VARCHAR(32) NOT NULL PRIMARY KEY,
      v VARCHAR(64) NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·数据结构版本（仅支持全新结构）'`,
  ];
  const tableNames = (await q(
    'SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (?,?)',
    ['integration_class', 'integration_schema_meta'])).map((x) => x.t);
  if (tableNames.includes('integration_class') && !tableNames.includes('integration_schema_meta')) {
    throw new Error('检测到旧版 integration_* 数据表结构（无 integration_schema_meta）；本项目已放弃旧库兼容，请先备份并清空 integration_* 与 learn_event 表后重新启动');
  }
  for (const sql of tables) await pool.query(sql);
  const rubricCol = await q1("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='integration_homework' AND COLUMN_NAME='rubric_json'");
  if (!rubricCol || !Number(rubricCol.n)) await pool.query('ALTER TABLE integration_homework ADD COLUMN rubric_json TEXT NULL');
  const quizShuffleCol = await q1("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='integration_quiz' AND COLUMN_NAME='shuffle_questions'");
  if (!quizShuffleCol || !Number(quizShuffleCol.n)) await pool.query('ALTER TABLE integration_quiz ADD COLUMN shuffle_questions TINYINT(1) NOT NULL DEFAULT 0');
  const ensureCol = async (table, colName, ddl) => {
    const c = await q1("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?", [table, colName]);
    if (!c || !Number(c.n)) await pool.query(ddl);
  };
  for (const [table, colName, ddl] of [
    ['integration_file','storage_driver', "ALTER TABLE integration_file ADD COLUMN storage_driver VARCHAR(16) NOT NULL DEFAULT 'local'"],
    ['integration_file','storage_key', 'ALTER TABLE integration_file ADD COLUMN storage_key VARCHAR(255) NULL'],
    ['integration_builtin_progress','revision', 'ALTER TABLE integration_builtin_progress ADD COLUMN revision BIGINT NOT NULL DEFAULT 0'],
    ['integration_class','grade_weights_json', 'ALTER TABLE integration_class ADD COLUMN grade_weights_json TEXT NULL'],
    ['integration_class','department_id', 'ALTER TABLE integration_class ADD COLUMN department_id INT UNSIGNED NULL'],
    ['integration_class_resource','storage_driver', "ALTER TABLE integration_class_resource ADD COLUMN storage_driver VARCHAR(16) NOT NULL DEFAULT 'local'"],
    ['integration_class_resource','storage_key', 'ALTER TABLE integration_class_resource ADD COLUMN storage_key VARCHAR(255) NULL'],
    ['integration_homework','group_mode', 'ALTER TABLE integration_homework ADD COLUMN group_mode TINYINT(1) NOT NULL DEFAULT 0'],
    ['integration_homework','late_policy', "ALTER TABLE integration_homework ADD COLUMN late_policy VARCHAR(16) NOT NULL DEFAULT 'allow'"],
    ['integration_homework_submission','group_id', 'ALTER TABLE integration_homework_submission ADD COLUMN group_id INT UNSIGNED NULL'],
    ['integration_homework_submission','late', 'ALTER TABLE integration_homework_submission ADD COLUMN late TINYINT(1) NOT NULL DEFAULT 0'],
    ['integration_homework_submission','annotations_json', 'ALTER TABLE integration_homework_submission ADD COLUMN annotations_json TEXT NULL'],
    ['integration_homework_submission','rubric_scores_json', 'ALTER TABLE integration_homework_submission ADD COLUMN rubric_scores_json TEXT NULL'],
    ['integration_signin','qr_dynamic', 'ALTER TABLE integration_signin ADD COLUMN qr_dynamic TINYINT(1) NOT NULL DEFAULT 0'],
    ['integration_signin_record','status', "ALTER TABLE integration_signin_record ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'on_time'"],
    ['integration_signin_record','remark', "ALTER TABLE integration_signin_record ADD COLUMN remark VARCHAR(200) NOT NULL DEFAULT ''"],
    ['integration_signin_record','photo_driver', 'ALTER TABLE integration_signin_record ADD COLUMN photo_driver VARCHAR(16) NULL'],
    ['integration_signin_record','photo_key', 'ALTER TABLE integration_signin_record ADD COLUMN photo_key VARCHAR(255) NULL'],
    ['integration_signin_record','source', "ALTER TABLE integration_signin_record ADD COLUMN source VARCHAR(16) NOT NULL DEFAULT 'self'"],
    ['integration_notification_pref','email_enabled', 'ALTER TABLE integration_notification_pref ADD COLUMN email_enabled TINYINT(1) NOT NULL DEFAULT 0'],
    ['integration_teacher_course','category', "ALTER TABLE integration_teacher_course ADD COLUMN category VARCHAR(40) NOT NULL DEFAULT '机器学习'"],
    ['integration_teacher_course','cover_color', "ALTER TABLE integration_teacher_course ADD COLUMN cover_color VARCHAR(20) NOT NULL DEFAULT '#155e75'"],
    ['integration_teacher_lesson','subtitle_text', 'ALTER TABLE integration_teacher_lesson ADD COLUMN subtitle_text MEDIUMTEXT NULL'],
    ['integration_direct_message','attachment_name', 'ALTER TABLE integration_direct_message ADD COLUMN attachment_name VARCHAR(200) NULL'],
    ['integration_direct_message','attachment_mime', 'ALTER TABLE integration_direct_message ADD COLUMN attachment_mime VARCHAR(100) NULL'],
    ['integration_direct_message','attachment_size', 'ALTER TABLE integration_direct_message ADD COLUMN attachment_size INT UNSIGNED NULL'],
    ['integration_direct_message','attachment_driver', 'ALTER TABLE integration_direct_message ADD COLUMN attachment_driver VARCHAR(16) NULL'],
    ['integration_direct_message','attachment_key', 'ALTER TABLE integration_direct_message ADD COLUMN attachment_key VARCHAR(255) NULL'],
    ['integration_direct_message','attachment_storage_name', 'ALTER TABLE integration_direct_message ADD COLUMN attachment_storage_name VARCHAR(80) NULL'],
  ]) await ensureCol(table, colName, ddl);
  const meta = await q1("SELECT v FROM integration_schema_meta WHERE k='schema_version'");
  if (!meta) {
    await q("INSERT INTO integration_schema_meta (k, v) VALUES ('schema_version', ?)", [SCHEMA_VERSION]);
  } else if (!['1', String(SCHEMA_VERSION)].includes(String(meta.v))) {
    throw new Error(`数据库结构版本 ${meta.v} 与新版本 ${SCHEMA_VERSION} 不一致；请先备份并手工迁移`);
  } else if (String(meta.v) !== String(SCHEMA_VERSION)) {
    await q("UPDATE integration_schema_meta SET v=? WHERE k='schema_version'", [SCHEMA_VERSION]);
  }
}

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

// ---------------------------------------------------------------------------
// 会话（标准 HS256 JWT + HttpOnly Cookie，独立于 PlayEdu 的 sa-token）
// ---------------------------------------------------------------------------
const SESSION_ISSUER = 'studyflow-hub';
function signSession(user) {
  return jwt.sign(
    { uid: user.id, role: user.role, name: user.name, email: user.email },
    SESSION_SECRET,
    { algorithm: 'HS256', expiresIn: '7d', issuer: SESSION_ISSUER },
  );
}
function verifySession(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, SESSION_SECRET, { algorithms: ['HS256'], issuer: SESSION_ISSUER });
    return payload && typeof payload === 'object' ? payload : null;
  } catch {
    return null;
  }
}
function parseCookies(req) {
  return cookie.parse(req.headers.cookie || '');
}
function setSessionCookie(res, user, req) {
  const token = signSession(user);
  const secure = !!(req && (req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https')) || process.env.NODE_ENV === 'production';
  res.setHeader('Set-Cookie', cookie.serialize('hub_session', token, { maxAge: 7 * 86400, path: '/', httpOnly: true, sameSite: 'lax', ...(secure ? { secure: true } : {}) }));
}
function clearSessionCookie(res, req) {
  const secure = !!(req && (req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https')) || process.env.NODE_ENV === 'production';
  res.setHeader('Set-Cookie', cookie.serialize('hub_session', '', { maxAge: 0, path: '/', httpOnly: true, sameSite: 'lax', ...(secure ? { secure: true } : {}) }));
}
function auth(role) {
  return (req, res, next) => {
    const s = verifySession(parseCookies(req).hub_session);
    if (!s) return res.status(401).json({ error: '未登录或登录已过期' });
    if (role && s.role !== role) return res.status(403).json({ error: '没有权限执行此操作' });
    req.user = s;
    next();
  };
}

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

// ---- v0.0.10 随堂测验 2.0：多题型 / 题库 / 选项乱序 / 多次作答取最高分 ----
const QUIZ_TYPES = new Set(['single', 'multiple', 'judge', 'fill', 'calc']);
const QUIZ_TYPE_LABEL = { single: '单选题', multiple: '多选题', judge: '判断题', fill: '填空题', calc: '计算题' };
const WRONGBOOK_TYPES = new Set(['single', 'multiple', 'judge']);
const WRONGBOOK_TEXT_TYPES = new Set(['fill', 'calc', 'code']);
const WRONGBOOK_ALL_TYPES = new Set(['single', 'multiple', 'judge', 'fill', 'calc', 'code']);
// v0.0.24 正式考试与班级题库新增：填空 / 计算（本地自动判分）、编程（教师人工阅卷）
const QUESTION_TYPES = new Set(['single', 'multiple', 'judge', 'fill', 'calc', 'code']);
const QUESTION_TYPE_LABEL = { single: '单选题', multiple: '多选题', judge: '判断题', fill: '填空题', calc: '计算题', code: '编程题', subjective: '简答题' };
const EXAM_SK_TYPES = new Set(['single', 'multiple', 'judge']);
const EXAM_LOCAL_AUTO_TYPES = new Set(['fill', 'calc']);
const EXAM_MANUAL_TYPES = new Set(['subjective']);
const CALC_DEFAULT_TOLERANCE = 0.01;
// v0.0.30 题库难度：easy / medium / hard（旧题默认 medium）
const DIFFICULTY_VALUES = ['easy', 'medium', 'hard'];
const DIFFICULTY_LABELS = { easy: '简单', medium: '中等', hard: '困难' };
function normalizeDifficulty(raw, fallback = 'medium') {
  if (raw == null || raw === '') return fallback;
  const s = String(raw).trim().toLowerCase();
  const map = {
    easy: 'easy', basic: 'easy', '简单': 'easy',
    medium: 'medium', normal: 'medium', '中等': 'medium',
    hard: 'hard', difficult: 'hard', '困难': 'hard',
  };
  return map[s] || null;
}
// v0.0.28 编程题代码沙箱自动评测：带测试用例的编程题交卷即按组评测，否则仍由教师人工阅卷
const CODE_DEFAULT_LANGUAGE = 'python';
const CODE_DEFAULT_TIME_MS = CODE_LIMITS.timeDefault;
const CODE_DEFAULT_MEMORY_MB = CODE_LIMITS.memoryDefault;

function normalizeTextAnswer(v) {
  return String(v == null ? '' : v).trim().replace(/\s+/g, ' ').toLowerCase();
}
function normalizeAcceptedAnswers(raw) {
  let arr;
  if (Array.isArray(raw)) arr = raw;
  else if (raw == null) arr = [];
  else arr = String(raw).split(/\|/);
  return [...new Set(arr.map((x) => String(x == null ? '' : x).trim()).filter(Boolean))];
}
function validateFillAnswers(raw, label) {
  const acceptedAnswers = normalizeAcceptedAnswers(raw);
  if (!acceptedAnswers.length) return { error: `${label}至少填写 1 个可接受答案` };
  if (acceptedAnswers.length > 5) return { error: `${label}最多填写 5 个可接受答案` };
  if (acceptedAnswers.some((x) => x.length > 120)) return { error: `${label}单个可接受答案最多 120 字` };
  return { acceptedAnswers };
}
function validateCalcSpec(src, label) {
  const rawAns = String(src.answer == null ? '' : src.answer).trim();
  const answer = Number(rawAns);
  if (rawAns === '' || !Number.isFinite(answer)) return { error: `${label}请填写正确的数值答案` };
  const rawTol = src.tolerance == null || src.tolerance === '' ? CALC_DEFAULT_TOLERANCE : Number(src.tolerance);
  if (!Number.isFinite(rawTol) || rawTol < 0 || rawTol > 1000000) return { error: `${label}允许误差需为 0–1000000 的数值` };
  return { answer, tolerance: Math.round(rawTol * 1e6) / 1e6 };
}
function codeReferenceOf(src, maxLen = 2000) {
  return String(src.referenceAnswer || src.answerText || '').trim().slice(0, maxLen);
}

// v0.0.28 编程题：语言 / 测试用例 / 时间与内存限制。带测试用例 => 代码沙箱自动评测；否则教师人工阅卷
function isAutoCodeQuestion(qq) {
  return !!(qq && qq.type === 'code' && Array.isArray(qq.testCases) && qq.testCases.length > 0);
}
function isManualExamQuestion(qq) {
  if (!qq) return false;
  if (EXAM_MANUAL_TYPES.has(qq.type)) return true;
  return qq.type === 'code' && !isAutoCodeQuestion(qq);
}
function codeLanguageLabel(language) {
  return (CODE_LANGUAGES[language] || CODE_LANGUAGES[CODE_DEFAULT_LANGUAGE]).label;
}
function sanitizeCodeConfig(src) {
  const x = src && typeof src === 'object' ? src : {};
  const langRaw = String(x.language || '').trim();
  const language = CODE_LANGUAGES[langRaw] ? langRaw : CODE_DEFAULT_LANGUAGE;
  const rawCases = Array.isArray(x.testCases) ? x.testCases : [];
  const testCases = [];
  for (const item of rawCases.slice(0, CODE_LIMITS.testMax)) {
    if (!item || typeof item !== 'object') continue;
    const input = String(item.input == null ? '' : item.input).replace(/\r\n?/g, '\n').slice(0, CODE_LIMITS.ioMax);
    const expectedOutput = String(item.expectedOutput != null ? item.expectedOutput : (item.output != null ? item.output : '')).replace(/\r\n?/g, '\n').slice(0, CODE_LIMITS.ioMax);
    if (!expectedOutput.trim()) continue;
    testCases.push({ input, expectedOutput });
  }
  const rawTime = Number(x.timeLimitMs);
  const timeLimitMs = Number.isInteger(rawTime) && rawTime >= CODE_LIMITS.timeMin && rawTime <= CODE_LIMITS.timeMax ? rawTime : CODE_DEFAULT_TIME_MS;
  const rawMem = Number(x.memoryLimitMb);
  const memoryLimitMb = Number.isInteger(rawMem) && rawMem >= CODE_LIMITS.memoryMin && rawMem <= CODE_LIMITS.memoryMax ? rawMem : CODE_DEFAULT_MEMORY_MB;
  return { language, referenceAnswer: codeReferenceOf(x, 2000), testCases, timeLimitMs, memoryLimitMb };
}
function validateCodeConfig(src, label = '题目') {
  const x = src && typeof src === 'object' ? src : {};
  const language = String(x.language || CODE_DEFAULT_LANGUAGE).trim();
  if (!CODE_LANGUAGES[language]) return { error: `${label}请选择支持的编程语言（Python 3 / JavaScript / C / C++）` };
  const rawCases = x.testCases == null ? [] : x.testCases;
  if (!Array.isArray(rawCases)) return { error: `${label}测试用例格式不正确` };
  if (rawCases.length > CODE_LIMITS.testMax) return { error: `${label}最多添加 ${CODE_LIMITS.testMax} 组测试用例` };
  const testCases = [];
  let caseNo = 0;
  for (const item of rawCases) {
    const c = item && typeof item === 'object' ? item : {};
    const input = String(c.input == null ? '' : c.input).replace(/\r\n?/g, '\n');
    const expectedOutput = String(c.expectedOutput != null ? c.expectedOutput : (c.output == null ? '' : c.output)).replace(/\r\n?/g, '\n');
    if (!input.trim() && !expectedOutput.trim()) continue;
    caseNo += 1;
    if (input.length > CODE_LIMITS.ioMax) return { error: `${label}第 ${caseNo} 组测试用例输入最多 ${CODE_LIMITS.ioMax} 字` };
    if (expectedOutput.length > CODE_LIMITS.ioMax) return { error: `${label}第 ${caseNo} 组测试用例期望输出最多 ${CODE_LIMITS.ioMax} 字` };
    if (!expectedOutput.trim()) return { error: `${label}第 ${caseNo} 组测试用例缺少期望输出` };
    testCases.push({ input, expectedOutput });
  }
  const rawTime = x.timeLimitMs == null || x.timeLimitMs === '' ? CODE_LIMITS.timeDefault : Number(x.timeLimitMs);
  if (!Number.isInteger(rawTime) || rawTime < CODE_LIMITS.timeMin || rawTime > CODE_LIMITS.timeMax) {
    return { error: `${label}时间限制需为 ${CODE_LIMITS.timeMin}–${CODE_LIMITS.timeMax} 的整数毫秒` };
  }
  const rawMem = x.memoryLimitMb == null || x.memoryLimitMb === '' ? CODE_LIMITS.memoryDefault : Number(x.memoryLimitMb);
  if (!Number.isInteger(rawMem) || rawMem < CODE_LIMITS.memoryMin || rawMem > CODE_LIMITS.memoryMax) {
    return { error: `${label}内存限制需为 ${CODE_LIMITS.memoryMin}–${CODE_LIMITS.memoryMax} 的整数 MB` };
  }
  return {
    config: {
      language,
      referenceAnswer: codeReferenceOf(x, 2000),
      testCases,
      timeLimitMs: rawTime,
      memoryLimitMb: rawMem,
    },
  };
}

function examLocalAutoCorrect(qq, raw) {
  if (qq.type === 'fill') {
    const mine = normalizeTextAnswer(raw);
    if (!mine) return false;
    const accepted = normalizeAcceptedAnswers(qq.acceptedAnswers && qq.acceptedAnswers.length ? qq.acceptedAnswers : qq.answer);
    return accepted.some((a) => normalizeTextAnswer(a) === mine);
  }
  if (qq.type === 'calc') {
    const text = String(raw == null ? '' : raw).trim();
    if (!text || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(text)) return false;
    const mine = Number(text);
    const ans = Number(qq.answer);
    const tol = Math.max(0, Number(qq.tolerance == null ? CALC_DEFAULT_TOLERANCE : qq.tolerance));
    return Number.isFinite(mine) && Number.isFinite(ans) && Math.abs(mine - ans) <= tol + 1e-9;
  }
  return false;
}
function examReferenceText(qq) {
  if (qq.type === 'fill') return (qq.acceptedAnswers && qq.acceptedAnswers.length ? qq.acceptedAnswers : normalizeAcceptedAnswers(qq.answer)).join(' / ');
  if (qq.type === 'calc') return `${qq.answer}（允许误差 ±${qq.tolerance == null ? CALC_DEFAULT_TOLERANCE : qq.tolerance}）`;
  return qq.referenceAnswer || '';
}

function normalizeStoredQuestion(raw) {
  const q = raw && typeof raw === 'object' ? raw : {};
  const type = QUESTION_TYPES.has(q.type) ? q.type : 'single';
  let options = Array.isArray(q.options) ? q.options.map((o) => String(o == null ? '' : o)) : [];
  let answer = q.answer;
  let acceptedAnswers = [];
  let tolerance = CALC_DEFAULT_TOLERANCE;
  let referenceAnswer = String(q.referenceAnswer || q.answerText || (type === 'code' && typeof answer === 'string' ? answer : ''));
  let codeConfig = null;
  if (type === 'code') {
    const ansObj = answer && typeof answer === 'object' && !Array.isArray(answer) ? answer : {};
    codeConfig = sanitizeCodeConfig({
      ...q,
      ...ansObj,
      referenceAnswer: q.referenceAnswer || q.answerText || ansObj.referenceAnswer || (typeof answer === 'string' ? answer : ''),
    });
    referenceAnswer = codeConfig.referenceAnswer;
  }
  if (type === 'judge') {
    options = ['正确', '错误'];
    const n = Array.isArray(answer) ? Number(answer[0]) : Number(answer);
    answer = n === 1 ? 1 : 0;
  } else if (type === 'multiple') {
    const arr = Array.isArray(answer) ? answer : (answer == null ? [] : [answer]);
    answer = [...new Set(arr.map(Number).filter((n) => Number.isInteger(n)))].sort((a, b) => a - b);
  } else if (type === 'fill') {
    options = [];
    acceptedAnswers = normalizeAcceptedAnswers(q.acceptedAnswers && q.acceptedAnswers.length ? q.acceptedAnswers : answer);
    answer = acceptedAnswers[0] || '';
  } else if (type === 'calc') {
    options = [];
    const obj = answer && typeof answer === 'object' && !Array.isArray(answer) ? answer : null;
    const n = Number(obj ? obj.value : answer);
    answer = Number.isFinite(n) ? n : 0;
    const rawT = q.tolerance != null ? q.tolerance : (obj ? obj.tolerance : undefined);
    const t = Number(rawT == null ? CALC_DEFAULT_TOLERANCE : rawT);
    tolerance = Number.isFinite(t) && t >= 0 ? t : CALC_DEFAULT_TOLERANCE;
  } else if (type === 'code') {
    options = [];
    answer = null;
  } else {
    answer = Number(answer);
  }
  return {
    ...q, type, stem: String(q.stem || ''), options, answer, acceptedAnswers, tolerance, referenceAnswer,
    ...(codeConfig ? {
      language: codeConfig.language, testCases: codeConfig.testCases,
      timeLimitMs: codeConfig.timeLimitMs, memoryLimitMb: codeConfig.memoryLimitMb,
    } : {}),
    analysis: String(q.analysis || ''),
    knowledgePoint: String(q.knowledgePoint || '').trim().slice(0, 40),
    difficulty: normalizeDifficulty(q.difficulty) || 'medium',
  };
}

function normalizeQuestionItem(it, label = '题目', defaultDifficulty = 'medium') {
  const src = it && typeof it === 'object' ? it : {};
  const type = String(src.type || 'single').trim();
  if (!QUESTION_TYPES.has(type)) return { error: `${label}题型不支持` };
  const stem = String(src.stem || '').trim().slice(0, 300);
  if (!stem) return { error: `${label}缺少题干` };
  const analysis = String(src.analysis || '').trim().slice(0, 500);
  const knowledgePoint = String(src.knowledgePoint || '').trim().slice(0, 40);
  const difficulty = normalizeDifficulty(src.difficulty == null || src.difficulty === '' ? defaultDifficulty : src.difficulty);
  if (!difficulty) return { error: `${label}难度只能为简单 / 中等 / 困难` };
  if (type === 'fill') {
    const v = validateFillAnswers(src.acceptedAnswers && src.acceptedAnswers.length ? src.acceptedAnswers : src.answer, label);
    if (v.error) return v;
    return { question: { type, stem, options: [], answer: v.acceptedAnswers, acceptedAnswers: v.acceptedAnswers, tolerance: CALC_DEFAULT_TOLERANCE, referenceAnswer: v.acceptedAnswers[0], analysis, knowledgePoint, difficulty } };
  }
  if (type === 'calc') {
    const v = validateCalcSpec(src, label);
    if (v.error) return v;
    return { question: { type, stem, options: [], answer: { value: v.answer, tolerance: v.tolerance }, acceptedAnswers: [], tolerance: v.tolerance, referenceAnswer: '', analysis, knowledgePoint, difficulty } };
  }
  if (type === 'code') {
    const v = validateCodeConfig(src, label);
    if (v.error) return v;
    const cfg = v.config;
    return {
      question: {
        type, stem, options: [], answer: cfg, acceptedAnswers: [], tolerance: CALC_DEFAULT_TOLERANCE,
        referenceAnswer: cfg.referenceAnswer, language: cfg.language, testCases: cfg.testCases,
        timeLimitMs: cfg.timeLimitMs, memoryLimitMb: cfg.memoryLimitMb, analysis, knowledgePoint, difficulty,
      },
    };
  }
  if (type === 'judge') {
    let answer;
    const raw = src.answer;
    if (typeof raw === 'boolean') answer = raw ? 0 : 1;
    else if (['正确', '对', 'true', 'A'].includes(String(raw))) answer = 0;
    else if (['错误', '错', 'false', 'B'].includes(String(raw))) answer = 1;
    else answer = Number(raw);
    if (answer !== 0 && answer !== 1) return { error: `${label}未选择正确答案` };
    return { question: { type, stem, options: ['正确', '错误'], answer, analysis, knowledgePoint, difficulty } };
  }
  const options = Array.isArray(src.options) ? src.options.map((o) => String(o == null ? '' : o).trim().slice(0, 160)) : [];
  while (options.length && !options[options.length - 1]) options.pop();
  if (options.length > 6) return { error: `${label}最多 6 个选项` };
  if (type === 'multiple') {
    if (options.length < 3 || options.some((o) => !o)) return { error: `${label}多选题至少填写 3 个非空选项` };
    const rawAns = Array.isArray(src.answer) ? src.answer : (src.answer == null ? [] : [src.answer]);
    const answers = [...new Set(rawAns.map(Number).filter((n) => Number.isInteger(n)))].sort((a, b) => a - b);
    if (answers.some((n) => n < 0 || n >= options.length)) return { error: `${label}答案选项不存在` };
    if (answers.length < 2) return { error: `${label}多选题至少选择 2 个正确答案` };
    if (answers.length >= options.length) return { error: `${label}多选题至少保留 1 个错误选项` };
    return { question: { type, stem, options, answer: answers, analysis, knowledgePoint, difficulty } };
  }
  if (options.length < 2 || options.some((o) => !o)) return { error: `${label}至少填写 2 个非空选项` };
  const answer = Number(src.answer);
  if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return { error: `${label}未选择正确答案` };
  return { question: { type: 'single', stem, options, answer, analysis, knowledgePoint, difficulty } };
}

function questionTypeCounts(questions) {
  const out = { single: 0, multiple: 0, judge: 0, fill: 0, calc: 0, code: 0 };
  for (const q of questions || []) out[QUESTION_TYPES.has(q.type) ? q.type : 'single'] += 1;
  return out;
}

function quizTypeBreakdown(counts) {
  const c = counts || {};
  return [['single', '单选'], ['multiple', '多选'], ['judge', '判断'], ['fill', '填空'], ['calc', '计算'], ['code', '编程']]
    .filter(([k]) => c[k]).map(([k, label]) => `${label} ${c[k]}`).join(' / ') || '无题目';
}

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
  res.json({ user, links: LINKS });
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
  res.json({ ok: true, user, links: LINKS });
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
  res.json({ user: { id: s.uid, role: s.role, name: s.name, email: s.email, isAdmin: s.role === 'teacher' && adminEmails.includes(String(s.email || '').toLowerCase()) }, links: LINKS });
});

app.get('/api/health', async (req, res) => {
  res.json({ ok: true, service: 'integration-hub', version: HUB_VERSION, schemaVersion: SCHEMA_VERSION, time: new Date().toISOString() });
});
app.get('/api/health/details', auth('teacher'), async (req, res) => {
  const r = await q1('SELECT COUNT(*) AS n FROM integration_class');
  res.json({ ok: true, service: 'integration-hub', version: HUB_VERSION, schemaVersion: SCHEMA_VERSION, classes: r ? r.n : 0, codeSandbox: availableCodeLanguages(), codeSandboxIsolation: sandboxIsolationInfo(), storage: { driver: storageInfo().driver, s3Configured: storageInfo().s3Configured }, virusScan: { ...clamavInfo(), heuristics: true }, mail: { configured: mailConfig().configured }, time: new Date().toISOString() });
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
    const url = `${PUBLIC_SRS_URL}/${rel}`;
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
    co.href = `${LINKS.pc}/course/${co.id}`;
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

// ---- v0.0.20 教师测验逐题分析 + 学员错题本（均从现有答卷实时计算，不新增表） ----
function quizAnswerIsCorrect(qq, given) {
  if (qq.type === 'fill' || qq.type === 'calc') return examLocalAutoCorrect(qq, given);
  if (qq.type === 'multiple') {
    const mine = Array.isArray(given) ? given.map(Number).filter((n) => Number.isInteger(n)) : [];
    const right = Array.isArray(qq.answer) ? qq.answer.map(Number).filter((n) => Number.isInteger(n)) : [];
    const a = [...new Set(mine)].sort((x, y) => x - y);
    const b = [...new Set(right)].sort((x, y) => x - y);
    return a.length === b.length && a.every((v, k) => v === b[k]);
  }
  return Number(given) === Number(qq.answer);
}

function quizAnswerIndexes(qq, given, fallback = null) {
  const valid = (n) => Number.isInteger(n) && n >= 0 && n < qq.options.length;
  if (qq.type === 'multiple') {
    const arr = Array.isArray(given) ? given : (fallback == null ? [] : fallback);
    return [...new Set((Array.isArray(arr) ? arr : [arr]).map(Number).filter(valid))].sort((a, b) => a - b);
  }
  const n = Number(given);
  if (valid(n)) return [n];
  const fb = Number(fallback);
  return valid(fb) ? [fb] : [];
}

function quizCorrectIndexes(qq) {
  if (qq.type === 'multiple') {
    return (Array.isArray(qq.answer) ? qq.answer : []).map(Number).filter((n) => Number.isInteger(n)).sort((a, b) => a - b);
  }
  if (qq.type === 'single' || qq.type === 'judge') return [Number(qq.answer)];
  return [];
}

function wrongBookTime(v) {
  return dbTimeMs(v) ?? 0;
}

// ---- v0.0.21 错题本知识点归类与已掌握标记 ----
const WRONG_BOOK_UNCLASSIFIED = '未分类';
function questionKpSignature(type, stem, options) {
  return [type, String(stem || '').trim(), (Array.isArray(options) ? options : []).map((o) => String(typeof o === 'string' ? o : (o && (o.title ?? o.text)) || '')).join('\u0001')].join('\u0002');
}
function buildQuestionKpLookup(questions) {
  const map = new Map();
  for (const q of questions || []) {
    const kp = String(q.knowledgePoint || '').trim().slice(0, 40);
    if (!kp) continue;
    const key = questionKpSignature(q.type, q.stem || q.title, q.options || []);
    if (!map.has(key)) map.set(key, kp);
  }
  return map;
}
function resolveQuestionKp(qq, lookup) {
  const own = String(qq && qq.knowledgePoint || '').trim().slice(0, 40);
  if (own) return own;
  if (!lookup) return '';
  const opts = qq.options || [];
  return lookup.get(questionKpSignature(qq.type, qq.stem || qq.title, opts)) || '';
}

async function buildStudentWrongBook(uid, opts = {}) {
  const items = new Map();
  const lockedQuizzes = [];
  let lockedWrongCount = 0;
  let reviewedQuizCount = 0;
  let reviewedExamCount = 0;

  // 旧快照没有 knowledgePoint 时，按题型 + 题干 + 选项回查当前班级题库补上知识点
  const bankRows = await q(
    `SELECT qb.* FROM integration_question qb
       JOIN integration_class_member m ON m.class_id=qb.class_id AND m.user_id=?`, [uid]);
  const kpLookup = buildQuestionKpLookup(bankRows.map(mapQuestionBankRow));

  const addOccurrence = ({ type, stem, options = [], correctIndexes = [], myIndexes = [], analysis, knowledgePoint, source, wrongAt, answerText = '', myAnswerText = '', tolerance = null, meta = null }) => {
    const key = [type, stem, options.join('\u0001'), correctIndexes.join(',')].join('\u0002');
    const ts = wrongBookTime(wrongAt);
    const kp = String(knowledgePoint || '').trim().slice(0, 40);
    let entry = items.get(key);
    if (!entry) {
      entry = {
        key, type, stem, options, correctIndexes, myIndexes, analysis: analysis || '',
        knowledgePoint: kp, answerText: answerText || '', myAnswerText: myAnswerText || '',
        tolerance: tolerance == null ? null : Number(tolerance), meta: meta || null,
        occurrences: 0, sources: [], latestSource: null, lastWrongAt: wrongAt, _ts: 0,
      };
      items.set(key, entry);
    }
    entry.occurrences += 1;
    entry.sources.push(source);
    if (ts >= entry._ts) {
      entry._ts = ts;
      entry.myIndexes = myIndexes;
      entry.correctIndexes = correctIndexes;
      entry.analysis = analysis || '';
      entry.answerText = answerText || '';
      entry.myAnswerText = myAnswerText || '';
      entry.tolerance = tolerance == null ? null : Number(tolerance);
      entry.meta = meta || null;
      if (kp) entry.knowledgePoint = kp;
      entry.lastWrongAt = wrongAt;
      entry.latestSource = source;
    }
  };
  const wrongRefText = (qq) => {
    if (qq.type === 'fill') return ((Array.isArray(qq.acceptedAnswers) && qq.acceptedAnswers.length) ? qq.acceptedAnswers : normalizeAcceptedAnswers(qq.answer)).join(' / ');
    if (qq.type === 'calc') return String(qq.answer == null ? '' : qq.answer);
    return String(qq.referenceAnswer || '').slice(0, 2000);
  };

  // 随堂测验：以最近一次作答为准；仍可重答的测验只提示错题数量，不下发题干答案解析，避免提前泄题
  const classFilter = opts.classId ? Number(opts.classId) : 0;
  const quizRows = await q(
    `SELECT q.*, c.name AS class_name
       FROM integration_quiz q
       JOIN integration_class c ON c.id=q.class_id
       JOIN integration_class_member m ON m.class_id=q.class_id AND m.user_id=?
       JOIN integration_quiz_submission s ON s.quiz_id=q.id AND s.user_id=?
      ${classFilter ? 'WHERE q.class_id=?' : ''}
      ORDER BY q.id DESC`, classFilter ? [uid, uid, classFilter] : [uid, uid]);
  for (const row of quizRows) {
    const quiz = mapQuiz(row);
    const attempts = await loadQuizAttempts(quiz.id, uid);
    const latest = attempts.length ? attempts[attempts.length - 1] : null;
    if (!latest) continue;
    const answers = Array.isArray(latest.answers) ? latest.answers : [];
    const canSubmit = quiz.status === 'open' && (quiz.maxAttempts === 0 || attempts.length < quiz.maxAttempts);
    let wrongCount = 0;
    quiz.questions.forEach((qq, i) => {
      if (!WRONGBOOK_ALL_TYPES.has(qq.type)) return;
      const given = answers[i];
      if (quizAnswerIsCorrect(qq, given)) return;
      wrongCount += 1;
      if (canSubmit) return;
      const kpResolved = resolveQuestionKp(qq, kpLookup);
      const src = {
        kind: 'quiz', id: quiz.id, title: quiz.title, classId: quiz.classId, className: row.class_name || '',
        attemptNo: latest.attemptNo, score: latest.score, submittedAt: latest.submittedAt,
        href: `#/student/quiz/${quiz.id}`,
      };
      if (WRONGBOOK_TEXT_TYPES.has(qq.type)) {
        addOccurrence({
          type: qq.type, stem: qq.stem, options: [], correctIndexes: [], myIndexes: [],
          answerText: wrongRefText(qq), myAnswerText: String(given == null ? '' : given),
          tolerance: qq.type === 'calc' ? (qq.tolerance == null ? CALC_DEFAULT_TOLERANCE : Number(qq.tolerance)) : null,
          meta: qq.type === 'fill' ? { acceptedAnswers: (Array.isArray(qq.acceptedAnswers) && qq.acceptedAnswers.length) ? qq.acceptedAnswers : normalizeAcceptedAnswers(qq.answer) } : null,
          analysis: qq.analysis || '', knowledgePoint: kpResolved, source: src, wrongAt: latest.submittedAt,
        });
        return;
      }
      const myIndexes = quizAnswerIndexes(qq, given);
      const correctIndexes = quizCorrectIndexes(qq);
      if (!correctIndexes.length || correctIndexes.some((n) => n < 0 || n >= qq.options.length)) return;
      addOccurrence({
        type: qq.type, stem: qq.stem, options: qq.options.slice(),
        correctIndexes, myIndexes, analysis: qq.analysis || '',
        knowledgePoint: kpResolved, source: src, wrongAt: latest.submittedAt,
      });
    });
    if (canSubmit) {
      if (wrongCount > 0) {
        lockedWrongCount += wrongCount;
        lockedQuizzes.push({
          id: quiz.id, title: quiz.title, className: row.class_name || '', wrongCount,
          attemptsLeft: quiz.maxAttempts === 0 ? null : Math.max(0, quiz.maxAttempts - attempts.length),
          href: `#/student/quiz/${quiz.id}`,
        });
      }
    } else {
      reviewedQuizCount += 1;
    }
  }

  // 正式考试：与学员端成绩单保持一致，按最高分（或唯一待批改的最近一次）作答复盘里的客观错题统计
  const examRows = await q(
    `SELECT e.*, c.name AS class_name
       FROM integration_exam e
       JOIN integration_class c ON c.id=e.class_id
       JOIN integration_class_member m ON m.class_id=e.class_id AND m.user_id=?
      WHERE e.status <> 'draft'
        AND EXISTS (SELECT 1 FROM integration_exam_submission s WHERE s.exam_id=e.id AND s.user_id=?)
        ${classFilter ? 'AND e.class_id=?' : ''}
      ORDER BY e.id DESC`, classFilter ? [uid, uid, classFilter] : [uid, uid]);
  for (const row of examRows) {
    const exam = mapExam(row);
    const attempts = await loadExamAttempts(exam.id, uid);
    const best = pickBestExamAttempt(attempts);
    if (!best) continue;
    reviewedExamCount += 1;
    const questions = parseExamQuestions(row);
    const review = buildExamReview(questions, best);
    review.forEach((r) => {
      if (!WRONGBOOK_ALL_TYPES.has(r.type) || r.correct || r.pending) return;
      if (r.type === 'code' && !r.graded) return;
      const src = {
        kind: 'exam', id: exam.id, title: exam.title, classId: exam.classId, className: row.class_name || '',
        attemptNo: best.attemptNo, score: best.score, totalScore: best.totalScore || exam.totalScore,
        submittedAt: best.submittedAt, href: `#/student/exam/${exam.id}`,
      };
      const qqRaw = questions.find((q) => q.id === r.id) || {};
      if (WRONGBOOK_TEXT_TYPES.has(r.type)) {
        const refText = r.type === 'fill' || r.type === 'calc' ? (r.referenceAnswer || wrongRefText(qqRaw)) : (r.referenceAnswer || '');
        addOccurrence({
          type: r.type, stem: r.title, options: [], correctIndexes: [], myIndexes: [],
          answerText: refText, myAnswerText: String(r.myText == null ? '' : r.myText).slice(0, 5000),
          tolerance: r.type === 'calc' ? (qqRaw.tolerance == null ? CALC_DEFAULT_TOLERANCE : Number(qqRaw.tolerance)) : null,
          meta: r.type === 'fill'
            ? { acceptedAnswers: (Array.isArray(qqRaw.acceptedAnswers) && qqRaw.acceptedAnswers.length) ? qqRaw.acceptedAnswers : normalizeAcceptedAnswers(qqRaw.answer) }
            : (r.type === 'code' ? { language: r.codeLanguage || qqRaw.language || CODE_DEFAULT_LANGUAGE, testCases: Array.isArray(qqRaw.testCases) ? qqRaw.testCases : [] } : null),
          analysis: r.analysis || '', knowledgePoint: resolveQuestionKp({ type: r.type, stem: r.title, options: [], knowledgePoint: r.knowledgePoint || '' }, kpLookup), source: src, wrongAt: best.submittedAt,
        });
        return;
      }
      if (!EXAM_SK_TYPES.has(r.type)) return;
      const opts = Array.isArray(r.options) ? r.options : [];
      const correctIndexes = opts.map((o, i) => (o.correct ? i : -1)).filter((i) => i >= 0);
      const myIndexes = (r.myOptionIds || [])
        .map((id) => opts.findIndex((o) => o.id === id))
        .filter((i) => i >= 0)
        .sort((a, b) => a - b);
      if (!correctIndexes.length) return;
      addOccurrence({
        type: r.type, stem: r.title, options: opts.map((o) => o.title),
        correctIndexes, myIndexes, analysis: r.analysis || '',
        knowledgePoint: resolveQuestionKp({ type: r.type, stem: r.title, options: r.options.map((o) => o.title), knowledgePoint: r.knowledgePoint || '' }, kpLookup),
        source: src, wrongAt: best.submittedAt,
      });
    });
  }

  // v0.28.0 针对性练习里做错的题也纳入错题本
  const tpRows = classFilter ? [] : await q("SELECT * FROM integration_targeted_practice WHERE user_id=? AND status='submitted' ORDER BY id DESC", [uid]);
  for (const tp of tpRows) {
    const pqs = typeof tp.questions_json === 'string' ? safeJson(tp.questions_json) : tp.questions_json;
    const pans = typeof tp.answers_json === 'string' ? safeJson(tp.answers_json) : tp.answers_json;
    if (!Array.isArray(pqs)) continue;
    pqs.forEach((qq, i) => {
      const ans = Array.isArray(pans) ? pans[i] : undefined;
      if (targetedPracticeCorrect(qq, ans)) return;
      const opts = Array.isArray(qq.options) ? qq.options : [];
      const correctIdx = qq.type === 'multiple' ? (qq.answer || []).map(Number).sort((a, b) => a - b) : [Number(qq.answer)];
      const myIdx = Array.isArray(ans) ? ans.map(Number).filter((n) => Number.isInteger(n)).sort((a, b) => a - b) : (Number.isInteger(Number(ans)) ? [Number(ans)] : []);
      if (!correctIdx.length || correctIdx.some((n) => n < 0 || n >= opts.length)) return;
      addOccurrence({
        type: qq.type, stem: qq.stem, options: opts.slice(), correctIndexes: correctIdx, myIndexes: myIdx,
        analysis: qq.analysis || '', knowledgePoint: qq.knowledgePoint || tp.knowledge_point || '',
        source: { kind: 'practice', id: tp.id, title: tp.title, classId: null, className: '', submittedAt: tp.submitted_at, score: tp.score, href: `#/student/practice/${tp.id}` },
        wrongAt: tp.submitted_at,
      });
    });
  }

  // v1.2.0 内置课自测错题也进入错题本
  const builtinWrongRows = classFilter ? [] : await q("SELECT id, payload, occurred_at FROM learn_event WHERE user_id=? AND event_type='builtin_quiz_submit' ORDER BY id DESC LIMIT 300", [uid]);
  for (const ev of builtinWrongRows) {
    const info = builtinEventInfo(ev);
    if (info.correct) continue;
    const opts = Array.isArray(info.options) ? info.options : [];
    const correctIdx = Array.isArray(info.correctIndexes) ? info.correctIndexes.map(Number).filter((n) => n >= 0 && n < opts.length) : [];
    if (!opts.length || !correctIdx.length) continue;
    const myIdx = Array.isArray(info.myIndexes) ? info.myIndexes.map(Number).filter((n) => n >= 0 && n < opts.length) : [];
    addOccurrence({
      type: 'single', stem: info.stem || '内置课自测题', options: opts.slice(), correctIndexes: correctIdx, myIndexes: myIdx,
      analysis: info.analysis || '', knowledgePoint: info.knowledgePoint || '',
      source: { kind: 'builtin', id: `${info.courseId || ''}:${info.lessonIndex}:${info.questionIndex}`, title: info.lessonTitle || info.courseTitle || '内置课自测', classId: null, className: info.courseTitle || '', submittedAt: ev.occurred_at, score: null, href: `#/learn/${info.courseId || 'deep-learning'}/${Number(info.lessonIndex || 0)}` },
      wrongAt: ev.occurred_at,
    });
  }

  const masteryRows = await q(
    'SELECT question_hash, mastered, mastered_at FROM integration_wrong_mastery WHERE user_id=?', [uid]);
  const masteryMap = new Map(masteryRows.map((m) => [String(m.question_hash), m]));
  const removalRows = await q(
    'SELECT question_hash, removed_at FROM integration_wrong_removal WHERE user_id=?', [uid]);
  const removalMap = new Map(removalRows.map((m) => [String(m.question_hash), m]));

  const decorated = [...items.values()].map(({ _ts, key, ...rest }) => {
    const id = crypto.createHash('sha1').update(key).digest('hex');
    const mark = masteryMap.get(id);
    // 掌握后又在更晚的测验 / 考试里做错，会自动回到「待攻克」
    const mastered = !!(mark && Number(mark.mastered) === 1 && mark.mastered_at && wrongBookTime(mark.mastered_at) >= _ts);
    rest.sources = rest.sources.slice().sort((a, b) => wrongBookTime(b.submittedAt) - wrongBookTime(a.submittedAt));
    // 同一秒内跨测验、考试出错时，最近来源仍要排在首位，保证 sources[0] 与 latestSource 一致
    if (rest.latestSource) {
      const li = rest.sources.indexOf(rest.latestSource);
      if (li > 0) rest.sources.unshift(...rest.sources.splice(li, 1));
    }
    return {
      ...rest, id,
      knowledgePoint: rest.knowledgePoint || WRONG_BOOK_UNCLASSIFIED,
      mastered, masteredAt: mastered ? mark.mastered_at : null,
      _ts, _key: key,
    };
  });
  // v0.0.23 手动移出错题本：移除时间不早于最近出错时间时隐藏；之后再次做错会自动回到错题本
  let removedCount = 0;
  const removedDecorated = [];
  const visibleDecorated = decorated.filter((it) => {
    const rm = removalMap.get(it.id);
    if (rm && rm.removed_at && wrongBookTime(rm.removed_at) >= it._ts) { removedCount += 1; removedDecorated.push(it); return false; }
    return true;
  });
  // 待攻克排在前面，已掌握收在后面；同组内按最近出错时间倒序
  visibleDecorated.sort((a, b) => (a.mastered ? 1 : 0) - (b.mastered ? 1 : 0) || b._ts - a._ts || a._key.localeCompare(b._key));
  const itemsOut = visibleDecorated.map(({ _ts, _key, ...it }) => it);
  const quizWrong = itemsOut.filter((x) => x.latestSource && x.latestSource.kind === 'quiz').length;
  const examWrong = itemsOut.filter((x) => x.latestSource && x.latestSource.kind === 'exam').length;
  const masteredCount = itemsOut.filter((x) => x.mastered).length;
  const pending = itemsOut.length - masteredCount;
  const byType = {};
  for (const it of itemsOut) byType[it.type] = (byType[it.type] || 0) + 1;
  const kpMap = new Map();
  for (const it of itemsOut) {
    const name = it.knowledgePoint;
    if (!kpMap.has(name)) kpMap.set(name, { name, total: 0, pending: 0, mastered: 0 });
    const row = kpMap.get(name);
    row.total += 1;
    if (it.mastered) row.mastered += 1; else row.pending += 1;
  }
  const knowledgePoints = [...kpMap.values()].sort((a, b) => {
    const au = a.name === WRONG_BOOK_UNCLASSIFIED ? 1 : 0;
    const bu = b.name === WRONG_BOOK_UNCLASSIFIED ? 1 : 0;
    return au - bu || b.pending - a.pending || b.total - a.total || a.name.localeCompare(b.name, 'zh-CN');
  });
  return {
    summary: {
      totalWrong: itemsOut.length, pending, mastered: masteredCount, quizWrong, examWrong, byType,
      lockedWrongCount, lockedQuizCount: lockedQuizzes.length,
      reviewedQuizCount, reviewedExamCount, builtinWrong: itemsOut.filter((x) => x.latestSource && x.latestSource.kind === 'builtin').length, removed: removedCount, knowledgePoints,
    },
    lockedQuizzes,
    items: itemsOut,
    removedItems: removedDecorated.map(({ _ts, _key, ...it }) => it),
  };
}

app.get('/api/student/wrong-book', auth('student'), async (req, res) => {
  const cid = Number(req.query.classId || 0);
  if (cid) {
    const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [cid, req.user.uid]);
    if (!member) return res.status(403).json({ error: '你不在该班级中' });
  }
  res.json(await buildStudentWrongBook(req.user.uid, { classId: cid || null }));
});

// v0.27.0 恢复被手动移出的错题（删除 removal 记录；题目若仍满足出错条件会自动回到错题本）
app.post('/api/student/wrong-book/:id/restore', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const id = String(req.params.id || '').trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(id)) return res.status(400).json({ error: '错题编号不正确' });
  await q('DELETE FROM integration_wrong_removal WHERE user_id=? AND question_hash=?', [uid, id]);
  res.json({ ok: true, ...(await buildStudentWrongBook(uid)) });
});

// v0.0.21 学员标记 / 取消「已掌握」；只允许操作自己错题本中已解锁的题，返回更新后的完整错题本
app.patch('/api/student/wrong-book/:id/mastery', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const id = String(req.params.id || '').trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(id)) return res.status(400).json({ error: '错题编号不正确' });
  const mastered = req.body?.mastered;
  if (typeof mastered !== 'boolean') return res.status(400).json({ error: '请明确标记为已掌握或待攻克' });
  const before = await buildStudentWrongBook(uid);
  if (!before.items.some((x) => x.id === id)) return res.status(404).json({ error: '错题不存在或尚未解锁' });
  if (mastered) {
    await q(
      `INSERT INTO integration_wrong_mastery (user_id, question_hash, mastered, mastered_at) VALUES (?,?,1,NOW(3))
       ON DUPLICATE KEY UPDATE mastered=1, mastered_at=NOW(3)`, [uid, id]);
  } else {
    await q(
      `INSERT INTO integration_wrong_mastery (user_id, question_hash, mastered, mastered_at) VALUES (?,?,0,NULL)
       ON DUPLICATE KEY UPDATE mastered=0, mastered_at=NULL`, [uid, id]);
  }
  res.json({ ok: true, ...(await buildStudentWrongBook(uid)) });
});

// ---- v0.0.22 错题重练组卷与导出 ----
const WRONG_PRACTICE_LIMIT = 30;
const WRONG_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
function fmtCsvTime(v) {
  if (!v) return '';
  const d = parseDateTime(v);
  return d ? d.utcOffset(SH_UTC_OFFSET_MIN).format('YYYY-MM-DD HH:mm:ss') : String(v);
}
// 统一 CSV 下载响应：csv-stringify 负责转义与 BOM / CRLF，这里只处理下载响应头与中文文件名回退
function sendCsvDownload(res, asciiName, displayName, rows) {
  const csv = csvStringify(rows.map((row) => row.map((v) => (v == null ? '' : String(v)))), { bom: true, record_delimiter: 'windows' });
  const ascii = String(asciiName || 'export.csv').replace(/[^A-Za-z0-9._-]/g, '_');
  const display = String(displayName || ascii).replace(/[\\/:*?"<>|]/g, '_');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', contentDisposition(display, { fallback: ascii }));
  res.send(csv);
}
function shuffleCopy(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function wrongAnswerLabel(indexes, options) {
  const arr = Array.isArray(indexes) ? indexes.slice().sort((a, b) => a - b) : [];
  if (!arr.length) return '未作答';
  return arr.map((i) => `${WRONG_LETTERS[i] || (i + 1)}. ${options && options[i] != null ? options[i] : ''}`).join('；');
}
function wrongOptionsText(options) {
  return (options || []).map((o, i) => `${WRONG_LETTERS[i] || (i + 1)}. ${o}`).join('；');
}
function wrongTypeLabel(type) {
  return ({ single: '单选题', multiple: '多选题', judge: '判断题', fill: '填空题', calc: '计算题', code: '编程题' })[type] || '题目';
}
function mapWrongPractice(row) {
  if (!row) return null;
  return {
    id: Number(row.id), userId: Number(row.user_id), title: row.title || '',
    questionCount: Number(row.question_count || 0),
    questions: typeof row.questions_json === 'string' ? safeJson(row.questions_json) : row.questions_json,
    answers: row.answers_json == null ? null : (typeof row.answers_json === 'string' ? safeJson(row.answers_json) : row.answers_json),
    status: row.status || 'open',
    score: row.score == null ? null : Number(row.score),
    correctCount: row.correct_count == null ? null : Number(row.correct_count),
    submittedAt: row.submitted_at || null,
    createdAt: row.created_at || null,
  };
}
function wrongPracticeView(row) {
  const p = mapWrongPractice(row);
  const questions = Array.isArray(p.questions) ? p.questions : [];
  const answers = Array.isArray(p.answers) ? p.answers : [];
  const base = {
    id: p.id, title: p.title, questionCount: p.questionCount, status: p.status,
    score: p.score, correctCount: p.correctCount, submittedAt: p.submittedAt, createdAt: p.createdAt,
  };
  if (p.status !== 'submitted') {
    // 交卷前不下发正确答案、解析与上次作答
    return {
      ...base,
      questions: questions.map((qq, i) => ({
        no: i + 1, type: qq.type, stem: qq.stem, options: qq.options || [], knowledgePoint: qq.knowledgePoint || WRONG_BOOK_UNCLASSIFIED,
        textAnswer: WRONGBOOK_TEXT_TYPES.has(qq.type), language: qq.language || '', selfCheck: qq.type === 'code' && !(Array.isArray(qq.testCases) && qq.testCases.length),
      })),
    };
  }
  return {
    ...base,
    questions: questions.map((qq, i) => {
      if (WRONGBOOK_TEXT_TYPES.has(qq.type)) {
        const raw = answers[i];
        const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : { text: String(raw == null ? '' : raw), correct: false };
        return {
          no: i + 1, type: qq.type, stem: qq.stem, options: [],
          knowledgePoint: qq.knowledgePoint || WRONG_BOOK_UNCLASSIFIED,
          textAnswer: true, correctIndexes: [], myIndexes: [], submittedIndexes: [],
          submittedText: String(obj.text || ''), answerText: qq.answerText || '', selfCheck: !!obj.selfCheck,
          language: qq.language || '', correct: !!obj.correct, analysis: qq.analysis || '', wrongId: qq.wrongId || '',
        };
      }
      const submitted = Array.isArray(answers[i]) ? answers[i] : [];
      const correctIndexes = Array.isArray(qq.correctIndexes) ? qq.correctIndexes.slice().sort((a, b) => a - b) : [];
      const correct = submitted.length === correctIndexes.length && submitted.every((x, k) => x === correctIndexes[k]);
      return {
        no: i + 1, type: qq.type, stem: qq.stem, options: qq.options || [],
        knowledgePoint: qq.knowledgePoint || WRONG_BOOK_UNCLASSIFIED,
        correctIndexes, myIndexes: Array.isArray(qq.myIndexes) ? qq.myIndexes : [],
        submittedIndexes: submitted, correct, analysis: qq.analysis || '', wrongId: qq.wrongId || '',
      };
    }),
  };
}
function wrongPracticeListItem(row) {
  return {
    id: Number(row.id), title: row.title || '', questionCount: Number(row.question_count || 0),
    status: row.status || 'open', score: row.score == null ? null : Number(row.score),
    correctCount: row.correct_count == null ? null : Number(row.correct_count),
    submittedAt: row.submitted_at || null, createdAt: row.created_at || null,
  };
}

app.get('/api/student/wrong-book/export.csv', auth('student'), async (req, res) => {
  const status = String(req.query.status || 'all');
  if (!['all', 'pending', 'mastered'].includes(status)) return res.status(400).json({ error: '学习状态筛选不正确' });
  const kp = String(req.query.kp || 'all').trim();
  const typeQ = String(req.query.type || 'all').trim();
  const wb = await buildStudentWrongBook(req.user.uid);
  const items = wb.items.filter((it) => {
    if (status === 'pending' && it.mastered) return false;
    if (status === 'mastered' && !it.mastered) return false;
    if (kp && kp !== 'all' && it.knowledgePoint !== kp) return false;
    if (typeQ && typeQ !== 'all' && it.type !== typeQ) return false;
    return true;
  });
  const header = ['序号', '题型', '知识点', '题干', '选项', '正确答案', '你上次的选择', '解析', '共错次数', '最近来源', '最近出错时间', '掌握状态'];
  const rows = [header];
  items.forEach((it, i) => {
    const src = it.latestSource || {};
    const kind = src.kind === 'exam' ? '正式考试' : '随堂测验';
    const isText = WRONGBOOK_TEXT_TYPES.has(it.type);
    rows.push([
      i + 1, wrongTypeLabel(it.type),
      it.knowledgePoint || WRONG_BOOK_UNCLASSIFIED, it.stem, isText ? '（文本 / 代码作答）' : wrongOptionsText(it.options),
      isText ? (it.answerText || '') : wrongAnswerLabel(it.correctIndexes, it.options),
      isText ? (it.myAnswerText || '未作答') : wrongAnswerLabel(it.myIndexes, it.options),
      it.analysis || '', it.occurrences || 0, `${kind}「${src.title || ''}」`,
      fmtCsvTime(src.submittedAt || it.lastWrongAt), it.mastered ? '已掌握' : '待攻克',
    ]);
  });
  sendCsvDownload(res, 'wrong-book.csv', '学习不通-错题本.csv', rows);
});

app.get('/api/student/wrong-book/practices', auth('student'), async (req, res) => {
  let page = req.query.page == null || req.query.page === '' ? 1 : Number(req.query.page);
  let pageSize = req.query.pageSize == null || req.query.pageSize === '' ? 20 : Number(req.query.pageSize);
  if (!Number.isInteger(page) || page < 1) return res.status(400).json({ error: '页码不正确' });
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 20) return res.status(400).json({ error: '每页数量需在 1–20 之间' });
  const total = Number((await q1('SELECT COUNT(*) AS n FROM integration_wrong_practice WHERE user_id=?', [req.user.uid]))?.n || 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (page > totalPages) page = totalPages;
  const rows = await q(
    `SELECT id, title, question_count, status, score, correct_count, submitted_at, created_at
       FROM integration_wrong_practice WHERE user_id=? ORDER BY id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
    [req.user.uid]);
  res.json({ practices: rows.map(wrongPracticeListItem), total, page, pageSize, totalPages });
});

// v0.0.23 删除本人一套重练记录（未交卷 / 已交卷均可删除，不影响错题本与掌握状态）
app.delete('/api/student/wrong-book/practice/:id', auth('student'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: '重练卷不存在' });
  const r = await pool.query('DELETE FROM integration_wrong_practice WHERE id=? AND user_id=?', [id, req.user.uid]);
  if (!r[0].affectedRows) return res.status(404).json({ error: '重练卷不存在' });
  res.json({ ok: true, id });
});

app.post('/api/student/wrong-book/practice', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const body = req.body || {};
  const scope = body.scope == null || body.scope === '' ? 'pending' : String(body.scope);
  if (!['pending', 'all'].includes(scope)) return res.status(400).json({ error: '重练范围不正确' });
  const kp = typeof body.knowledgePoint === 'string' ? body.knowledgePoint.trim().slice(0, 40) : '';
  let count = 0;
  if (body.count != null && body.count !== '' && body.count !== 'all' && Number(body.count) !== 0) {
    count = Number(body.count);
    if (!Number.isInteger(count) || count < 1 || count > WRONG_PRACTICE_LIMIT) {
      return res.status(400).json({ error: `题量需要在 1–${WRONG_PRACTICE_LIMIT} 道之间` });
    }
  }
  const wb = await buildStudentWrongBook(uid);
  let poolItems = wb.items.filter((it) => (scope === 'all' ? true : !it.mastered));
  if (kp && kp !== 'all') poolItems = poolItems.filter((it) => it.knowledgePoint === kp);
  if (!poolItems.length) {
    return res.status(400).json({
      error: scope === 'pending'
        ? '待攻克错题里还没有符合条件的内容，可以换个知识点，或把范围切到全部错题'
        : '当前筛选下没有可用于重练的错题',
    });
  }
  const picked = shuffleCopy(poolItems).slice(0, count === 0 ? WRONG_PRACTICE_LIMIT : count);
  const questions = picked.map((it) => {
    const src0 = it.latestSource || {};
    if (WRONGBOOK_TEXT_TYPES.has(it.type)) {
      const meta = it.meta && typeof it.meta === 'object' ? it.meta : {};
      return {
        wrongId: it.id, type: it.type, stem: it.stem, options: [], correctIndexes: [], myIndexes: [],
        answerText: it.answerText || '', myAnswerText: it.myAnswerText || '',
        tolerance: it.tolerance == null ? null : Number(it.tolerance),
        acceptedAnswers: Array.isArray(meta.acceptedAnswers) ? meta.acceptedAnswers : [],
        language: meta.language || CODE_DEFAULT_LANGUAGE,
        testCases: Array.isArray(meta.testCases) ? meta.testCases.slice(0, CODE_LIMITS.testMax) : [],
        analysis: it.analysis || '', knowledgePoint: it.knowledgePoint || WRONGBOOK_UNCLASSIFIED,
        occurrences: it.occurrences || 0,
        latestSource: { kind: src0.kind || '', title: src0.title || '', submittedAt: src0.submittedAt || it.lastWrongAt || null },
      };
    }
    let options = it.options.slice();
    let correctIndexes = it.correctIndexes.slice();
    let myIndexes = (it.myIndexes || []).slice();
    // 单选 / 多选打乱选项顺序，让每次重练都有新鲜感；判断题保持「正确 / 错误」顺序
    if (it.type !== 'judge' && options.length > 1) {
      const order = shuffleCopy(options.map((_, i) => i));
      options = order.map((i) => it.options[i]);
      const remap = new Map(order.map((oldPos, newPos) => [oldPos, newPos]));
      correctIndexes = it.correctIndexes.map((i) => remap.get(i)).filter((i) => i != null).sort((a, b) => a - b);
      myIndexes = (it.myIndexes || []).map((i) => remap.get(i)).filter((i) => i != null).sort((a, b) => a - b);
    }
    const src = it.latestSource || {};
    return {
      wrongId: it.id, type: it.type, stem: it.stem, options, correctIndexes, myIndexes,
      analysis: it.analysis || '', knowledgePoint: it.knowledgePoint || WRONG_BOOK_UNCLASSIFIED,
      occurrences: it.occurrences || 0,
      latestSource: { kind: src.kind || '', title: src.title || '', submittedAt: src.submittedAt || it.lastWrongAt || null },
    };
  });
  const title = kp && kp !== 'all' ? `错题重练 · ${kp}` : (scope === 'all' ? '错题重练 · 全部错题' : '错题重练 · 待攻克');
  const r = await pool.query(
    `INSERT INTO integration_wrong_practice (user_id, title, question_count, questions_json, status)
     VALUES (?,?,?,?,'open')`, [uid, title.slice(0, 120), questions.length, JSON.stringify(questions)]);
  const row = await q1('SELECT * FROM integration_wrong_practice WHERE id=?', [r[0].insertId]);
  res.json({ ok: true, practice: wrongPracticeView(row) });
});

app.get('/api/student/wrong-book/practice/:id', auth('student'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: '重练卷不存在' });
  const row = await q1('SELECT * FROM integration_wrong_practice WHERE id=? AND user_id=?', [id, req.user.uid]);
  if (!row) return res.status(404).json({ error: '重练卷不存在' });
  res.json({ practice: wrongPracticeView(row) });
});

app.post('/api/student/wrong-book/practice/:id/submit', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: '重练卷不存在' });
  const row = await q1('SELECT * FROM integration_wrong_practice WHERE id=? AND user_id=?', [id, uid]);
  if (!row) return res.status(404).json({ error: '重练卷不存在' });
  const p = mapWrongPractice(row);
  if (p.status === 'submitted') return res.status(409).json({ error: '这套重练卷已经交卷了，可以直接查看结果' });
  const questions = Array.isArray(p.questions) ? p.questions : [];
  const rawAnswers = Array.isArray(req.body?.answers) ? req.body.answers : null;
  if (!rawAnswers || rawAnswers.length !== questions.length) {
    return res.status(400).json({ error: '请完成全部题目后再交卷' });
  }
  const normalized = [];
  for (let i = 0; i < questions.length; i++) {
    const qq = questions[i];
    if (WRONGBOOK_TEXT_TYPES.has(qq.type)) {
      const raw = rawAnswers[i];
      const text = String(raw == null ? '' : raw).trim();
      if (!text) return res.status(400).json({ error: `第 ${i + 1} 题还没有作答` });
      if (text.length > 5000) return res.status(400).json({ error: `第 ${i + 1} 题答案过长（最多 5000 字）` });
      normalized.push({ text, correct: false, selfCheck: false });
      continue;
    }
    const raw = Array.isArray(rawAnswers[i]) ? rawAnswers[i] : (rawAnswers[i] == null ? [] : [rawAnswers[i]]);
    const arr = [...new Set(raw.map(Number).filter((n) => Number.isInteger(n)))].sort((a, b) => a - b);
    if (!arr.length) return res.status(400).json({ error: `第 ${i + 1} 题还没有作答` });
    if (arr.some((n) => n < 0 || n >= (qq.options || []).length)) return res.status(400).json({ error: `第 ${i + 1} 题的选项不正确` });
    if (qq.type !== 'multiple' && arr.length !== 1) return res.status(400).json({ error: `第 ${i + 1} 题只能选择一个选项` });
    normalized.push(arr);
  }
  let correctCount = 0;
  for (let i = 0; i < questions.length; i += 1) {
    const qq = questions[i];
    if (WRONGBOOK_TEXT_TYPES.has(qq.type)) {
      const rec = normalized[i];
      const text = rec.text;
      let ok = false;
      if (qq.type === 'fill') {
        const accepted = Array.isArray(qq.acceptedAnswers) && qq.acceptedAnswers.length ? qq.acceptedAnswers : String(qq.answerText || '').split('/').map((x) => x.trim()).filter(Boolean);
        const norm = normalizeTextAnswer(text);
        ok = accepted.length ? accepted.some((a) => normalizeTextAnswer(a) === norm) : norm === normalizeTextAnswer(qq.answerText || '');
      } else if (qq.type === 'calc') {
        const num = Number(text);
        const ans = Number(qq.answerText);
        const tol = qq.tolerance == null ? CALC_DEFAULT_TOLERANCE : Number(qq.tolerance);
        ok = text !== '' && Number.isFinite(num) && Number.isFinite(ans) && Math.abs(num - ans) <= tol + 1e-12;
      } else if (qq.type === 'code') {
        const tests = Array.isArray(qq.testCases) ? qq.testCases : [];
        if (tests.length && languageAvailable(qq.language || CODE_DEFAULT_LANGUAGE)) {
          try {
            const cr = await runCodeSandbox({ source: text, language: qq.language || CODE_DEFAULT_LANGUAGE, testCases: tests, timeLimitMs: CODE_DEFAULT_TIME_MS, memoryLimitMb: CODE_DEFAULT_MEMORY_MB });
            const total = Number(cr.totalCount || tests.length);
            ok = total > 0 && Number(cr.passedCount || 0) >= total;
            rec.selfCheck = false;
          } catch { ok = false; }
        } else {
          // 无测试用例时按“已提交并对照参考解析自评”处理，不计入正式成绩
          ok = true; rec.selfCheck = true;
        }
      }
      rec.correct = ok;
      if (ok) correctCount += 1;
      continue;
    }
    const correctIndexes = Array.isArray(qq.correctIndexes) ? qq.correctIndexes.slice().sort((a, b) => a - b) : [];
    const mine = normalized[i];
    if (mine.length === correctIndexes.length && mine.every((x, k) => x === correctIndexes[k])) correctCount += 1;
  }
  const score = Math.round((correctCount / Math.max(1, questions.length)) * 100);
  const r = await pool.query(
    `UPDATE integration_wrong_practice
        SET answers_json=?, status='submitted', score=?, correct_count=?, submitted_at=NOW(3)
      WHERE id=? AND user_id=? AND status='open'`,
    [JSON.stringify(normalized), score, correctCount, id, uid]);
  if (!r[0].affectedRows) return res.status(409).json({ error: '这套重练卷已经交卷了，可以直接查看结果' });
  const updated = await q1('SELECT * FROM integration_wrong_practice WHERE id=?', [id]);
  res.json({ ok: true, practice: wrongPracticeView(updated) });
});

app.get('/api/student/wrong-book/practice/:id/export.csv', auth('student'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: '重练卷不存在' });
  const row = await q1('SELECT * FROM integration_wrong_practice WHERE id=? AND user_id=?', [id, req.user.uid]);
  if (!row) return res.status(404).json({ error: '重练卷不存在' });
  const p = mapWrongPractice(row);
  const questions = Array.isArray(p.questions) ? p.questions : [];
  const answers = Array.isArray(p.answers) ? p.answers : [];
  const submitted = p.status === 'submitted';
  const header = ['序号', '题型', '知识点', '题干', '选项'];
  if (submitted) header.push('正确答案', '你的答案', '是否正确', '解析');
  else header.push('作答区');
  const rows = [header];
  questions.forEach((qq, i) => {
    const typeLabel = wrongTypeLabel(qq.type);
    const isText = WRONGBOOK_TEXT_TYPES.has(qq.type);
    const rowCells = [i + 1, typeLabel, qq.knowledgePoint || WRONG_BOOK_UNCLASSIFIED, qq.stem, isText ? '（文本 / 代码作答）' : wrongOptionsText(qq.options)];
    if (submitted) {
      if (isText) {
        const raw = answers[i];
        const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : { text: String(raw == null ? '' : raw), correct: false, selfCheck: false };
        rowCells.push(qq.answerText || '', String(obj.text || ''), obj.selfCheck ? '自评' : (obj.correct ? '正确' : '错误'), qq.analysis || '');
        rows.push(rowCells);
        return;
      }
      const mine = Array.isArray(answers[i]) ? answers[i] : [];
      const correctIndexes = Array.isArray(qq.correctIndexes) ? qq.correctIndexes.slice().sort((a, b) => a - b) : [];
      const ok = mine.length === correctIndexes.length && mine.every((x, k) => x === correctIndexes[k]);
      rowCells.push(wrongAnswerLabel(correctIndexes, qq.options), wrongAnswerLabel(mine, qq.options), ok ? '正确' : '错误', qq.analysis || '');
    } else {
      const box = qq.type === 'multiple' ? '□' : '○';
      rowCells.push((qq.options || []).map((o, j) => `${box} ${WRONG_LETTERS[j] || (j + 1)}`).join('  '));
    }
    rows.push(rowCells);
  });
  const fn = `${p.title || '错题重练卷'}-${p.id}.csv`;
  sendCsvDownload(res, `wrong-practice-${p.id}.csv`, fn, rows);
});

// ---- v0.0.23 错题手动移除与薄弱知识点趋势 ----
app.delete('/api/student/wrong-book/:id', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const id = String(req.params.id || '').trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(id)) return res.status(400).json({ error: '错题编号不正确' });
  const before = await buildStudentWrongBook(uid);
  if (!before.items.some((x) => x.id === id)) return res.status(404).json({ error: '错题不存在或已经移除' });
  await q(
    `INSERT INTO integration_wrong_removal (user_id, question_hash, removed_at) VALUES (?,?,NOW(3))
     ON DUPLICATE KEY UPDATE removed_at=NOW(3)`, [uid, id]);
  res.json({ ok: true, ...(await buildStudentWrongBook(uid)) });
});

function pickBestQuizAttempt(attempts) {
  if (!attempts.length) return null;
  return attempts.slice().sort((a, b) => Number(b.score) - Number(a.score) || Number(b.attemptNo) - Number(a.attemptNo))[0];
}

function targetedPracticeCorrect(qq, answer) {
  if (!qq) return false;
  if (qq.type === 'multiple') {
    const a = Array.isArray(answer) ? answer.map(Number).filter((n) => Number.isInteger(n)).sort((x, y) => x - y) : [];
    const b = Array.isArray(qq.answer) ? qq.answer.map(Number).filter((n) => Number.isInteger(n)).sort((x, y) => x - y) : [];
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  return Number(answer) === Number(qq.answer);
}

// 把一次答题记录拆成「知识点 × 对错」样本；随堂测验取每人最高分一次，正式考试取最高已批改一次，口径与学情一致
async function collectKpSamples({ classId = null, studentUid = null } = {}) {
  const classes = classId
    ? await q('SELECT id, name FROM integration_class WHERE id=?', [classId])
    : await q(
      `SELECT DISTINCT c.id, c.name FROM integration_class c
         JOIN integration_class_member m ON m.class_id=c.id WHERE m.user_id=? ORDER BY c.id`, [studentUid]);
  const samples = [];
  let ord = 0;
  const pushSample = ({ name, correct, ts, studentId, studentName, eventKey }) => {
    samples.push({
      name: String(name || WRONG_BOOK_UNCLASSIFIED).trim() || WRONG_BOOK_UNCLASSIFIED,
      correct: !!correct, ts: Number(ts) || 0, eventKey: String(eventKey || `ev:${ord}`),
      studentId: studentId == null ? null : Number(studentId), studentName: studentName || '', _ord: ord++,
    });
  };
  for (const cls of classes) {
    const members = studentUid
      ? [{ id: studentUid, name: '' }]
      : await q(
        `SELECT u.id, u.name FROM integration_class_member m JOIN users u ON u.id=m.user_id
          WHERE m.class_id=? ORDER BY u.id`, [cls.id]);
    const bankRows = await q('SELECT * FROM integration_question WHERE class_id=?', [cls.id]);
    const kpLookup = buildQuestionKpLookup(bankRows.map(mapQuestionBankRow));
    const quizRows = await q('SELECT * FROM integration_quiz WHERE class_id=? ORDER BY id', [cls.id]);
    const examRows = await q("SELECT * FROM integration_exam WHERE class_id=? AND status <> 'draft' ORDER BY id", [cls.id]);
    for (const m of members) {
      for (const qrow of quizRows) {
        const quiz = mapQuiz(qrow);
        const best = pickBestQuizAttempt(await loadQuizAttempts(quiz.id, m.id));
        if (!best) continue;
        const answers = Array.isArray(best.answers) ? best.answers : [];
        quiz.questions.forEach((qq, i) => {
          const kp = resolveQuestionKp(qq, kpLookup) || WRONG_BOOK_UNCLASSIFIED;
          pushSample({
            name: kp, correct: quizAnswerIsCorrect(qq, answers[i]), ts: wrongBookTime(best.submittedAt),
            studentId: m.id, studentName: m.name || '', eventKey: `quiz:${quiz.id}:${m.id}`,
          });
        });
      }
      for (const erow of examRows) {
        const best = pickBestExamAttempt(await loadExamAttempts(erow.id, m.id));
        if (!best) continue;
        const questions = parseExamQuestions(erow);
        const review = buildExamReview(questions, best);
        for (const r of review) {
          if (r.pending) continue;
          const opts = Array.isArray(r.options) ? r.options : [];
          const kp = resolveQuestionKp({
            type: r.type, stem: r.title || '', options: opts.map((o) => o.title), knowledgePoint: r.knowledgePoint || '',
          }, kpLookup) || WRONG_BOOK_UNCLASSIFIED;
          pushSample({
            name: kp, correct: !!r.correct, ts: wrongBookTime(best.submittedAt),
            studentId: m.id, studentName: m.name || '', eventKey: `exam:${erow.id}:${m.id}`,
          });
        }
      }
      const bEvs = await loadBuiltinQuizEvents(m.id, 200);
      for (const ev of bEvs) {
        const info = builtinEventInfo(ev);
        pushSample({ name: info.knowledgePoint || WRONG_BOOK_UNCLASSIFIED, correct: !!info.correct, ts: info._ts, studentId: m.id, studentName: m.name || '', eventKey: `builtin:${info.courseId || ''}:${info.lessonIndex}:${info.questionIndex}:${info._id}` });
      }
    }
  }
  if (studentUid && !classId) {
    const bEvs = await loadBuiltinQuizEvents(studentUid, 300);
    for (const ev of bEvs) {
      const info = builtinEventInfo(ev);
      pushSample({ name: info.knowledgePoint || WRONG_BOOK_UNCLASSIFIED, correct: !!info.correct, ts: info._ts, studentId: studentUid, studentName: '', eventKey: `builtin:${info.courseId || ''}:${info.lessonIndex}:${info.questionIndex}:${info._id}` });
    }
  }
  // v0.28.0 针对性练习也作为学员个人知识追踪样本（只用于学员自身掌握度，不进教师班级统计）
  if (studentUid && !classId) {
    const tpRows = await q("SELECT * FROM integration_targeted_practice WHERE user_id=? AND status='submitted' ORDER BY id", [studentUid]);
    for (const tp of tpRows) {
      const pqs = typeof tp.questions_json === 'string' ? safeJson(tp.questions_json) : tp.questions_json;
      const pans = typeof tp.answers_json === 'string' ? safeJson(tp.answers_json) : tp.answers_json;
      if (!Array.isArray(pqs)) continue;
      pqs.forEach((qq, i) => {
        const name = qq.knowledgePoint || tp.knowledge_point || WRONG_BOOK_UNCLASSIFIED;
        pushSample({ name, correct: targetedPracticeCorrect(qq, Array.isArray(pans) ? pans[i] : undefined), ts: wrongBookTime(tp.submitted_at), studentId: studentUid, studentName: '', eventKey: `practice:${tp.id}` });
      });
    }
  }
  return samples;
}

function summarizeKpSamples(samples) {
  const grouped = new Map();
  for (const smp of samples) {
    if (!grouped.has(smp.name)) grouped.set(smp.name, []);
    grouped.get(smp.name).push(smp);
  }
  const rows = [...grouped.entries()].map(([name, list]) => {
    list.sort((a, b) => a.ts - b.ts || a._ord - b._ord);
    const total = list.length;
    const correct = list.filter((x) => x.correct).length;
    // 趋势按「测评事件」而不是单道题计算：一次测验 / 考试里同一知识点的多道题合成一个事件，避免同卷题序被当成走势
    const eventMap = new Map();
    for (const x of list) {
      if (!eventMap.has(x.eventKey)) eventMap.set(x.eventKey, { ts: x.ts, ord: x._ord, correct: 0, total: 0 });
      const ev = eventMap.get(x.eventKey);
      ev.correct += x.correct ? 1 : 0;
      ev.total += 1;
    }
    const events = [...eventMap.values()].sort((a, b) => a.ts - b.ts || a.ord - b.ord);
    const eventAccs = events.map((ev) => Math.round((ev.correct / Math.max(1, ev.total)) * 100));
    const avgOf = (arr) => arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null;
    const recentAccuracy = avgOf(eventAccs.slice(-5));
    const previousAccuracy = avgOf(eventAccs.slice(-10, -5));
    const weightedAccuracy = total ? Math.round((correct / total) * 100) : 0;
    const recentEvents = events.slice(-5);
    const recentTotal = recentEvents.reduce((a, ev) => a + ev.total, 0);
    const recentCorrect = recentEvents.reduce((a, ev) => a + ev.correct, 0);
    const recentWeightedAccuracy = recentTotal ? Math.round((recentCorrect / recentTotal) * 100) : null;
    const delta = previousAccuracy == null ? null : recentAccuracy - previousAccuracy;
    const trend = previousAccuracy == null ? 'new' : (delta >= 10 ? 'up' : (delta <= -10 ? 'down' : 'flat'));
    const ids = new Set(list.map((x) => x.studentId).filter((v) => v != null));
    const wrongStudents = [...new Set(list.filter((x) => !x.correct && x.studentName).map((x) => x.studentName))];
    return {
      name, total, correct, wrong: total - correct, accuracy: total ? Math.round((correct / total) * 100) : 0,
      weightedAccuracy, recentWeightedAccuracy,
      recentAccuracy, previousAccuracy, delta, trend, assessmentCount: events.length,
      studentCount: ids.size, wrongStudents, wrongStudentCount: wrongStudents.length,
    };
  });
  // 最容易出错的排在最前；「未分类」放最后，提示优先补齐题库知识点
  rows.sort((a, b) => {
    const au = a.name === WRONG_BOOK_UNCLASSIFIED ? 1 : 0;
    const bu = b.name === WRONG_BOOK_UNCLASSIFIED ? 1 : 0;
    return au - bu || a.accuracy - b.accuracy || b.wrong - a.wrong || b.total - a.total || a.name.localeCompare(b.name, 'zh-CN');
  });
  return rows;
}

app.get('/api/student/wrong-book/weak-kps', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const cid = Number(req.query.classId || 0);
  if (cid) {
    const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [cid, uid]);
    if (!member) return res.status(403).json({ error: '你不在该班级中' });
  }
  const samples = await collectKpSamples(cid ? { classId: cid } : { studentUid: uid });
  const knowledgePoints = summarizeKpSamples(samples);
  const wb = await buildStudentWrongBook(uid, { classId: cid || null });
  const statMap = new Map((wb.summary.knowledgePoints || []).map((k) => [k.name, k]));
  for (const k of knowledgePoints) {
    const st = statMap.get(k.name);
    k.pending = st ? st.pending : 0;
    k.mastered = st ? st.mastered : 0;
  }
  // 学员视角：当前还有待攻克错题的知识点排前面，再按答对率从低到高；「未分类」放最后
  knowledgePoints.sort((a, b) => {
    const ap = a.pending > 0 ? 0 : 1;
    const bp = b.pending > 0 ? 0 : 1;
    const au = a.name === WRONG_BOOK_UNCLASSIFIED ? 1 : 0;
    const bu = b.name === WRONG_BOOK_UNCLASSIFIED ? 1 : 0;
    return ap - bp || au - bu || a.accuracy - b.accuracy || b.pending - a.pending || b.wrong - a.wrong || a.name.localeCompare(b.name, 'zh-CN');
  });
  res.json({
    summary: { sampleCount: samples.length, knowledgePointCount: knowledgePoints.length },
    knowledgePoints,
  });
});

app.get('/api/teacher/classes/:id/weak-kps', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const samples = await collectKpSamples({ classId });
  const knowledgePoints = summarizeKpSamples(samples);
  const studentCount = new Set(samples.map((x) => x.studentId).filter((v) => v != null)).size;
  res.json({
    summary: { sampleCount: samples.length, knowledgePointCount: knowledgePoints.length, studentCount },
    knowledgePoints,
  });
});

// ================= v0.30.0 课堂互动、直播回放与 AI 复盘 =================
// E2：生成课堂复盘（确定性统计 + 在线时 AI 润色），教师确认后可发布为班级公告
app.post('/api/teacher/classes/:id/recap', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  try {
    const members = await q('SELECT m.user_id, u.name FROM integration_class_member m JOIN users u ON u.id=m.user_id WHERE m.class_id=?', [classId]);
    const memberIds = new Set(members.map((m) => Number(m.user_id)));
    const nameOf = new Map(members.map((m) => [Number(m.user_id), m.name || '学员']));
    const signin = await q1('SELECT * FROM integration_signin WHERE class_id=? ORDER BY id DESC LIMIT 1', [classId]);
    let signinInfo = null;
    if (signin) {
      const recs = await q('SELECT user_id FROM integration_signin_record WHERE signin_id=?', [signin.id]);
      const signed = new Set(recs.map((r) => Number(r.user_id)));
      const missing = members.filter((m) => !signed.has(Number(m.user_id))).map((m) => m.name || '学员');
      signinInfo = { id: signin.id, title: signin.title || '', mode: signin.mode || 'code', signed: signed.size, total: members.length, missing: missing.slice(0, 8), missingCount: missing.length };
    }
    const quizRow = await q1("SELECT * FROM integration_quiz WHERE class_id=? AND status<>'draft' ORDER BY id DESC LIMIT 1", [classId]).catch(() => null);
    let quizInfo = null;
    if (quizRow) {
      const st = await q1('SELECT COUNT(*) AS n, AVG(score) AS avg FROM integration_quiz_submission WHERE quiz_id=?', [quizRow.id]);
      quizInfo = { id: quizRow.id, title: quizRow.title, submitted: Number(st?.n || 0), avgScore: st && st.n ? Math.round(Number(st.avg)) : null, passLine: Number(quizRow.pass_score || 60) };
    }
    const pollRow = await q1('SELECT * FROM integration_poll WHERE class_id=? ORDER BY id DESC LIMIT 1', [classId]).catch(() => null);
    let pollInfo = null;
    if (pollRow) {
      const votes = await q('SELECT option_idx, COUNT(*) AS n FROM integration_poll_vote WHERE poll_id=? GROUP BY option_idx', [pollRow.id]);
      const total = votes.reduce((a, v) => a + Number(v.n || 0), 0);
      let opts = [];
      try { opts = typeof pollRow.options === 'string' ? JSON.parse(pollRow.options) : (pollRow.options || []); } catch { opts = []; }
      const leader = votes.slice().sort((a, b) => Number(b.n) - Number(a.n))[0];
      pollInfo = { id: pollRow.id, title: pollRow.title, total, leading: leader && opts[leader.option_idx] ? `${opts[leader.option_idx]}（${leader.n} 票）` : '' };
    }
    const rushRow = await q1("SELECT * FROM integration_rush WHERE class_id=? ORDER BY id DESC LIMIT 1", [classId]).catch(() => null);
    let rushInfo = null;
    if (rushRow) {
      const n = await q1('SELECT COUNT(*) AS n FROM integration_rush_response WHERE rush_id=?', [rushRow.id]);
      rushInfo = { id: rushRow.id, question: rushRow.question || '', responded: Number(n?.n || 0) };
    }
    const discCount = await q1('SELECT COUNT(*) AS n FROM integration_discussion WHERE class_id=?', [classId]).catch(() => ({ n: 0 }));
    const homework = await q1("SELECT h.title, COUNT(s.user_id) AS submitted FROM integration_homework h LEFT JOIN integration_homework_submission s ON s.homework_id=h.id WHERE h.class_id=? GROUP BY h.id ORDER BY h.id DESC LIMIT 1", [classId]).catch(() => null);
    const recentEvents = await q('SELECT event_type, payload, created_at FROM learn_event WHERE class_id=? ORDER BY id DESC LIMIT 30', [classId]).catch(() => []);
    const stats = {
      className: own.cls.name, term: own.cls.term || '', memberCount: members.length,
      signin: signinInfo, quiz: quizInfo, poll: pollInfo, rush: rushInfo,
      discussionCount: Number(discCount?.n || 0), homework: homework ? { title: homework.title, submitted: Number(homework.submitted || 0) } : null,
      recentEventCount: recentEvents.length,
    };
    const lines = [];
    lines.push(`# 《${own.cls.name}》课堂复盘`);
    lines.push(`- 班级人数：${members.length} 人`);
    if (signinInfo) lines.push(`- 签到：${signinInfo.title || '课堂签到'}，已签 ${signinInfo.signed}/${signinInfo.total} 人${signinInfo.missingCount ? `；未签 ${signinInfo.missingCount} 人（${signinInfo.missing.join('、')}${signinInfo.missingCount > signinInfo.missing.length ? ' 等' : ''}）` : '，全员到齐'}`);
    else lines.push('- 签到：这节课还没有发起签到记录。');
    if (quizInfo) lines.push(`- 随堂测验：${quizInfo.title}，已交 ${quizInfo.submitted} 人，平均分 ${quizInfo.avgScore == null ? '—' : quizInfo.avgScore}（及格线 ${quizInfo.passLine}）`);
    if (pollInfo) lines.push(`- 投票：${pollInfo.title}，共 ${pollInfo.total} 票${pollInfo.leading ? `，最集中的选项：${pollInfo.leading}` : ''}`);
    if (rushInfo) lines.push(`- 抢答：${rushInfo.question}，${rushInfo.responded} 人参与`);
    if (homework) lines.push(`- 最近作业：${homework.title}，已提交 ${homework.submitted} 人`);
    lines.push(`- 主题讨论：共 ${Number(discCount?.n || 0)} 个话题`);
    const deterministic = lines.join('\n');
    let finalText = deterministic, source = 'stats';
    try {
      const st = await getAiEngineStatus();
      if (st.online) {
        const reply = await collectAiReply({
          message: '请根据下面的课堂真实数据，用中文生成一份简洁、可发布的课堂复盘：先列 3 条关键事实（带数字），再给 1 条下一步教学建议；不要编造数据。',
          platformContext: `## 课堂真实数据\n${deterministic}\n\n## 最近事件类型\n${recentEvents.slice(0, 12).map((e) => e.event_type).join('、') || '无'}`,
        });
        if (reply.text && reply.text.length >= 20) { finalText = reply.text; source = 'ai'; }
      }
    } catch (e) { /* 回退确定性统计 */ }
    const title = `课堂复盘 · ${own.cls.name} · ${dayjs().utcOffset(480).format('MM-DD HH:mm')}`;
    const r = await pool.query("INSERT INTO integration_class_recap (class_id, teacher_id, title, summary_json, text, status) VALUES (?,?,?,?,?,'draft')", [classId, req.user.uid, title.slice(0, 160), JSON.stringify(stats), finalText]);
    const row = await q1('SELECT * FROM integration_class_recap WHERE id=?', [r[0].insertId]);
    res.json({ ok: true, recap: { id: row.id, title: row.title, text: row.text, stats, source, status: row.status, createdAt: row.created_at } });
  } catch (e) { res.status(500).json({ error: String(e && e.message || e).slice(0, 200) }); }
});
app.get('/api/teacher/classes/:id/recaps', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const rows = await q('SELECT id, title, text, status, published_at, created_at FROM integration_class_recap WHERE class_id=? ORDER BY id DESC LIMIT 10', [classId]);
  res.json({ recaps: rows.map((r) => ({ id: r.id, title: r.title, text: r.text, status: r.status, publishedAt: r.published_at, createdAt: r.created_at })) });
});
app.post('/api/teacher/recaps/:id/publish', auth('teacher'), async (req, res) => {
  const row = await q1('SELECT * FROM integration_class_recap WHERE id=?', [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: '复盘不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  if (row.status === 'published') return res.json({ ok: true, already: true });
  await q('INSERT INTO integration_announcement (class_id, teacher_id, title, content) VALUES (?,?,?,?)', [row.class_id, req.user.uid, row.title.slice(0, 120), String(row.text || '').slice(0, 5000)]);
  await q("UPDATE integration_class_recap SET status='published', published_at=NOW() WHERE id=?", [row.id]);
  res.json({ ok: true });
});

// E4：一键提醒未签到学员（写入站内提醒，不改变签到状态）
app.post('/api/teacher/signins/:id/remind', auth('teacher'), async (req, res) => {
  const signin = await q1('SELECT * FROM integration_signin WHERE id=?', [Number(req.params.id)]);
  if (!signin) return res.status(404).json({ error: '签到不存在' });
  const own = await classOwnedBy(signin.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const members = await q('SELECT m.user_id, u.name FROM integration_class_member m JOIN users u ON u.id=m.user_id WHERE m.class_id=?', [signin.class_id]);
  const signedRows = await q('SELECT user_id FROM integration_signin_record WHERE signin_id=?', [signin.id]);
  const signed = new Set(signedRows.map((r) => Number(r.user_id)));
  const missing = members.filter((m) => !signed.has(Number(m.user_id)));
  const message = `课堂签到提醒：${signin.title || '课堂签到'}还有 ${missing.length} 位同学未签到，请在截止前完成。`.slice(0, 480);
  for (const m of missing) {
    await q('INSERT INTO integration_reminder (class_id, student_id, teacher_id, message) VALUES (?,?,?,?)', [signin.class_id, m.user_id, req.user.uid, message]);
  }
  let pushResult = null;
  try { pushResult = await sendPushToUsers(missing.map((m) => m.user_id), { title: '课堂签到提醒', body: message, url: `#/student/class/${signin.class_id}?tab=checkin`, tag: `signin-${signin.id}`, urgency: 'high' }, { q, force: true }); } catch (e) { console.warn('[hub] push signin remind failed:', e.message); }
  res.json({ ok: true, reminded: missing.length, push: pushResult });
});

app.get('/api/student/quizzes/:id', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const row = await q1(
    `SELECT q.*, c.name AS class_name, COALESCE(co.title, '') AS course_title
       FROM integration_quiz q JOIN integration_class c ON c.id=q.class_id
       LEFT JOIN courses co ON co.id=q.course_id WHERE q.id=?`, [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: '测验不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  const quiz = mapQuiz(row);
  const attempts = await loadQuizAttempts(quiz.id, uid);
  const used = attempts.length;
  const latest = used ? attempts[used - 1] : null;
  const best = used ? [...attempts].sort((a, b) => b.score - a.score || a.attemptNo - b.attemptNo)[0] : null;
  const attemptsLeft = quiz.maxAttempts === 0 ? null : Math.max(0, quiz.maxAttempts - used);
  const canSubmit = quiz.status === 'open' && (quiz.maxAttempts === 0 || used < quiz.maxAttempts);
  const canReview = !canSubmit && !!latest;
  let my = null;
  if (best && latest) {
    my = {
      submitted: true, score: best.score, correctCount: best.correctCount, totalCount: best.totalCount,
      submittedAt: best.submittedAt, passed: best.score >= Number(quiz.passScore),
      attemptNo: best.attemptNo, bestAttemptNo: best.attemptNo, latestAttemptNo: latest.attemptNo,
      attemptsUsed: used, maxAttempts: quiz.maxAttempts, attemptsLeft, canRetake: canSubmit,
      attempts: attempts.map((a) => ({
        attemptNo: a.attemptNo, score: a.score, correctCount: a.correctCount, totalCount: a.totalCount,
        submittedAt: a.submittedAt, passed: a.score >= Number(quiz.passScore), isBest: a.attemptNo === best.attemptNo,
      })),
    };
  }
  // 还能作答时按（测验+学员+次数）确定性打乱题序与选项且不下发答案；停止作答后按原始顺序展示答案解析
  const attemptNo = used + 1;
  let displayPairs = quiz.questions.map((qq, i) => ({ qq, i }));
  if (canSubmit && quiz.shuffleQuestions && displayPairs.length > 1) {
    const order = quizQuestionDisplayOrder(quiz.id, uid, attemptNo, displayPairs.length);
    displayPairs = order.map((origIdx) => displayPairs[origIdx]);
  }
  const questions = displayPairs.map(({ qq, i }) => {
    let options = qq.options;
    if (canSubmit && quiz.shuffleOptions && (qq.type === 'single' || qq.type === 'multiple')) {
      options = optionDisplayOrder(quiz.id, uid, i, qq.options.length).map((idx) => qq.options[idx]);
    }
    const out = { index: i, type: qq.type, stem: qq.stem, options };
    if (qq.type === 'calc') out.tolerance = qq.tolerance == null ? CALC_DEFAULT_TOLERANCE : qq.tolerance;
    if (canReview) {
      out.answer = qq.answer;
      if (qq.type === 'fill') out.acceptedAnswers = (Array.isArray(qq.acceptedAnswers) && qq.acceptedAnswers.length) ? qq.acceptedAnswers : normalizeAcceptedAnswers(qq.answer);
      out.analysis = qq.analysis || '';
    }
    return out;
  });
  res.json({
    quiz: {
      id: quiz.id, classId: quiz.classId, className: row.class_name, courseId: quiz.courseId, courseTitle: row.course_title || '',
      title: quiz.title, passScore: quiz.passScore, maxAttempts: quiz.maxAttempts, shuffleOptions: quiz.shuffleOptions, shuffleQuestions: quiz.shuffleQuestions,
      questionCount: quiz.questionCount, status: quiz.status, createdAt: quiz.createdAt,
    },
    questions,
    my,
    myAnswers: canReview && latest ? latest.answers : null,
    canSubmit,
    review: canReview,
  });
});

app.post('/api/student/quizzes/:id/submit', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const quizId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_quiz WHERE id=?', [quizId]);
  if (!row) return res.status(404).json({ error: '测验不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  if (row.status !== 'open') return res.status(400).json({ error: '测验已结束，无法提交' });
  const quiz = mapQuiz(row);
  const attempts = await loadQuizAttempts(quizId, uid);
  const used = attempts.length;
  if (quiz.maxAttempts > 0 && used >= quiz.maxAttempts) {
    return res.status(409).json({ error: `已达到作答次数上限（最多 ${quiz.maxAttempts} 次）` });
  }
  const raw = Array.isArray(req.body?.answers) ? req.body.answers : [];
  if (raw.length !== quiz.questions.length) return res.status(400).json({ error: '请完成全部题目后再提交' });
  const answers = [];
  for (let i = 0; i < quiz.questions.length; i++) {
    const qq = quiz.questions[i];
    const given = raw[i];
    if (qq.type === 'fill' || qq.type === 'calc') {
      const base = typeof given === 'string' ? given : (typeof given === 'number' && Number.isFinite(given) ? String(given) : '');
      // 保留学员原始大小写，复盘时展示更自然；判分时由 examLocalAutoCorrect 统一规范化比较
      const text = base.trim().replace(/\s+/g, ' ');
      if (!text) return res.status(400).json({ error: `请完成第 ${i + 1} 题` });
      if (text.length > 200) return res.status(400).json({ error: `第 ${i + 1} 题答案请控制在 200 字以内` });
      answers.push(text);
      continue;
    }
    const order = (quiz.shuffleOptions && (qq.type === 'single' || qq.type === 'multiple'))
      ? optionDisplayOrder(quizId, uid, i, qq.options.length)
      : qq.options.map((_, idx) => idx);
    if (qq.type === 'multiple') {
      if (!Array.isArray(given) || !given.length) return res.status(400).json({ error: `请完成第 ${i + 1} 题（多选题至少选择 1 项）` });
      if (given.some((v) => typeof v !== 'number' || !Number.isInteger(v))) return res.status(400).json({ error: `第 ${i + 1} 题答案不正确` });
      const picked = [...new Set(given)];
      if (picked.some((n) => n < 0 || n >= qq.options.length)) return res.status(400).json({ error: `第 ${i + 1} 题答案不正确` });
      answers.push(picked.map((n) => order[n]).sort((a, b) => a - b));
    } else {
      if (typeof given !== 'number' || !Number.isInteger(given)) return res.status(400).json({ error: `第 ${i + 1} 题答案不正确` });
      if (given < 0 || given >= qq.options.length) return res.status(400).json({ error: `第 ${i + 1} 题答案不正确` });
      answers.push(order[given]);
    }
  }
  let correct = 0;
  quiz.questions.forEach((qq, i) => {
    if (quizAnswerIsCorrect(qq, answers[i])) correct += 1;
  });
  const total = quiz.questions.length;
  const score = total ? Math.round((correct / total) * 100) : 0;
  const attemptNo = used + 1;
  const prevBest = await q1('SELECT score FROM integration_quiz_submission WHERE quiz_id=? AND user_id=?', [quizId, uid]);
  const isBest = !prevBest || score > Number(prevBest.score);
  const bestScore = Math.max(score, prevBest ? Number(prevBest.score) : 0);
  await q(
    'INSERT INTO integration_quiz_attempt (quiz_id, user_id, attempt_no, answers, score, correct_count, total_count) VALUES (?,?,?,?,?,?,?)',
    [quizId, uid, attemptNo, JSON.stringify(answers), score, correct, total]);
  if (!prevBest) {
    await q(
      'INSERT INTO integration_quiz_submission (quiz_id, user_id, answers, score, correct_count, total_count) VALUES (?,?,?,?,?,?)',
      [quizId, uid, JSON.stringify(answers), score, correct, total]);
  } else if (isBest) {
    await q(
      'UPDATE integration_quiz_submission SET answers=?, score=?, correct_count=?, total_count=?, submitted_at=NOW() WHERE quiz_id=? AND user_id=?',
      [JSON.stringify(answers), score, correct, total, quizId, uid]);
  }
  const passed = bestScore >= Number(quiz.passScore);
  const canRetake = quiz.maxAttempts === 0 || attemptNo < quiz.maxAttempts;
  await addEvent({
    userId: uid, role: 'student', classId: row.class_id, courseId: row.course_id || null, eventType: 'quiz_submit',
    payload: { quizId, title: row.title, score, passed, attemptNo, isBest, bestScore },
  });
  res.json({
    ok: true, attemptNo, score, correctCount: correct, totalCount: total, passed,
    passScore: quiz.passScore, isBest, bestScore, canRetake,
    answers, correctAnswers: canRetake ? undefined : quiz.questions.map((qq) => (qq.type === 'fill' ? ((Array.isArray(qq.acceptedAnswers) && qq.acceptedAnswers.length) ? qq.acceptedAnswers : normalizeAcceptedAnswers(qq.answer)) : qq.answer)),
  });
});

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

// ================= v0.31.0 全局搜索 / 通知中心 / 版本检测 =================
app.get('/api/search', auth(), async (req, res) => {
  const qStr = String(req.query.q || '').trim().slice(0, 60);
  if (!qStr) return res.json({ groups: [] });
  const like = `%${qStr.replace(/[%_]/g, '\\$&')}%`;
  const role = req.user.role; const uid = req.user.uid;
  let classIds = [];
  if (role === 'teacher') classIds = (await q('SELECT id FROM integration_class WHERE teacher_id=?', [uid])).map((r) => Number(r.id));
  else classIds = (await q('SELECT class_id FROM integration_class_member WHERE user_id=?', [uid])).map((r) => Number(r.class_id));
  const groups = [];
  const addGroup = (label, items) => { if (items && items.length) groups.push({ label, items: items.slice(0, 8) }); };
  const BUILTIN_SEARCH = [
    { id: 'deep-learning', title: '深度学习核心课：从感知机到 Transformer', lessons: ['从感知机到多层感知机', '损失函数与反向传播', '优化器、过拟合与 TensorFlow.js 真实小模型', '卷积神经网络 CNN', 'RNN、注意力与 Transformer', '训练循环与数据管道', '误差分析、调参与模型部署'] },
    { id: 'python-start', title: 'Python 零基础起步', lessons: ['变量与数据类型', '条件与循环', '函数与模块', '列表与字典', '文件读写与异常'] },
    { id: 'ai-study', title: '用 AI 学会学习', lessons: ['提问与提示词', '拆解学习目标', '用 AI 复盘错题', '建立学习计划'] },
    { id: 'data-literacy', title: '数据分析第一课', lessons: ['数据与指标', '描述统计', '可视化与图表', '相关性与因果'] },
  ];
  const ql = qStr.toLowerCase();
  const builtinHits = [];
  for (const bc of BUILTIN_SEARCH) {
    if (bc.title.toLowerCase().includes(ql)) builtinHits.push({ title: bc.title, sub: '内置课程', url: `#/learn/${bc.id}` });
    bc.lessons.forEach((lt, i) => { if (lt.toLowerCase().includes(ql)) builtinHits.push({ title: lt, sub: bc.title.split('：')[0], url: `#/learn/${bc.id}/${i}` }); });
  }
  addGroup('内置课程', builtinHits);
  const classRows = classIds.length ? await q(`SELECT id, name FROM integration_class WHERE id IN (${classIds.map(() => '?').join(',')}) AND name LIKE ? LIMIT 8`, [...classIds, like]) : [];
  addGroup('班级', classRows.map((c) => ({ title: c.name, sub: '进入班级', url: role === 'teacher' ? `#/teacher/class/${c.id}` : `#/student/class/${c.id}` })));
  if (classIds.length) {
    const ph = classIds.map(() => '?').join(',');
    const anns = await q(`SELECT a.id, a.class_id, a.title, a.content FROM integration_announcement a WHERE a.class_id IN (${ph}) AND a.title LIKE ? ORDER BY a.id DESC LIMIT 8`, [...classIds, like]);
    addGroup('公告', anns.map((a) => ({ title: a.title, sub: String(a.content || '').slice(0, 50), url: role === 'teacher' ? `#/teacher/class/${a.class_id}?tab=manage&sec=announce` : `#/student/class/${a.class_id}?tab=notice` })));
    const resRows = await q(`SELECT id, class_id, title, original_name FROM integration_class_resource WHERE class_id IN (${ph}) AND (title LIKE ? OR original_name LIKE ?) ORDER BY id DESC LIMIT 8`, [...classIds, like, like]);
    addGroup('资料', resRows.map((r) => ({ title: r.title, sub: r.original_name, url: role === 'teacher' ? `#/teacher/class/${r.class_id}?tab=manage&sec=resources` : `#/student/class/${r.class_id}?tab=resources` })));
    const discs = await q(`SELECT id, class_id, title FROM integration_discussion WHERE class_id IN (${ph}) AND (title LIKE ? OR content LIKE ?) ORDER BY id DESC LIMIT 8`, [...classIds, like, like]);
    addGroup('讨论', discs.map((d) => ({ title: d.title, sub: '主题讨论', url: role === 'teacher' ? `#/teacher/class/${d.class_id}?tab=interact&sec=discussions` : `#/student/class/${d.class_id}?tab=discuss` })));
    const hws = await q(`SELECT id, class_id, title FROM integration_homework WHERE class_id IN (${ph}) AND title LIKE ? ORDER BY id DESC LIMIT 8`, [...classIds, like]);
    addGroup('作业', hws.map((h) => ({ title: h.title, sub: '作业', url: role === 'teacher' ? `#/teacher/class/${h.class_id}?tab=learn&sec=homework` : `#/student/homework/${h.id}` })));
    const qzs = await q(`SELECT id, class_id, title FROM integration_quiz WHERE class_id IN (${ph}) AND title LIKE ? ORDER BY id DESC LIMIT 8`, [...classIds, like]);
    addGroup('随堂测验', qzs.map((x) => ({ title: x.title, sub: '测验', url: role === 'teacher' ? `#/teacher/class/${x.class_id}?tab=learn&sec=quiz` : `#/student/quiz/${x.id}` })));
    const exs = await q(`SELECT id, class_id, title FROM integration_exam WHERE class_id IN (${ph}) AND title LIKE ? ORDER BY id DESC LIMIT 8`, [...classIds, like]);
    addGroup('考试', exs.map((x) => ({ title: x.title, sub: '正式考试', url: role === 'teacher' ? `#/teacher/class/${x.class_id}?tab=learn&sec=exam` : `#/student/exam/${x.id}` })));
    if (role === 'teacher') {
      const qb = await q(`SELECT id, class_id, title, type FROM integration_question WHERE class_id IN (${ph}) AND title LIKE ? ORDER BY id DESC LIMIT 8`, [...classIds, like]);
      addGroup('题库', qb.map((x) => ({ title: x.title, sub: x.type || '题目', url: `#/teacher/class/${x.class_id}?tab=learn&sec=question-bank` })));
    }
  }
  const coursesRows = await q('SELECT id, title FROM courses WHERE title LIKE ? ORDER BY id DESC LIMIT 8', [like]).catch(() => []);
  addGroup('课程', coursesRows.map((c) => ({ title: c.title, sub: '课程中心', url: '#/learn' })));
  res.json({ groups });
});

async function collectNotifications(user) {
  const uid = user.uid; const role = user.role;
  const items = [];
  if (role === 'student') {
    const rem = await q('SELECT id, class_id, message, read_at, created_at FROM integration_reminder WHERE student_id=? ORDER BY id DESC LIMIT 15', [uid]).catch(() => []);
    for (const r of rem) items.push({ id: `r${r.id}`, type: '提醒', title: '学习提醒', body: r.message, time: r.created_at, read: !!r.read_at, url: r.class_id ? `#/student/class/${r.class_id}` : '#/review' });
    const classIds = (await q('SELECT class_id FROM integration_class_member WHERE user_id=?', [uid])).map((r) => Number(r.class_id));
    if (classIds.length) {
      const anns = await q(`SELECT id, class_id, title, content, created_at FROM integration_announcement WHERE class_id IN (${classIds.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 8`, classIds).catch(() => []);
      for (const a of anns) items.push({ id: `a${a.id}`, type: '公告', title: a.title, body: String(a.content || '').slice(0, 90), time: a.created_at, read: false, url: `#/student/class/${a.class_id}?tab=notice` });
    }
  } else {
    const classes = await q('SELECT id, name FROM integration_class WHERE teacher_id=?', [uid]);
    if (classes.length) {
      const ph = classes.map(() => '?').join(',');
      const anns = await q(`SELECT id, class_id, title, content, created_at FROM integration_announcement WHERE class_id IN (${ph}) ORDER BY id DESC LIMIT 6`, classes.map((c) => c.id)).catch(() => []);
      for (const a of anns) items.push({ id: `a${a.id}`, type: '公告', title: a.title, body: String(a.content || '').slice(0, 90), time: a.created_at, read: false, url: `#/teacher/class/${a.class_id}?tab=manage&sec=announce` });
      const pend = await q(`SELECT h.id, h.class_id, h.title, COUNT(s.user_id) AS n FROM integration_homework h JOIN integration_homework_submission s ON s.homework_id=h.id AND s.score IS NULL WHERE h.class_id IN (${ph}) GROUP BY h.id ORDER BY h.id DESC LIMIT 6`, classes.map((c) => c.id)).catch(() => []);
      for (const p of pend) items.push({ id: `h${p.id}`, type: '待批改', title: p.title, body: `${Number(p.n || 0)} 份提交待批改`, time: new Date().toISOString(), read: false, url: `#/teacher/class/${p.class_id}?tab=manage&sec=homework` });
    }
  }
  const dms = await q('SELECT id, from_role, from_id, content, attachment_name, created_at FROM integration_direct_message WHERE to_role=? AND to_id=? AND read_at IS NULL ORDER BY id DESC LIMIT 10', [role, uid]).catch(() => []);
  for (const d of dms) {
    let sender = '有人';
    if (d.from_role === 'teacher') { const t = await q1('SELECT name FROM admin_users WHERE id=?', [d.from_id]).catch(() => null); sender = displayTeacher(t && t.name); }
    else { const u = await q1('SELECT name FROM users WHERE id=?', [d.from_id]).catch(() => null); sender = (u && u.name) || '学员'; }
    items.push({ id: `dm${d.id}`, type: '私信', title: `${sender} 发来私信`, body: String(d.content || d.attachment_name || '[附件]').slice(0, 90), time: d.created_at, read: false, url: `#/messages?role=${d.from_role}&id=${d.from_id}` });
  }
  const states = await q('SELECT notif_key FROM integration_notification_state WHERE user_id=?', [uid]).catch(() => []);
  const readSet = new Set(states.map((x) => String(x.notif_key)));
  for (const it of items) if (readSet.has(it.id)) it.read = true;
  items.sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0));
  return { items: items.slice(0, 30), unread: items.filter((x) => !x.read).length };
}

app.get('/api/notifications', auth(), async (req, res) => {
  const data = await collectNotifications(req.user);
  try { const pc = await pushConfigForClient(); data.push = pc; } catch { /* ignore */ }
  res.json(data);
});
app.post('/api/notifications/read', auth(), async (req, res) => {
  const key = String(req.body?.key || '').trim().slice(0, 64);
  if (!key) return res.status(400).json({ error: '缺少通知标识' });
  await q('INSERT IGNORE INTO integration_notification_state (user_id, notif_key) VALUES (?,?)', [req.user.uid, key]);
  res.json({ ok: true });
});
app.post('/api/notifications/read-all', auth(), async (req, res) => {
  if (req.user.role === 'student') await q('UPDATE integration_reminder SET read_at=NOW() WHERE student_id=? AND read_at IS NULL', [req.user.uid]);
  const data = await collectNotifications(req.user);
  for (const it of data.items) await q('INSERT IGNORE INTO integration_notification_state (user_id, notif_key) VALUES (?,?)', [req.user.uid, it.id]);
  res.json({ ok: true });
});

// ================= v1.1.0 Web Push（web-push + VAPID 自建密钥） =================
async function pushConfigForClient() {
  const v = await ensureVapid(q);
  return { enabled: true, publicKey: v.publicKey, subject: v.subject, source: v.source };
}
app.get('/api/push/public-key', auth(), async (req, res) => {
  res.json(await pushConfigForClient());
});
app.get('/api/push/status', auth(), async (req, res) => {
  const uid = req.user.uid;
  const cfg = await pushConfigForClient();
  const cnt = Number((await q1('SELECT COUNT(*) AS n FROM integration_push_subscription WHERE user_id=?', [uid]))?.n || 0);
  let pref = await q1('SELECT * FROM integration_notification_pref WHERE user_id=?', [uid]);
  if (!pref) {
    await q('INSERT IGNORE INTO integration_notification_pref (user_id) VALUES (?)', [uid]);
    pref = await q1('SELECT * FROM integration_notification_pref WHERE user_id=?', [uid]);
  }
  res.json({
    enabled: cfg.enabled, publicKey: cfg.publicKey, subscribed: cnt,
    prefs: { pushEnabled: Number(pref.push_enabled) !== 0, quietEnabled: Number(pref.quiet_enabled) !== 0, quietStart: Number(pref.quiet_start), quietEnd: Number(pref.quiet_end) },
  });
});
app.post('/api/push/subscribe', auth(), async (req, res) => {
  const sub = req.body?.subscription || req.body || {};
  const endpoint = String(sub.endpoint || '').trim();
  const p256dh = String(sub.keys && sub.keys.p256dh || '').trim();
  const authKey = String(sub.keys && sub.keys.auth || '').trim();
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 580 || !p256dh || !authKey) return res.status(400).json({ error: '推送订阅信息不完整' });
  const hash = crypto.createHash('sha256').update(endpoint).digest('hex');
  const ua = String(req.headers['user-agent'] || '').slice(0, 250);
  await q(
    `INSERT INTO integration_push_subscription (user_id, role, endpoint_hash, endpoint, p256dh, auth, user_agent) VALUES (?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE user_id=VALUES(user_id), role=VALUES(role), endpoint=VALUES(endpoint), p256dh=VALUES(p256dh), auth=VALUES(auth), user_agent=VALUES(user_agent), last_seen_at=NOW(3)`,
    [req.user.uid, req.user.role, hash, endpoint, p256dh, authKey, ua]);
  await q('INSERT IGNORE INTO integration_notification_pref (user_id) VALUES (?)', [req.user.uid]);
  const cnt = Number((await q1('SELECT COUNT(*) AS n FROM integration_push_subscription WHERE user_id=?', [req.user.uid]))?.n || 0);
  res.json({ ok: true, subscribed: cnt });
});
app.post('/api/push/unsubscribe', auth(), async (req, res) => {
  const endpoint = String(req.body?.endpoint || '').trim();
  if (endpoint) {
    const hash = crypto.createHash('sha256').update(endpoint).digest('hex');
    await q('DELETE FROM integration_push_subscription WHERE user_id=? AND endpoint_hash=?', [req.user.uid, hash]);
  } else {
    await q('DELETE FROM integration_push_subscription WHERE user_id=?', [req.user.uid]);
  }
  const cnt = Number((await q1('SELECT COUNT(*) AS n FROM integration_push_subscription WHERE user_id=?', [req.user.uid]))?.n || 0);
  res.json({ ok: true, subscribed: cnt });
});
app.post('/api/push/prefs', auth(), async (req, res) => {
  const b = req.body || {};
  const pushEnabled = b.pushEnabled === false || b.pushEnabled === 0 ? 0 : 1;
  const quietEnabled = b.quietEnabled === false || b.quietEnabled === 0 ? 0 : 1;
  const clampHour = (v, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(23, n)) : d; };
  const qs = clampHour(b.quietStart, 22), qe = clampHour(b.quietEnd, 8);
  await q(
    `INSERT INTO integration_notification_pref (user_id, push_enabled, quiet_enabled, quiet_start, quiet_end) VALUES (?,?,?,?,?)
     ON DUPLICATE KEY UPDATE push_enabled=VALUES(push_enabled), quiet_enabled=VALUES(quiet_enabled), quiet_start=VALUES(quiet_start), quiet_end=VALUES(quiet_end)`,
    [req.user.uid, pushEnabled, quietEnabled, qs, qe]);
  res.json({ ok: true, prefs: { pushEnabled: !!pushEnabled, quietEnabled: !!quietEnabled, quietStart: qs, quietEnd: qe } });
});
app.post('/api/push/test', auth(), async (req, res) => {
  const r = await sendPushToUsers([req.user.uid], { title: '学习不通 · 测试通知', body: 'Web Push 已连接成功；点击通知会打开学习工作台。', url: req.user.role === 'teacher' ? '#/teacher' : '#/student', tag: 'sf-test' }, { q, force: true });
  if (!r.sent && r.noSub) return res.status(400).json({ error: '当前账号还没有可用的推送订阅，请先开启浏览器通知', result: r });
  res.json({ ok: true, result: r });
});

app.get('/api/app/version', async (req, res) => {
  let android = { available: false, version: '', size: 0, updatedAt: null, downloadUrl: '/download/studyflow-android.apk' };
  const dlDirs = [path.join(__dirname, '..', 'download'), path.join(__dirname, '..', '..', 'web', 'download')];
  let meta = null;
  for (const d of dlDirs) {
    try {
      const st = await fs.promises.stat(path.join(d, 'studyflow-android.apk'));
      android = { available: true, version: '', size: st.size, updatedAt: st.mtime, downloadUrl: '/download/studyflow-android.apk' };
      try { meta = JSON.parse(await fs.promises.readFile(path.join(d, 'version.json'), 'utf8')); } catch { /* ignore */ }
      break;
    } catch { /* 尝试下一个目录 */ }
  }
  if (meta) android = { ...android, ...meta };
  res.json({ web: { version: HUB_VERSION }, android });
});

// ---------------------------------------------------------------------------
// v0.0.13 学习不通 AI 助手（v0.0.15 对接 StudyFlow 轻量学习引擎 + 平台实时学情）
// ---------------------------------------------------------------------------
let assistantStatusCache = { at: 0, data: null };

async function getAiEngineStatus(force = false) {
  if (!force && assistantStatusCache.data && Date.now() - assistantStatusCache.at < 5000) {
    return assistantStatusCache.data;
  }
  let data = { online: false, mock: false, configured: false, model: '', mode: '', pool: null };
  try {
    const r = await fetch(`${AI_ENGINE_URL}/api/health`, { signal: AbortSignal.timeout(1800) });
    if (r.ok) {
      const h = await r.json();
      const ai = h && h.ai ? h.ai : {};
      const p = ai.pool && typeof ai.pool === 'object' ? ai.pool : null;
      data = {
        // 引擎在线且当前模式可用（演示模式、单模型或免费模型池已配置）才算可用；未配置模型时不假装在线。
        online: Boolean(h && (h.status === 'ok' || h.status === 'degraded') && (ai.mock || ai.configured)),
        mock: !!ai.mock,
        configured: !!ai.configured,
        mode: String(ai.mode || ''),
        model: String(ai.model || ''),
        pool: p ? {
          enabled: !!p.enabled,
          total: Number(p.total) || 0,
          available: Number(p.available) || 0,
          cooling: Number(p.cooling) || 0,
          activeModel: String(p.activeModel || ''),
        } : null,
      };
    }
  } catch { /* 引擎离线：前端展示离线提示 */ }
  assistantStatusCache = { at: Date.now(), data };
  return data;
}

const ctxText = (value, max = 120) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
function ctxDt(value) {
  if (!value) return '未设置';
  const d = parseDateTime(value);
  return d ? d.utcOffset(SH_UTC_OFFSET_MIN).format('M月D日 HH:mm') : String(value);
}

async function resolveAssistantClass(user, classId) {
  if (!classId) return null;
  const cid = Number(classId);
  if (!Number.isFinite(cid) || cid <= 0) return null;
  if (user.role === 'teacher') {
    const row = await q1('SELECT id, name FROM integration_class WHERE id=? AND teacher_id=?', [cid, user.uid]);
    if (!row) throw new HttpError(403, '无权访问该班级');
    return row;
  }
  const row = await q1(
    `SELECT c.id, c.name FROM integration_class c
       JOIN integration_class_member m ON m.class_id=c.id AND m.user_id=? WHERE c.id=?`, [user.uid, cid]);
  if (!row) throw new HttpError(403, '你不在该班级中');
  return row;
}

// ---- v0.0.16 AI 教师动作提案：平台只生成方案，教师二次确认后才执行 ----
const AI_ACTION_LABELS = {
  remind_students: '代发学情提醒',
  grade_homework_batch: '批量批改作业',
  create_quiz_draft: '创建随堂测验草稿',
  create_exam_draft: '创建正式考试草稿',
};
function parseAiJson(v, fallback) {
  if (v && typeof v === 'object') return v;
  if (typeof v === 'string' && v.trim()) {
    try { const x = JSON.parse(v); return x && typeof x === 'object' ? x : fallback; } catch { return fallback; }
  }
  return fallback;
}
function mapAiAction(row) {
  if (!row) return null;
  const expMs = dbTimeMs(row.expires_at) ?? 0;
  return {
    id: Number(row.id),
    type: row.action_type,
    typeLabel: AI_ACTION_LABELS[row.action_type] || row.action_type,
    status: row.status,
    classId: Number(row.class_id),
    className: row.class_name || '',
    summary: row.summary,
    details: parseAiJson(row.details_json, []),
    result: parseAiJson(row.result_json, null),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    executedAt: row.executed_at || null,
    expiresInMs: row.status === 'pending' ? Math.max(0, expMs - Date.now()) : 0,
  };
}
async function getAiActionOut(id) {
  const row = await q1(
    `SELECT a.*, c.name AS class_name FROM integration_ai_action a
       LEFT JOIN integration_class c ON c.id=a.class_id WHERE a.id=?`, [Number(id)]);
  return mapAiAction(row);
}
async function loadAiActionRow(id) {
  return q1('SELECT * FROM integration_ai_action WHERE id=?', [Number(id)]);
}
function aiQuotedParts(text) {
  const out = [];
  const re = /《([^》]{1,120})》|「([^」]{1,120})」|“([^”]{1,120})”|"([^"]{1,120})"/g;
  let m;
  while ((m = re.exec(String(text || ''))) !== null) out.push((m[1] || m[2] || m[3] || m[4] || '').trim());
  return out.filter(Boolean);
}
function parseRemindIntent(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t.includes('提醒')) return null;
  if (/(哪些|什么|有没有|是否|提醒记录|提醒过|发过什么|看看|看一下|查一下|查询)/.test(t)) return null;
  if (/(了吗|了没|提醒记录)[?？]?\s*$/.test(t)) return null;
  const imperative = /(发|发送)[^，。,.!?？]{0,12}提醒/.test(t)
    || /^(帮我|请|麻烦|替我)?\s*提醒(一下|下)?[^，。,.!?？]{1,20}/.test(t)
    || /(帮我|请|麻烦|替我)[^，。,.!?？]{0,12}(发|发送|代发)[^，。,.!?？]{0,8}提醒/.test(t)
    || /提醒一下|提醒下/.test(t);
  return imperative ? { kind: 'remind' } : null;
}
function parseHomeworkBatchIntent(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t.includes('作业')) return null;
  if (/(哪些|什么|多少|平均分|怎么样|为什么|怎么|如何|是否|有没有|几分)/.test(t)) return null;
  if (/(了吗|了没|吗)[?？]?\s*$/.test(t)) return null;
  const scoreMatch = t.match(/(?:打|给|评为?|定为?|统一|记)\s*(\d{1,3})\s*分/) || t.match(/(\d{1,3})\s*分/);
  if (!scoreMatch) return null;
  if (!/(批改|评分|打分|统一|评语|给分|打\s*\d+\s*分)/.test(t)) return null;
  const score = Number(scoreMatch[1]);
  if (!Number.isInteger(score) || score < 0 || score > 100) return { kind: 'grade', notice: '统一分数需为 0–100 的整数，我没有生成批改方案。' };
  return { kind: 'grade', score };
}
function parseQuizIntent(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const quizWord = /(随堂测验|随堂小测|小测|测验)/.test(t);
  const examWord = /(正式考试|考试草稿|考试题|试卷)/.test(t);
  if (!quizWord && !examWord) return null;
  if (!/(拟|出|生成|组|建|做|准备|自定义)/.test(t)) return null;
  const custom = /题目\s*[：:]|自定义题目|自定义出题/.test(t);
  if (!custom) {
    // 非自定义题目：继续保留「从班级题库组随堂小测」旧行为；正式考试题库抽题请到建卷弹窗操作
    if (examWord && !quizWord) return null;
    if (!/(草稿|班级题库|题库)/.test(t)) return null;
  }
  if (custom) {
    if (/(成绩|平均分|提交|答卷)/.test(t)) return null;
  } else if (/(哪些|什么|怎么|如何|为什么|有没有|是否|成绩|平均分|提交|答卷)/.test(t)) return null;
  return { kind: 'quiz', examHint: examWord && !quizWord };
}

// v0.0.24 自定义出题：教师按行写明题型、题干、选项、答案，平台确定性解析为题目快照
// v0.0.29 扩展到编程题：支持语言 / 测试用例（输入 => 期望输出）/ 限时 / 内存 / 参考答案；含编程题时提案改为正式考试草稿
function normalizeCodeLanguageToken(raw) {
  const t = String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
  if (['python', 'python3', 'py', 'py3'].includes(t)) return 'python';
  if (['javascript', 'js', 'node', 'nodejs', 'node.js'].includes(t)) return 'javascript';
  if (['c++', 'cpp', 'cxx', 'g++', 'gpp'].includes(t)) return 'cpp';
  if (['c', 'gcc'].includes(t)) return 'c';
  return null;
}
function decodeCodeTextEscapes(s) {
  return String(s == null ? '' : s).replace(/\\r/g, '').replace(/\\n/g, '\n').replace(/\\t/g, '\t');
}
function parseCustomCodeTestCases(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return { error: '测试用例不能为空' };
  const parts = text.split(/[；;]\s*/).map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return { error: '测试用例不能为空' };
  const testCases = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    let m = part.match(/^(?:用例\s*\d+\s*[：:]\s*)?(?:输入\s*[：:]\s*)?([\s\S]*?)\s*(?:=>|->|→)\s*(?:输出\s*[：:]\s*)?([\s\S]*)$/);
    if (!m) m = part.match(/^(?:用例\s*\d+\s*[：:]\s*)?输入\s*[：:]\s*([\s\S]*?)\s*[，,]\s*输出\s*[：:]\s*([\s\S]*)$/);
    if (!m) {
      return { error: `第 ${i + 1} 组测试用例格式不正确，请写成「输入 => 期望输出」，例如「2 3 => 5；10 20 => 30」` };
    }
    const input = decodeCodeTextEscapes(m[1].trim());
    const expectedOutput = decodeCodeTextEscapes(m[2].trim());
    if (!expectedOutput) return { error: `第 ${i + 1} 组测试用例缺少期望输出` };
    testCases.push({ input, expectedOutput });
  }
  return { testCases };
}
function parseCustomQuizQuestions(text) {
  const raw = String(text || '').replace(/\r/g, '').replace(/\u3000/g, ' ');
  const attempted = /题目\s*[：:]|自定义题目|自定义出题/.test(raw);
  if (!attempted) return { attempted: false, questions: [] };
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  const candidates = lines.filter((l) => /^\d+\s*[.、)）]\s*\S/.test(l));
  if (!candidates.length) {
    return { attempted: true, questions: [], error: '没有识别到题目行。请按「1. 单选：题干 A. 选项一 B. 选项二 答案：A 解析：…」逐行书写；填空 / 计算写成「1. 填空：题干 答案：H2O | 水」「2. 计算：题干 答案：5 误差：0.01」，编程题写成「3. 编程题：题干 语言：python 测试用例：2 3 => 5；10 20 => 30 参考答案：… 解析：…」，每题以数字开头。' };
  }
  const questions = [];
  const errors = [];
  for (const line of candidates) {
    const body = line.replace(/^\d+\s*[.、)）]\s*/, '').trim();
    const head = body.match(/^(单选题?|多选题?|判断题?|填空题?|计算题?|编程题?|简答题?)[：:\s]+(.*)$/);
    if (!head) { errors.push('有一行缺少题型前缀，请写成「1. 单选：…」或「1. 编程题：…」'); continue; }
    const word = head[1];
    let rest = head[2].trim();
    const type = word.startsWith('多选') ? 'multiple' : word.startsWith('判断') ? 'judge' : word.startsWith('单选') ? 'single' : word.startsWith('填空') ? 'fill' : word.startsWith('计算') ? 'calc' : word.startsWith('编程') ? 'code' : null;
    if (!type) { errors.push(`第 ${questions.length + 1} 题：自定义出题目前支持单选、多选、判断、填空、计算、编程；简答题请在正式考试里手动出题。`); continue; }
    const analysisM = rest.match(/\s*解析\s*[：:]\s*([\s\S]+)$/);
    const analysis = analysisM ? analysisM[1].trim() : '';
    if (analysisM) rest = rest.slice(0, analysisM.index).trim();
    let item;
    if (type === 'code') {
      let referenceAnswer = '';
      const refM = rest.match(/\s*(?:参考答案|参考代码|答案)\s*[：:]\s*([\s\S]*)$/);
      if (refM) {
        referenceAnswer = refM[1].trim();
        rest = rest.slice(0, refM.index).trim();
      }
      let language = 'python';
      const langM = rest.match(/\s*(?:编程)?语言\s*[：:]\s*([^\s；;，,]+)/);
      if (langM) {
        const normLang = normalizeCodeLanguageToken(langM[1]);
        if (!normLang) {
          errors.push(`第 ${questions.length + 1} 题：不支持的编程语言「${langM[1]}」，可用 python / javascript / c / cpp`);
          continue;
        }
        language = normLang;
        rest = (rest.slice(0, langM.index) + rest.slice(langM.index + langM[0].length)).trim();
      }
      let timeLimitMs = CODE_DEFAULT_TIME_MS;
      const timeM = rest.match(/\s*限时\s*[：:]?\s*(\d+)\s*(?:ms|毫秒)?/i);
      if (timeM) {
        timeLimitMs = Number(timeM[1]);
        rest = (rest.slice(0, timeM.index) + rest.slice(timeM.index + timeM[0].length)).trim();
      }
      let memoryLimitMb = CODE_DEFAULT_MEMORY_MB;
      const memM = rest.match(/\s*内存\s*[：:]?\s*(\d+)\s*(?:mb|兆)?/i);
      if (memM) {
        memoryLimitMb = Number(memM[1]);
        rest = (rest.slice(0, memM.index) + rest.slice(memM.index + memM[0].length)).trim();
      }
      let testCases = [];
      const caseM = rest.match(/\s*(?:测试用例|测试点|用例)\s*[：:]\s*([\s\S]+)$/);
      if (caseM) {
        const parsedCases = parseCustomCodeTestCases(caseM[1].trim());
        if (parsedCases.error) { errors.push(`第 ${questions.length + 1} 题：${parsedCases.error}`); continue; }
        testCases = parsedCases.testCases;
        rest = rest.slice(0, caseM.index).trim();
      }
      item = { type, stem: rest, language, testCases, timeLimitMs, memoryLimitMb, referenceAnswer, analysis, knowledgePoint: '' };
    } else {
      let tolerance = null;
      if (type === 'calc') {
        const tolM = rest.match(/\s*(?:允许)?误差\s*[：:]\s*±?\s*([0-9]+(?:\.[0-9]+)?)(?=\s*(?:答案\s*[：:]|$))/);
        if (tolM) {
          tolerance = tolM[1];
          rest = (rest.slice(0, tolM.index) + rest.slice(tolM.index + tolM[0].length)).trim();
        }
      }
      const ansM = rest.match(/\s*答案\s*[：:]\s*(.+)$/);
      const ansRaw = ansM ? ansM[1].trim() : '';
      if (ansM) rest = rest.slice(0, ansM.index).trim();
      if (type === 'fill') {
        const accepted = ansRaw.split(/[|｜]/).map((x) => x.trim()).filter(Boolean);
        item = { type, stem: rest, acceptedAnswers: accepted, answer: accepted, analysis, knowledgePoint: '' };
      } else if (type === 'calc') {
        item = { type, stem: rest, answer: ansRaw, tolerance: tolerance == null ? '' : tolerance, analysis, knowledgePoint: '' };
      } else if (type === 'judge') {
        const ans = /^(正确|对|true|√|是)$/i.test(ansRaw) ? 0 : (/^(错误|错|false|×|否)$/i.test(ansRaw) ? 1 : -1);
        item = { type, stem: rest, answer: ans, analysis, knowledgePoint: '' };
      } else {
        const optRe = /(?:^|\s)([A-F])[.．、)]\s*/g;
        const ms = [...rest.matchAll(optRe)];
        if (!ms.length) { errors.push(`第 ${questions.length + 1} 题没有找到 A. / B. 选项，请用「A. 选项一 B. 选项二」格式书写。`); continue; }
        const stem = rest.slice(0, ms[0].index).trim();
        const options = ms.map((m, k) => rest.slice(m.index + m[0].length, k + 1 < ms.length ? ms[k + 1].index : rest.length).trim());
        const letters = [...new Set(ansRaw.toUpperCase().replace(/[^A-F]/g, '').split(''))];
        const ansIdx = letters.map((L) => L.charCodeAt(0) - 65).filter((n) => n >= 0 && n < options.length).sort((a, b) => a - b);
        if (type === 'single') item = { type, stem, options, answer: ansIdx.length === 1 ? ansIdx[0] : -1, analysis, knowledgePoint: '' };
        else item = { type, stem, options, answer: ansIdx, analysis, knowledgePoint: '' };
      }
    }
    const norm = normalizeQuestionItem(item, `第 ${questions.length + 1} 题`);
    if (norm.error) { errors.push(norm.error); continue; }
    const qq = norm.question;
    // 统一成「题干用 stem」的题库形状，便于复用 bankQuestionToExamInput 转正式考试题
    if (qq.title && !qq.stem) qq.stem = qq.title;
    questions.push(qq);
  }
  if (errors.length) return { attempted: true, questions, error: errors[0] };
  if (!questions.length) return { attempted: true, questions, error: '没有解析出有效题目，请检查题目格式。' };
  if (questions.length > 20) return { attempted: true, questions, error: '一次最多 20 道题。' };
  return { attempted: true, questions };
}

// v0.0.27 评语模板条件分段：支持 [分数>=90] / [60<=分数<90] / [及格] / [不及格] / [其他]，
// 条件段落从上到下首次命中，[其他] 作为兜底；共同文字写在第一个条件段落之前。
const COMMENT_TEMPLATE_MAX = 1200;
function normalizeCommentConditionText(raw) {
  return String(raw || '')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/＞/g, '>')
    .replace(/＜/g, '<')
    .replace(/＝/g, '=')
    .replace(/\u3000/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function commentConditionAtomValid(atom) {
  const a = normalizeCommentConditionText(atom);
  if (/^(及格|不及格)$/.test(a)) return true;
  if (/^-?\d+(?:\.\d+)?\s*(?:<=|<)\s*(?:分数|得分|score)\s*(?:<=|<)\s*-?\d+(?:\.\d+)?$/i.test(a)) return true;
  return /^(?:分数|得分|score)\s*(?:>=|<=|==|=|>|<)\s*-?\d+(?:\.\d+)?$/i.test(a);
}
function evaluateCommentConditionAtom(atom, vars) {
  const a = normalizeCommentConditionText(atom);
  const score = Number(vars && vars.score);
  if (/^及格$/.test(a)) return Number.isFinite(score) && score >= Number(vars.passScore ?? 0);
  if (/^不及格$/.test(a)) return Number.isFinite(score) && score < Number(vars.passScore ?? 0);
  const range = a.match(/^(-?\d+(?:\.\d+)?)\s*(<=|<)\s*(?:分数|得分|score)\s*(<=|<)\s*(-?\d+(?:\.\d+)?)$/i);
  if (range) {
    if (!Number.isFinite(score)) return null;
    const low = Number(range[1]);
    const high = Number(range[4]);
    const lowOk = range[2] === '<=' ? score >= low : score > low;
    const highOk = range[3] === '<=' ? score <= high : score < high;
    return lowOk && highOk;
  }
  const m = a.match(/^(?:分数|得分|score)\s*(>=|<=|==|=|>|<)\s*(-?\d+(?:\.\d+)?)$/i);
  if (!m || !Number.isFinite(score)) return null;
  const right = Number(m[2]);
  if (m[1] === '>=') return score >= right;
  if (m[1] === '<=') return score <= right;
  if (m[1] === '>') return score > right;
  if (m[1] === '<') return score < right;
  return score === right;
}
function evaluateCommentCondition(expr, vars) {
  const text = normalizeCommentConditionText(expr);
  if (/^(其他|否则|默认)$/.test(text)) return { valid: true, fallback: true, matched: false };
  if (!text) return { valid: false, fallback: false, matched: false };
  const orParts = text.split(/\s*(?:\|\||或)\s*/).filter(Boolean);
  if (!orParts.length) return { valid: false, fallback: false, matched: false };
  let matched = false;
  for (const orPart of orParts) {
    const andParts = orPart.split(/\s*(?:&&|且|并且)\s*/).filter(Boolean);
    if (!andParts.length) return { valid: false, fallback: false, matched: false };
    let all = true;
    for (const atom of andParts) {
      const ok = evaluateCommentConditionAtom(atom, vars);
      if (ok == null) return { valid: false, fallback: false, matched: false };
      if (!ok) { all = false; break; }
    }
    if (all) { matched = true; break; }
  }
  return { valid: true, fallback: false, matched };
}
function parseCommentTemplate(template) {
  const src = String(template || '').replace(/\r\n?/g, '\n').replace(/\u3000/g, ' ').trim();
  const tagRe = /[\[【]\s*([^\[\]【】\n]{1,80}?)\s*[\]】]/g;
  const tokens = [];
  let m;
  while ((m = tagRe.exec(src)) !== null) {
    const expr = m[1].trim();
    // 只把像条件的方括号当标签，避免把评语里的普通「[重点]」误判成条件
    if (/[0-9]|分数|得分|score|及格|其他|否则|默认|[=<>]/.test(expr)) {
      tokens.push({ index: m.index, end: m.index + m[0].length, rawTag: m[0], expr });
    }
  }
  if (!tokens.length) return { hasConditions: false, prefix: src, segments: [] };
  const prefix = src.slice(0, tokens[0].index).trim();
  const segments = tokens.map((t, i) => ({
    rawTag: t.rawTag,
    expr: t.expr,
    text: src.slice(t.end, i + 1 < tokens.length ? tokens[i + 1].index : src.length).trim(),
  }));
  return { hasConditions: true, prefix, segments };
}
function validateCommentTemplate(template) {
  const src = String(template || '').replace(/\r\n?/g, '\n').trim();
  if (!src) return { error: '评语模板不能为空' };
  if (src.length > COMMENT_TEMPLATE_MAX) return { error: `评语模板请控制在 ${COMMENT_TEMPLATE_MAX} 字以内` };
  const parsed = parseCommentTemplate(src);
  let fallbackCount = 0;
  for (const seg of parsed.segments) {
    const text = normalizeCommentConditionText(seg.expr);
    if (/^(其他|否则|默认)$/.test(text)) {
      fallbackCount += 1;
      if (fallbackCount > 1) return { error: '评语模板里的 [其他] 只能写一次' };
      continue;
    }
    const orParts = text.split(/\s*(?:\|\||或)\s*/).filter(Boolean);
    const valid = orParts.length > 0 && orParts.every((orPart) => {
      const andParts = orPart.split(/\s*(?:&&|且|并且)\s*/).filter(Boolean);
      return andParts.length > 0 && andParts.every(commentConditionAtomValid);
    });
    if (!valid) {
      return { error: `评语模板里的条件「${seg.rawTag}」没看懂。请写成「[分数>=90]」「[60<=分数<90]」「[及格]」「[不及格]」或「[其他]」，多个条件用「且 / 或」连接。` };
    }
  }
  return { error: '', hasConditions: parsed.hasConditions };
}
function cleanCommentTemplate(raw) {
  let s = String(raw || '').replace(/\r\n?/g, '\n').replace(/\u3000/g, ' ').trim();
  const pairs = [['「', '」'], ['“', '”'], ['"', '"'], ['『', '』']];
  for (const [a, b] of pairs) {
    if (s.length > 2 && s.startsWith(a) && s.endsWith(b)) { s = s.slice(1, -1).trim(); break; }
  }
  return s;
}
function renderCommentTemplateDetailed(template, vars) {
  const parsed = parseCommentTemplate(template);
  const map = {
    name: vars.name || '同学', score: String(vars.score ?? ''), title: vars.title || '',
    '姓名': vars.name || '同学', '分数': String(vars.score ?? ''), '作业': vars.title || '',
  };
  const fill = (s) => String(s || '').replace(/\{(name|score|title|姓名|分数|作业)\}/g, (_, k) => map[k] ?? '');
  if (!parsed.hasConditions) {
    return { text: fill(parsed.prefix).trim().slice(0, 500), hasConditions: false, matchedType: 'plain', matchedLabel: '' };
  }
  const pieces = [];
  let matchedType = 'none';
  let matchedLabel = '';
  let conditionalMatched = false;
  let fallbackText = '';
  if (parsed.prefix) pieces.push(parsed.prefix);
  for (const seg of parsed.segments) {
    const ev = evaluateCommentCondition(seg.expr, vars);
    if (ev.fallback) { if (!fallbackText) fallbackText = seg.text; continue; }
    if (!conditionalMatched && ev.matched) {
      conditionalMatched = true;
      matchedType = 'condition';
      matchedLabel = seg.rawTag;
      if (seg.text) pieces.push(seg.text);
    }
  }
  if (!conditionalMatched && fallbackText) {
    matchedType = 'fallback';
    matchedLabel = '[其他]';
    pieces.push(fallbackText);
  }
  const raw = fill(pieces.filter(Boolean).join('\n'))
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 500);
  return { text: raw, hasConditions: true, matchedType, matchedLabel };
}
function renderCommentTemplate(template, vars) {
  return renderCommentTemplateDetailed(template, vars).text;
}
function extractRemindBody(text, targetNames) {
  const quotes = aiQuotedParts(text);
  if (quotes.length) return quotes[quotes.length - 1].slice(0, 260);
  const idx = text.lastIndexOf('提醒');
  let rest = idx >= 0 ? text.slice(idx + 2) : '';
  rest = rest.replace(/^(内容是|内容为|消息是|消息为|说)[：:，,\s]*/, '');
  rest = rest.replace(/^[一下他她你您学员同学\s，,：:、-]+/, '').trim();
  for (const name of targetNames) rest = rest.split(name).join('');
  rest = rest.replace(/^(给|向|对|发|一条|一个|一条提醒)/, '').trim();
  rest = rest.replace(/^[：:，,\s]+/, '').trim();
  rest = rest.replace(/[。.!！？?]+$/, '').trim();
  if (!rest) return '';
  if (/^(预警学员|需要关注的学员|需关注的学员|高风险学员|重点关注学员|全班|全体学员|所有学员|所有同学|他们|她们|大家)$/.test(rest)) return '';
  if (/^(学员|同学)$/.test(rest)) return '';
  return rest.slice(0, 260);
}
async function resolveActionClass(user, requestedClassId, message) {
  const classes = await q('SELECT id, name FROM integration_class WHERE teacher_id=? ORDER BY id DESC', [user.uid]);
  if (requestedClassId) {
    const hit = classes.find((c) => Number(c.id) === Number(requestedClassId));
    if (hit) return hit;
  }
  if (classes.length === 1) return classes[0];
  const byName = classes.filter((c) => c.name && message.includes(c.name)).sort((a, b) => b.name.length - a.name.length)[0];
  return byName || null;
}
async function createTeacherActionProposal(user, conversationId, cls, data) {
  const r = await q(
    `INSERT INTO integration_ai_action
       (conversation_id, user_id, user_role, class_id, action_type, summary, details_json, payload_json, expires_at)
     VALUES (?,?,?,?,?,?,?,?, DATE_ADD(NOW(), INTERVAL 24 HOUR))`,
    [conversationId, user.uid, user.role, cls.id, data.type, data.summary.slice(0, 500),
      JSON.stringify(data.details || []), JSON.stringify(data.payload || {})]);
  const action = await getAiActionOut(r.insertId);
  return { action };
}
async function buildTeacherActionProposal(user, conversationId, message, builtClassId) {
  const rawMessage = String(message || '').replace(/\r\n?/g, '\n').trim();
  const text = rawMessage.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  // 评语模板可能包含多行条件段落；解析作业名、分数与范围时只看「评语模板」之前的指令，避免模板里的数字 / 字词干扰。
  const templateTail = rawMessage.match(/评语模板[：:是为]?\s*[\s\S]+$/);
  const intentRaw = templateTail ? rawMessage.slice(0, templateTail.index) : rawMessage;
  const intentText = intentRaw.replace(/\s+/g, ' ').trim();
  const plan = parseRemindIntent(intentText) || parseHomeworkBatchIntent(intentText) || parseQuizIntent(text);
  if (!plan) return null;
  const cls = await resolveActionClass(user, builtClassId, text);
  if (!cls) return { notice: '请先在上方「回答范围」里选中一个具体班级，再让我代发提醒、批量评分或生成小测草稿。' };
  if (plan.notice) return { notice: plan.notice };

  if (plan.kind === 'remind') {
    const members = await q(
      `SELECT u.id, u.name FROM integration_class_member m JOIN users u ON u.id=m.user_id
        WHERE m.class_id=? ORDER BY u.id`, [cls.id]);
    if (!members.length) return { notice: '这个班级还没有学员，无法发送学情提醒。' };
    const mentioned = [...members].filter((m) => m.name && text.includes(m.name))
      .sort((a, b) => String(b.name).length - String(a.name).length);
    const analytics = await computeClassAnalytics(cls.id);
    const anMap = new Map(analytics.students.map((x) => [Number(x.id), x]));
    let targets = [];
    if (mentioned.length) {
      targets = mentioned.map((m) => ({ id: Number(m.id), name: m.name, riskReasons: anMap.get(Number(m.id))?.riskReasons || [] }));
    } else if (/(预警|需要关注|需关注|高风险|重点关注|掉队)/.test(text)) {
      targets = analytics.students.filter((s) => s.risk && s.risk !== 'ok')
        .map((s) => ({ id: Number(s.id), name: s.name, riskReasons: s.riskReasons || [] }));
      if (!targets.length) return { notice: '当前没有触发学情预警的学员，所以没有生成提醒方案。' };
    } else if (/(全班|全体|所有学员|所有同学)/.test(text)) {
      targets = members.map((m) => ({ id: Number(m.id), name: m.name, riskReasons: [] }));
    } else {
      return { notice: '没找到要提醒的学员。请写清姓名（例如「给王五发提醒」），或说「给预警学员发提醒」。' };
    }
    const rawBody = extractRemindBody(text, targets.map((t) => t.name));
    const customMessage = rawBody ? (rawBody.startsWith('老师') ? rawBody : `老师提醒你：${rawBody}`).slice(0, 300) : '';
    const items = targets.map((t) => {
      const reasons = Array.isArray(t.riskReasons) ? t.riskReasons.filter(Boolean) : [];
      const fallback = `老师提醒你关注「${cls.name}」的学习情况：${reasons.length ? reasons.slice(0, 3).join('；') + '。' : '请及时查看并补齐未完成的课程任务。'}有困难可以随时找老师。`;
      return { userId: t.id, name: t.name, message: (customMessage || fallback).slice(0, 300) };
    });
    const names = items.map((x) => x.name).join('、');
    const summary = customMessage
      ? `给「${names}」（${items.length} 人）发送学情提醒：${customMessage}`
      : `给「${names}」（${items.length} 人）发送学情提醒（按各自学情自动生成内容）`;
    const details = [
      { label: '班级', value: cls.name },
      { label: '提醒对象', value: `${names}（${items.length} 人）` },
      { label: '提醒内容', value: items.map((x) => (items.length > 1 ? `${x.name}：${x.message}` : x.message)).join('\n') },
    ];
    return createTeacherActionProposal(user, conversationId, cls, {
      type: 'remind_students', summary, details,
      payload: { items, customMessage },
    });
  }

  if (plan.kind === 'grade') {
    // 明确写了作业名（《…》或「作业：…」）但匹配不到时，不能回退到唯一待批改的作业，否则会误改别的作业。
    const namedTitle = [
      ...[...intentText.matchAll(/《([^》]{1,120})》/g)].map((m) => m[1].trim()),
      (intentText.match(/作业\s*[「“"]([^」”"]{1,120})[」”"]/) || [])[1],
    ].filter(Boolean);
    const hws = await q('SELECT * FROM integration_homework WHERE class_id=? ORDER BY id DESC', [cls.id]);
    if (!hws.length) return { notice: '这个班级还没有发布过作业。' };
    let hw = [...hws].sort((a, b) => String(b.title).length - String(a.title).length)
      .find((h) => intentText.includes(h.title) || namedTitle.some((q) => q === h.title || q.includes(h.title) || (q.length >= 2 && h.title.includes(q))));
    if (!hw && namedTitle.length) {
      return { notice: `没找到名为「${namedTitle[0]}」的作业。请核对作业名称，例如「把作业《用循环打印九九乘法表》待批改的提交统一打 85 分」。` };
    }
    if (!hw) {
      const candidates = [];
      for (const h of hws) {
        const n = Number((await q1('SELECT COUNT(*) AS n FROM integration_homework_submission WHERE homework_id=? AND score IS NULL', [h.id]))?.n || 0);
        if (n > 0) candidates.push(h);
      }
      if (candidates.length === 1) hw = candidates[0];
    }
    if (!hw) return { notice: '没认出是哪份作业。请写清作业名称，例如「把作业《用循环打印九九乘法表》待批改的提交统一打 85 分」。' };
    const scopeAll = /(所有提交|全部提交|所有学员|全部学员|都已|包括已批改|不管是否批改)/.test(intentText);
    const subs = await q(
      `SELECT s.user_id, u.name, s.score FROM integration_homework_submission s
         JOIN users u ON u.id=s.user_id
        WHERE s.homework_id=? ${scopeAll ? '' : 'AND s.score IS NULL'} ORDER BY u.id`, [hw.id]);
    if (!subs.length) return { notice: `作业「${hw.title}」目前没有${scopeAll ? '学员提交' : '待批改的提交'}，没有生成批改方案。` };
    const templateMatch = rawMessage.match(/评语模板[：:是为]?\s*([\s\S]+)$/);
    const cm = templateMatch ? null : intentText.match(/评语[：:是为]?\s*(.+)$/);
    let comment = cm ? cm[1].trim().replace(/^[「“"']|[」”"']$/g, '') : '';
    comment = comment.slice(0, 500);
    const commentTemplate = templateMatch ? cleanCommentTemplate(templateMatch[1]) : '';
    const passScore = Number(hw.pass_score || 0);
    let templateInfo = null;
    let preview = null;
    if (commentTemplate) {
      templateInfo = validateCommentTemplate(commentTemplate);
      if (templateInfo.error) return { notice: templateInfo.error };
      const first = subs[0] || { name: '同学' };
      preview = renderCommentTemplateDetailed(commentTemplate, {
        name: first.name || '同学', score: plan.score, title: hw.title || '', passScore,
      });
      if (!preview.text) {
        return { notice: `按 ${plan.score} 分执行时，评语模板没有命中任何段落；请补一个 [其他] 兜底段落，或检查分数条件。` };
      }
    }
    const passed = plan.score >= passScore;
    const names = subs.map((s) => s.name).join('、');
    const tplLabel = templateInfo && templateInfo.hasConditions ? '条件分段评语模板' : '评语模板';
    const summary = `给作业「${hw.title}」的 ${subs.length} 份${scopeAll ? '提交' : '待批改提交'}统一打 ${plan.score} 分${commentTemplate ? `，按${tplLabel}逐人写评语「${commentTemplate}」` : (comment ? `，评语「${comment}」` : '')}`;
    const details = [
      { label: '班级', value: cls.name },
      { label: '作业', value: hw.title },
      { label: '批改对象', value: `${names}（${subs.length} 份）` },
      { label: '分数', value: `${plan.score} 分（及格线 ${hw.pass_score}，${passed ? '及格' : '未及格'}）` },
      commentTemplate
        ? { label: '评语模板', value: `${commentTemplate}\n（变量：{name} 姓名 / {score} 分数 / {title} 作业名${templateInfo.hasConditions ? '；条件段落从上到下命中第一段，[其他] 兜底' : ''}）` }
        : { label: '评语', value: comment || '不填写评语' },
      ...(preview ? [{ label: '评语预览', value: `${preview.text}\n（按 ${plan.score} 分命中「${preview.matchedLabel || '默认'}」，其余学员仅替换姓名）` }] : []),
    ];
    return createTeacherActionProposal(user, conversationId, cls, {
      type: 'grade_homework_batch', summary, details,
      payload: {
        homeworkId: Number(hw.id), title: hw.title, score: plan.score, comment, commentTemplate,
        passScore, passed, scopeAll, userIds: subs.map((s) => Number(s.user_id)),
      },
    });
  }

  if (plan.kind === 'quiz') {
    const custom = parseCustomQuizQuestions(message);
    if (custom.attempted && custom.error) return { notice: custom.error };
    let picked = [];
    let bankTotal = 0;
    let want = 0;
    if (custom.questions.length) {
      picked = custom.questions.map((it) => ({
        type: it.type, stem: it.stem || it.title || '', options: it.options, answer: it.answer,
        ...(it.type === 'fill' ? { acceptedAnswers: it.acceptedAnswers } : {}),
        ...(it.type === 'calc' ? { tolerance: it.tolerance } : {}),
        ...(it.type === 'code' ? {
          language: it.language, testCases: it.testCases, timeLimitMs: it.timeLimitMs,
          memoryLimitMb: it.memoryLimitMb, referenceAnswer: it.referenceAnswer || '',
        } : {}),
        analysis: it.analysis || '', knowledgePoint: it.knowledgePoint || '',
      }));
    } else {
      const bankRows = await q('SELECT * FROM integration_question WHERE class_id=? ORDER BY id DESC', [cls.id]);
      if (!bankRows.length) return { notice: '这个班级的题库还是空的，所以没有生成小测方案。可以先到班级页的「班级题库」添加题目，再让我组卷；也可以把题目按行写给我，让我按自定义题目生成草稿。' };
      const bank = bankRows.map(mapQuestionBankRow).filter((it) => QUIZ_TYPES.has(it.type));
      if (!bank.length) return { notice: '这个班级的题库里还没有可用于随堂测验的题目（单选 / 多选 / 判断 / 填空 / 计算）；可以在题库补充，或把题目按行写给我。' };
      bankTotal = bank.length;
      const nMatch = text.match(/(\d{1,2})\s*道/);
      want = nMatch ? Math.max(1, Math.min(20, Number(nMatch[1]))) : Math.min(5, bank.length);
      const count = Math.min(want, bank.length);
      const pool = [...bank];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      picked = pool.slice(0, count).map((it) => ({
        type: it.type, stem: it.stem, options: it.options, answer: it.answer,
        ...(it.type === 'fill' ? { acceptedAnswers: it.acceptedAnswers } : {}),
        ...(it.type === 'calc' ? { tolerance: it.tolerance } : {}),
        analysis: it.analysis || '', knowledgePoint: it.knowledgePoint || '',
      }));
    }
    const typeCounts = questionTypeCounts(picked);
    const courseRow = await q1(
      `SELECT co.id, co.title FROM integration_class_course cc JOIN courses co ON co.id=cc.course_id
        WHERE cc.class_id=? AND co.deleted_at IS NULL ORDER BY cc.created_at, co.id LIMIT 1`, [cls.id]);
    if (!courseRow) return { notice: '这个班级还没有绑定课程，先在班级页绑定课程后再让我生成小测草稿。' };
    const viaCustom = custom.questions.length > 0;
    const hasCode = picked.some((it) => it.type === 'code');
    const wantsExamDraft = viaCustom && (hasCode || !!plan.examHint);
    // 自定义题目：标题 / 作答次数 / 乱序 / 及格线都只从「题目：」之前的指令里解析，避免把题干里的文字当成标题或规则。
    const ruleText = viaCustom ? String(message || '').split(/题目\s*[：:]/)[0] : text;
    let title = '';
    const tm = ruleText.match(/标题[：:是为]?\s*[「“"《]?([^」”"》。\n]{1,120})/);
    if (tm) title = tm[1].split(/题目\s*[：:]/)[0].trim();
    if (!title) {
      const d = dayjs();
      title = wantsExamDraft ? `AI 正式考试草稿 · ${d.month() + 1}月${d.date()}日` : `AI 小测草稿 · ${d.month() + 1}月${d.date()}日`;
    }
    title = title.slice(0, wantsExamDraft ? 120 : 60);

    // v0.0.29 含编程题（或明确要求正式考试）的自定义题目：生成正式考试草稿，确认后写库但不发布
    if (wantsExamDraft) {
      const n = picked.length;
      const baseScore = Math.floor(100 / n);
      const rem = 100 - baseScore * n;
      const scores = picked.map((_, i) => baseScore + (i < rem ? 1 : 0));
      const totalScore = 100;
      let maxAttempts = 1;
      if (/不限(次数|作答)?/.test(ruleText)) maxAttempts = 0;
      else {
        const am = ruleText.match(/(\d+)\s*次/);
        if (am) maxAttempts = Math.max(0, Math.min(99, Number(am[1])));
      }
      const shuffleOptions = /(选项乱序|乱序)/.test(ruleText) && !/(不乱序|不打乱|保持原序)/.test(ruleText) ? 1 : 0;
      let passScore = 60;
      const pm = ruleText.match(/及格线\s*(\d{1,3})\s*分?/);
      if (pm) passScore = Math.max(0, Math.min(totalScore, Number(pm[1])));
      const description = `由 AI 助手按教师提供的自定义题目生成，共 ${n} 题${hasCode ? `（含编程题 ${picked.filter((it) => it.type === 'code').length} 道）` : ''}。发布前请核对题目、测试用例与分值。`;
      const codeItems = picked.filter((it) => it.type === 'code');
      const autoCount = codeItems.filter((it) => Array.isArray(it.testCases) && it.testCases.length > 0).length;
      const manualCodeCount = codeItems.length - autoCount;
      const codeSummary = codeItems.length
        ? `${codeItems.length} 道（${autoCount} 道自动评测${manualCodeCount ? ` / ${manualCodeCount} 道人工阅卷` : ''}）：${codeItems.map((it) => {
          const idx = picked.indexOf(it) + 1;
          const cases = Array.isArray(it.testCases) ? it.testCases.length : 0;
          return `第 ${idx} 题 ${codeLanguageLabel(it.language || CODE_DEFAULT_LANGUAGE)}${cases ? ` · ${cases} 组测试用例` : ' · 未配置测试用例（人工阅卷）'}`;
        }).join('；')}`
        : '无';
      const summary = `使用你提供的 ${n} 道自定义题目，生成正式考试草稿「${title}」${hasCode ? '（题目含编程题，编程题只用于正式考试）' : ''}（未发布；满分 ${totalScore} 分，及格线 ${passScore} 分）`;
      const details = [
        { label: '班级', value: cls.name },
        { label: '考试标题', value: title },
        { label: '题目', value: `${n} 道（你提供的自定义题目：${quizTypeBreakdown(typeCounts)}）；满分 ${totalScore} 分（按题均分：${scores.join(' / ')} 分）` },
        { label: '编程题评测', value: codeSummary },
        { label: '规则', value: `及格线 ${passScore} 分；${maxAttempts === 0 ? '不限次数取最高' : `${maxAttempts} 次取最高`}；选项${shuffleOptions ? '乱序' : '保持原序'}；限时与起止时间暂未设置（草稿可稍后发布前确认）` },
        { label: '关联课程', value: courseRow.title },
        { label: '生成状态', value: '正式考试草稿（未发布）。确认后出现在教师班级页「正式考试」列表，核对后点「发布考试」才会发给学员' },
      ];
      return createTeacherActionProposal(user, conversationId, cls, {
        type: 'create_exam_draft', summary, details,
        payload: {
          title, courseId: Number(courseRow.id), description, passScore, maxAttempts, shuffleOptions,
          bindTaskPoint: true, questions: picked, scores, custom: true, exam: true,
        },
      });
    }

    let maxAttempts = 3;
    if (/不限(次数)?/.test(ruleText)) maxAttempts = 0;
    else {
      const am = ruleText.match(/(\d+)\s*次/);
      if (am) maxAttempts = Math.max(0, Math.min(9, Number(am[1])));
    }
    const shuffleOptions = /(不乱序|不打乱|保持原序)/.test(ruleText) ? 0 : 1;
    let passScore = 60;
    const pm = ruleText.match(/及格线\s*(\d{1,3})\s*分?/);
    if (pm) passScore = Math.max(0, Math.min(100, Number(pm[1])));
    const hasChoice = picked.some((it) => it.type === 'single' || it.type === 'multiple');
    const shuffleNote = hasChoice ? `选项${shuffleOptions ? '乱序' : '保持原序'}` : '填空 / 计算自动判分';
    const summary = viaCustom
      ? `使用你提供的 ${picked.length} 道自定义题目，生成小测草稿「${title}」（未开放；${shuffleNote}，${maxAttempts === 0 ? '不限作答次数' : `${maxAttempts} 次取最高`}）`
      : `从「${cls.name}」题库抽取 ${picked.length} 道题，生成小测草稿「${title}」（未开放；${shuffleNote}，${maxAttempts === 0 ? '不限作答次数' : `${maxAttempts} 次取最高`}）`;
    const details = [
      { label: '班级', value: cls.name },
      { label: '小测标题', value: title },
      { label: '题目', value: viaCustom
        ? `${picked.length} 道（你提供的自定义题目：${quizTypeBreakdown(typeCounts)}）`
        : `${picked.length} 道（${quizTypeBreakdown(typeCounts)}）${want > picked.length ? `；题库共 ${bankTotal} 题，已全部抽取` : ''}` },
      { label: '规则', value: `及格线 ${passScore} 分；${shuffleNote}；${maxAttempts === 0 ? '不限次数取最高' : `${maxAttempts} 次取最高`}` },
      { label: '关联课程', value: courseRow.title },
      { label: '生成状态', value: '草稿（未开放）。确认后出现在教师班级页，点「重新开放」才会发给学员' },
    ];
    return createTeacherActionProposal(user, conversationId, cls, {
      type: 'create_quiz_draft', summary, details,
      payload: {
        title, courseId: Number(courseRow.id), passScore, maxAttempts, shuffleOptions, questions: picked, custom: viaCustom,
      },
    });
  }
  return null;
}
async function executeTeacherAiAction(row, user) {
  const payload = parseAiJson(row.payload_json, {});
  const cls = await q1('SELECT id, name FROM integration_class WHERE id=? AND teacher_id=?', [row.class_id, user.uid]);
  if (!cls) throw new HttpError(403, '该班级已不属于你，无法执行这个动作');
  if (row.action_type === 'remind_students') {
    const items = Array.isArray(payload.items) ? payload.items : [];
    if (!items.length) throw new HttpError(400, '提醒方案里没有学员');
    let sent = 0;
    const sentIds = [];
    for (const it of items) {
      const uid = Number(it.userId);
      const member = await q1('SELECT 1 AS x FROM integration_class_member WHERE class_id=? AND user_id=?', [cls.id, uid]);
      if (!member) continue;
      const msg = String(it.message || '').trim().slice(0, 300);
      if (!msg) continue;
      await q('INSERT INTO integration_reminder (class_id, student_id, teacher_id, message) VALUES (?,?,?,?)', [cls.id, uid, user.uid, msg]);
      sent += 1;
      sentIds.push(uid);
    }
    if (!sent) throw new HttpError(409, '方案里的学员都已不在这个班级，没有发送提醒');
    await addEvent({
      userId: user.uid, role: 'teacher', classId: cls.id, eventType: 'reminder_send',
      payload: { count: sent, allRisk: false, userIds: sentIds, viaAssistant: true, actionId: Number(row.id) },
    });
    const names = items.filter((x) => sentIds.includes(Number(x.userId))).map((x) => x.name).join('、');
    return { message: `已向 ${sent} 名学员发送提醒：${names}`, sent, userIds: sentIds, link: `#/teacher/class/${cls.id}` };
  }
  if (row.action_type === 'grade_homework_batch') {
    const hw = await q1('SELECT * FROM integration_homework WHERE id=? AND class_id=?', [payload.homeworkId, cls.id]);
    if (!hw) throw new HttpError(404, '这份作业已不存在，无法执行批改');
    const ids = [...new Set((payload.userIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) throw new HttpError(400, '批改方案里没有提交');
    const ph = ids.map(() => '?').join(',');
    const rows = await q(
      `SELECT s.user_id, s.score, u.name FROM integration_homework_submission s
         JOIN users u ON u.id=s.user_id
        WHERE s.homework_id=? AND s.user_id IN (${ph})`, [hw.id, ...ids]);
    const targets = rows.filter((r) => payload.scopeAll || r.score == null);
    if (!targets.length) throw new HttpError(409, '这些提交已经批改过或不存在，请重新生成批改方案');
    const tids = targets.map((r) => Number(r.user_id));
    const score = Number(payload.score);
    if (!Number.isInteger(score) || score < 0 || score > 100) throw new HttpError(400, '分数不合法');
    const comment = String(payload.comment || '').slice(0, 500);
    const commentTemplate = cleanCommentTemplate(payload.commentTemplate || '');
    if (commentTemplate) {
      const tplCheck = validateCommentTemplate(commentTemplate);
      if (tplCheck.error) throw new HttpError(400, tplCheck.error);
      const passScore = Number(hw.pass_score || 0);
      const preview = renderCommentTemplate(commentTemplate, {
        name: targets[0].name || '同学', score, title: hw.title || '', passScore,
      });
      if (!preview) throw new HttpError(400, '评语模板在当前分数下没有命中任何段落，没有写入评语');
      for (const t of targets) {
        const personal = renderCommentTemplate(commentTemplate, { name: t.name || '', score, title: hw.title || '', passScore });
        await q(
          'UPDATE integration_homework_submission SET score=?, comment=?, graded_at=NOW() WHERE homework_id=? AND user_id=?',
          [score, personal, hw.id, Number(t.user_id)]);
      }
    } else {
      const tph = tids.map(() => '?').join(',');
      await pool.query(
        `UPDATE integration_homework_submission SET score=?, comment=?, graded_at=NOW()
          WHERE homework_id=? AND user_id IN (${tph})`, [score, comment, hw.id, ...tids]);
    }
    const passed = score >= Number(hw.pass_score || 0);
    await addEvent({
      userId: user.uid, role: 'teacher', classId: cls.id, courseId: hw.course_id || null,
      eventType: 'homework_grade_batch',
      payload: { homeworkId: Number(hw.id), title: hw.title, count: tids.length, score, passed, userIds: tids, viaAssistant: true, actionId: Number(row.id) },
    });
    return {
      message: `已把「${hw.title}」的 ${tids.length} 份提交评为 ${score} 分${commentTemplate ? '，并按评语模板逐人写入评语' : (comment ? '，评语已写入' : '')}`,
      count: tids.length, score, passed, link: `#/teacher/class/${cls.id}`,
    };
  }
  if (row.action_type === 'create_exam_draft') {
    const rawQuestions = Array.isArray(payload.questions) ? payload.questions : [];
    const scores = Array.isArray(payload.scores) ? payload.scores : [];
    if (!rawQuestions.length) throw new HttpError(400, '考试方案里没有题目');
    if (rawQuestions.length > 50) throw new HttpError(400, '一次最多 50 道题');
    const title = String(payload.title || '').trim().slice(0, 120);
    if (!title) throw new HttpError(400, '考试方案缺少标题');
    const courseId = Number(payload.courseId || 0);
    const bound = await q1('SELECT 1 AS x FROM integration_class_course WHERE class_id=? AND course_id=?', [cls.id, courseId]);
    if (!bound) throw new HttpError(400, '关联课程已不在班级中，请重新生成考试方案');
    const examRaw = rawQuestions.map((it, i) => bankQuestionToExamInput(it, Number(scores[i])));
    const norm = normalizeExamQuestions(examRaw);
    if (norm.error) throw new HttpError(400, norm.error);
    const totalScore = norm.questions.reduce((a, qq) => a + qq.score, 0);
    const rawPass = Number(payload.passScore);
    const passScore = Number.isFinite(rawPass) ? Math.max(0, Math.min(totalScore, Math.round(rawPass * 100) / 100)) : Math.min(60, totalScore);
    const rawAttempts = Number(payload.maxAttempts == null ? 1 : payload.maxAttempts);
    const maxAttempts = Number.isInteger(rawAttempts) ? Math.max(0, Math.min(99, rawAttempts)) : 1;
    const shuffleOptions = payload.shuffleOptions ? 1 : 0;
    const description = String(payload.description || '').trim().slice(0, 2000);
    let projectId = null;
    try {
      projectId = await skCreateExamProject({ title, description, questions: norm.questions, publish: false });
    } catch (e) {
      throw new HttpError(502, `考试引擎（SurveyKing）创建失败：${e.message}`);
    }
    let examId;
    try {
      const r = await q(
        `INSERT INTO integration_exam
           (class_id, course_id, teacher_id, title, description, project_id, questions, question_count, total_score, pass_score, max_attempts, shuffle_options, bank_draw_count, duration_min, start_at, end_at, status)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'draft')`,
        [cls.id, courseId, user.uid, title, description, projectId, JSON.stringify(norm.questions), norm.questions.length,
          totalScore, passScore, maxAttempts, shuffleOptions, 0, 0, null, null]);
      examId = r.insertId;
    } catch (e) {
      if (projectId) { try { await skDeleteProject(projectId); } catch (e2) { console.warn('[hub] cleanup surveyking project failed:', e2.message); } }
      throw e;
    }
    if (payload.bindTaskPoint !== false) {
      await q(
        'INSERT IGNORE INTO integration_task_point (class_id, course_id, source, source_id, title) VALUES (?,?,?,?,?)',
        [cls.id, courseId, 'integration_exam', examId, `考试及格：${title}`]);
    }
    const autoCodeCount = norm.questions.filter((qq) => isAutoCodeQuestion(qq)).length;
    await addEvent({
      userId: user.uid, role: 'teacher', classId: cls.id, courseId, eventType: 'exam_create',
      payload: {
        examId, title, questionCount: norm.questions.length,
        subjectiveCount: norm.questions.filter((qq) => qq.type === 'subjective').length,
        codeCount: norm.questions.filter((qq) => qq.type === 'code').length, autoCodeCount,
        fillCount: norm.questions.filter((qq) => qq.type === 'fill').length,
        calcCount: norm.questions.filter((qq) => qq.type === 'calc').length,
        totalScore, passScore, maxAttempts, shuffleOptions: !!shuffleOptions, bankDrawCount: 0, bankDrawRules: [],
        projectId, publish: false, draft: true, viaAssistant: true, actionId: Number(row.id), customQuestions: true,
      },
    });
    return {
      message: `正式考试草稿「${title}」已创建（共 ${norm.questions.length} 题，未发布）。到班级页「正式考试」里核对后点「发布考试」即可发给学员。`,
      examId, title, questionCount: norm.questions.length, totalScore, passScore, autoCodeCount,
      link: `#/teacher/class/${cls.id}`,
    };
  }
  if (row.action_type === 'create_quiz_draft') {
    const questions = Array.isArray(payload.questions) ? payload.questions : [];
    if (!questions.length) throw new HttpError(400, '小测方案里没有题目');
    const title = String(payload.title || '').trim().slice(0, 120);
    const courseId = Number(payload.courseId || 0);
    const bound = await q1('SELECT 1 AS x FROM integration_class_course WHERE class_id=? AND course_id=?', [cls.id, courseId]);
    if (!bound) throw new HttpError(400, '关联课程已不在班级中，请重新生成小测方案');
    const passScore = Math.max(0, Math.min(100, Number(payload.passScore ?? 60)));
    const maxAttempts = Math.max(0, Math.min(9, Number(payload.maxAttempts ?? 3)));
    const shuffleOptions = payload.shuffleOptions ? 1 : 0;
    const r = await q(
      `INSERT INTO integration_quiz (class_id, course_id, teacher_id, title, pass_score, max_attempts, shuffle_options, questions, status)
       VALUES (?,?,?,?,?,?,?,?,'closed')`,
      [cls.id, courseId, user.uid, title, passScore, maxAttempts, shuffleOptions, JSON.stringify(questions)]);
    const quizId = r.insertId;
    const typeCounts = questionTypeCounts(questions);
    await addEvent({
      userId: user.uid, role: 'teacher', classId: cls.id, courseId, eventType: 'quiz_create',
      payload: { quizId, title, questionCount: questions.length, passScore, maxAttempts, shuffleOptions: !!shuffleOptions, drawnFromBank: payload.custom ? 0 : questions.length, customQuestions: !!payload.custom, typeCounts, draft: true, viaAssistant: true, actionId: Number(row.id) },
    });
    return {
      message: `小测草稿「${title}」已创建（共 ${questions.length} 题，未开放）。到班级页「随堂测验」里点「重新开放」即可发给学员。`,
      quizId, title, questionCount: questions.length, link: `#/teacher/class/${cls.id}`,
    };
  }
  throw new HttpError(400, '不支持的动作类型');
}

async function buildStudentAssistantContext(user, requestedClassId, opts = {}) {
  const uid = user.uid;
  const target = await resolveAssistantClass(user, requestedClassId);
  const classes = await q(
    `SELECT c.id, c.name, c.term, au.name AS teacher_name
       FROM integration_class c JOIN integration_class_member m ON m.class_id=c.id AND m.user_id=?
       LEFT JOIN admin_users au ON au.id=c.teacher_id ORDER BY c.id DESC`, [uid]);
  const lines = [];
  lines.push(`# 学生学情数据（${ctxText(user.name, 30) || '学员'}）`);
  lines.push(`生成时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}`);
  if (!classes.length) {
    lines.push('当前尚未加入任何班级。可提醒学员联系任课教师加入教学班。');
    const tut = await buildStudentTutorBlock(user, null, opts);
    if (tut.block) lines.push('', tut.block);
    return { context: lines.join('\n').slice(0, 15000), label: '你的学习数据', classId: null, className: '', references: tut.references || [] };
  }
  const targetId = target ? Number(target.id) : null;
  const coursesCount = new Set();
  let taskTotal = 0;
  let taskDone = 0;
  let progressSum = 0;
  let progressCount = 0;
  const classLines = [];
  for (const c of classes) {
    const courses = await q(
      `SELECT co.id, co.title FROM integration_class_course cc JOIN courses co ON co.id=cc.course_id
        WHERE cc.class_id=? AND co.deleted_at IS NULL ORDER BY cc.created_at, co.id`, [c.id]);
    const tps = await listClassTaskPoints(c.id, uid);
    const done = tps.filter((t) => t.done).length;
    taskTotal += tps.length;
    taskDone += done;
    const courseBits = [];
    let classProgress = 0;
    for (const co of courses) {
      coursesCount.add(co.id);
      const p = await getUserProgress(uid, co.id);
      classProgress += p.percent;
      progressSum += p.percent;
      progressCount += 1;
      courseBits.push(`${ctxText(co.title, 36)} ${p.percent}%`);
    }
    const avgProg = courses.length ? Math.round(classProgress / courses.length) : 0;
    classLines.push(`- ${ctxText(c.name, 40)}（${ctxText(c.term, 20) || '本学期'}，教师 ${ctxText(displayTeacher(c.teacher_name), 20) || '未设置'}）：课程 ${courses.length} 门${courseBits.length ? `（${courseBits.join('、')}）` : ''}；任务点 ${done}/${tps.length}；课程平均进度 ${avgProg}%`);
  }
  const dur = await q1('SELECT COALESCE(SUM(duration),0) AS s FROM user_learn_duration_stats WHERE user_id=?', [uid]);
  const signin = await q1('SELECT COUNT(*) AS n FROM integration_signin_record WHERE user_id=?', [uid]);
  const durationMin = Math.round(Number(dur?.s || 0) / 1000 / 60);
  lines.push(`## 学习概况`);
  lines.push(`- 在学班级 ${classes.length} 个，课程 ${coursesCount.size} 门，任务点完成 ${taskDone}/${taskTotal}，课程平均进度 ${progressCount ? Math.round(progressSum / progressCount) : 0}%，累计学习约 ${durationMin} 分钟，签到 ${Number(signin?.n || 0)} 次。`);
  lines.push(`## 我的班级`);
  lines.push(...classLines);
  if (targetId) lines.push(`（本次回答聚焦班级：${ctxText(target.name, 40)}）`);

  const scope = targetId ? 'AND h.class_id=?' : '';
  const pendingHw = await q(
    `SELECT h.id, h.title, h.deadline, c.name AS class_name FROM integration_homework h
       JOIN integration_class c ON c.id=h.class_id
       JOIN integration_class_member m ON m.class_id=h.class_id AND m.user_id=?
      WHERE h.status='open' AND (h.deadline IS NULL OR h.deadline > NOW())
        AND NOT EXISTS (SELECT 1 FROM integration_homework_submission s WHERE s.homework_id=h.id AND s.user_id=?)
        ${scope} ORDER BY (h.deadline IS NULL), h.deadline LIMIT 8`,
    [uid, uid, ...(targetId ? [targetId] : [])]);
  const pendingQuiz = await q(
    `SELECT q.id, q.title, q.pass_score, c.name AS class_name FROM integration_quiz q
       JOIN integration_class c ON c.id=q.class_id
       JOIN integration_class_member m ON m.class_id=q.class_id AND m.user_id=?
      WHERE q.status='open' AND NOT EXISTS (SELECT 1 FROM integration_quiz_submission s WHERE s.quiz_id=q.id AND s.user_id=?)
        ${targetId ? 'AND q.class_id=?' : ''} ORDER BY q.id DESC LIMIT 8`,
    [uid, uid, ...(targetId ? [targetId] : [])]);
  const examRows = await q(
    `SELECT e.*, c.name AS class_name FROM integration_exam e
       JOIN integration_class c ON c.id=e.class_id
       JOIN integration_class_member m ON m.class_id=e.class_id AND m.user_id=?
      WHERE e.status='published'
        AND NOT EXISTS (SELECT 1 FROM integration_exam_submission s WHERE s.exam_id=e.id AND s.user_id=?)
        ${targetId ? 'AND e.class_id=?' : ''} ORDER BY e.id DESC LIMIT 8`,
    [uid, uid, ...(targetId ? [targetId] : [])]);
  const activeSignins = await q(
    `SELECT s.title, s.mode, s.expires_at, c.name AS class_name,
            (SELECT COUNT(*) FROM integration_signin_record r WHERE r.signin_id=s.id AND r.user_id=?) AS signed
       FROM integration_signin s JOIN integration_class c ON c.id=s.class_id
       JOIN integration_class_member m ON m.class_id=s.class_id AND m.user_id=?
      WHERE s.status='open' AND s.expires_at > NOW() ${targetId ? 'AND s.class_id=?' : ''} ORDER BY s.id DESC LIMIT 5`,
    [uid, uid, ...(targetId ? [targetId] : [])]);
  const activeRushes = await q(
    `SELECT r.question, c.name AS class_name,
            (SELECT rr.rank_no FROM integration_rush_response rr WHERE rr.rush_id=r.id AND rr.user_id=?) AS my_rank
       FROM integration_rush r JOIN integration_class c ON c.id=r.class_id
       JOIN integration_class_member m ON m.class_id=r.class_id AND m.user_id=?
      WHERE r.status='open' ${targetId ? 'AND r.class_id=?' : ''} ORDER BY r.id DESC LIMIT 5`,
    [uid, uid, ...(targetId ? [targetId] : [])]);
  lines.push(`## 当前待办与课堂状态`);
  if (!pendingHw.length && !pendingQuiz.length && !examRows.length && !activeSignins.length && !activeRushes.length) {
    lines.push('- 当前没有未完成的作业、测验、考试或进行中的课堂活动。');
  }
  if (pendingHw.length) lines.push(`- 待交作业：${pendingHw.map((h) => `「${ctxText(h.title, 30)}」（${ctxText(h.class_name, 20)}，截止 ${ctxDt(h.deadline)}）`).join('；')}`);
  if (pendingQuiz.length) lines.push(`- 待完成随堂测验：${pendingQuiz.map((z) => `「${ctxText(z.title, 30)}」（${ctxText(z.class_name, 20)}，及格线 ${z.pass_score} 分）`).join('；')}`);
  if (examRows.length) {
    lines.push(`- 正式考试（未交卷）：${examRows.map((e) => {
      const st = examWindowState(e);
      const stateText = st === 'open' ? '进行中' : st === 'not_started' ? `未开始（${ctxDt(e.start_at)} 开始）` : '已结束';
      return `「${ctxText(e.title, 30)}」（${ctxText(e.class_name, 20)}，${stateText}${e.end_at ? `，截止 ${ctxDt(e.end_at)}` : ''}）`;
    }).join('；')}`);
  }
  if (activeSignins.length) lines.push(`- 进行中的签到：${activeSignins.map((a) => `「${ctxText(a.title, 20)}」（${ctxText(a.class_name, 20)}，${Number(a.signed) ? '已签到' : '未签到'}，截止 ${ctxDt(a.expires_at)}）`).join('；')}`);
  if (activeRushes.length) lines.push(`- 进行中的抢答：${activeRushes.map((r) => `「${ctxText(r.question, 40)}」（${ctxText(r.class_name, 20)}，${r.my_rank ? `已抢到第 ${r.my_rank} 名` : '尚未抢答'}）`).join('；')}`);

  const remRows = await q(
    `SELECT r.message, r.created_at, c.name AS class_name FROM integration_reminder r
       JOIN integration_class c ON c.id=r.class_id
      WHERE r.student_id=? AND r.read_at IS NULL ${targetId ? 'AND r.class_id=?' : ''}
      ORDER BY r.id DESC LIMIT 5`, [uid, ...(targetId ? [targetId] : [])]);
  if (remRows.length) {
    lines.push(`## 老师提醒（未读）`);
    for (const r of remRows) lines.push(`- 老师提醒（${ctxText(r.class_name, 20)}）：${ctxText(r.message, 120)}（${ctxDt(r.created_at)}）`);
  }

  const hwScores = await q(
    `SELECT h.title, c.name AS class_name, s.score, h.pass_score FROM integration_homework_submission s
       JOIN integration_homework h ON h.id=s.homework_id JOIN integration_class c ON c.id=h.class_id
      WHERE s.user_id=? AND s.score IS NOT NULL ORDER BY s.graded_at DESC, s.submitted_at DESC LIMIT 5`, [uid]);
  const quizScores = await q(
    `SELECT q.title, c.name AS class_name, s.score, q.pass_score, s.correct_count, s.total_count,
            (SELECT COUNT(*) FROM integration_quiz_attempt a WHERE a.quiz_id=q.id AND a.user_id=?) AS attempts
       FROM integration_quiz_submission s JOIN integration_quiz q ON q.id=s.quiz_id
       JOIN integration_class c ON c.id=q.class_id
      WHERE s.user_id=? ORDER BY s.submitted_at DESC LIMIT 5`, [uid, uid]);
  const examScoreRows = await q(
    `SELECT e.id AS exam_id, e.title, c.name AS class_name, s.attempt_no, s.score, s.total_score, s.passed, s.pending_grade, s.submitted_at
       FROM integration_exam_submission s JOIN integration_exam e ON e.id=s.exam_id
       JOIN integration_class c ON c.id=e.class_id
      WHERE s.user_id=? ORDER BY s.submitted_at DESC, s.id DESC LIMIT 30`, [uid]);
  const examGroups = [];
  for (const row of examScoreRows) {
    let g = examGroups.find((x) => Number(x.examId) === Number(row.exam_id));
    if (!g) {
      g = { examId: row.exam_id, title: row.title, class_name: row.class_name, attempts: [] };
      examGroups.push(g);
    }
    g.attempts.push(row);
  }
  const examScores = examGroups.slice(0, 5).map((g) => {
    const list = g.attempts.slice().sort((a, b) => Number(a.attempt_no) - Number(b.attempt_no));
    const finals = list.filter((x) => Number(x.pending_grade) !== 1);
    const best = finals.length
      ? finals.slice().sort((a, b) => Number(b.score) - Number(a.score) || Number(b.attempt_no) - Number(a.attempt_no))[0]
      : list[list.length - 1];
    return { ...g, list, best, count: list.length };
  });
  if (hwScores.length || quizScores.length || examScores.length) {
    lines.push(`## 最近成绩`);
    for (const h of hwScores) lines.push(`- 作业「${ctxText(h.title, 30)}」（${ctxText(h.class_name, 20)}）：${h.score} 分（及格线 ${h.pass_score}）`);
    for (const z of quizScores) lines.push(`- 随堂测验「${ctxText(z.title, 30)}」（${ctxText(z.class_name, 20)}）：最高 ${z.score} 分，答对 ${z.correct_count}/${z.total_count}，共作答 ${Number(z.attempts || 1)} 次，及格线 ${z.pass_score}`);
    for (const e of examScores) {
      const pendingCount = e.list.filter((x) => Number(x.pending_grade) === 1).length;
      const b = e.best;
      lines.push(`- 正式考试「${ctxText(e.title, 30)}」（${ctxText(e.class_name, 20)}）：${Number(b.pending_grade) ? `客观题 ${b.score} 分，待教师批改` : `最高 ${b.score}/${b.total_score} 分，${Number(b.passed) ? '及格' : '未及格'}`}，共作答 ${e.count} 次${pendingCount ? `（其中 ${pendingCount} 次待批改）` : ''}（${ctxDt(b.submitted_at)}）`);
    }
  }
  if (targetId) {
    lines.push(`## 聚焦班级详情：${ctxText(target.name, 40)}`);
    const courses = await q(
      `SELECT co.id, co.title FROM integration_class_course cc JOIN courses co ON co.id=cc.course_id
        WHERE cc.class_id=? AND co.deleted_at IS NULL ORDER BY cc.created_at, co.id`, [targetId]);
    if (courses.length) {
      const bits = [];
      for (const co of courses) {
        const p = await getUserProgress(uid, co.id);
        bits.push(`「${ctxText(co.title, 36)}」进度 ${p.percent}%`);
      }
      lines.push(`- 课程：${bits.join('；')}`);
    }
    const tps = await listClassTaskPoints(targetId, uid);
    const undone = tps.filter((t) => !t.done);
    lines.push(`- 任务点：${undone.length ? `还有 ${undone.length} 个未完成：${undone.slice(0, 8).map((t) => `「${ctxText(t.title, 36)}」`).join('、')}` : '全部已完成'}`);
    const hws = await q(
      `SELECT h.id, h.title, h.deadline, h.status, s.score, s.submitted_at FROM integration_homework h
         LEFT JOIN integration_homework_submission s ON s.homework_id=h.id AND s.user_id=?
        WHERE h.class_id=? ORDER BY h.id DESC LIMIT 8`, [uid, targetId]);
    if (hws.length) {
      lines.push(`- 作业状态：${hws.map((h) => {
        if (h.submitted_at && h.score != null) return `「${ctxText(h.title, 28)}」已批改 ${h.score} 分`;
        if (h.submitted_at) return `「${ctxText(h.title, 28)}」已提交待批改`;
        if (h.status !== 'open') return `「${ctxText(h.title, 28)}」已截止未提交`;
        return `「${ctxText(h.title, 28)}」未提交（截止 ${ctxDt(h.deadline)}）`;
      }).join('；')}`);
    }
    const qzs = await q(
      `SELECT q.title, q.pass_score, q.status, s.score, s.submitted_at,
              (SELECT COUNT(*) FROM integration_quiz_attempt a WHERE a.quiz_id=q.id AND a.user_id=?) AS attempts
         FROM integration_quiz q LEFT JOIN integration_quiz_submission s ON s.quiz_id=q.id AND s.user_id=?
        WHERE q.class_id=? ORDER BY q.id DESC LIMIT 8`, [uid, uid, targetId]);
    if (qzs.length) {
      lines.push(`- 随堂测验状态：${qzs.map((z) => z.submitted_at
        ? `「${ctxText(z.title, 28)}」最高 ${z.score} 分（及格线 ${z.pass_score}，作答 ${Number(z.attempts || 1)} 次）`
        : `「${ctxText(z.title, 28)}」未作答（${z.status === 'open' ? '进行中' : '已结束'}）`).join('；')}`);
    }
    const exams = await listStudentExams(targetId, uid);
    if (exams.length) {
      lines.push(`- 正式考试状态：${exams.slice(0, 6).map((e) => {
        if (!e.my) return `「${ctxText(e.title, 28)}」未交卷（${e.state === 'open' ? '进行中' : e.state === 'not_started' ? '未开始' : '已结束'}）`;
        const extra = e.my.pendingCount ? `，另有 ${e.my.pendingCount} 次待批改` : '';
        if (e.my.pendingGrade) return `「${ctxText(e.title, 28)}」已交卷，待教师批改（第 ${e.my.attemptNo} 次）`;
        return `「${ctxText(e.title, 28)}」最高 ${e.my.score}/${e.my.totalScore} 分（${e.my.passed ? '及格' : '未及格'}，共作答 ${e.my.attemptsUsed} 次${extra}）`;
      }).join('；')}`);
    }
  }
  const tut = await buildStudentTutorBlock(user, targetId, opts);
  if (tut.block) lines.push('', tut.block);
  const context = lines.join('\n').slice(0, 15000);
  return { context, label: target ? `你的学习数据 · ${ctxText(target.name, 20)}` : '你的学习数据', classId: target ? targetId : null, className: target ? target.name : '', references: tut.references || [] };
}

async function loadClassTutorConfig(classId) {
  const row = await q1('SELECT * FROM integration_ai_teaching_config WHERE class_id=?', [Number(classId)]);
  return rowToTutorConfig(row);
}

async function resolveStudentTutorScope(user, requestedClassId) {
  const classes = await q(
    `SELECT c.id, c.name, c.term FROM integration_class c
       JOIN integration_class_member m ON m.class_id=c.id AND m.user_id=? ORDER BY c.id DESC`, [user.uid]);
  let cls = null;
  if (requestedClassId) {
    cls = classes.find((c) => Number(c.id) === Number(requestedClassId));
    if (!cls) throw new HttpError(403, '你不在该班级中');
  } else {
    cls = classes[0] || null;
  }
  if (!cls) {
    const config = normalizeTutorConfig({});
    const course = getCourse(config.courseId);
    return { cls: null, config, course, snapshot: computeTutorSnapshot(course, null), progressUpdatedAt: null };
  }
  const config = await loadClassTutorConfig(cls.id);
  const course = getCourse(config.courseId);
  const row = await q1(
    'SELECT progress_json, updated_at FROM integration_builtin_progress WHERE user_id=? AND course_id=?',
    [user.uid, course.id]);
  let parsed = {};
  if (row && row.progress_json) {
    try { parsed = JSON.parse(row.progress_json) || {}; } catch { parsed = {}; }
  }
  return {
    cls, config, course,
    snapshot: computeTutorSnapshot(course, parsed),
    progressUpdatedAt: row ? row.updated_at : null,
  };
}

// v0.22.0：AI 导师长期学习记忆（参考 DeepTutor L1/L2/L3 可审计记忆；从现有学情数据实时汇总，不存敏感原文）
const learnerMemoryCache = new Map();
const LEARNER_MEMORY_TTL_MS = 15000;
function memorySnapshotPayload(memory) {
  const l2 = Array.isArray(memory?.layers?.l2) ? memory.layers.l2 : [];
  const facts = l2.map((f) => ({ label: f.label || '', text: f.text || '' }));
  const weak = [];
  for (const f of facts) if (f.label === '薄弱知识点' && f.text) weak.push(f.text);
  return {
    counts: memory?.counts || {},
    headline: memory?.layers?.l3?.headline || '',
    facts,
    weakKps: weak,
    nextName: memory?.masteryPath?.next?.name || '',
    nextHref: memory?.masteryPath?.next?.href || '',
    dueReviews: memory?.masteryPath?.summary?.dueReviews || 0,
    averageMastery: memory?.tracing?.summary?.averageMastery || 0,
    nextActions: (memory?.nextActions || []).map((a) => ({ label: a.label, detail: a.detail, href: a.href || '' })),
  };
}

async function saveMemorySnapshotIfChanged(uid, classId, memory) {
  try {
    const summary = memorySnapshotPayload(memory);
    const fingerprint = crypto.createHash('sha1').update(JSON.stringify(summary)).digest('hex');
    const cid = Number(classId || 0) || 0;
    const last = await q1('SELECT fingerprint FROM integration_memory_snapshot WHERE user_id=? AND class_id=? ORDER BY id DESC LIMIT 1', [uid, cid]);
    if (last && last.fingerprint === fingerprint) return null;
    const r = await pool.query('INSERT INTO integration_memory_snapshot (user_id, class_id, fingerprint, summary_json) VALUES (?,?,?,?)', [uid, cid, fingerprint, JSON.stringify(summary)]);
    return Number(r[0].insertId);
  } catch (e) { console.warn('[hub] memory snapshot failed:', e.message); return null; }
}

async function buildLearnerMemoryForStudent(user, requestedClassId, opts = {}) {
  const cid = requestedClassId ? Number(requestedClassId) : 0;
  const key = `${user.uid}:${Number.isFinite(cid) ? cid : 0}`;
  if (!opts.force) {
    const hit = learnerMemoryCache.get(key);
    if (hit && Date.now() - hit.at < LEARNER_MEMORY_TTL_MS) return hit.data;
  }
  const scope = await resolveStudentTutorScope(user, requestedClassId || null);
  const [wrongBook, samples] = await Promise.all([
    buildStudentWrongBook(user.uid),
    collectKpSamples({ studentUid: user.uid }),
  ]);
  const kpRows = summarizeKpSamples(samples);
  const configOut = scope.config ? tutorConfigOut(scope.config) : null;
  // v0.23.0：知识追踪（BKT-Lite）+ 掌握路径（先修检查 / 间隔复习 / 模块综合 / 证据类型）
  const allKps = scope.snapshot && Array.isArray(scope.snapshot.nodes) ? scope.snapshot.nodes.map((n) => n.name) : [];
  const tracing = composeKnowledgeTracing({ samples, allKps, now: new Date() });
  const lastAttemptAtByName = {};
  for (const smp of samples) {
    if (!smp || !smp.name || !smp.ts) continue;
    const prev = lastAttemptAtByName[smp.name] || 0;
    if (Number(smp.ts) > prev) lastAttemptAtByName[smp.name] = Number(smp.ts);
  }
  const masteryPath = composeMasteryPath({
    snapshot: scope.snapshot,
    knowledgePoints: kpRows,
    tracing,
    lastAttemptAtByName,
    now: new Date(),
  });
  const memory = composeLearnerMemory({
    course: scope.course ? { id: scope.course.id, title: scope.course.title } : { id: DEFAULT_COURSE_ID, title: '课程' },
    className: scope.cls ? scope.cls.name : '',
    classId: scope.cls ? scope.cls.id : null,
    snapshot: scope.snapshot,
    progressUpdatedAt: scope.progressUpdatedAt || null,
    wrongBook,
    knowledgePoints: kpRows,
    tutorConfig: configOut ? { guidanceLabel: configOut.guidanceLabel, persona: configOut.persona } : null,
    tracing,
    masteryPath,
  });
  await saveMemorySnapshotIfChanged(user.uid, scope.cls ? scope.cls.id : 0, memory);
  learnerMemoryCache.set(key, { at: Date.now(), data: memory });
  if (learnerMemoryCache.size > 500) {
    const oldest = [...learnerMemoryCache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 100);
    for (const [k] of oldest) learnerMemoryCache.delete(k);
  }
  return memory;
}

async function collectAiReply({ message, platformContext = '', history = [] }) {
  const st = await getAiEngineStatus();
  if (!st.online) throw new Error('AI 引擎暂不可用，请稍后再试');
  const upstream = await fetch(`${AI_ENGINE_URL}/api/chat/stream`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ message, history, platformContext }), signal: AbortSignal.timeout(45000),
  });
  if (!upstream.ok || !upstream.body) {
    let detail = ''; try { detail = await upstream.text(); } catch { /* ignore */ }
    throw new Error(`AI 引擎返回 ${upstream.status}${detail ? `：${detail.slice(0, 120)}` : ''}`);
  }
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let text = '', model = '', err = '';
  const parser = createSseParser({
    onEvent(evt) {
      if (!evt || !evt.data || evt.data === '[DONE]') return;
      try {
        const d = JSON.parse(evt.data);
        if (typeof d.delta === 'string') text += d.delta;
        if (typeof d.model === 'string' && d.model) model = d.model;
        if (typeof d.error === 'string') err = d.error;
      } catch { /* ignore */ }
    },
  });
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.feed(decoder.decode(value, { stream: true }));
  }
  parser.feed(decoder.decode());
  if (err) throw new Error(err);
  return { text: text.trim(), model };
}

function parseAiJsonArray(text) {
  const clean = String(text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
  const start = clean.indexOf('[');
  const end = clean.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  try { const arr = JSON.parse(clean.slice(start, end + 1)); return Array.isArray(arr) ? arr : []; } catch { return []; }
}

function normalizeTargetedQuestion(raw, fallbackKp = '') {
  if (!raw || typeof raw !== 'object') return null;
  const type = ['single', 'multiple', 'judge'].includes(raw.type) ? raw.type : 'single';
  const stem = String(raw.stem || raw.question || raw.title || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  let options = Array.isArray(raw.options) ? raw.options.map((o) => String(o == null ? '' : o).trim().slice(0, 160)).filter(Boolean).slice(0, 6) : [];
  if (type === 'judge' && options.length < 2) options = ['正确', '错误'];
  if (!stem || options.length < 2) return null;
  let answer = raw.answer;
  if (type === 'multiple') {
    if (!Array.isArray(answer)) answer = [answer];
    answer = [...new Set(answer.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < options.length))].sort((a, b) => a - b);
    if (!answer.length) return null;
  } else {
    answer = Number(answer);
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return null;
  }
  return {
    type, stem, options, answer: type === 'multiple' ? answer : answer,
    analysis: String(raw.analysis || raw.explain || '').trim().slice(0, 600),
    knowledgePoint: String(raw.knowledgePoint || fallbackKp || '').trim().slice(0, 40),
  };
}

async function buildStudentTutorBlock(user, requestedClassId, opts = {}) {
  const scope = await resolveStudentTutorScope(user, requestedClassId);
  let block = scope.config.enabled
    ? buildTutorPromptBlock(scope.config, scope.snapshot, { className: scope.cls ? scope.cls.name : '', focusNode: opts.focusNode || null })
    : '## AI 学习导师\n- 任课教师暂未启用 AI 学习导师；请按普通课程问答帮助学生，不要声称已按导师模式带学。';
  // v0.21.0：从当前课程知识库检索与本次提问相关的原文片段，供 AI 导师引用并作为回答依据
  const retrieval = retrieveCourseContext(scope.course ? scope.course.id : '', opts.query || '', {
    focusNode: opts.focusNode || null,
    lesson: scope.snapshot && scope.snapshot.nextStep ? scope.snapshot.nextStep.lesson : 0,
    previousQuery: opts.previousQuery || '',
  });
  if (retrieval.block) block += `\n\n${retrieval.block}`;
  // v0.22.0：注入可审计的长期学习记忆（薄弱知识点 / 最近错题 / 下一步），与课程原文检索、本轮学情一起供导师使用
  let memory = null;
  try {
    memory = await buildLearnerMemoryForStudent(user, requestedClassId);
    const memoryBlock = buildLearnerMemoryPrompt(memory);
    if (memoryBlock) block += `\n\n${memoryBlock}`;
  } catch (e) {
    console.warn('[hub] learner memory build failed:', e.message);
  }
  // v0.28.0：教师上传的课程资料也进入 RAG（与内置课程原文并列，引用可下载资料）
  let resourceRefs = [];
  try {
    const resCtx = await retrieveResourceContextForStudent(user, requestedClassId, opts.query || '');
    if (resCtx.block) { block += `\n\n${resCtx.block}`; resourceRefs = resCtx.refs || []; }
  } catch (e) {
    console.warn('[hub] resource rag failed:', e.message);
  }
  // v1.2.0：教师自建课程的视频字幕 / 图文正文进入 AI 导师 RAG
  try {
    const tcRows = await q(
      `SELECT c.title AS course_title, l.title AS lesson_title, l.content, l.subtitle_text
         FROM integration_teacher_lesson l
         JOIN integration_teacher_course c ON c.id=l.course_id AND c.published=1
         JOIN integration_class_member m ON m.class_id=c.class_id AND m.user_id=?
        ORDER BY l.id DESC LIMIT 60`, [user.uid]);
    const qtext = String(opts.query || '').trim();
    const tokens = qtext.split(/[\s，。？！、,.?!]+/).filter((x) => x.length >= 2).slice(0, 8);
    const hits = [];
    for (const r of tcRows) {
      const text = `${r.lesson_title || ''} ${r.content || ''} ${r.subtitle_text || ''}`;
      let score = 0; if (qtext && text.includes(qtext)) score += 5; for (const t of tokens) if (text.includes(t)) score += 1;
      if (score > 0) hits.push({ r, score, text });
    }
    hits.sort((a, b) => b.score - a.score);
    if (hits.length) {
      block += '\n\n## 教师自建课程资料（视频字幕 / 图文正文检索）';
      for (const h of hits.slice(0, 2)) block += `\n### 《${ctxText(h.r.course_title, 40)}》· ${ctxText(h.r.lesson_title, 40)}\n${ctxText(h.text, 700)}`;
    }
  } catch (e) {
    console.warn('[hub] self-course rag failed:', e.message);
  }
  return { block, scope, references: [...(retrieval.refs || []), ...resourceRefs].slice(0, 6), memory };
}

async function buildTeacherAssistantContext(user, requestedClassId) {
  const tid = user.uid;
  const target = await resolveAssistantClass(user, requestedClassId);
  const classes = await q(
    'SELECT id, name, term, invite_code FROM integration_class WHERE teacher_id=? ORDER BY id DESC', [tid]);
  const lines = [];
  lines.push(`# 教师班级学情数据（${ctxText(user.name, 30) || '教师'}）`);
  lines.push(`生成时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}`);
  if (!classes.length) {
    lines.push('当前尚未创建任何教学班。');
    return { context: lines.join('\n'), label: '班级学情', classId: null, className: '' };
  }
  const targetId = target ? Number(target.id) : null;
  const scope = targetId ? classes.filter((c) => Number(c.id) === targetId) : classes;
  lines.push(`## 班级概览（${targetId ? '聚焦 1 个班级' : `共 ${classes.length} 个班级`}）`);
  let totalMembers = 0;
  let totalRisks = 0;
  for (const c of scope) {
    const m = await q1('SELECT COUNT(*) AS n FROM integration_class_member WHERE class_id=?', [c.id]);
    const cc = await q1('SELECT COUNT(*) AS n FROM integration_class_course WHERE class_id=? AND course_id IN (SELECT id FROM courses WHERE deleted_at IS NULL)', [c.id]);
    const an = await computeClassAnalytics(c.id);
    totalMembers += Number(m?.n || 0);
    totalRisks += an.metrics.riskTotal;
    lines.push(`- ${ctxText(c.name, 40)}（${ctxText(c.term, 20) || '本学期'}，班级码 ${c.invite_code}）：学员 ${Number(m?.n || 0)} 人，课程 ${Number(cc?.n || 0)} 门，综合均分 ${an.metrics.avgScore}，任务点平均完成率 ${an.metrics.avgTaskRate == null ? '—' : an.metrics.avgTaskRate + '%'}，签到率 ${an.metrics.avgSigninRate == null ? '—' : an.metrics.avgSigninRate + '%'}，课程平均进度 ${an.metrics.avgProgress == null ? '—' : an.metrics.avgProgress + '%'}，考试均分 ${an.metrics.avgExam == null ? '—' : an.metrics.avgExam}，预警 ${an.metrics.riskTotal} 人（高风险 ${an.metrics.riskHigh}、需关注 ${an.metrics.riskMedium}）。`);
    if (targetId) {
      const riskStudents = an.students.filter((s) => s.risk !== 'ok').sort((a, b) => (a.risk === 'high' ? 0 : 1) - (b.risk === 'high' ? 0 : 1) || a.score - b.score);
      if (riskStudents.length) {
        lines.push(`### 需要关注的学员（${ctxText(c.name, 40)}）`);
        for (const s of riskStudents.slice(0, 10)) {
          lines.push(`- ${ctxText(s.name, 20)}：${s.risk === 'high' ? '高风险' : '需关注'}，综合分 ${s.score}，任务点 ${s.doneCount}/${s.taskTotal}，签到 ${s.signinCount}/${s.signinTotal}，课程进度 ${s.avgProgress == null ? '—' : s.avgProgress + '%'}${s.examAvg == null ? '' : `，考试均分 ${s.examAvg}`}；原因：${s.riskReasons.join('；')}`);
        }
      } else {
        lines.push(`### 学情预警（${ctxText(c.name, 40)}）\n- 目前没有学员触发预警。`);
      }
      const pendingHw = await q(
        `SELECT h.title, u.name, s.submitted_at FROM integration_homework_submission s
           JOIN integration_homework h ON h.id=s.homework_id JOIN users u ON u.id=s.user_id
          WHERE h.class_id=? AND s.score IS NULL ORDER BY s.submitted_at LIMIT 10`, [targetId]);
      const pendingExam = await q(
        `SELECT e.title, u.name, s.submitted_at, s.attempt_no FROM integration_exam_submission s
           JOIN integration_exam e ON e.id=s.exam_id JOIN users u ON u.id=s.user_id
          WHERE e.class_id=? AND s.pending_grade=1 ORDER BY s.submitted_at LIMIT 10`, [targetId]);
      lines.push(`### 待批改（${ctxText(c.name, 40)}）`);
      if (!pendingHw.length && !pendingExam.length) {
        lines.push('- 作业与考试均已批改完毕。');
      } else {
        if (pendingHw.length) lines.push(`- 作业待批改：${pendingHw.map((x) => `${ctxText(x.name, 16)}「${ctxText(x.title, 28)}」（${ctxDt(x.submitted_at)} 提交）`).join('；')}`);
        if (pendingExam.length) lines.push(`- 考试主观题待批改：${pendingExam.map((x) => `${ctxText(x.name, 16)}「${ctxText(x.title, 28)}」第 ${Number(x.attempt_no || 1)} 次作答（${ctxDt(x.submitted_at)} 交卷）`).join('；')}`);
      }
      const quizzes = await q(
        `SELECT q.title, q.pass_score, COUNT(s.user_id) AS submitted, AVG(s.score) AS avg_score,
                SUM(CASE WHEN s.score >= q.pass_score THEN 1 ELSE 0 END) AS pass_count
           FROM integration_quiz q LEFT JOIN integration_quiz_submission s ON s.quiz_id=q.id
          WHERE q.class_id=? GROUP BY q.id ORDER BY q.id DESC LIMIT 6`, [targetId]);
      if (quizzes.length) {
        lines.push(`### 随堂测验（${ctxText(c.name, 40)}）`);
        for (const z of quizzes) {
          lines.push(`- 「${ctxText(z.title, 30)}」：${Number(z.submitted || 0)} 人提交，平均 ${z.avg_score == null ? '—' : Math.round(Number(z.avg_score))} 分，及格 ${Number(z.pass_count || 0)} 人（及格线 ${z.pass_score}）`);
        }
      }
    }
  }
  if (!targetId && classes.length > 1) {
    lines.push(`## 汇总`);
    lines.push(`- 所带班级共 ${totalMembers} 人次学员，累计学情预警 ${totalRisks} 人次。`);
  }
  const context = lines.join('\n').slice(0, 7500);
  return { context, label: target ? `班级学情 · ${ctxText(target.name, 20)}` : '全部班级学情', classId: target ? targetId : null, className: target ? target.name : '' };
}

async function buildAssistantContext(user, requestedClassId, opts = {}) {
  return user.role === 'teacher'
    ? buildTeacherAssistantContext(user, requestedClassId)
    : buildStudentAssistantContext(user, requestedClassId, opts);
}

const mapAiConversation = (row) => ({
  id: row.id,
  title: row.title,
  classId: row.class_id == null ? null : Number(row.class_id),
  className: row.class_name || '',
  messageCount: Number(row.message_count || 0),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});
async function getOwnedAiConversation(id, user) {
  const cid = Number(id);
  if (!Number.isFinite(cid)) return null;
  return q1(
    'SELECT * FROM integration_ai_conversation WHERE id=? AND user_role=? AND user_id=?',
    [cid, user.role, user.uid]);
}
async function getAiConversationOut(id, user) {
  return q1(
    `SELECT c.*, cl.name AS class_name,
            (SELECT COUNT(*) FROM integration_ai_message m WHERE m.conversation_id=c.id) AS message_count
       FROM integration_ai_conversation c LEFT JOIN integration_class cl ON cl.id=c.class_id
      WHERE c.id=? AND c.user_role=? AND c.user_id=?`, [Number(id), user.role, user.uid]);
}

app.get('/api/assistant/status', auth(), async (req, res) => {
  const st = await getAiEngineStatus(true);
  res.json({ assistant: { name: ASSISTANT_NAME, engine: 'StudyFlow', ...st } });
});

// ---- v0.11.0 AI 学习导师：教师按班级配置、学员按知识图谱与掌握情况逐步带学 ----
function tutorConfigOut(config, extra = {}) {
  const course = getCourse(config.courseId);
  return {
    ...config,
    courseTitle: course ? course.title : '',
    guidanceLabel: (GUIDANCE_MODES[config.guidanceMode] || GUIDANCE_MODES.socratic).label,
    ...extra,
  };
}

app.get('/api/assistant/tutor', auth(), async (req, res) => {
  const user = req.user;
  const focusNode = typeof req.query.node === 'string' ? req.query.node.slice(0, 32) : null;
  if (user.role === 'teacher') {
    const cid = Number(req.query.classId || 0);
    if (!cid) return res.status(400).json({ error: '请先选择一个班级' });
    const own = await classOwnedBy(cid, user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const config = await loadClassTutorConfig(cid);
    const course = getCourse(config.courseId);
    res.json({
      role: 'teacher',
      class: { id: own.cls.id, name: own.cls.name },
      config: tutorConfigOut(config),
      course: { id: course.id, title: course.title },
      snapshot: null,
      starters: buildStarterQuestions(null, config, null),
      updatedAt: null,
    });
    return;
  }
  const scope = await resolveStudentTutorScope(user, req.query.classId || null);
  const focus = resolveFocus(scope.snapshot, focusNode);
  let memory = null;
  try { memory = await buildLearnerMemoryForStudent(user, req.query.classId || null); } catch (e) { console.warn('[hub] tutor memory load failed:', e.message); }
  res.json({
    role: 'student',
    class: scope.cls ? { id: scope.cls.id, name: scope.cls.name } : null,
    config: tutorConfigOut(scope.config),
    course: { id: scope.course.id, title: scope.course.title },
    snapshot: scope.snapshot,
    memory,
    starters: buildStarterQuestions(scope.snapshot, scope.config, focus),
    updatedAt: scope.progressUpdatedAt || null,
  });
});

// v0.22.0 学员长期学习记忆（可审计 L1/L2/L3 + 下一步动作）；学员看自己，教师可按已授权班级查看学员
app.get('/api/assistant/memory', auth(), async (req, res) => {
  const refresh = req.query.refresh === '1';
  if (req.user.role === 'teacher') {
    const cid = Number(req.query.classId || 0);
    const sid = Number(req.query.studentUid || 0);
    if (!cid || !sid) return res.status(400).json({ error: '请指定班级和学员' });
    const own = await classOwnedBy(cid, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [cid, sid]);
    if (!member) return res.status(404).json({ error: '该学员不在这个班级中' });
    const stu = await q1('SELECT id, name FROM users WHERE id=?', [sid]);
    if (!stu) return res.status(404).json({ error: '学员不存在' });
    const memory = await buildLearnerMemoryForStudent({ uid: stu.id, name: stu.name, role: 'student' }, cid, { force: refresh });
    res.json({ memory });
    return;
  }
  const memory = await buildLearnerMemoryForStudent(req.user, req.query.classId || null, { force: refresh });
  res.json({ memory });
});

// v0.23.0 知识追踪（BKT-Lite）与掌握路径 API
app.get('/api/student/knowledge-tracing', auth('student'), async (req, res) => {
  const samples = await collectKpSamples({ studentUid: req.user.uid });
  const allKps = (() => {
    try {
      const c = getCourse(DEFAULT_COURSE_ID);
      const snap = computeTutorSnapshot(c, null);
      return snap ? snap.nodes.map((n) => n.name) : [];
    } catch { return []; }
  })();
  res.json({ tracing: composeKnowledgeTracing({ samples, allKps, now: new Date() }) });
});

app.get('/api/student/mastery-path', auth('student'), async (req, res) => {
  const scope = await resolveStudentTutorScope(req.user, req.query.classId || null);
  const [wrongBook, samples] = await Promise.all([
    buildStudentWrongBook(req.user.uid),
    collectKpSamples({ studentUid: req.user.uid }),
  ]);
  const kpRows = summarizeKpSamples(samples);
  const allKps = scope.snapshot && Array.isArray(scope.snapshot.nodes) ? scope.snapshot.nodes.map((n) => n.name) : [];
  const tracing = composeKnowledgeTracing({ samples, allKps, now: new Date() });
  const lastAttemptAtByName = {};
  for (const smp of samples) {
    if (!smp || !smp.name || !smp.ts) continue;
    if (Number(smp.ts) > (lastAttemptAtByName[smp.name] || 0)) lastAttemptAtByName[smp.name] = Number(smp.ts);
  }
  const masteryPath = composeMasteryPath({ snapshot: scope.snapshot, knowledgePoints: kpRows, tracing, lastAttemptAtByName, now: new Date() });
  res.json({ masteryPath, tracing, wrongBook: { pending: wrongBook.summary?.pending || 0 } });
});

// v0.27.0 今日学习计划与间隔复习队列（基于掌握路径 + 待攻克错题，真实数据可解释）
async function buildStudyPlanForStudent(user, requestedClassId, now = new Date()) {
  const scope = await resolveStudentTutorScope(user, requestedClassId || null);
  const [wrongBook, samples] = await Promise.all([
    buildStudentWrongBook(user.uid),
    collectKpSamples({ studentUid: user.uid }),
  ]);
  const kpRows = summarizeKpSamples(samples);
  const allKps = scope.snapshot && Array.isArray(scope.snapshot.nodes) ? scope.snapshot.nodes.map((n) => n.name) : [];
  const tracing = composeKnowledgeTracing({ samples, allKps, now });
  const lastAttemptAtByName = {};
  for (const smp of samples) {
    if (!smp || !smp.name || !smp.ts) continue;
    if (Number(smp.ts) > (lastAttemptAtByName[smp.name] || 0)) lastAttemptAtByName[smp.name] = Number(smp.ts);
  }
  const masteryPath = composeMasteryPath({ snapshot: scope.snapshot, knowledgePoints: kpRows, tracing, lastAttemptAtByName, now });
  const courseId = masteryPath.courseId || DEFAULT_COURSE_ID;
  const items = [];
  const nodeById = new Map((masteryPath.items || []).map((it) => [it.id, it]));
  for (const r of (masteryPath.reviews || []).filter((x) => x.due).slice(0, 4)) {
    const node = nodeById.get(r.id);
    const lesson = node ? Number(node.lesson) || 0 : 0;
    items.push({
      key: `review:${r.id}`, kind: 'review', title: `复习「${r.name}」`,
      desc: `到期复习 · 当前掌握度 ${r.mastery}% · 做完第 ${lesson + 1} 课自测巩固`,
      href: `#/learn/${courseId}/${lesson}?sec=quiz`,
      badge: '到期复习',
    });
  }
  if (masteryPath.next) {
    const nx = masteryPath.next;
    items.push({
      key: `learn:${nx.id}`, kind: 'learn', title: `学习「${nx.name}」`,
      desc: `第 ${Number(nx.lesson) + 1} 课「${nx.lessonTitle || ''}」 · ${nx.state === 'learning' ? '先完成课时自测' : '按先修顺序开始'}`,
      href: nx.href || `#/learn/${courseId}/${Number(nx.lesson) || 0}`, badge: '下一步',
    });
  }
  const pending = Number(wrongBook.summary?.pending || 0);
  if (pending > 0) {
    items.push({
      key: 'wrong:practice', kind: 'wrong', title: `重练 ${pending} 道待攻克错题`,
      desc: '错题本里仍有待攻克内容，组一套重练卷集中处理',
      href: '#/student/wrong-book?status=pending', badge: '错题重练',
    });
  }
  if (!items.length) {
    items.push({ key: 'learn:start', kind: 'learn', title: '从深度学习第 1 课开始', desc: '还没有学习记录，先读一节并完成自测', href: '#/learn/deep-learning/0', badge: '开始学习' });
  }
  const dayKey = dayjs(now).utcOffset(8).format('YYYY-MM-DD');
  const checks = await q('SELECT item_key FROM integration_study_plan_check WHERE user_id=? AND day_key=?', [user.uid, dayKey]);
  const doneSet = new Set(checks.map((x) => String(x.item_key)));
  const outItems = items.map((it) => ({ ...it, done: doneSet.has(it.key) }));
  return {
    date: dayKey,
    generatedAt: now.toISOString(),
    items: outItems,
    summary: {
      total: outItems.length,
      done: outItems.filter((x) => x.done).length,
      dueReviews: outItems.filter((x) => x.kind === 'review').length,
      pendingWrong: pending,
      nextName: masteryPath.next ? masteryPath.next.name : '',
    },
  };
}

app.get('/api/student/study-plan', auth('student'), async (req, res) => {
  const cid = Number(req.query.classId || 0) || null;
  res.json(await buildStudyPlanForStudent(req.user, cid));
});

app.post('/api/student/study-plan/check', auth('student'), async (req, res) => {
  const key = String(req.body?.key || '').trim();
  if (!/^[A-Za-z0-9_:-]{3,120}$/.test(key)) return res.status(400).json({ error: '计划项标识不正确' });
  const done = req.body?.done !== false;
  const cid = Number(req.body?.classId || 0) || null;
  const plan = await buildStudyPlanForStudent(req.user, cid);
  if (!plan.items.some((x) => x.key === key)) return res.status(404).json({ error: '该计划项今天不存在或已过期' });
  if (done) {
    await q('INSERT INTO integration_study_plan_check (user_id, item_key, day_key) VALUES (?,?,?) ON DUPLICATE KEY UPDATE done_at=NOW()', [req.user.uid, key, plan.date]);
  } else {
    await q('DELETE FROM integration_study_plan_check WHERE user_id=? AND item_key=? AND day_key=?', [req.user.uid, key, plan.date]);
  }
  res.json({ ok: true, plan: await buildStudyPlanForStudent(req.user, cid) });
});

// v1.1.0 Web Push 定时提醒：待交作业、考试开始 / 截止、间隔复习到期（每 10 分钟巡检，去重表防重复推送）
let pushSchedulerRunning = false;
async function runPushScheduler(now = new Date()) {
  if (pushSchedulerRunning) return { skipped: 'running' };
  pushSchedulerRunning = true;
  const out = { reviewSent: 0, homeworkSent: 0, examSent: 0, errors: 0 };
  try {
    const subs = await q('SELECT DISTINCT user_id FROM integration_push_subscription');
    const dayKey = dayjs(now).utcOffset(8).format('YYYY-MM-DD');
    for (const row of subs) {
      const uid = Number(row.user_id);
      try {
        const user = await q1('SELECT id AS uid, name, email FROM users WHERE id=?', [uid]);
        if (!user) continue;
        const pref = await q1('SELECT * FROM integration_notification_pref WHERE user_id=?', [uid]);
        if (pref && Number(pref.push_enabled) === 0) continue;
        if (inQuietHours(pref, now)) continue;
        // 1) 今日学习计划到期复习
        const plan = await buildStudyPlanForStudent({ ...user, uid }, null, now);
        if (Number(plan.summary && plan.summary.dueReviews || 0) > 0) {
          const key = `review:${uid}:${dayKey}`;
          if (await claimDedupe(q, key)) {
            const r = await sendPushToUsers([uid], { title: '间隔复习到期', body: `今天有 ${plan.summary.dueReviews} 个知识点到期复习，点开学习计划开始巩固。`, url: '#/review', tag: key }, { q });
            out.reviewSent += r.sent;
          }
        }
        // 2) 24 小时内截止的作业 / 考试（且未提交）
        const hws = await q(
          `SELECT h.id, h.title, h.deadline FROM integration_homework h
             JOIN integration_class_member m ON m.class_id=h.class_id AND m.user_id=?
            WHERE h.status='open' AND h.deadline IS NOT NULL AND h.deadline > NOW() AND h.deadline <= DATE_ADD(NOW(), INTERVAL 24 HOUR)
              AND NOT EXISTS (SELECT 1 FROM integration_homework_submission s WHERE s.homework_id=h.id AND s.user_id=?)`, [uid, uid]).catch(() => []);
        for (const h of hws) {
          const key = `hw-due:${h.id}:${uid}:${dayKey}`;
          if (!(await claimDedupe(q, key))) continue;
          const r = await sendPushToUsers([uid], { title: `作业即将截止 · ${h.title}`, body: `截止时间：${h.deadline}，还没提交的话尽快完成。`, url: `#/student/homework/${h.id}`, tag: key, urgency: 'high' }, { q });
          out.homeworkSent += r.sent;
        }
        const exams = await q(
          `SELECT e.id, e.title, e.start_at, e.end_at FROM integration_exam e
             JOIN integration_class_member m ON m.class_id=e.class_id AND m.user_id=?
            WHERE e.status='published' AND (
              (e.start_at IS NOT NULL AND e.start_at > NOW() AND e.start_at <= DATE_ADD(NOW(), INTERVAL 12 HOUR))
              OR (e.end_at IS NOT NULL AND e.end_at > NOW() AND e.end_at <= DATE_ADD(NOW(), INTERVAL 24 HOUR))
            ) AND NOT EXISTS (SELECT 1 FROM integration_exam_submission s WHERE s.exam_id=e.id AND s.user_id=?)`, [uid, uid]).catch(() => []);
        for (const e of exams) {
          const key = `exam-due:${e.id}:${uid}:${dayKey}`;
          if (!(await claimDedupe(q, key))) continue;
          const body = e.end_at && new Date(e.end_at).getTime() - now.getTime() <= 24 * 3600 * 1000 && new Date(e.end_at).getTime() > now.getTime()
            ? `截止时间：${e.end_at}，请及时参加考试。`
            : `开考时间：${e.start_at || '待定'}，可提前做好准备。`;
          const r = await sendPushToUsers([uid], { title: `考试提醒 · ${e.title}`, body, url: `#/student/exam/${e.id}`, tag: key, urgency: 'high' }, { q });
          out.examSent += r.sent;
        }
      } catch (e) { out.errors += 1; }
    }
    return out;
  } finally { pushSchedulerRunning = false; }
}

// ================= v0.28.0 AI 导师 2.0 =================
// C1：错题本某题的苏格拉底式分步提示（级别 1 概念提示 → 2 思路 → 3 完整解析）
app.post('/api/student/wrong-book/:id/explain', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const id = String(req.params.id || '').trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(id)) return res.status(400).json({ error: '错题编号不正确' });
  const level = Math.min(3, Math.max(1, Number(req.body?.level) || 1));
  const cid = Number(req.body?.classId || 0) || null;
  try {
    const wb = await buildStudentWrongBook(uid);
    const item = wb.items.find((it) => it.id === id);
    if (!item) return res.status(404).json({ error: '错题不存在或已移除' });
    const questionBlock = [
      '## 当前要讲解的错题（仅用于本轮讲解，不要透露无关内容）',
      `- 题型：${wrongTypeLabel(item.type)}`,
      `- 知识点：${item.knowledgePoint || '未分类'}`,
      `- 题干：${item.stem}`,
      WRONGBOOK_TEXT_TYPES.has(item.type) ? `- 参考/正确答案：${item.answerText || '暂无'}` : `- 选项：${(item.options || []).map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`).join('；')}`,
      WRONGBOOK_TEXT_TYPES.has(item.type) ? `- 学生上次作答：${item.myAnswerText || '未作答'}` : `- 正确答案：${(item.correctIndexes || []).map((i) => String.fromCharCode(65 + i)).join('、') || '暂无'}；学生上次选择：${(item.myIndexes || []).map((i) => String.fromCharCode(65 + i)).join('、') || '未作答'}`,
      item.analysis ? `- 原解析：${item.analysis}` : '- 原解析：暂无',
    ].join('\n');
    const levelRule = level === 1
      ? '级别 1（概念提示）：只指出本题考的核心概念和容易混淆的点，最多 2 个短问题引导学生自己想；**绝对不要给出正确选项、最终答案或完整解题步骤**。'
      : level === 2
        ? '级别 2（思路提示）：给出解题思路与关键步骤，一次只列 2–3 步；**仍然不要直接说出最终答案或正确选项**，结尾用问题引导学生自己得出答案。'
        : '级别 3（完整解析）：给出完整解题过程、正确答案与为什么其他选项/常见错因不对，并指出学生上次错在哪一步；最后给一道同知识点的自测小提示。';
    const tutor = await buildStudentTutorBlock(req.user, cid, { query: `${item.knowledgePoint || ''} ${item.stem}` });
    const platformContext = `${tutor.block}\n\n${questionBlock}\n\n## 本轮回答要求\n- ${levelRule}\n- 结合平台的学习记忆与课程原文（若提供引用）；没有依据不要编造。\n- 回答用中文、分短段或编号列表，适合手机阅读。`;
    const reply = await collectAiReply({ message: `请按级别 ${level} 讲解这道错题。`, platformContext });
    res.json({ ok: true, level, text: reply.text, model: reply.model || '', references: tutor.references || [] });
  } catch (e) {
    res.status(503).json({ error: String(e && e.message || e).slice(0, 200) || 'AI 暂时不可用' });
  }
});

// C2：学员端针对性练习（班级题库优先 → 内置课程自测 → AI 生成草案兜底）
function targetedPracticeView(row, { withAnswers = false } = {}) {
  if (!row) return null;
  const questions = typeof row.questions_json === 'string' ? safeJson(row.questions_json) : row.questions_json;
  const answers = typeof row.answers_json === 'string' ? safeJson(row.answers_json) : row.answers_json;
  const base = { id: Number(row.id), knowledgePoint: row.knowledge_point || '', title: row.title || '', source: row.source || '', status: row.status, score: row.score == null ? null : Number(row.score), correctCount: row.correct_count == null ? null : Number(row.correct_count), submittedAt: row.submitted_at || null, createdAt: row.created_at || null, questionCount: Array.isArray(questions) ? questions.length : 0 };
  if (row.status !== 'submitted' || !withAnswers) {
    return { ...base, questions: (questions || []).map((qq, i) => ({ no: i + 1, type: qq.type, stem: qq.stem, options: qq.options || [], knowledgePoint: qq.knowledgePoint || row.knowledge_point || '' })) };
  }
  return { ...base, questions: (questions || []).map((qq, i) => ({ no: i + 1, type: qq.type, stem: qq.stem, options: qq.options || [], knowledgePoint: qq.knowledgePoint || row.knowledge_point || '', answer: qq.answer, analysis: qq.analysis || '', submittedAnswer: Array.isArray(answers) ? answers[i] : undefined, correct: targetedPracticeCorrect(qq, Array.isArray(answers) ? answers[i] : undefined) })) };
}

app.post('/api/student/practice/generate', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const want = Math.min(8, Math.max(3, Number(req.body?.count) || 5));
  const cid = Number(req.body?.classId || 0) || null;
  try {
    const [wb, samples] = await Promise.all([buildStudentWrongBook(uid), collectKpSamples({ studentUid: uid })]);
    const kpRows = summarizeKpSamples(samples);
    const weak = kpRows.filter((k) => k.name !== WRONG_BOOK_UNCLASSIFIED && (k.pending > 0 || k.accuracy < 80)).sort((a, b) => (b.pending > 0 ? 1 : 0) - (a.pending > 0 ? 1 : 0) || a.accuracy - b.accuracy);
    const reqKp = String(req.body?.knowledgePoint || '').trim().slice(0, 40);
    const targetKp = reqKp || (wb.summary.knowledgePoints || []).find((k) => k.name !== WRONG_BOOK_UNCLASSIFIED && k.pending > 0)?.name || weak[0]?.name || '神经元与感知机';
    const picked = [];
    const seen = new Set();
    const addQ = (q, source) => {
      const nq = normalizeTargetedQuestion(q, targetKp);
      if (!nq) return false;
      const key = `${nq.type}:${nq.stem}`;
      if (seen.has(key)) return false;
      seen.add(key); picked.push({ ...nq, source }); return true;
    };
    // 1) 班级题库（本班 / 全部班级）
    const bankRows = await q(
      `SELECT qb.* FROM integration_question qb JOIN integration_class_member m ON m.class_id=qb.class_id AND m.user_id=?
        ${cid ? 'AND qb.class_id=?' : ''} ORDER BY qb.id DESC`, cid ? [uid, cid] : [uid]);
    const bank = bankRows.map(mapQuestionBankRow).filter((it) => WRONGBOOK_TYPES.has(it.type));
    const near = bank.filter((it) => (it.knowledgePoint || '') === targetKp);
    const rest = bank.filter((it) => (it.knowledgePoint || '') !== targetKp);
    for (const it of shuffleCopy(near)) { if (picked.length >= want) break; addQ(it, 'bank'); }
    for (const it of shuffleCopy(rest)) { if (picked.length >= want) break; addQ(it, 'bank'); }
    // 2) 内置课程自测（确定性兜底）
    if (picked.length < want) {
      const fallback = [];
      for (const c of COURSES) for (const l of (c.lessons || [])) for (const q of (l.quiz || [])) {
        const text = `${l.title} ${q.q} ${q.explain || ''}`;
        const score = text.includes(targetKp) ? 2 : (c.id === 'deep-learning' ? 1 : 0);
        if (score > 0) fallback.push({ q, score, lesson: l.title });
      }
      fallback.sort((a, b) => b.score - a.score);
      for (const f of shuffleCopy(fallback.slice(0, 10))) {
        if (picked.length >= want) break;
        addQ({ type: 'single', stem: `【${f.lesson}】${f.q.q}`, options: f.q.options, answer: f.q.answer, analysis: f.q.explain || '' }, 'builtin');
      }
    }
    // 3) 不足时让 AI 生成草案（校验失败或离线则如实返回已有题）
    let aiNote = '';
    if (picked.length < want) {
      try {
        const need = want - picked.length;
        const prompt = `请为知识点「${targetKp}」生成 ${need} 道中文单项选择题，难度适合刚学完该知识点的学生。只输出 JSON 数组，不要 Markdown 代码块，每项格式：{"type":"single","stem":"题干","options":["A","B","C","D"],"answer":0,"analysis":"解析","knowledgePoint":"${targetKp}"}。答案必须是 0 开始的选项下标；解析要说明为什么选它。`;
        const reply = await collectAiReply({ message: prompt, platformContext: '你是出题助手，只输出合法 JSON 数组。' });
        const drafted = parseAiJsonArray(reply.text);
        for (const d of drafted) { if (picked.length >= want) break; addQ(d, 'ai'); }
        if (drafted.length) aiNote = `其中 ${picked.filter((x) => x.source === 'ai').length} 道由 AI 生成并校验`;
      } catch (e) { aiNote = `AI 生成不可用（${String(e && e.message || e).slice(0, 60)}）`; }
    }
    if (!picked.length) return res.status(400).json({ error: '当前题库与内置自测都不足以生成练习，请稍后再试' });
    const title = `针对性练习 · ${targetKp}`.slice(0, 160);
    const source = picked.every((x) => x.source === 'bank') ? 'bank' : (picked.some((x) => x.source === 'ai') ? 'ai' : 'bank');
    const r = await pool.query(
      "INSERT INTO integration_targeted_practice (user_id, knowledge_point, title, source, questions_json, status) VALUES (?,?,?,?,?,'open')",
      [uid, targetKp, title, source, JSON.stringify(picked)]);
    const row = await q1('SELECT * FROM integration_targeted_practice WHERE id=?', [r[0].insertId]);
    res.json({ ok: true, practice: targetedPracticeView(row), note: aiNote || `围绕「${targetKp}」组了 ${picked.length} 道题` });
  } catch (e) { res.status(500).json({ error: String(e && e.message || e).slice(0, 200) }); }
});

app.get('/api/student/practice/:id', auth('student'), async (req, res) => {
  const row = await q1('SELECT * FROM integration_targeted_practice WHERE id=? AND user_id=?', [Number(req.params.id), req.user.uid]);
  if (!row) return res.status(404).json({ error: '练习不存在' });
  res.json({ practice: targetedPracticeView(row, { withAnswers: row.status === 'submitted' }) });
});

app.post('/api/student/practice/:id/submit', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const row = await q1('SELECT * FROM integration_targeted_practice WHERE id=? AND user_id=?', [Number(req.params.id), uid]);
  if (!row) return res.status(404).json({ error: '练习不存在' });
  if (row.status === 'submitted') return res.status(409).json({ error: '这套练习已经交卷了' });
  const questions = typeof row.questions_json === 'string' ? safeJson(row.questions_json) : row.questions_json;
  const raw = Array.isArray(req.body?.answers) ? req.body.answers : null;
  if (!raw || raw.length !== questions.length) return res.status(400).json({ error: '请完成全部题目后再交卷' });
  const normalized = [];
  for (let i = 0; i < questions.length; i += 1) {
    const qq = questions[i];
    const arr = Array.isArray(raw[i]) ? raw[i] : [raw[i]];
    const nums = [...new Set(arr.map(Number).filter((n) => Number.isInteger(n)))].sort((a, b) => a - b);
    if (!nums.length) return res.status(400).json({ error: `第 ${i + 1} 题还没有作答` });
    if (nums.some((n) => n < 0 || n >= (qq.options || []).length)) return res.status(400).json({ error: `第 ${i + 1} 题选项不正确` });
    if (qq.type !== 'multiple' && nums.length !== 1) return res.status(400).json({ error: `第 ${i + 1} 题只能选择一个选项` });
    normalized.push(nums);
  }
  let correctCount = 0;
  questions.forEach((qq, i) => { if (targetedPracticeCorrect(qq, normalized[i])) correctCount += 1; });
  const score = Math.round((correctCount / Math.max(1, questions.length)) * 100);
  await pool.query("UPDATE integration_targeted_practice SET answers_json=?, status='submitted', score=?, correct_count=?, submitted_at=NOW(3) WHERE id=? AND user_id=? AND status='open'", [JSON.stringify(normalized), score, correctCount, row.id, uid]);
  await addEvent({ userId: uid, role: 'student', eventType: 'practice_submit', payload: { practiceId: row.id, knowledgePoint: row.knowledge_point, score, correctCount, total: questions.length } });
  const fresh = await q1('SELECT * FROM integration_targeted_practice WHERE id=?', [row.id]);
  res.json({ ok: true, practice: targetedPracticeView(fresh, { withAnswers: true }) });
});

// C4：AI 回答收藏笔记
app.get('/api/assistant/favorites', auth(), async (req, res) => {
  const rows = await q('SELECT id, conversation_id, message_id, title, content, created_at FROM integration_ai_favorite WHERE user_id=? ORDER BY id DESC LIMIT 50', [req.user.uid]);
  res.json({ items: rows.map((r) => ({ id: r.id, conversationId: r.conversation_id, messageId: r.message_id, title: r.title, content: r.content, createdAt: r.created_at })) });
});
app.post('/api/assistant/favorites', auth(), async (req, res) => {
  const content = String(req.body?.content || '').trim().slice(0, 8000);
  if (!content) return res.status(400).json({ error: '收藏内容不能为空' });
  const title = (String(req.body?.title || '').trim() || content.split(/\n/)[0]).slice(0, 160);
  const r = await pool.query('INSERT INTO integration_ai_favorite (user_id, conversation_id, message_id, title, content) VALUES (?,?,?,?,?)', [req.user.uid, req.body?.conversationId || null, req.body?.messageId || null, title, content]);
  res.json({ ok: true, id: Number(r[0].insertId) });
});
app.delete('/api/assistant/favorites/:id', auth(), async (req, res) => {
  await q('DELETE FROM integration_ai_favorite WHERE id=? AND user_id=?', [Number(req.params.id), req.user.uid]);
  res.json({ ok: true });
});

// v0.27.0 导师记忆变化时间线（结构化摘要，不存聊天原文）
app.get('/api/assistant/memory/history', auth(), async (req, res) => {
  const cid = Number(req.query.classId || 0) || 0;
  let uid = req.user.uid;
  if (req.user.role === 'teacher') {
    const sid = Number(req.query.studentUid || 0);
    if (!cid || !sid) return res.status(400).json({ error: '请指定班级和学员' });
    const own = await classOwnedBy(cid, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [cid, sid]);
    if (!member) return res.status(404).json({ error: '该学员不在这个班级中' });
    uid = sid;
  }
  const limit = Math.min(20, Math.max(1, Number(req.query.limit || 10)));
  const rows = await q('SELECT id, class_id, fingerprint, summary_json, created_at FROM integration_memory_snapshot WHERE user_id=? AND class_id=? ORDER BY id DESC LIMIT ?', [uid, cid, limit]);
  const items = rows.map((r) => ({ id: r.id, classId: r.class_id, createdAt: r.created_at, summary: typeof r.summary_json === 'string' ? safeJson(r.summary_json) : r.summary_json }));
  res.json({ items });
});

app.get('/api/teacher/classes/:id/knowledge-tracing', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const sid = Number(req.query.studentUid || 0);
  if (sid) {
    const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [classId, sid]);
    if (!member) return res.status(404).json({ error: '该学员不在这个班级中' });
  }
  const samples = await collectKpSamples(sid ? { classId, studentUid: sid } : { classId });
  let allKps = [];
  try {
    const config = await loadClassTutorConfig(classId);
    const snap = computeTutorSnapshot(getCourse(config.courseId), null);
    allKps = snap ? snap.nodes.map((n) => n.name) : [];
  } catch { allKps = []; }
  res.json({ tracing: composeKnowledgeTracing({ samples, allKps, now: new Date() }), scope: { classId, studentUid: sid || null } });
});

app.get('/api/teacher/classes/:id/ai-config', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const row = await q1('SELECT * FROM integration_ai_teaching_config WHERE class_id=?', [classId]);
  const config = rowToTutorConfig(row);
  res.json({
    class: { id: own.cls.id, name: own.cls.name },
    config: tutorConfigOut(config, { isDefault: !row, updatedAt: row ? row.updated_at : null }),
    courseOptions: courseOptions(),
    guidanceModes: Object.entries(GUIDANCE_MODES).map(([id, v]) => ({ id, ...v })),
    defaults: tutorConfigOut(normalizeTutorConfig({})),
  });
});

app.put('/api/teacher/classes/:id/ai-config', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const checked = validateTutorConfigInput(req.body || {});
  if (checked.error) return res.status(400).json({ error: checked.error });
  const c = checked.config;
  await q(
    `INSERT INTO integration_ai_teaching_config
       (class_id, enabled, course_id, guidance_mode, persona, custom_prompt, welcome_message, starter_questions_json, updated_by)
     VALUES (?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE
       enabled=VALUES(enabled), course_id=VALUES(course_id), guidance_mode=VALUES(guidance_mode),
       persona=VALUES(persona), custom_prompt=VALUES(custom_prompt), welcome_message=VALUES(welcome_message),
       starter_questions_json=VALUES(starter_questions_json), updated_by=VALUES(updated_by)`,
    [classId, c.enabled ? 1 : 0, c.courseId, c.guidanceMode, c.persona, c.customPrompt, c.welcomeMessage,
      JSON.stringify(c.starterQuestions), req.user.uid]);
  const row = await q1('SELECT * FROM integration_ai_teaching_config WHERE class_id=?', [classId]);
  const saved = rowToTutorConfig(row);
  res.json({
    ok: true,
    class: { id: own.cls.id, name: own.cls.name },
    config: tutorConfigOut(saved, { isDefault: false, updatedAt: row ? row.updated_at : null }),
    courseOptions: courseOptions(),
    guidanceModes: Object.entries(GUIDANCE_MODES).map(([id, v]) => ({ id, ...v })),
  });
});

app.get('/api/assistant/conversations', auth(), async (req, res) => {
  const rows = await q(
    `SELECT c.*, cl.name AS class_name,
            (SELECT COUNT(*) FROM integration_ai_message m WHERE m.conversation_id=c.id) AS message_count
       FROM integration_ai_conversation c LEFT JOIN integration_class cl ON cl.id=c.class_id
      WHERE c.user_role=? AND c.user_id=? ORDER BY c.updated_at DESC, c.id DESC LIMIT 30`,
    [req.user.role, req.user.uid]);
  res.json({ conversations: rows.map(mapAiConversation) });
});

app.post('/api/assistant/conversations', auth(), async (req, res) => {
  const cls = await resolveAssistantClass(req.user, req.body?.classId);
  const title = ctxText(req.body?.title, 120) || '新的对话';
  const r = await q(
    'INSERT INTO integration_ai_conversation (user_id, user_role, title, class_id) VALUES (?,?,?,?)',
    [req.user.uid, req.user.role, title, cls ? cls.id : null]);
  const out = await getAiConversationOut(r.insertId, req.user);
  res.json({ conversation: mapAiConversation(out) });
});

app.get('/api/assistant/conversations/:id', auth(), async (req, res) => {
  const out = await getAiConversationOut(req.params.id, req.user);
  if (!out) return res.status(404).json({ error: '对话不存在或已删除' });
  const messages = await q(
    'SELECT id, role, content, meta, created_at FROM integration_ai_message WHERE conversation_id=? ORDER BY id ASC', [out.id]);
  const actionRows = await q(
    `SELECT a.*, cl.name AS class_name FROM integration_ai_action a
       LEFT JOIN integration_class cl ON cl.id=a.class_id
      WHERE a.conversation_id=? AND a.user_role=? AND a.user_id=? ORDER BY a.id ASC`,
    [out.id, req.user.role, req.user.uid]);
  const actionMap = new Map(actionRows.map((a) => [Number(a.id), mapAiAction(a)]));
  res.json({
    conversation: mapAiConversation(out),
    messages: messages.map((m) => {
      const rawMeta = typeof m.meta === 'string' ? safeJson(m.meta) : m.meta;
      const meta = rawMeta && typeof rawMeta === 'object' ? { ...rawMeta } : rawMeta;
      if (meta && meta.actionId && actionMap.has(Number(meta.actionId))) {
        meta.action = actionMap.get(Number(meta.actionId));
      }
      return { id: m.id, role: m.role, content: m.content, meta, createdAt: m.created_at };
    }),
  });
});

app.patch('/api/assistant/conversations/:id', auth(), async (req, res) => {
  const conv = await getOwnedAiConversation(req.params.id, req.user);
  if (!conv) return res.status(404).json({ error: '对话不存在或已删除' });
  const title = req.body?.title !== undefined ? ctxText(req.body.title, 120) : conv.title;
  if (!title) return res.status(400).json({ error: '对话标题不能为空' });
  let classId = conv.class_id;
  if (Object.prototype.hasOwnProperty.call(req.body || {}, 'classId')) {
    const cls = await resolveAssistantClass(req.user, req.body.classId);
    classId = cls ? cls.id : null;
  }
  await q('UPDATE integration_ai_conversation SET title=?, class_id=?, updated_at=NOW() WHERE id=?', [title, classId, conv.id]);
  const out = await getAiConversationOut(conv.id, req.user);
  res.json({ conversation: mapAiConversation(out) });
});

app.delete('/api/assistant/conversations/:id', auth(), async (req, res) => {
  const conv = await getOwnedAiConversation(req.params.id, req.user);
  if (!conv) return res.status(404).json({ error: '对话不存在或已删除' });
  await q('DELETE FROM integration_ai_action WHERE conversation_id=?', [conv.id]);
  await q('DELETE FROM integration_ai_message WHERE conversation_id=?', [conv.id]);
  await q('DELETE FROM integration_ai_conversation WHERE id=?', [conv.id]);
  res.json({ ok: true });
});

// 教师动作提案：确认执行 / 取消（v0.0.16，必须二次确认）
app.post('/api/assistant/actions/:id/confirm', auth('teacher'), async (req, res) => {
  const uid = req.user.uid;
  const row = await loadAiActionRow(req.params.id);
  if (!row || row.user_role !== 'teacher' || Number(row.user_id) !== Number(uid)) {
    return res.status(404).json({ error: '动作提案不存在或已删除' });
  }
  if (row.status === 'executed') return res.status(409).json({ error: '这个动作已经执行过了，不会重复执行' });
  if (row.status === 'cancelled') return res.status(409).json({ error: '这个动作已经取消，如需执行请重新发起' });
  if (row.status !== 'pending') return res.status(409).json({ error: '这个动作正在处理中或状态已改变，请刷新后再看' });
  const expMs = dbTimeMs(row.expires_at) ?? 0;
  if (expMs && expMs <= Date.now()) {
    await q("UPDATE integration_ai_action SET status='expired' WHERE id=? AND status='pending'", [row.id]);
    return res.status(409).json({ error: '这个方案已过期（24 小时有效），请重新让我生成一份' });
  }
  const lock = await q("UPDATE integration_ai_action SET status='executing' WHERE id=? AND status='pending'", [row.id]);
  if (Number(lock.affectedRows || 0) !== 1) return res.status(409).json({ error: '这个动作正在处理中或状态已改变，请刷新后再看' });
  try {
    const result = await executeTeacherAiAction(row, req.user);
    await q(
      "UPDATE integration_ai_action SET status='executed', result_json=?, executed_at=NOW() WHERE id=?",
      [JSON.stringify(result), row.id]);
    const action = await getAiActionOut(row.id);
    res.json({ ok: true, action });
  } catch (e) {
    await q("UPDATE integration_ai_action SET status='pending' WHERE id=? AND status='executing'", [row.id]).catch(() => {});
    throw e;
  }
});

app.post('/api/assistant/actions/:id/cancel', auth('teacher'), async (req, res) => {
  const row = await loadAiActionRow(req.params.id);
  if (!row || row.user_role !== 'teacher' || Number(row.user_id) !== Number(req.user.uid)) {
    return res.status(404).json({ error: '动作提案不存在或已删除' });
  }
  if (row.status === 'executed') return res.status(409).json({ error: '这个动作已经执行过了，无法取消' });
  if (row.status === 'cancelled') {
    const action = await getAiActionOut(row.id);
    return res.json({ ok: true, action });
  }
  if (row.status !== 'pending') return res.status(409).json({ error: '这个动作正在处理中或状态已改变，请刷新后再看' });
  const r = await q("UPDATE integration_ai_action SET status='cancelled' WHERE id=? AND status='pending'", [row.id]);
  if (Number(r.affectedRows || 0) !== 1) return res.status(409).json({ error: '这个动作状态已改变，请刷新后再看' });
  const action = await getAiActionOut(row.id);
  res.json({ ok: true, action });
});

// 发送消息：SSE 流式代理到 StudyFlow 引擎，并把助手回复落库。
app.post('/api/assistant/conversations/:id/messages', auth(), async (req, res) => {
  const user = req.user;
  const conv = await getOwnedAiConversation(req.params.id, user);
  if (!conv) return res.status(404).json({ error: '对话不存在或已删除' });
  const message = String(req.body?.message || '').trim();
  if (!message) return res.status(400).json({ error: '请输入问题' });
  if (message.length > 4000) return res.status(400).json({ error: '单条提问请控制在 4000 字以内' });
  const aiStartedMs = Date.now();
  const requestedClass = Object.prototype.hasOwnProperty.call(req.body || {}, 'classId') ? req.body.classId : conv.class_id;
  const prior = await q(
    'SELECT role, content FROM integration_ai_message WHERE conversation_id=? ORDER BY id DESC LIMIT 12', [conv.id]);
  const history = prior.reverse()
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({ role: m.role, content: m.content }));
  const previousUserQuery = [...history].reverse().find((m) => m.role === 'user')?.content || '';
  const built = await buildAssistantContext(user, requestedClass, {
    focusNode: typeof req.body?.focusNode === 'string' ? req.body.focusNode.slice(0, 32) : null,
    query: message,
    previousQuery: previousUserQuery,
  });
  const references = Array.isArray(built.references) ? [...built.references] : [];
  if (user.role === 'student') {
    try {
      const extRefs = await searchExternal(message);
      for (const er of extRefs) {
        if (references.length >= 6) break;
        if (references.some((r) => r && r.url === er.url)) continue;
        references.push({ ...er, kind: 'external' });
      }
      if (extRefs.length) built.context += `\n\n## 外部百科参考（可能相关，请核实后引用）\n${extRefs.map((x) => `- ${x.title}：${x.snippet}`).join('\n')}`;
    } catch { /* best-effort */ }
  }
  let title = conv.title;
  if (!title || title === '新的对话') {
    const clean = message.replace(/\s+/g, ' ');
    title = clean.slice(0, 26) + (clean.length > 26 ? '…' : '');
  }
  await q('INSERT INTO integration_ai_message (conversation_id, role, content) VALUES (?,?,?)', [conv.id, 'user', message]);
  await q(
    'UPDATE integration_ai_conversation SET title=?, class_id=?, updated_at=NOW() WHERE id=?',
    [title, built.classId, conv.id]);

  const st = await getAiEngineStatus();
  let actionRow = null;
  let contextExtra = '';
  if (user.role === 'teacher' && st.online) {
    try {
      const proposal = await buildTeacherActionProposal(user, conv.id, message, built.classId);
      if (proposal && proposal.action) {
        actionRow = proposal.action;
        // 动作把范围收敛到具体班级后，会话本身也绑定到这个班；返回/刷新时「回答范围」和侧栏都保持一致。
        if (actionRow.classId && Number(actionRow.classId) !== Number(built.classId || 0)) {
          built.classId = Number(actionRow.classId);
          built.className = actionRow.className || built.className || '';
          built.label = built.className ? `班级学情 · ${ctxText(built.className, 20)}` : built.label;
          await q('UPDATE integration_ai_conversation SET class_id=?, updated_at=NOW() WHERE id=?', [built.classId, conv.id]);
        }
        const detailsText = (actionRow.details || [])
          .map((d) => `${d.label}：${String(d.value || '').replace(/\n/g, '；')}`).join('；');
        contextExtra = `\n\n## 可执行动作提案（待教师确认）\n- 提案类型：${actionRow.typeLabel}\n- 方案摘要：${actionRow.summary}\n- 方案明细：${detailsText}\n- 当前状态：待教师确认，尚未执行。平台已生成待确认卡片；只有教师点击卡片上的「确认执行」后才会真正写入数据。请用一两句话说明方案，并提醒教师核对下方卡片后确认，不要声称已经执行。`;
      } else if (proposal && proposal.notice) {
        contextExtra = `\n\n## 动作提案未生成\n- 原因：${proposal.notice}\n- 说明：平台尚未改动任何数据。请向教师说明原因并给出下一步建议，不要声称已经执行，也不要编造成功结果。`;
      }
    } catch (e) {
      console.warn('[hub] build assistant action failed:', e.message);
    }
  }
  const contextWithAction = built.context + contextExtra;
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  const send = (obj) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(obj)}\n\n`); };
  send({ meta: {
    mock: !!st.mock, model: st.model || '', online: !!st.online,
    contextLabel: built.label, className: built.className || '', classId: built.classId,
    conversationTitle: title,
    ...(references.length ? { references } : {}),
    ...(actionRow ? { action: actionRow } : {}),
  } });
  if (!st.online) {
    send({ error: 'AI 引擎暂不可用，请稍后再试' });
    res.write('data: [DONE]\n\n');
    return res.end();
  }

  const ac = new AbortController();
  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
      try { ac.abort(); } catch { /* noop */ }
    }
  });
  let fullText = '';
  let upstreamErr = '';
  let actualModel = '';
  const promptCharsForUsage = message.length + history.reduce((n, h) => n + String(h.content || '').length, 0);
  try {
    const upstream = await fetch(`${AI_ENGINE_URL}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ message, history, platformContext: contextWithAction }),
      signal: ac.signal,
    });
    if (!upstream.ok || !upstream.body) {
      let detail = '';
      try { detail = await upstream.text(); } catch { /* noop */ }
      throw new Error(`AI 引擎返回 ${upstream.status}${detail ? `：${detail.slice(0, 160)}` : ''}`);
    }
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    // 标准 SSE 流解析交给 eventsource-parser，原样转发字节给浏览器并累计全文 / 模型 / 错误
    const sseParser = createSseParser({
      onEvent(evt) {
        if (!evt || !evt.data || evt.data === '[DONE]') return;
        try {
          const data = JSON.parse(evt.data);
          if (typeof data.model === 'string' && data.model) actualModel = data.model;
          if (typeof data.delta === 'string') fullText += data.delta;
          if (typeof data.error === 'string') upstreamErr = data.error;
        } catch { /* 非 JSON 事件忽略 */ }
      },
    });
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.writableEnded) res.write(value);
      sseParser.feed(decoder.decode(value, { stream: true }));
    }
    sseParser.feed(decoder.decode());
  } catch (e) {
    if (e && e.name !== 'AbortError') {
      upstreamErr = e.message || 'AI 引擎请求失败';
      send({ error: `AI 助手暂时没有回应：${upstreamErr}` });
      if (!res.writableEnded) res.write('data: [DONE]\n\n');
    }
  }
  if (fullText.trim()) {
    try {
      const metaOut = { mock: !!st.mock, model: actualModel || st.model || '', contextLabel: built.label, classId: built.classId, actionId: actionRow ? actionRow.id : undefined, aborted: clientClosed || undefined, error: upstreamErr || undefined };
      if (references.length) metaOut.references = references;
      await q('INSERT INTO integration_ai_message (conversation_id, role, content, meta) VALUES (?,?,?,?)',
        [conv.id, 'assistant', fullText, JSON.stringify(metaOut)]);
      await q('UPDATE integration_ai_conversation SET updated_at=NOW() WHERE id=?', [conv.id]);
      try {
        const estTokens = Math.max(1, Math.ceil((promptCharsForUsage + fullText.length) / 1.5));
        const costPer1k = Number(process.env.AI_COST_PER_1K_USD || 0.0005);
        await q('INSERT INTO integration_ai_usage (user_id, user_role, conversation_id, model, prompt_chars, completion_chars, est_tokens, est_cost_usd, latency_ms) VALUES (?,?,?,?,?,?,?,?,?)',
          [user.uid, user.role, conv.id, actualModel || st.model || '', promptCharsForUsage, fullText.length, estTokens, (estTokens / 1000) * costPer1k, Date.now() - aiStartedMs]);
      } catch (e) { console.warn('[hub] ai usage save failed:', e.message); }
    } catch (e) {
      console.warn('[hub] assistant message save failed:', e.message);
    }
  }
  if (!res.writableEnded) res.end();
});

// ---- v1.2.0 扩展路由 ----
registerV12Routes(app, {
  q, q1, pool, auth, classOwnedBy, addEvent, uploadLimiter, prepareUploadedFiles, scanAttachment,
  sendCsvDownload, storageConfig, putFileObject, getFileObject, deleteFileObject, storageInfo,
  mailConfig, UPLOAD_DIR, PUBLIC_HUB_URL, SESSION_SECRET, signinQrToken, signinUrl, getCourse,
  sendPushToUsers, displayTeacher, sendMail,
});

// ---- 静态前端（仅支持全新的 hash 路由入口 /）----
app.use('/api', (req, res) => res.status(404).json({ error: '接口不存在' }));
const WEB_DIR = path.join(__dirname, '..', '..', 'web');
app.use(express.static(WEB_DIR, { index: 'index.html', maxAge: 0 }));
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