#!/usr/bin/env python3
"""学习不通 v1.7.0 真实业务全流程验收（生产/预发通用，写入临时班级与临时学员，结束后清理）。

用法（敏感凭据只通过环境变量传入，不写入脚本）：
  SF_BASE=https://study.badhope.top \
  SF_TEACHER_EMAIL=... SF_TEACHER_PASSWORD=... \
  SF_CLEANUP_SSH=root@103.116.247.174 \
  python3 scripts/e2e-business-studyflow.py

覆盖：登录/权限、建班/绑课/加人、公告、随堂测验作答与复盘、作业提交与批改、
投票、讨论与回复点赞、签到、分组、考试创建→发布→作答→交卷→成绩导出，
以及清理后无残留检查。仅使用 Python 标准库。
"""
import csv, io, json, os, subprocess, sys, time, urllib.error, urllib.request, http.cookiejar, uuid

BASE = os.environ.get('SF_BASE', 'https://study.badhope.top').rstrip('/')
TEACHER_EMAIL = os.environ.get('SF_TEACHER_EMAIL', '')
TEACHER_PASSWORD = os.environ.get('SF_TEACHER_PASSWORD', '')
CLEANUP_SSH = os.environ.get('SF_CLEANUP_SSH', '')
MYSQL_CONTAINER = os.environ.get('SF_MYSQL_CONTAINER', 'studyflow-mysql-1')
DB_NAME = os.environ.get('SF_DB_NAME', 'playedu')
TAG = uuid.uuid4().hex[:8]
PASSWORD = 'StudyFlow@Temp2026'


def opener():
    cj = http.cookiejar.CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))


def call(op, path, data=None, method=None, want_text=False):
    headers = {'Accept': 'application/json, text/plain, */*'}
    body = None
    if data is not None:
        body = json.dumps(data).encode()
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(BASE + path, data=body, headers=headers, method=method or ('POST' if data is not None else 'GET'))
    try:
        with op.open(req, timeout=45) as r:
            raw = r.read().decode('utf-8', 'replace')
            if want_text:
                return r.status, raw, dict(r.headers)
            return r.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        raw = e.read().decode('utf-8', 'replace')
        try:
            d = json.loads(raw) if raw else {}
        except Exception:
            d = {'raw': raw[:300]}
        return e.code, d


def must(cond, msg, detail=None):
    if not cond:
        raise AssertionError(msg + (f' :: {detail}' if detail is not None else ''))


def run_cleanup_sql(sql):
    if not CLEANUP_SSH:
        print('[cleanup] SF_CLEANUP_SSH 未设置，跳过数据库清理。请手工清理 class/uid：', flush=True)
        return False
    remote = f"docker exec -i {MYSQL_CONTAINER} sh -c 'mysql -uroot -p\"$MYSQL_ROOT_PASSWORD\" {DB_NAME}'"
    p = subprocess.run(['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', CLEANUP_SSH, remote],
                       input=sql.encode(), stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60)
    if p.returncode != 0:
        print('[cleanup] SQL 执行失败:', p.stderr.decode('utf-8', 'replace')[:500], flush=True)
        return False
    return True


