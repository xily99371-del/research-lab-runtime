import test from 'node:test';
import assert from 'node:assert/strict';
import { RETRIEVAL_CHAPTER, checkRetrievalAnswer } from '../src/guided/retrieval-practice.js';

test('each diagnostic response has feedback and each misconception leads to an existing step', () => {
  const { diagnostic, steps } = RETRIEVAL_CHAPTER;
  const ids = new Set(steps.map(step => step.id));
  for (const option of diagnostic.options) {
    assert.ok(diagnostic.feedback[option.id]);
    if (option.id === diagnostic.passId) assert.equal(option.startStepId, undefined);
    else assert.ok(ids.has(option.startStepId));
  }
  assert.ok(diagnostic.options.some(option => option.id === diagnostic.passId));
});

test('retrieval checkpoints accept equivalent fractions, percentages, and ordered IDs', () => {
  const [cosine, ranking, recall] = RETRIEVAL_CHAPTER.steps;
  assert.ok(checkRetrievalAnswer(' １６ ／ ２０ ', cosine.check.expected));
  assert.ok(checkRetrievalAnswer('66.67%', recall.check.expected));
  assert.ok(checkRetrievalAnswer('２／３', recall.check.expected));
  assert.ok(checkRetrievalAnswer('c、b', ranking.check.expected));
  assert.ok(checkRetrievalAnswer('75％', RETRIEVAL_CHAPTER.review.expected));
  assert.equal(checkRetrievalAnswer('B,C', ranking.check.expected), false);
  for (const malformed of ['', '%', '1/0', 'NaN', '六', '0.8extra', '1/2/3', '  /  ']) {
    assert.equal(checkRetrievalAnswer(malformed, cosine.check.expected), false);
  }
});
