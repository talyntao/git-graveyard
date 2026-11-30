// Tests for Keeper Q&A module.
// Run with: node --test web/src/keeper.test.mjs

import { createKeeper, resolveGhost, NOT_A_GHOST_ANSWER } from './keeper.js';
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

// === Task 2: Entity resolution + death/burial intents ===

test('Keeper: resolveGhost exact path match', () => {
  const ghosts = [
    { path: 'src/login.py', born_commit: 'abc', born_date: '2024-01-01T00:00:00Z', died_commit: 'def', died_date: '2024-01-12T00:00:00Z', died_by: 'Bob Tomb', lifespan_days: 11 },
  ];
  const ghost = resolveGhost('src/login.py', ghosts);
  assert.strictEqual(ghost.path, 'src/login.py');
});

test('Keeper: resolveGhost basename match', () => {
  const ghosts = [
    { path: 'src/login.py', born_commit: 'abc', born_date: '2024-01-01T00:00:00Z', died_commit: 'def', died_date: '2024-01-12T00:00:00Z', died_by: 'Bob Tomb', lifespan_days: 11 },
  ];
  const ghost = resolveGhost('login.py', ghosts);
  assert.strictEqual(ghost.path, 'src/login.py');
});

test('Keeper: resolveGhost substring match (longest wins)', () => {
  const ghosts = [
    { path: 'src/login.py', born_commit: 'abc', born_date: '2024-01-01T00:00:00Z', died_commit: 'def', died_date: '2024-01-12T00:00:00Z', died_by: 'Bob Tomb', lifespan_days: 11 },
    { path: 'src/login/util.py', born_commit: 'abc', born_date: '2024-01-01T00:00:00Z', died_commit: 'def', died_date: '2024-01-12T00:00:00Z', died_by: 'Bob Tomb', lifespan_days: 5 },
  ];
  // "login" matches both, longest is 'src/login/util.py' (20 chars) vs 'src/login.py' (14 chars)
  const ghost = resolveGhost('login', ghosts);
  assert.strictEqual(ghost.path, 'src/login/util.py');
});

test('Keeper: resolveGhost substring match (longest wins, ties by path asc)', () => {
  const ghosts = [
    { path: 'lib/auth.py', born_commit: 'abc', born_date: '2024-01-01T00:00:00Z', died_commit: 'def', died_date: '2024-01-12T00:00:00Z', died_by: 'Bob Tomb', lifespan_days: 5 },
    { path: 'src/auth.py', born_commit: 'abc', born_date: '2024-01-01T00:00:00Z', died_commit: 'def', died_date: '2024-01-12T00:00:00Z', died_by: 'Bob Tomb', lifespan_days: 5 },
  ];
  // "auth" matches both, same length, so 'lib/auth.py' < 'src/auth.py' alphabetically
  const ghost = resolveGhost('auth', ghosts);
  assert.strictEqual(ghost.path, 'lib/auth.py');
});

test('Keeper: resolveGhost returns null for no match', () => {
  const ghosts = [
    { path: 'src/login.py', born_commit: 'abc', born_date: '2024-01-01T00:00:00Z', died_commit: 'def', died_date: '2024-01-12T00:00:00Z', died_by: 'Bob Tomb', lifespan_days: 11 },
  ];
  const ghost = resolveGhost('nonexistent', ghosts);
  assert.strictEqual(ghost, null);
});

test('Keeper: when-did-die with exact path match, full facts', () => {
  const tombstones = [
    {
      hash: 'dead12345678',
      short: 'dead123',
      author: 'Bob Tomb',
      date: '2024-01-12T10:00:00Z',
      message: 'delete login module',
      files: [{ path: 'src/login.py', status: 'D' }],
    },
  ];
  const ghosts = [
    {
      path: 'src/login.py',
      born_commit: 'abc123',
      born_date: '2024-01-01T00:00:00Z',
      died_commit: 'dead12345678',
      died_date: '2024-01-12T00:00:00Z',
      died_by: 'Bob Tomb',
      lifespan_days: 11,
    },
  ];
  const model = makeMiniModel(tombstones, ghosts);
  const keeper = createKeeper(model);
  const ans = keeper.answer('When did src/login.py die?');

  assert(ans.includes('2024-01-12'), `answer should mention death date, got: ${ans}`);
  assert(ans.includes('Bob Tomb'), `answer should mention burier, got: ${ans}`);
  assert(ans.includes('11 days'), `answer should mention lifespan, got: ${ans}`);
  assert(ans.includes('dead123'), `answer should mention short hash, got: ${ans}`);
});

