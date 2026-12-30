'use strict';
/* 随堂测验确定性顺序：同一测验 + 学员 + 作答次数，题序 / 选项序刷新不变（seedrandom 生态） */
const seedrandom = require('seedrandom');

function deterministicShuffle(count, seedStr) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const order = Array.from({ length: n }, (_, i) => i);
  if (n <= 1) return order;
  const rand = seedrandom(String(seedStr));
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (order.every((v, i) => v === i)) [order[0], order[1]] = [order[1], order[0]];
  return order;
}

function quizQuestionDisplayOrder(quizId, userId, attemptNo, count) {
  return deterministicShuffle(count, `quiz-q:${quizId}:${userId}:${attemptNo}`);
}

module.exports = { deterministicShuffle, quizQuestionDisplayOrder };
