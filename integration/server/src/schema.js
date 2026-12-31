'use strict';
/**
 * 学习不通数据库结构（schema v2）初始化与幂等补列。
 * 从 index.js 拆出：仅负责建表、旧结构拒绝、字段补齐与 schema_version 推进。
 */

function createSchema({ pool, q, q1, SCHEMA_VERSION }) {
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
        user_id INT NOT NULL,
        role VARCHAR(16) NOT NULL DEFAULT 'student',
        push_enabled TINYINT(1) NOT NULL DEFAULT 1,
        quiet_enabled TINYINT(1) NOT NULL DEFAULT 1,
        quiet_start SMALLINT NOT NULL DEFAULT 22,
        quiet_end SMALLINT NOT NULL DEFAULT 8,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, role)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·通知偏好与免打扰（v1.5.0 按角色隔离）'`,
      `CREATE TABLE IF NOT EXISTS integration_notification_state (
        user_id INT NOT NULL,
        role VARCHAR(16) NOT NULL DEFAULT 'student',
        notif_key VARCHAR(64) NOT NULL,
        read_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (user_id, role, notif_key)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习不通·通知中心已读状态（v1.5.0 按角色隔离）'`,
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
      ['integration_notification_pref','role', "ALTER TABLE integration_notification_pref ADD COLUMN role VARCHAR(16) NOT NULL DEFAULT 'student' AFTER user_id"],
      ['integration_notification_state','role', "ALTER TABLE integration_notification_state ADD COLUMN role VARCHAR(16) NOT NULL DEFAULT 'student' AFTER user_id"],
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
    // v1.5.0：教师与学员 id 可能相同，通知偏好主键从 user_id 升级为 (user_id, role)
    const prefPk = await q("SELECT COLUMN_NAME AS c FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='integration_notification_pref' AND CONSTRAINT_NAME='PRIMARY' ORDER BY ORDINAL_POSITION");
    if (prefPk.length === 1 && prefPk[0].c === 'user_id') {
      await pool.query('ALTER TABLE integration_notification_pref DROP PRIMARY KEY, ADD PRIMARY KEY (user_id, role)');
    }
    const statePk = await q("SELECT COLUMN_NAME AS c FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='integration_notification_state' AND CONSTRAINT_NAME='PRIMARY' ORDER BY ORDINAL_POSITION");
    if (!statePk.some((x) => x.c === 'role')) {
      await pool.query('ALTER TABLE integration_notification_state DROP PRIMARY KEY, ADD PRIMARY KEY (user_id, role, notif_key)');
    }
    const meta = await q1("SELECT v FROM integration_schema_meta WHERE k='schema_version'");
    if (!meta) {
      await q("INSERT INTO integration_schema_meta (k, v) VALUES ('schema_version', ?)", [SCHEMA_VERSION]);
    } else if (!['1', '2', String(SCHEMA_VERSION)].includes(String(meta.v))) {
      throw new Error(`数据库结构版本 ${meta.v} 与新版本 ${SCHEMA_VERSION} 不一致；请先备份并手工迁移`);
    } else if (String(meta.v) !== String(SCHEMA_VERSION)) {
      await q("UPDATE integration_schema_meta SET v=? WHERE k='schema_version'", [SCHEMA_VERSION]);
    }
  }

  return { ensureSchema };
}

module.exports = { createSchema };