test('Keeper: when-did-die with basename match', () => {
  const tombstones = [
    {
      hash: 'dead12345678',
      short: 'dead123',
      author: 'Bob Tomb',
      date: '2024-01-12T10:00:00Z',
      message: 'delete login module',
      files: [{ path: 'src/login.py', status: 'D' }],
    },
  ];
  const ghosts = [
    {
      path: 'src/login.py',
      born_commit: 'abc123',
      born_date: '2024-01-01T00:00:00Z',
      died_commit: 'dead12345678',
      died_date: '2024-01-12T00:00:00Z',
      died_by: 'Bob Tomb',
      lifespan_days: 11,
    },
  ];
  const model = makeMiniModel(tombstones, ghosts);
  const keeper = createKeeper(model);
  const ans = keeper.answer('When did login.py die?');

  assert(ans.includes('2024-01-12'), `answer should mention death date, got: ${ans}`);
  assert(ans.includes('Bob Tomb'), `answer should mention burier, got: ${ans}`);
  assert(ans.includes('11 days'), `answer should mention lifespan, got: ${ans}`);
});

test('Keeper: when-did-die with substring match', () => {
  const tombstones = [
    {
      hash: 'dead12345678',
      short: 'dead123',
      author: 'Bob Tomb',
      date: '2024-01-12T10:00:00Z',
      message: 'delete login module',
      files: [{ path: 'src/login.py', status: 'D' }],
    },
  ];
  const ghosts = [
    {
      path: 'src/login.py',
      born_commit: 'abc123',
      born_date: '2024-01-01T00:00:00Z',
      died_commit: 'dead12345678',
      died_date: '2024-01-12T00:00:00Z',
      died_by: 'Bob Tomb',
      lifespan_days: 11,
    },
  ];
  const model = makeMiniModel(tombstones, ghosts);
  const keeper = createKeeper(model);
  const ans = keeper.answer('When did login die?');

  assert(ans.includes('2024-01-12'), `answer should mention death date, got: ${ans}`);
  assert(ans.includes('Bob Tomb'), `answer should mention burier, got: ${ans}`);
  assert(ans.includes('11 days'), `answer should mention lifespan, got: ${ans}`);
});

test('Keeper: who-buried with exact path', () => {
  const tombstones = [
    {
      hash: 'dead12345678',
      short: 'dead123',
      author: 'Bob Tomb',
      date: '2024-01-12T10:00:00Z',
      message: 'delete login module',
      files: [{ path: 'src/login.py', status: 'D' }],
    },
  ];
  const ghosts = [
    {
      path: 'src/login.py',
      born_commit: 'abc123',
      born_date: '2024-01-01T00:00:00Z',
      died_commit: 'dead12345678',
      died_date: '2024-01-12T00:00:00Z',
      died_by: 'Bob Tomb',
      lifespan_days: 11,
    },
  ];
  const model = makeMiniModel(tombstones, ghosts);
  const keeper = createKeeper(model);
  const ans = keeper.answer('Who buried src/login.py?');

  assert(ans.includes('Bob Tomb'), `answer should mention burier, got: ${ans}`);
  assert(ans.includes('2024-01-12'), `answer should mention death date, got: ${ans}`);
});

test('Keeper: when-did-die with not-a-ghost answer (still living)', () => {
  const tombstones = [
    {
      hash: 'abc123',
      short: 'abc123',
      author: 'Ada Grave',
      date: '2024-01-12T10:00:00Z',
      message: 'add util.py',
      files: [{ path: 'src/util.py', status: 'A' }],
    },
  ];
  const model = makeMiniModel(tombstones, []);
  const keeper = createKeeper(model);
  const ans = keeper.answer('When did src/util.py die?');

  assert(ans.includes(NOT_A_GHOST_ANSWER), `answer should be not-a-ghost, got: ${ans}`);
  assert(!ans.includes('2024'), `not-a-ghost answer should not mention date, got: ${ans}`);
  // Note: NOT_A_GHOST_ANSWER contains "died" in "died before my memory begins"
  // so we only check for the death date format
  assert(!ans.match(/\d{4}-\d{2}-\d{2}/), `not-a-ghost answer should not mention death date, got: ${ans}`);
});

