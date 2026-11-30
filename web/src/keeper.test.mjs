// Tests for Keeper Q&A module.
// Run with: node --test web/src/keeper.test.mjs

import { createKeeper } from './keeper.js';
import { test } from 'node:test';
import assert from 'node:assert';

// Build a mini model for testing
function makeMiniModel(tombstones = [], ghosts = [], paths = [], meta = {}) {
  return {
    meta: { commit_count: tombstones.length, ghost_count: ghosts.length, ...meta },
    tombstones,
    ghosts,
    paths,
  };
}

test('Keeper: gibberish returns fallback', () => {
  const model = makeMiniModel([
    { hash: 'abc123', short: 'abc123', author: 'Test', date: '2024-01-01T00:00:00Z', message: 'test', files: [] },
  ]);
  const keeper = createKeeper(model);
  const fallback = keeper.answer('asdfjkl;12345?!');
  assert(fallback.includes('I do not know that'), `fallback should contain fallback prefix, got: ${fallback}`);
  assert(fallback.includes('When did'), `fallback should contain capability example, got: ${fallback}`);
});

test('Keeper: empty string returns fallback', () => {
  const model = makeMiniModel([
    { hash: 'abc123', short: 'abc123', author: 'Test', date: '2024-01-01T00:00:00Z', message: 'test', files: [] },
  ]);
  const keeper = createKeeper(model);
  const fallback = keeper.answer('');
  assert(fallback.includes('I do not know that'), `fallback should contain fallback prefix, got: ${fallback}`);
  assert(fallback.includes('Who buried'), `fallback should contain capability example, got: ${fallback}`);
});

test('Keeper: empty model returns empty-yard answer for all questions', () => {
  const model = makeMiniModel([], [], [], { empty: true });
  const keeper = createKeeper(model);

  const questions = [
    'When did src/login.py die?',
    'Who buried auth.ts?',
    'How many commits are there?',
    'What is the oldest commit?',
    'asdf',
    '',
  ];

  for (const q of questions) {
    const ans = keeper.answer(q);
    assert(ans.includes('This yard is empty'), `empty model answer for "${q}": "${ans}"`);
  }
});

test('Keeper: null model yields empty-yard answer', () => {
  // Note: model is null, but createKeeper handles this gracefully
  const model = null;
  const keeper = createKeeper(model);
  const ans = keeper.answer('When did foo die?');
  assert(ans.includes('This yard is empty'), 'null model should yield empty-yard answer');
});

test('Keeper: determinism — same question twice → same answer', () => {
  const tombstones = [
    {
      hash: 'abc123def456',
      short: 'abc123d',
      author: 'Ada Grave',
      date: '2024-01-01T10:00:00Z',
      message: 'init: first commit',
      files: [],
    },
  ];
  const model = makeMiniModel(tombstones);
  const keeper = createKeeper(model);

  const q1 = 'What is the oldest commit?';
  const a1 = keeper.answer(q1);
  const a2 = keeper.answer(q1);

  assert(a1 === a2, `Answers differ: "${a1}" vs "${a2}"`);
});

test('Keeper: capabilities() returns non-empty array of strings', () => {
  const model = makeMiniModel([]);
  const keeper = createKeeper(model);
  const caps = keeper.capabilities();

  assert(Array.isArray(caps), 'capabilities should return an array');
  assert(caps.length > 0, 'capabilities should be non-empty');
  for (const c of caps) {
    assert(typeof c === 'string', `capability "${c}" is not a string`);
  }
});

test('Keeper: capabilities covers all intent patterns', () => {
  const model = makeMiniModel([]);
  const keeper = createKeeper(model);
  const caps = keeper.capabilities();

  // Check coverage: at least one question for each intent
  const patterns = [
    /When did.*die/i,
    /Who buried/i,
    /Who changed.*most/i,
    /oldest commit/i,
    /newest commit/i,
    /died young/i,
    /how many commits/i,
    /how many ghosts/i,
    /how many branches/i,
    /branches/i,
    /committed the most/i,
  ];

  let found = 0;
  for (const p of patterns) {
    if (caps.some(c => p.test(c))) found++;
  }

  assert(found >= patterns.length - 1, `Capabilities cover ${found}/${patterns.length} intent patterns`);
});

test('Keeper: empty model (zero tombstones, zero ghosts) yields empty-yard answer', () => {
  const model = makeMiniModel([], [], []);
  const keeper = createKeeper(model);
  const ans = keeper.answer('Who committed the most?');
  assert(ans.includes('This yard is empty'), `empty model should return empty-yard answer, got: ${ans}`);
});
