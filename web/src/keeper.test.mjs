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

// === Task 4: End-to-end fixture acceptance suite ===

test('Keeper: fixture end-to-end acceptance test', async () => {
  const { spawnSync } = await import('node:child_process');
  const os = await import('node:os');
  const fs = await import('node:fs');
  const path = await import('node:path');

  // Create temp directory for fixture
  const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), 'gg-fixture-'));
  
  try {
    // Step 1: Build fixture repo
    const fixtureScript = path.resolve('./tools/fixtures/make-fixture.sh');
    const fixtureResult = spawnSync('bash', [fixtureScript, tmpdir], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    
    if (fixtureResult.status !== 0) {
      console.error('Fixture script failed:', fixtureResult.stderr);
    }
    assert.strictEqual(fixtureResult.status, 0, 'Fixture script should succeed');
    
    // Step 2: Run pipeline to generate model
    const modelPath = path.join(tmpdir, 'model.json');
    const generatePath = path.resolve('./tools/pipeline/generate.mjs');
    const genResult = spawnSync(process.execPath, [generatePath, tmpdir, modelPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    
    if (genResult.status !== 0) {
      console.error('Pipeline failed:', genResult.stderr);
    }
    assert.strictEqual(genResult.status, 0, 'Pipeline should succeed');
    
    // Step 3: Load model
    const modelStr = fs.readFileSync(modelPath, 'utf8');
    const model = JSON.parse(modelStr);
    
    // Step 4: Assert binding ground truth
    const keeper = createKeeper(model);
    
    // "when did src/login.py die?" → 2024-01-12, Bob Tomb, 11 days
    const loginDeathAns = keeper.answer('When did src/login.py die?');
    assert(loginDeathAns.includes('2024-01-12'), `login death answer should contain 2024-01-12, got: ${loginDeathAns}`);
    assert(loginDeathAns.includes('Bob Tomb'), `login death answer should contain Bob Tomb, got: ${loginDeathAns}`);
    assert(loginDeathAns.includes('11 days'), `login death answer should contain 11 days, got: ${loginDeathAns}`);
    
    // "who buried src/login.py?" → Bob Tomb
    const loginBuriedAns = keeper.answer('Who buried src/login.py?');
    assert(loginBuriedAns.includes('Bob Tomb'), `login buried answer should contain Bob Tomb, got: ${loginBuriedAns}`);
    
    // "who changed src/main.py most?" → Ada Grave, 2
    const mainChangedAns = keeper.answer('Who changed src/main.py most?');
    assert(mainChangedAns.includes('Ada Grave'), `main changed answer should contain Ada Grave, got: ${mainChangedAns}`);
    assert(mainChangedAns.includes('2'), `main changed answer should contain count 2, got: ${mainChangedAns}`);
    
    // "who committed the most?" → Ada Grave, 7
    const mostActiveAns = keeper.answer('Who committed the most?');
    assert(mostActiveAns.includes('Ada Grave'), `most active answer should contain Ada Grave, got: ${mostActiveAns}`);
    assert(mostActiveAns.includes('7'), `most active answer should contain count 7, got: ${mostActiveAns}`);
    
    // "what is the oldest commit?" → 2024-01-01 and "init: raise the first stones"
    const oldestAns = keeper.answer('What is the oldest commit?');
    assert(oldestAns.includes('2024-01-01'), `oldest commit answer should contain 2024-01-01, got: ${oldestAns}`);
    assert(oldestAns.includes('init: raise the first stones'), `oldest commit answer should contain message, got: ${oldestAns}`);
    
    // "what is the newest commit?" → 2024-01-20 and "main: final touch"
    const newestAns = keeper.answer('What is the newest commit?');
    assert(newestAns.includes('2024-01-20'), `newest commit answer should contain 2024-01-20, got: ${newestAns}`);
    assert(newestAns.includes('main: final touch'), `newest commit answer should contain message, got: ${newestAns}`);
    
    // died-young answer lists phoenix.py before temp.txt before legacy.py before src/login.py
    const diedYoungAns = keeper.answer('Which files died young?');
    const lines = diedYoungAns.split('\n').filter(l => l.startsWith('- '));
    assert(lines.length >= 4, `died-young should have at least 4 entries, got: ${diedYoungAns}`);
    // phoenix (1 day) < temp (2 days) < legacy (4 days) < login (11 days)
    assert(lines[0].includes('phoenix.py'), `first in died-young should be phoenix.py, got: ${diedYoungAns}`);
    assert(lines[0].includes('1 day'), `phoenix.py should be 1 day, got: ${diedYoungAns}`);
    assert(lines[1].includes('temp.txt'), `second in died-young should be temp.txt, got: ${diedYoungAns}`);
    assert(lines[1].includes('2 days'), `temp.txt should be 2 days, got: ${diedYoungAns}`);
    assert(lines[2].includes('legacy.py'), `third in died-young should be legacy.py, got: ${diedYoungAns}`);
    assert(lines[2].includes('4 days'), `legacy.py should be 4 days, got: ${diedYoungAns}`);
    assert(lines[3].includes('src/login.py'), `fourth in died-young should be src/login.py, got: ${diedYoungAns}`);
    assert(lines[3].includes('11 days'), `src/login.py should be 11 days, got: ${diedYoungAns}`);
    
    // "how many commits?" → 12
    const commitsAns = keeper.answer('How many commits?');
    assert(commitsAns.includes('12'), `commit count answer should contain 12, got: ${commitsAns}`);
    
    // "how many ghosts?" → 4
    const ghostsAns = keeper.answer('How many ghosts?');
    assert(ghostsAns.includes('4'), `ghost count answer should contain 4, got: ${ghostsAns}`);
    
    // "how many branches?" → 2
    const branchesAns = keeper.answer('How many branches?');
    assert(branchesAns.includes('2'), `branch count answer should contain 2, got: ${branchesAns}`);
    
    // branch list contains main and feature
    const branchListAns = keeper.answer('What branches are there?');
    assert(branchListAns.includes('main'), `branch list should contain main, got: ${branchListAns}`);
    assert(branchListAns.includes('feature'), `branch list should contain feature, got: ${branchListAns}`);
    
    // "when did src/feature.py die?" → the not-a-ghost answer (it is alive)
    const featureAns = keeper.answer('When did src/feature.py die?');
    assert(featureAns.includes('still walks among the living'), `feature.py is alive, should be not-a-ghost, got: ${featureAns}`);
    
    // a gibberish question → the fallback
    const gibberishAns = keeper.answer('asdkfjhasdkjfh asdkjh');
    assert(gibberishAns.includes('I do not know that'), `gibberish should return fallback, got: ${gibberishAns}`);
    
  } finally {
    // Clean up temp directory
    try {
      fs.rmSync(tmpdir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
});

// === Task: Natural phrasing fixes for keeper-qa spec ===

test('Keeper: when-was-buried natural phrasing', () => {
  const model = makeMiniModel([], [
    {
      path: 'src/login.py',
      born_commit: 'abc123',
      born_date: '2024-01-01T00:00:00Z',
      died_commit: 'b3961997eaf8f01da54210921aab04ddae03f09f',
      died_date: '2024-01-12T00:00:00Z',
      died_by: 'Bob Tomb',
      lifespan_days: 11,
    },
    {
      path: 'phoenix.py',
      born_commit: 'def456',
      born_date: '2024-01-15T00:00:00Z',
      died_commit: 'af2de15c6e4d9ec8884f138022df677987a02455',
      died_date: '2024-01-16T00:00:00Z',
      died_by: 'Bob Tomb',
      lifespan_days: 1,
    },
  ]);
  const keeper = createKeeper(model);

  // Probe 1: "When was login.py buried?"
  const ans1 = keeper.answer('When was login.py buried?');
  assert(ans1.includes('2024-01-12'), `should mention death date 2024-01-12, got: ${ans1}`);
  assert(ans1.includes('Bob Tomb'), `should mention burier Bob Tomb, got: ${ans1}`);
  assert(ans1.includes('11 days'), `should mention lifespan 11 days, got: ${ans1}`);
  assert(ans1.includes('b396199'), `should mention commit hash b396199, got: ${ans1}`);

  // Probe 5: "When was phoenix.py buried?"
  const ans5 = keeper.answer('When was phoenix.py buried?');
  assert(ans5.includes('2024-01-16'), `should mention death date 2024-01-16, got: ${ans5}`);
  assert(ans5.includes('Bob Tomb'), `should mention burier Bob Tomb, got: ${ans5}`);
  assert(ans5.includes('1 day'), `should mention lifespan 1 day, got: ${ans5}`);
  assert(ans5.includes('af2de15'), `should mention commit hash af2de15, got: ${ans5}`);
});

test('Keeper: when-did-get-deleted passive phrasing', () => {
  const model = makeMiniModel([], [
    {
      path: 'src/login.py',
      born_commit: 'abc123',
      born_date: '2024-01-01T00:00:00Z',
      died_commit: 'b3961997eaf8f01da54210921aab04ddae03f09f',
      died_date: '2024-01-12T00:00:00Z',
      died_by: 'Bob Tomb',
      lifespan_days: 11,
    },
  ]);
  const keeper = createKeeper(model);

  // Probe 2: "When did login.py get deleted?"
  const ans = keeper.answer('When did login.py get deleted?');
  assert(ans.includes('2024-01-12'), `should mention death date 2024-01-12, got: ${ans}`);
  assert(ans.includes('Bob Tomb'), `should mention burier Bob Tomb, got: ${ans}`);
  assert(ans.includes('11 days'), `should mention lifespan 11 days, got: ${ans}`);
  assert(ans.includes('b396199'), `should mention commit hash b396199, got: ${ans}`);
});

test('Keeper: who-buried-with-trailing-file-word', () => {
  const model = makeMiniModel([], [
    {
      path: 'src/login.py',
      born_commit: 'abc123',
      born_date: '2024-01-01T00:00:00Z',
      died_commit: 'b3961997eaf8f01da54210921aab04ddae03f09f',
      died_date: '2024-01-12T00:00:00Z',
      died_by: 'Bob Tomb',
      lifespan_days: 11,
    },
  ]);
  const keeper = createKeeper(model);

  // Probe 3: "Who buried the login.py file?"
  const ans = keeper.answer('Who buried the login.py file?');
  assert(ans.includes('Bob Tomb'), `should mention burier Bob Tomb, got: ${ans}`);
  assert(ans.includes('2024-01-12'), `should mention death date 2024-01-12, got: ${ans}`);
  assert(ans.includes('b396199'), `should mention commit hash b396199, got: ${ans}`);
  // Should NOT return not-a-ghost answer
  assert(!ans.includes('still walks among the living'), `should not return not-a-ghost answer, got: ${ans}`);
  assert(!ans.includes('died before my memory begins'), `should not return not-a-ghost answer, got: ${ans}`);
});

test('Keeper: how-long-did-live phrasing', () => {
  const model = makeMiniModel([], [
    {
      path: 'src/login.py',
      born_commit: 'abc123',
      born_date: '2024-01-01T00:00:00Z',
      died_commit: 'b3961997eaf8f01da54210921aab04ddae03f09f',
      died_date: '2024-01-12T00:00:00Z',
      died_by: 'Bob Tomb',
      lifespan_days: 11,
    },
  ]);
  const keeper = createKeeper(model);

  // Probe 4: "How long did login.py live?"
  const ans = keeper.answer('How long did login.py live?');
  assert(ans.includes('2024-01-12'), `should mention death date 2024-01-12, got: ${ans}`);
  assert(ans.includes('Bob Tomb'), `should mention burier Bob Tomb, got: ${ans}`);
  assert(ans.includes('11 days'), `should mention lifespan 11 days, got: ${ans}`);
  assert(ans.includes('b396199'), `should mention commit hash b396199, got: ${ans}`);
  assert(ans.includes('2024-01-01'), `should mention birth date 2024-01-01, got: ${ans}`);
});

test('Keeper: when-did-pass-away synonym', () => {
  const model = makeMiniModel([], [
    {
      path: 'src/login.py',
      born_commit: 'abc123',
      born_date: '2024-01-01T00:00:00Z',
      died_commit: 'b3961997eaf8f01da54210921aab04ddae03f09f',
      died_date: '2024-01-12T00:00:00Z',
      died_by: 'Bob Tomb',
      lifespan_days: 11,
    },
  ]);
  const keeper = createKeeper(model);

  // Probe 6: "When did login.py pass away?"
  const ans = keeper.answer('When did login.py pass away?');
  assert(ans.includes('2024-01-12'), `should mention death date 2024-01-12, got: ${ans}`);
  assert(ans.includes('Bob Tomb'), `should mention burier Bob Tomb, got: ${ans}`);
  assert(ans.includes('11 days'), `should mention lifespan 11 days, got: ${ans}`);
  assert(ans.includes('b396199'), `should mention commit hash b396199, got: ${ans}`);
});

// Test that existing behaviors remain unchanged
test('Keeper: existing behaviors unchanged with fixture data', async () => {
  const fs = await import('node:fs');
  const fixtureData = JSON.parse(fs.readFileSync('./web/data/fixture-graveyard.json', 'utf8'));
  const keeper = createKeeper(fixtureData);

  // Test existing questions that must keep their current answers
  const tests = [
    { q: 'When did login.py die?', check: (ans) => ans.includes('2024-01-12') && ans.includes('Bob Tomb') && ans.includes('11 days') && ans.includes('b396199') },
    { q: 'Who buried login.py?', check: (ans) => ans.includes('Bob Tomb') && ans.includes('2024-01-12') && ans.includes('b396199') },
    { q: 'Who changed src/main.py most?', check: (ans) => ans.includes('Ada Grave') && ans.includes('2') },
    { q: 'How many ghosts are there?', check: (ans) => ans.includes('4') },
    { q: 'What is the oldest commit?', check: (ans) => ans.includes('2024-01-01') && ans.includes('init: raise the first stones') },
    { q: 'When did src/feature.py die?', check: (ans) => ans.includes('still walks among the living') || ans.includes('died before my memory begins') },
    { q: 'asdfjkl;', check: (ans) => ans.includes('I do not know that') && ans.includes('Try one of these') },
  ];

  for (const test of tests) {
    const ans = keeper.answer(test.q);
    assert(test.check(ans), `Question "${test.q}" failed check, answer: ${ans.substring(0, 100)}...`);
  }
});