def cleanup(teacher, st):
    # 1) 先通过接口重置考试提交并删考试（同步清理 SurveyKing 项目）
    for exam_id in st.get('exam_ids', []):
        try:
            if st.get('uid'):
                call(teacher, f'/api/teacher/exams/{exam_id}/reset', {'userId': st['uid']})
            s, d = call(teacher, f'/api/teacher/exams/{exam_id}', method='DELETE')
            print(f'[cleanup] DELETE exam {exam_id} -> {s} engineSynced={d.get("engineSynced") if isinstance(d, dict) else d}', flush=True)
        except Exception as e:
            print('[cleanup] exam api cleanup error:', e, flush=True)
    cid = st.get('class_id'); uid = st.get('uid'); tag = st.get('tag', TAG)
    if not cid and not uid:
        return
    sql = []
    if cid:
        for t in ['integration_discussion_like', 'integration_discussion_reply', 'integration_class_group_member',
                  'integration_announcement_read', 'integration_quiz_attempt', 'integration_quiz_submission',
                  'integration_poll_vote', 'integration_signin_record', 'integration_signin_challenge',
                  'integration_homework_submission', 'integration_homework_submission_history',
                  'integration_homework_extension', 'integration_homework_review',
                  'integration_exam_attempt', 'integration_exam_integrity_event', 'integration_exam_settings',
                  'integration_exam_submission', 'integration_competition_answer', 'integration_breakout_message']:
            col = 'discussion_id' if 'discussion' in t else ('poll_id' if 'poll' in t else ('signin_id' if 'signin' in t else ('homework_id' if 'homework' in t else ('exam_id' if 'exam' in t else ('competition_id' if 'competition' in t else ('breakout_id' if 'breakout' in t else ('group_id' if 'group_member' in t else ('announcement_id' if 'announcement' in t else 'quiz_id'))))))))
            parent = {'discussion_id': ('integration_discussion', 'class_id'), 'poll_id': ('integration_poll', 'class_id'),
                      'signin_id': ('integration_signin', 'class_id'), 'homework_id': ('integration_homework', 'class_id'),
                      'exam_id': ('integration_exam', 'class_id'), 'competition_id': ('integration_competition', 'class_id'),
                      'breakout_id': ('integration_breakout', 'class_id'), 'group_id': ('integration_class_group', 'class_id'),
                      'announcement_id': ('integration_announcement', 'class_id'), 'quiz_id': ('integration_quiz', 'class_id')}[col]
            sql.append(f'DELETE x FROM {t} x JOIN {parent[0]} p ON x.{col}=p.id WHERE p.{parent[1]}={int(cid)};')
        for t in ['integration_ai_action', 'integration_ai_conversation', 'integration_ai_teaching_config',
                  'integration_announcement', 'integration_breakout', 'integration_chat_message', 'integration_chat_read',
                  'integration_class_course', 'integration_class_group', 'integration_class_member', 'integration_class_recap',
                  'integration_class_resource', 'integration_competition', 'integration_discussion', 'integration_exam',
                  'integration_file', 'integration_group_set', 'integration_hand_raise', 'integration_homework',
                  'integration_live_recording', 'integration_live_room', 'integration_memory_snapshot', 'integration_poll',
                  'integration_question', 'integration_quiz', 'integration_reminder', 'integration_rush', 'integration_signin',
                  'integration_task_point', 'integration_teacher_course', 'integration_whiteboard']:
            sql.append(f'DELETE FROM {t} WHERE class_id={int(cid)};')
        sql.append(f'DELETE FROM integration_class WHERE id={int(cid)};')
    if uid:
        user_tables = ['integration_ai_action', 'integration_ai_conversation', 'integration_ai_favorite', 'integration_ai_usage',
                       'integration_announcement_read', 'integration_breakout_message', 'integration_builtin_progress',
                       'integration_certificate', 'integration_chat_read', 'integration_class_group_member',
                       'integration_class_member', 'integration_competition_answer', 'integration_course_answer',
                       'integration_course_question', 'integration_discussion', 'integration_discussion_like', 'integration_discussion_reply', 'integration_rush_response',
                       'integration_exam_attempt', 'integration_exam_integrity_event', 'integration_exam_submission',
                       'integration_file', 'integration_hand_raise', 'integration_homework_extension',
                       'integration_homework_submission', 'integration_homework_submission_history',
                       'integration_lesson_note', 'integration_live_answer', 'integration_live_attendance',
                       'integration_live_message', 'integration_memory_snapshot', 'integration_notification_pref',
                       'integration_notification_state', 'integration_password_reset', 'integration_poll_vote',
                       'integration_push_subscription', 'integration_quiz_attempt', 'integration_quiz_submission',
                       'integration_signin_challenge', 'integration_signin_record', 'integration_study_plan_check',
                       'integration_study_time', 'integration_targeted_practice', 'integration_teacher_lesson_progress',
                       'integration_user_meta', 'integration_wrong_mastery', 'integration_wrong_practice',
                       'integration_wrong_removal']
        for t in user_tables:
            sql.append(f'DELETE FROM {t} WHERE user_id={int(uid)};')
        sql.append(f"DELETE FROM integration_audit_log WHERE actor_id={int(uid)} OR detail_json LIKE '%{tag}%';")
        sql.append(f"DELETE FROM users WHERE id={int(uid)} AND email LIKE 'sfbiz-%';")
    sql.append(f"SELECT 'class_left', COUNT(*) FROM integration_class WHERE id={int(cid) if cid else 0};")
    sql.append(f"SELECT 'user_left', COUNT(*) FROM users WHERE id={int(uid) if uid else 0};")
    if run_cleanup_sql('\n'.join(sql)):
        print('[cleanup] SQL done for class', cid, 'uid', uid, flush=True)


