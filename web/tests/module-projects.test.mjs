import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PROJECT_CHAPTERS } from '../src/guided/module-projects.js';
import { checkRetrievalAnswer } from '../src/guided/retrieval-practice.js';

const courses = JSON.parse(readFileSync(new URL('../data/courses.json',import.meta.url)));
const courseIds = new Set(courses.map(course=>course.id));

test('project chapters connect to real courses and give each wrong answer a worked remedy', () => {
  assert.ok(PROJECT_CHAPTERS.some(chapter=>chapter.id==='camera-buffer' && chapter.courseId==='u5'));
  assert.equal(new Set(PROJECT_CHAPTERS.map(chapter=>chapter.id)).size,PROJECT_CHAPTERS.length);
  for (const chapter of PROJECT_CHAPTERS) {
    assert.ok(courseIds.has(chapter.courseId), chapter.id);
    assert.ok(courseIds.has(chapter.nextCourse), chapter.id);
    const {diagnostic, steps} = chapter;
    assert.equal(diagnostic.options.filter(option=>option.id===diagnostic.passId).length,1);
    const remedies = new Set();
    for (const option of diagnostic.options) {
      assert.ok(diagnostic.feedback[option.id]);
      if (option.id !== diagnostic.passId) remedies.add(option.startStepId);
    }
    assert.deepEqual(remedies, new Set(steps.map(step=>step.id)));
    for (const step of steps) {
      assert.ok(step.worked.prompt && step.worked.solution && step.check.hint);
      assert.ok(checkRetrievalAnswer(step.check.expected,step.check.expected));
    }
    assert.ok(chapter.interview.length>=2 && chapter.extension.guidance && chapter.review.explanation);
  }
});

test('each download pairs its public assertions and terminal output with the declared toolchain', () => {
  for (const {coding,language,filename} of PROJECT_CHAPTERS) {
    assert.equal(filename.endsWith(language==='python' ? '.py':'.cpp'),true);
    assert.ok(coding.command.includes(filename));
    assert.ok(coding.starter.length && coding.tests.includes('assert'));
    assert.ok(coding.tests.includes(coding.expected));
    assert.match(coding.command,language==='python' ? /^python3 / : /-std=c\+\+17/);
  }
});

test('the temporal review accepts a mathematical minus sign pasted from the lesson', () => {
  const chapter = PROJECT_CHAPTERS.find(item=>item.id==='temporal-gradient');
  assert.ok(checkRetrievalAnswer('−3.5',chapter.review.expected));
});