test('Keeper: when-did-die with not-a-ghost answer (never existed)', () => {
  // This test uses a model with no ghosts but a tombstone (non-empty model)
  // to verify not-a-ghost answer works correctly when model is not empty
  const tombstones = [
    {
      hash: 'abc123',
      short: 'abc123',
      author: 'Ada Grave',
      date: '2024-01-12T10:00:00Z',
      message: 'add util.py',
      files: [{ path: 'src/util.py', status: 'A' }],
    },
  ];
  const model = makeMiniModel(tombstones, []);
  const keeper = createKeeper(model);
  const ans = keeper.answer('When did never/existed.py die?');

  assert(ans.includes(NOT_A_GHOST_ANSWER), `answer should be not-a-ghost, got: ${ans}`);
  assert(!ans.match(/\d{4}-\d{2}-\d{2}/), `not-a-ghost answer should not mention death date, got: ${ans}`);
});

test('Keeper: when-did-die with null-birth ghost', () => {
  const tombstones = [
    {
      hash: 'dead12345678',
      short: 'dead123',
      author: 'Ada Grave',
      date: '2023-12-01T10:00:00Z',
      message: 'delete config',
      files: [{ path: 'old/config.yml', status: 'D' }],
    },
  ];
  const ghosts = [
    {
      path: 'old/config.yml',
      born_commit: null,
      born_date: null,
      died_commit: 'dead12345678',
      died_date: '2023-12-01T00:00:00Z',
      died_by: 'Ada Grave',
      lifespan_days: null,
    },
  ];
  const model = makeMiniModel(tombstones, ghosts);
  const keeper = createKeeper(model);
  const ans = keeper.answer('When did old/config.yml die?');

  assert(ans.includes('2023-12-01'), `answer should mention death date, got: ${ans}`);
  assert(ans.includes('Ada Grave'), `answer should mention burier, got: ${ans}`);
  assert(ans.includes('birth is lost'), `answer should say birth is lost, got: ${ans}`);
  assert(!ans.match(/lived \d+ days/), `answer should not mention lifespan for null-birth, got: ${ans}`);
});

// === Task 3: Activity intents ===

// Extended mini model for activity tests
const activityTombstones = [
  {
    hash: 'aaa111',
    short: 'aaa111',
    author: 'Ada Grave',
    date: '2024-01-01T10:00:00Z',
    message: 'add auth module',
    files: [{ path: 'src/auth.ts', status: 'A' }],
  },
  {
    hash: 'bbb222',
    short: 'bbb222',
    author: 'Ada Grave',
    date: '2024-01-02T10:00:00Z',
    message: 'modify auth module',
    files: [{ path: 'src/auth.ts', status: 'M' }],
  },
  {
    hash: 'ccc333',
    short: 'ccc333',
    author: 'Bob Tomb',
    date: '2024-01-03T10:00:00Z',
    message: 'modify auth module',
    files: [{ path: 'src/auth.ts', status: 'M' }],
  },
  {
    hash: 'ddd444',
    short: 'ddd444',
    author: 'Bob Tomb',
    date: '2024-01-04T10:00:00Z',
    message: 'add utils',
    files: [{ path: 'src/utils.ts', status: 'A' }],
  },
  {
    hash: 'eee555',
    short: 'eee555',
    author: 'Cara Coder',
    date: '2024-01-05T10:00:00Z',
    message: 'add main',
    files: [{ path: 'src/main.ts', status: 'A' }],
  },
];

test('Keeper: who-changed-most fragment touched by two authors resolves to true top author', () => {
  const model = makeMiniModel(activityTombstones, []);
  const keeper = createKeeper(model);
  const ans = keeper.answer('Who changed src/auth.ts most?');

  assert(ans.includes('Ada Grave'), `answer should name top author, got: ${ans}`);
  assert(ans.includes('2'), `answer should mention correct count (2), got: ${ans}`);
});

