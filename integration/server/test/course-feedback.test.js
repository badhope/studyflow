const test = require('node:test');
const assert = require('node:assert/strict');
const { COURSES, getCourse } = require('../src/tutor');

test('深度学习 7 课自测题全部带按选项的误解分支反馈', () => {
  const course = getCourse('deep-learning');
  assert.equal(course.lessons.length, 7);
  let total = 0;
  for (const lesson of course.lessons) {
    assert.ok(Array.isArray(lesson.quiz) && lesson.quiz.length >= 2, `${lesson.title} 缺少自测题`);
    for (const q of lesson.quiz) {
      total += 1;
      assert.ok(Array.isArray(q.optionFeedback), `${lesson.title}「${q.q}」缺少 optionFeedback`);
      assert.equal(q.optionFeedback.length, q.options.length, `${q.q} 的反馈数量应与选项数量一致`);
      assert.equal(q.optionFeedback[q.answer], '', `${q.q} 的正确选项不应给误答反馈`);
      q.options.forEach((opt, i) => {
        if (i !== q.answer) assert.ok(String(q.optionFeedback[i] || '').trim().length >= 8, `${q.q} 选项 ${i} 缺少针对性误答反馈`);
      });
      assert.ok(Array.isArray(q.hints) && q.hints.length >= 2, `${q.q} 缺少渐进式提示 hints`);
      q.hints.forEach((h, hi) => assert.ok(String(h || '').trim().length >= 8, `${q.q} 提示 ${hi} 太短`));
    }
  }
  assert.equal(total, 14);
});

test('其他内置课程自测题也全部带误解分支反馈与渐进提示', () => {
  const others = COURSES.filter((c) => c.id !== 'deep-learning');
  assert.ok(others.length >= 3);
  let total = 0;
  for (const c of others) {
    for (const l of c.lessons) {
      for (const q of (l.quiz || [])) {
        total += 1;
        assert.ok(Array.isArray(q.optionFeedback), `${c.id}「${q.q}」缺少 optionFeedback`);
        assert.equal(q.optionFeedback.length, q.options.length);
        assert.equal(q.optionFeedback[q.answer], '', `${c.id}「${q.q}」正确选项不应给误答反馈`);
        q.options.forEach((opt, i) => {
          if (i !== q.answer) assert.ok(String(q.optionFeedback[i] || '').trim().length >= 8, `${c.id}「${q.q}」选项 ${i} 缺少反馈`);
        });
        assert.ok(Array.isArray(q.hints) && q.hints.length >= 2, `${c.id}「${q.q}」缺少渐进提示`);
      }
    }
  }
  // v1.1.0 新增《机器学习基础》《数据科学实战》各 14 题：20 + 28 = 48
  assert.equal(total, 76);
});