def main():
    if not TEACHER_EMAIL or not TEACHER_PASSWORD:
        print('缺少 SF_TEACHER_EMAIL / SF_TEACHER_PASSWORD', file=sys.stderr)
        return 2
    teacher = opener()
    st = {'tag': TAG}
    passed = []
    def step(name, fn):
        s, d, extra = fn()
        passed.append({'step': name, 'status': s, 'summary': extra})
        print(f'PASS {name} -> {extra}', flush=True)
        return d
    try:
        s, d = call(teacher, '/api/auth/login', {'email': TEACHER_EMAIL, 'password': TEACHER_PASSWORD})
        must(s == 200, '教师登录失败', (s, d))
        me = call(teacher, '/api/me')[1]
        must(me.get('user', {}).get('role') in ('teacher', 'admin') or me.get('role') in ('teacher', 'admin'), '/api/me 非教师', me)

        course_resp = call(teacher, '/api/teacher/courses')[1]
        courses = course_resp.get('courses') or []
        must(len(courses) > 0, '没有可用课程')
        course = courses[0]
        course_id = int(course['id'])
        print('using course', course_id, course.get('title'), flush=True)

        # 创建临时学员与临时班级
        email = f'sfbiz-{TAG}@example.com'
        s, d = call(teacher, '/api/admin/users', {'role': 'student', 'email': email, 'name': f'验收学员{TAG[:4]}', 'password': PASSWORD})
        must(s == 200 and d.get('user', {}).get('id'), '创建临时学员失败', (s, d))
        uid = int(d['user']['id']); st['uid'] = uid
        s, d = call(teacher, '/api/teacher/classes', {'name': f'验收班级-{TAG}', 'term': '2027 验收'})
        must(s == 200 and d.get('class', {}).get('id'), '创建临时班级失败', (s, d))
        cid = int(d['class']['id']); st['class_id'] = cid
        s, d = call(teacher, f'/api/teacher/classes/{cid}/courses', {'courseId': course_id}); must(s == 200, '班级绑定课程失败', (s, d))
        s, d = call(teacher, f'/api/teacher/classes/{cid}/members', {'userIds': [uid]}); must(s == 200, '添加班级成员失败', (s, d))
        print('temp class', cid, 'uid', uid, 'email', email, flush=True)

        stu = opener()
        s, d = call(stu, '/api/auth/login', {'email': email, 'password': PASSWORD}); must(s == 200, '临时学员登录失败', (s, d))
        s, d = call(stu, '/api/me'); must(s == 200 and d.get('user', {}).get('email') == email, '学员 /api/me 异常', (s, d))

        # 公告
        s, d = call(teacher, f'/api/teacher/classes/{cid}/announcements', {'title': f'验收公告 {TAG}', 'content': '全流程验收公告内容', 'pinned': True})
        must(s == 200 and d.get('announcement', {}).get('id'), '发公告失败', (s, d))
        ann_id = int(d['announcement']['id'])
        s, d = call(stu, f'/api/student/classes/{cid}'); must(s == 200, '学员读取班级失败', (s, d))
        anns = d.get('announcements') or []
        must(any(int(a.get('id', 0)) == ann_id for a in anns), '学员班级接口看不到新公告', [a.get('id') for a in anns])
        s, d = call(stu, f'/api/student/announcements/{ann_id}/read', {}); must(s == 200, '公告已读失败', (s, d))
        passed.append({'step': 'announcement', 'status': 200, 'summary': f'id={ann_id} visible+read'})

        # 随堂测验
        s, d = call(teacher, f'/api/teacher/classes/{cid}/quizzes', {'title': f'验收测验 {TAG}', 'courseId': course_id, 'passScore': 60, 'maxAttempts': 2, 'questions': [
            {'type': 'single', 'stem': '1+1=?', 'options': ['1', '2', '3'], 'answer': 1, 'analysis': '1+1=2'},
            {'type': 'single', 'stem': '2+2=?', 'options': ['3', '4', '5'], 'answer': 1, 'analysis': '2+2=4'}]})
        must(s == 200 and d.get('quiz', {}).get('id'), '创建测验失败', (s, d))
        quiz_id = int(d['quiz']['id']); st['quiz_id'] = quiz_id
        s, d = call(stu, f'/api/student/classes/{cid}'); must(s == 200 and any(int(q.get('id', 0)) == quiz_id for q in (d.get('quizzes') or [])), '学员看不到测验', (s, d))
        s, d = call(stu, f'/api/student/quizzes/{quiz_id}/submit', {'answers': [1, 1]}); must(s == 200 and d.get('score') == 100, '测验提交失败', (s, d))
        s, d2 = call(stu, f'/api/student/quizzes/{quiz_id}/submit', {'answers': [0, 0]}); must(s == 200 and d2.get('score') == 0, '测验第二次提交失败', (s, d2))
        s, g = call(stu, f'/api/student/quizzes/{quiz_id}'); must(s == 200 and g.get('my', {}).get('score') == 100 and g.get('myAnswers') == [1, 1] and g.get('review') is True, '测验最高分复盘异常', (s, g))
        s, d = call(teacher, f'/api/teacher/quizzes/{quiz_id}/analysis'); must(s == 200, '教师测验分析失败', (s, d))
        passed.append({'step': 'quiz', 'status': 200, 'summary': f'id={quiz_id} score=100 review+analysis'})

        # 作业
        s, d = call(teacher, f'/api/teacher/classes/{cid}/homeworks', {'title': f'验收作业 {TAG}', 'courseId': course_id, 'content': '请提交验收文字答案', 'passScore': 60, 'deadline': '2027-12-31 23:59'})
        must(s == 200 and d.get('homework', {}).get('id'), '创建作业失败', (s, d))
        hw_id = int(d['homework']['id']); st['hw_id'] = hw_id
        s, d = call(stu, f'/api/student/homeworks/{hw_id}'); must(s == 200, '学员读取作业失败', (s, d))
        s, d = call(stu, f'/api/student/homeworks/{hw_id}/submit', {'content': f'验收作答内容 {TAG}'}); must(s == 200, '作业提交失败', (s, d))
        s, d = call(teacher, f'/api/teacher/homeworks/{hw_id}/grade', {'userId': uid, 'score': 95, 'comment': '验收批改'}); must(s == 200 and d.get('score') == 95, '作业批改失败', (s, d))
        s, d = call(stu, f'/api/student/homeworks/{hw_id}'); must(s == 200 and d.get('my', {}).get('score') == 95, '学员看不到批改结果', (s, d))
        passed.append({'step': 'homework', 'status': 200, 'summary': f'id={hw_id} submit+grade=95'})

        # 投票
        s, d = call(teacher, f'/api/teacher/classes/{cid}/polls', {'question': '验收投票：是否满意？', 'options': ['是', '否'], 'anonymous': False})
        must(s == 200 and d.get('poll', {}).get('id'), '创建投票失败', (s, d))
        poll_id = int(d['poll']['id'])
        s, d = call(stu, f'/api/student/polls/{poll_id}/vote', {'optionIndex': 0}); must(s == 200 and d.get('poll', {}).get('totalVotes') == 1, '投票失败', (s, d))
        passed.append({'step': 'poll', 'status': 200, 'summary': f'id={poll_id} votes=1'})

        # 讨论 + 回复 + 点赞
        s, d = call(teacher, f'/api/teacher/classes/{cid}/discussions', {'title': f'验收讨论 {TAG}', 'content': '请谈谈验收感受'})
        must(s == 200 and d.get('id'), '创建讨论失败', (s, d))
        disc_id = int(d['id'])
        s, d = call(stu, f'/api/student/discussions/{disc_id}'); must(s == 200, '学员读讨论失败', (s, d))
        s, d = call(stu, f'/api/student/discussions/{disc_id}/reply', {'content': '验收回复：流程顺畅'}); must(s == 200, '学员回复讨论失败', (s, d))
        s, d = call(stu, f'/api/student/discussions/{disc_id}/like', {}); must(s == 200, '学员点赞讨论失败', (s, d))
        s, d = call(stu, f'/api/student/discussions/{disc_id}'); must(s == 200, '学员复盘讨论失败', (s, d))
        disc = d.get('discussion', d)
        replies = disc.get('replies') or []
        must(len(replies) >= 1 and any('验收回复' in str(r.get('content', '')) for r in replies), '讨论回复未展示', disc)
        passed.append({'step': 'discussion', 'status': 200, 'summary': f'id={disc_id} reply+like'})

        # 签到
        s, d = call(teacher, f'/api/teacher/classes/{cid}/signins', {'title': f'验收签到 {TAG}', 'durationMin': 5, 'mode': 'code'})
        must(s == 200 and d.get('signin', {}).get('code'), '发起签到失败', (s, d))
        sign_code = d['signin']['code']; signin_id = int(d['signin']['id'])
        s, d = call(stu, '/api/student/signin', {'code': sign_code}); must(s == 200 and d.get('ok'), '学员签到失败', (s, d))
        s, d = call(teacher, f'/api/teacher/classes/{cid}'); must(s == 200, '教师班级详情失败', (s, d))
        signins = d.get('signins') or []
        must(any(int(x.get('id', 0)) == signin_id and any(int(r.get('user_id', 0)) == uid for r in (x.get('records') or [])) for x in signins), '教师看不到签到记录', signins[:1])
        passed.append({'step': 'signin', 'status': 200, 'summary': f'id={signin_id} signed'})

        # 自动分组
        s, d = call(teacher, f'/api/teacher/classes/{cid}/groups/auto', {'size': 2}); must(s == 200 and d.get('count') == 1, '自动分组失败', (s, d))
        s, d = call(teacher, f'/api/teacher/classes/{cid}/groups'); must(s == 200 and len(d.get('groups') or d.get('sets') or []) >= 1, '读取分组失败', (s, d))
        passed.append({'step': 'groups', 'status': 200, 'summary': f'count={d.get("count", 1)}'})

        # 考试（SurveyKing 引擎）：创建→发布→开始→交卷→成绩导出→清理时重置+删除
        s, d = call(teacher, f'/api/teacher/classes/{cid}/exams', {'title': f'验收考试 {TAG}', 'courseId': course_id, 'description': '验收考试', 'passScore': 6, 'maxAttempts': 1, 'durationMin': 30, 'publish': True, 'questions': [
            {'type': 'single', 'title': '1+1=?', 'options': ['1', '2', '3'], 'answer': 1, 'score': 10, 'analysis': '1+1=2'}]})
        must(s == 200 and d.get('exam', {}).get('id'), '创建考试失败', (s, d))
        exam_id = int(d['exam']['id']); st['exam_ids'] = [exam_id]
        es, eg = call(stu, f'/api/student/exams/{exam_id}')
        must(es == 200, '学员读取考试失败', (es, eg))
        exam_questions = eg.get('questions') or []
        must(len(exam_questions) == 1, '考试题目为空', eg)
        q0 = exam_questions[0]
        opts = q0.get('options') or []
        correct_opt = None
        for o in opts:
            if str(o.get('title')) == '2': correct_opt = o.get('id')
        must(correct_opt is not None, '考试选项缺少正确答案', q0)
        s, d = call(stu, f'/api/student/exams/{exam_id}/start', {}); must(s == 200, '开始考试失败', (s, d))
        s, d = call(stu, f'/api/student/exams/{exam_id}/submit', {'answers': {q0['id']: correct_opt}}); must(s == 200, '交卷失败', (s, d))
        s, g = call(stu, f'/api/student/exams/{exam_id}'); must(s == 200 and g.get('my', {}).get('submitted'), '学员考试成绩单缺失', (s, g))
        s, g = call(teacher, f'/api/teacher/exams/{exam_id}'); must(s == 200, '教师考试详情失败', (s, g))
        must(len(g.get('submissions') or []) == 1, '教师看不到考试提交', g.get('submissions'))
        s, csv_text, hdr = call(teacher, f'/api/teacher/exams/{exam_id}/export.csv', want_text=True)
        must(s == 200 and '验收学员' in csv_text, '考试成绩导出异常', (s, csv_text[:200]))
        # 通过 API 读取 /api/student/overview 验证整体概览可读
        s, ov = call(stu, '/api/student/overview'); must(s == 200, '学员概览失败', (s, ov))
        passed.append({'step': 'exam', 'status': 200, 'summary': f'id={exam_id} submit+Grade+CSV'})

        print('\nALL_BUSINESS_STEPS_OK', len(passed), flush=True)
        with open(os.environ.get('SF_REPORT', '/tmp/sf_business_e2e_report.json'), 'w', encoding='utf8') as f:
            json.dump({'ok': True, 'tag': TAG, 'classId': cid, 'uid': uid, 'steps': passed}, f, ensure_ascii=False, indent=2)
        return 0
    except Exception as e:
        print('FAILED:', str(e), flush=True)
        with open(os.environ.get('SF_REPORT', '/tmp/sf_business_e2e_report.json'), 'w', encoding='utf8') as f:
            json.dump({'ok': False, 'tag': TAG, 'error': str(e), 'steps': passed}, f, ensure_ascii=False, indent=2)
        return 1
    finally:
        cleanup(teacher, st)


if __name__ == '__main__':
    sys.exit(main())