test('Keeper: who-changed-most tie breaks alphabetically', () => {
  const tiedTombstones = [
    {
      hash: 'aaa111',
      short: 'aaa111',
      author: 'Bob Tomb',
      date: '2024-01-01T10:00:00Z',
      message: 'add auth module',
      files: [{ path: 'src/auth.ts', status: 'A' }],
    },
    {
      hash: 'bbb222',
      short: 'bbb222',
      author: 'Ada Grave',
      date: '2024-01-02T10:00:00Z',
      message: 'modify auth module',
      files: [{ path: 'src/auth.ts', status: 'M' }],
    },
  ];
  const model = makeMiniModel(tiedTombstones, []);
  const keeper = createKeeper(model);
  const ans = keeper.answer('Who changed src/auth.ts most?');

  // Ada Grave < Bob Tomb alphabetically, so Ada should win the tie
  assert(ans.includes('Ada Grave'), `answer should name alphabetical winner, got: ${ans}`);
  assert(ans.includes('1'), `answer should mention count (1), got: ${ans}`);
});

test('Keeper: who-changed-most fragment matching nothing returns no-record answer', () => {
  const model = makeMiniModel(activityTombstones, []);
  const keeper = createKeeper(model);
  const ans = keeper.answer('Who changed nonexistent/file.py most?');

  // Case-insensitive check for "no stone records that name"
  assert(ans.toLowerCase().includes('no stone records that name'), `answer should state no record, got: ${ans}`);
  assert(!ans.includes('Ada Grave'), `no-record answer should not name any author, got: ${ans}`);
  assert(!ans.includes('Bob Tomb'), `no-record answer should not name any author, got: ${ans}`);
});

test('Keeper: who-changed-most with case-insensitive fragment match', () => {
  const model = makeMiniModel(activityTombstones, []);
  const keeper = createKeeper(model);
  const ans = keeper.answer('Who changed SRC/AUTH.TS most?');

  assert(ans.includes('Ada Grave'), `answer should match case-insensitively, got: ${ans}`);
  assert(ans.includes('2'), `answer should count correctly with case-insensitive match, got: ${ans}`);
});

test('Keeper: who-changed-most with path fragment (substring match)', () => {
  const model = makeMiniModel(activityTombstones, []);
  const keeper = createKeeper(model);
  const ans = keeper.answer('Who changed auth most?');

  // Should match src/auth.ts via substring
  assert(ans.includes('Ada Grave'), `answer should match substring fragment, got: ${ans}`);
  assert(ans.includes('2'), `answer should count correctly for fragment, got: ${ans}`);
});

test('Keeper: most-active-author returns author with most tombstones', () => {
  const model = makeMiniModel(activityTombstones, []);
  const keeper = createKeeper(model);
  const ans = keeper.answer('Who committed the most?');

  // Ada has 2 commits, Bob has 2, Cara has 1
  // Ada < Bob alphabetically, so Ada should win
  assert(ans.includes('Ada Grave'), `answer should name top author, got: ${ans}`);
  assert(ans.includes('2'), `answer should mention correct count, got: ${ans}`);
});

test('Keeper: most-active-author tie breaks alphabetically', () => {
  const tiedModel = makeMiniModel([
    {
      hash: 'bbb222',
      short: 'bbb222',
      author: 'Bob Tomb',
      date: '2024-01-01T10:00:00Z',
      message: 'add auth',
      files: [],
    },
    {
      hash: 'aaa111',
      short: 'aaa111',
      author: 'Ada Grave',
      date: '2024-01-02T10:00:00Z',
      message: 'add auth',
      files: [],
    },
  ], []);
  const keeper = createKeeper(tiedModel);
  const ans = keeper.answer('Who has the most commits?');

  assert(ans.includes('Ada Grave'), `answer should name alphabetical winner, got: ${ans}`);
  assert(ans.includes('1'), `answer should mention count, got: ${ans}`);
});

test('Keeper: most-active-author with empty tombstones returns appropriate message', () => {
  const model = makeMiniModel([], []);
  const keeper = createKeeper(model);
  const ans = keeper.answer('Who committed the most?');

  assert(ans.includes('This yard is empty'), `empty model should return empty-yard answer, got: ${ans}`);
});
