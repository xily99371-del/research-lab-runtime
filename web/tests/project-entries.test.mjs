import test from 'node:test';
import assert from 'node:assert/strict';
import {PROJECT_ENTRIES} from '../src/guided/project-entries.js';
import {GUIDES} from '../src/guided/catalog.js';
import {checkAnswer} from '../src/guided/model.js';

test('each project diagnostic leads to a real refresher and an existing follow-up course', () => {
  assert.equal(new Set(PROJECT_ENTRIES.map(entry => entry.id)).size, PROJECT_ENTRIES.length);
  for (const entry of PROJECT_ENTRIES) {
    assert.ok(GUIDES[entry.bridge], entry.bridge);
    assert.ok(GUIDES[entry.deeper], entry.deeper);
    assert.equal(checkAnswer(Number(entry.answer), entry.answer), true);
    assert.equal(checkAnswer('', entry.answer), false);
  }
});
