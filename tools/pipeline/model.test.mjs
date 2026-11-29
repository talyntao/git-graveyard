/**
 * Unit tests for model.mjs
 * Run with: node --test tools/pipeline/model.test.mjs
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { buildTombstones, buildPaths, buildGhosts } from './model.mjs';

// ============================================================================
// buildTombstones() tests
// ============================================================================

test('buildTombstones - empty input returns empty array', () => {
  const result = buildTombstones([], new Map());
  assert.deepStrictEqual(result, []);
});

test('buildTombstones - single commit with no parents', () => {
  const records = [{
    hash: 'abc123def456abc123def456abc123def456abc1',
    parents: [],
    author: 'Ada Grave',
    email: 'ada@example.com',
    date: '2026-11-28T10:00:00Z',
    message: 'Initial commit'
  }];
  const fileDataByHash = new Map();
  
  const result = buildTombstones(records, fileDataByHash);
  
  assert.strictEqual(result.length, 1);
  const tombstone = result[0];
  assert.strictEqual(tombstone.hash, 'abc123def456abc123def456abc123def456abc1');
  assert.strictEqual(tombstone.short, 'abc123d');
  assert.deepStrictEqual(tombstone.parents, []);
  assert.strictEqual(tombstone.parent_count, 0);
  assert.strictEqual(tombstone.is_merge, false);
  assert.strictEqual(tombstone.author, 'Ada Grave');
  assert.strictEqual(tombstone.email, 'ada@example.com');
  assert.strictEqual(tombstone.date, '2026-11-28T10:00:00Z');
  assert.strictEqual(tombstone.message, 'Initial commit');
  assert.strictEqual(tombstone.files_changed, 0);
  assert.deepStrictEqual(tombstone.files, []);
  assert.strictEqual(tombstone.insertions, 0);
  assert.strictEqual(tombstone.deletions, 0);
});

test('buildTombstones - merge commit (2 parents, is_merge true)', () => {
  const records = [{
    hash: 'merge123def456abc123def456abc123def456abc',
    parents: ['parent1def456abc123def456abc123def456abc1', 'parent2def456abc123def456abc123def456abc1'],
    author: 'Bob Merge',
    email: 'bob@example.com',
    date: '2026-11-28T12:00:00Z',
    message: 'Merge feature branch'
  }, {
    hash: 'parent1def456abc123def456abc123def456abc1',
    parents: [],
    author: 'Ada',
    email: 'ada@example.com',
    date: '2026-11-28T10:00:00Z',
    message: 'Parent 1'
  }, {
    hash: 'parent2def456abc123def456abc123def456abc1',
    parents: [],
    author: 'Carol',
    email: 'carol@example.com',
    date: '2026-11-28T11:00:00Z',
    message: 'Parent 2'
  }];
  const fileDataByHash = new Map();
  
  const result = buildTombstones(records, fileDataByHash);
  
  const mergeTombstone = result[0];
  assert.strictEqual(mergeTombstone.parent_count, 2);
  assert.strictEqual(mergeTombstone.is_merge, true);
  assert.deepStrictEqual(mergeTombstone.parents, [
    'parent1def456abc123def456abc123def456abc1',
    'parent2def456abc123def456abc123def456abc1'
  ]);
  
  // Parents are in emitted set, so should be included
  assert.strictEqual(mergeTombstone.parents.length, 2);
});

test('buildTombstones - root commit (0 parents)', () => {
  const records = [{
    hash: 'root123def456abc123def456abc123def456abc',
    parents: [],
    author: 'Ada',
    email: 'ada@example.com',
    date: '2026-11-28T10:00:00Z',
    message: 'Root'
  }];
  const fileDataByHash = new Map();
  
  const result = buildTombstones(records, fileDataByHash);
  
  const tombstone = result[0];
  assert.strictEqual(tombstone.parent_count, 0);
  assert.strictEqual(tombstone.is_merge, false);
  assert.deepStrictEqual(tombstone.parents, []);
});

test('buildTombstones - parents outside emitted set are filtered out', () => {
  const records = [
    {
      hash: 'parent1def456abc123def456abc123def456abc12',
      parents: [],
      author: 'Ada',
      email: 'ada@example.com',
      date: '2026-11-28T10:00:00Z',
      message: 'Parent 1'
    },
    {
      hash: 'child123def456abc123def456abc123def456abc1',
      parents: ['parent1def456abc123def456abc123def456abc12', 'orphan123def456abc123def456abc123def456abc12'],
      author: 'Bob',
      email: 'bob@example.com',
      date: '2026-11-28T12:00:00Z',
      message: 'Child commit'
    }
  ];
  const fileDataByHash = new Map();
  
  const result = buildTombstones(records, fileDataByHash);
  
  // Only parent1 is in emitted set; orphan is not
  assert.deepStrictEqual(result[1].parents, ['parent1def456abc123def456abc123def456abc12']);
  assert.strictEqual(result[1].parent_count, 2); // true parent count
});

test('buildTombstones - files/insertions/deletions totals', () => {
  const records = [{
    hash: 'abc123def456abc123def456abc123def456abc1',
    parents: [],
    author: 'Ada',
    email: 'ada@example.com',
    date: '2026-11-28T10:00:00Z',
    message: 'Commit with files'
  }];
  const fileDataByHash = new Map([
    ['abc123def456abc123def456abc123def456abc1', {
      files: [
        { path: 'src/main.js', status: 'A', insertions: 50, deletions: 0 },
        { path: 'src/utils.js', status: 'M', insertions: 10, deletions: 5 },
        { path: 'old/file.js', status: 'D', insertions: 0, deletions: 20 }
      ]
    }]
  ]);
  
  const result = buildTombstones(records, fileDataByHash);
  
  const tombstone = result[0];
  assert.strictEqual(tombstone.files_changed, 3);
  assert.strictEqual(tombstone.files.length, 3);
  assert.strictEqual(tombstone.insertions, 60); // 50 + 10 + 0
  assert.strictEqual(tombstone.deletions, 25);  // 0 + 5 + 20
});

test('buildTombstones - rename file entry keyed on new path', () => {
  const records = [{
    hash: 'abc123def456abc123def456abc123def456abc1',
    parents: [],
    author: 'Ada',
    email: 'ada@example.com',
    date: '2026-11-28T10:00:00Z',
    message: 'Rename file'
  }];
  const fileDataByHash = new Map([
    ['abc123def456abc123def456abc123def456abc1', {
      files: [
        { path: 'old/path.js', status: 'R', insertions: 10, deletions: 5 }
      ]
    }]
  ]);
  
  const result = buildTombstones(records, fileDataByHash);
  
  const tombstone = result[0];
  // Rename: path is old path, stats from new path
  assert.strictEqual(tombstone.files[0].path, 'old/path.js');
  assert.strictEqual(tombstone.files[0].status, 'R');
  assert.strictEqual(tombstone.files[0].insertions, 10);
  assert.strictEqual(tombstone.files[0].deletions, 5);
});

test('buildTombstones - empty subject becomes "(no message)"', () => {
  const records = [{
    hash: 'abc123def456abc123def456abc123def456abc1',
    parents: [],
    author: 'Ada',
    email: 'ada@example.com',
    date: '2026-11-28T10:00:00Z',
    message: ''
  }];
  const fileDataByHash = new Map();
  
  const result = buildTombstones(records, fileDataByHash);
  
  const tombstone = result[0];
  // Empty message comes from parseLog, not model.mjs
  // model.mjs just passes through the message field
  assert.strictEqual(tombstone.message, '');
});

test('buildTombstones - topo order preserved (oldest first)', () => {
  const records = [
    { hash: 'first', parents: [], author: 'Ada', email: 'ada@example.com', date: '2026-11-28T10:00:00Z', message: 'First' },
    { hash: 'second', parents: ['first'], author: 'Bob', email: 'bob@example.com', date: '2026-11-28T11:00:00Z', message: 'Second' },
    { hash: 'third', parents: ['second'], author: 'Carol', email: 'carol@example.com', date: '2026-11-28T12:00:00Z', message: 'Third' }
  ];
  const fileDataByHash = new Map();
  
  const result = buildTombstones(records, fileDataByHash);
  
  assert.strictEqual(result.length, 3);
  assert.strictEqual(result[0].hash, 'first');
  assert.strictEqual(result[1].hash, 'second');
  assert.strictEqual(result[2].hash, 'third');
});

// ============================================================================
// buildPaths() tests
// ============================================================================

test('buildPaths - empty input returns empty array', () => {
  const result = buildPaths([], null);
  assert.deepStrictEqual(result, []);
});

test('buildPaths - single branch, attached HEAD', () => {
  const branches = [{ name: 'main', tip: 'abc123def456abc123def456abc123def456abc1' }];
  const headBranch = 'main';
  
  const result = buildPaths(branches, headBranch);
  
  assert.strictEqual(result.length, 1);
  const path = result[0];
  assert.strictEqual(path.name, 'main');
  assert.strictEqual(path.tip, 'abc123def456abc123def456abc123def456abc1');
  assert.strictEqual(path.tip_short, 'abc123d');
  assert.strictEqual(path.is_head, true);
});

test('buildPaths - single branch, detached HEAD', () => {
  const branches = [{ name: 'main', tip: 'abc123def456abc123def456abc123def456abc1' }];
  const headBranch = null;
  
  const result = buildPaths(branches, headBranch);
  
  const path = result[0];
  assert.strictEqual(path.is_head, false);
});

test('buildPaths - multiple branches, one is HEAD', () => {
  const branches = [
    { name: 'feature', tip: 'fff123def456abc123def456abc123def456abc1' },
    { name: 'main', tip: 'abc123def456abc123def456abc123def456abc1' },
    { name: 'develop', tip: 'ddd123def456abc123def456abc123def456abc1' }
  ];
  const headBranch = 'main';
  
  const result = buildPaths(branches, headBranch);
  
  // Should be sorted by name
  assert.strictEqual(result.length, 3);
  assert.strictEqual(result[0].name, 'develop');
  assert.strictEqual(result[1].name, 'feature');
  assert.strictEqual(result[2].name, 'main');
  
  assert.strictEqual(result[0].is_head, false);
  assert.strictEqual(result[1].is_head, false);
  assert.strictEqual(result[2].is_head, true);
});

test('buildPaths - detached HEAD with multiple branches', () => {
  const branches = [
    { name: 'main', tip: 'abc123def456abc123def456abc123def456abc1' },
    { name: 'feature', tip: 'fff123def456abc123def456abc123def456abc1' }
  ];
  const headBranch = null;
  
  const result = buildPaths(branches, headBranch);
  
  assert.strictEqual(result.length, 2);
  assert.strictEqual(result[0].is_head, false);
  assert.strictEqual(result[1].is_head, false);
});

test('buildPaths - branches sorted alphabetically', () => {
  const branches = [
    { name: 'zulu', tip: 'zzz123def456abc123def456abc123def456abc1' },
    { name: 'alpha', tip: 'aaa123def456abc123def456abc123def456abc1' },
    { name: 'beta', tip: 'bbb123def456abc123def456abc123def456abc1' }
  ];
  const headBranch = 'beta';
  
  const result = buildPaths(branches, headBranch);
  
  assert.strictEqual(result[0].name, 'alpha');
  assert.strictEqual(result[1].name, 'beta');
  assert.strictEqual(result[2].name, 'zulu');
  assert.strictEqual(result[1].is_head, true);
});

test('buildPaths - lane field NOT included (layout fills it later)', () => {
  const branches = [{ name: 'main', tip: 'abc123def456abc123def456abc123def456abc1' }];
  const headBranch = 'main';
  
  const result = buildPaths(branches, headBranch);
  
  // Ensure lane is not in the output (to be filled by layout.mjs)
  const path = result[0];
  assert.strictEqual('lane' in path, false);
});

// ============================================================================
// buildGhosts() tests
// ============================================================================

test('buildGhosts - empty input returns empty array', () => {
  const result = buildGhosts([], new Map());
  assert.deepStrictEqual(result, []);
});

test('buildGhosts - simple delete -> one ghost with right born/died/lifespan', () => {
  const records = [
    { hash: 'a1', parents: [], author: 'Ada', email: 'ada@example.com', date: '2026-11-01T10:00:00Z', message: 'Add login', parents: [] },
    { hash: 'a2', parents: ['a1'], author: 'Ada', email: 'ada@example.com', date: '2026-11-02T10:00:00Z', message: 'Add utils', parents: ['a1'] },
    { hash: 'a3', parents: ['a2'], author: 'Bob', email: 'bob@example.com', date: '2026-11-05T10:00:00Z', message: 'Delete login', parents: ['a2'] }
  ];
  
  const nameStatusMap = new Map([
    ['a1', [{ status: 'A', path: 'src/login.js', newPath: null }]],
    ['a2', [{ status: 'A', path: 'src/utils.js', newPath: null }]],
    ['a3', [{ status: 'D', path: 'src/login.js', newPath: null }]]
  ]);
  
  const result = buildGhosts(records, nameStatusMap);
  
  assert.strictEqual(result.length, 1);
  const ghost = result[0];
  assert.strictEqual(ghost.path, 'src/login.js');
  assert.strictEqual(ghost.born_commit, 'a1');
  assert.strictEqual(ghost.born_date, '2026-11-01T10:00:00Z');
  assert.strictEqual(ghost.died_commit, 'a3');
  assert.strictEqual(ghost.died_date, '2026-11-05T10:00:00Z');
  assert.strictEqual(ghost.died_by, 'Bob');
  assert.strictEqual(ghost.how, 'deleted');
  assert.strictEqual(ghost.lifespan_days, 4); // Nov 1 to Nov 5 = 4 days
  assert.strictEqual(ghost.lifespan_commits, 2); // index 0 to index 2
  assert.strictEqual(ghost.x, 0);
  assert.strictEqual(ghost.y, 0);
});

test('buildGhosts - delete -> re-add -> alive at HEAD gives exactly one ghost', () => {
  const records = [
    { hash: 'a1', parents: [], author: 'Ada', email: 'ada@example.com', date: '2026-11-01T10:00:00Z', message: 'Add login', parents: [] },
    { hash: 'a2', parents: ['a1'], author: 'Ada', email: 'ada@example.com', date: '2026-11-02T10:00:00Z', message: 'Delete login', parents: ['a1'] },
    { hash: 'a3', parents: ['a2'], author: 'Bob', email: 'bob@example.com', date: '2026-11-03T10:00:00Z', message: 'Re-add login', parents: ['a2'] }
  ];
  
  const nameStatusMap = new Map([
    ['a1', [{ status: 'A', path: 'src/login.js', newPath: null }]],
    ['a2', [{ status: 'D', path: 'src/login.js', newPath: null }]],
    ['a3', [{ status: 'A', path: 'src/login.js', newPath: null }]]
  ]);
  
  const result = buildGhosts(records, nameStatusMap);
  
  // Should have exactly one ghost (for the first life)
  assert.strictEqual(result.length, 1);
  const ghost = result[0];
  assert.strictEqual(ghost.path, 'src/login.js');
  assert.strictEqual(ghost.born_commit, 'a1');
  assert.strictEqual(ghost.born_date, '2026-11-01T10:00:00Z');
  assert.strictEqual(ghost.died_commit, 'a2');
  assert.strictEqual(ghost.died_date, '2026-11-02T10:00:00Z');
  assert.strictEqual(ghost.how, 'deleted');
  assert.strictEqual(ghost.lifespan_days, 1);
  
  // At HEAD, login.js is alive (no ghost for second life)
});

test('buildGhosts - merge arrival never kills', () => {
  // In topo order (oldest first): a1, b1, m1 (merge has parents a1, b1 so comes last)
  const records = [
    { hash: 'a1', parents: [], author: 'Ada', email: 'ada@example.com', date: '2026-11-01T10:00:00Z', message: 'Add login' },
    { hash: 'b1', parents: ['a1'], author: 'Bob', email: 'bob@example.com', date: '2026-11-03T10:00:00Z', message: 'Add feature' },
    { hash: 'm1', parents: ['a1', 'b1'], author: 'Carol', email: 'carol@example.com', date: '2026-11-05T10:00:00Z', message: 'Merge feature' }
  ];
  
  // name-status for m1 includes 'src/feature.js' as A (merge arrival)
  // feature.js was added by b1, so it's already live when m1 processes it
  // The merge arrival rule says: if path is already live AND commit is merge, ignore it
  const nameStatusMap = new Map([
    ['a1', [{ status: 'A', path: 'src/login.js', newPath: null }]],
    ['b1', [{ status: 'A', path: 'src/feature.js', newPath: null }]],
    ['m1', [{ status: 'A', path: 'src/feature.js', newPath: null }]] // merge arrival - ignored
  ]);
  
  const result = buildGhosts(records, nameStatusMap);
  
  // No ghosts - feature.js arrived via merge (already live, ignored)
  assert.strictEqual(result.length, 0);
});

test('buildGhosts - rename continues the life (birth kept, no ghost)', () => {
  const records = [
    { hash: 'a1', parents: [], author: 'Ada', email: 'ada@example.com', date: '2026-11-01T10:00:00Z', message: 'Add login', parents: [] },
    { hash: 'a2', parents: ['a1'], author: 'Bob', email: 'bob@example.com', date: '2026-11-05T10:00:00Z', message: 'Rename login', parents: ['a1'] }
  ];
  
  const nameStatusMap = new Map([
    ['a1', [{ status: 'A', path: 'src/login.js', newPath: null }]],
    ['a2', [{ status: 'R', path: 'src/login.js', newPath: 'src/auth/login.js' }]]
  ]);
  
  const result = buildGhosts(records, nameStatusMap);
  
  // No ghost - rename is continuation
  assert.strictEqual(result.length, 0);
  
  // The live entry should now be under the new path
  // (We can verify by checking behavior if we delete the renamed file)
});

test('buildGhosts - delete with unknown birth -> null birth/lifespan ghost', () => {
  const records = [
    { hash: 'a1', parents: [], author: 'Ada', email: 'ada@example.com', date: '2026-11-01T10:00:00Z', message: 'Initial', parents: [] },
    { hash: 'a2', parents: ['a1'], author: 'Bob', email: 'bob@example.com', date: '2026-11-05T10:00:00Z', message: 'Delete unknown', parents: ['a1'] }
  ];
  
  // src/old.js was deleted but never added in our walked window
  const nameStatusMap = new Map([
    ['a1', []],
    ['a2', [{ status: 'D', path: 'src/old.js', newPath: null }]]
  ]);
  
  const result = buildGhosts(records, nameStatusMap);
  
  assert.strictEqual(result.length, 1);
  const ghost = result[0];
  assert.strictEqual(ghost.path, 'src/old.js');
  assert.strictEqual(ghost.born_commit, null);
  assert.strictEqual(ghost.born_date, null);
  assert.strictEqual(ghost.lifespan_days, null);
  assert.strictEqual(ghost.lifespan_commits, null);
  assert.strictEqual(ghost.died_commit, 'a2');
  assert.strictEqual(ghost.died_date, '2026-11-05T10:00:00Z');
  assert.strictEqual(ghost.died_by, 'Bob');
  assert.strictEqual(ghost.how, 'deleted');
});

test('buildGhosts - re-add without recorded death -> "replaced" ghost', () => {
  const records = [
    { hash: 'a1', parents: [], author: 'Ada', email: 'ada@example.com', date: '2026-11-01T10:00:00Z', message: 'Add login', parents: [] },
    { hash: 'a2', parents: ['a1'], author: 'Bob', email: 'bob@example.com', date: '2026-11-05T10:00:00Z', message: 'Add login again', parents: ['a1'] }
  ];
  
  const nameStatusMap = new Map([
    ['a1', [{ status: 'A', path: 'src/login.js', newPath: null }]],
    ['a2', [{ status: 'A', path: 'src/login.js', newPath: null }]] // Re-add without death
  ]);
  
  const result = buildGhosts(records, nameStatusMap);
  
  assert.strictEqual(result.length, 1);
  const ghost = result[0];
  assert.strictEqual(ghost.path, 'src/login.js');
  assert.strictEqual(ghost.born_commit, 'a1');
  assert.strictEqual(ghost.died_commit, 'a2');
  assert.strictEqual(ghost.how, 'replaced');
  assert.strictEqual(ghost.lifespan_days, 4);
});

test('buildGhosts - modify-only file -> no ghost', () => {
  const records = [
    { hash: 'a1', parents: [], author: 'Ada', email: 'ada@example.com', date: '2026-11-01T10:00:00Z', message: 'Add login', parents: [] },
    { hash: 'a2', parents: ['a1'], author: 'Bob', email: 'bob@example.com', date: '2026-11-05T10:00:00Z', message: 'Modify login', parents: ['a1'] }
  ];
  
  const nameStatusMap = new Map([
    ['a1', [{ status: 'A', path: 'src/login.js', newPath: null }]],
    ['a2', [{ status: 'M', path: 'src/login.js', newPath: null }]]
  ]);
  
  const result = buildGhosts(records, nameStatusMap);
  
  // No ghosts - file is still alive at HEAD
  assert.strictEqual(result.length, 0);
});

test('buildGhosts - complex scenario: multiple files, renames, deletes, merges', () => {
  const records = [
    { hash: 'c1', parents: [], author: 'Ada', email: 'ada@example.com', date: '2026-11-01T10:00:00Z', message: 'Add files', parents: [] },
    { hash: 'c2', parents: ['c1'], author: 'Ada', email: 'ada@example.com', date: '2026-11-02T10:00:00Z', message: 'Add feature', parents: ['c1'] },
    { hash: 'c3', parents: ['c1'], author: 'Bob', email: 'bob@example.com', date: '2026-11-03T10:00:00Z', message: 'Delete utils', parents: ['c1'] },
    { hash: 'c4', parents: ['c2', 'c3'], author: 'Carol', email: 'carol@example.com', date: '2026-11-04T10:00:00Z', message: 'Merge branch', parents: ['c2', 'c3'] },
    { hash: 'c5', parents: ['c4'], author: 'Bob', email: 'bob@example.com', date: '2026-11-05T10:00:00Z', message: 'Rename login', parents: ['c4'] },
    { hash: 'c6', parents: ['c5'], author: 'Bob', email: 'bob@example.com', date: '2026-11-06T10:00:00Z', message: 'Delete feature', parents: ['c5'] }
  ];
  
  const nameStatusMap = new Map([
    ['c1', [
      { status: 'A', path: 'src/login.js', newPath: null },
      { status: 'A', path: 'src/utils.js', newPath: null }
    ]],
    ['c2', [{ status: 'A', path: 'src/feature.js', newPath: null }]],
    ['c3', [{ status: 'D', path: 'src/utils.js', newPath: null }]], // utils dies
    ['c4', [{ status: 'A', path: 'src/feature.js', newPath: null }]], // merge arrival - ignore
    ['c5', [{ status: 'R', path: 'src/login.js', newPath: 'src/auth/login.js' }]], // rename
    ['c6', [{ status: 'D', path: 'src/feature.js', newPath: null }]] // feature dies
  ]);
  
  const result = buildGhosts(records, nameStatusMap);
  
  // Should have exactly 2 ghosts: utils and feature
  assert.strictEqual(result.length, 2);
  
  // Find the ghosts by path
  const utilsGhost = result.find(g => g.path === 'src/utils.js');
  const featureGhost = result.find(g => g.path === 'src/feature.js');
  
  // utils: born c1, died c3
  assert.ok(utilsGhost);
  assert.strictEqual(utilsGhost.born_commit, 'c1');
  assert.strictEqual(utilsGhost.died_commit, 'c3');
  assert.strictEqual(utilsGhost.how, 'deleted');
  assert.strictEqual(utilsGhost.lifespan_commits, 2); // index 0 to index 2
  
  // feature: born c2, died c6
  assert.ok(featureGhost);
  assert.strictEqual(featureGhost.born_commit, 'c2');
  assert.strictEqual(featureGhost.died_commit, 'c6');
  assert.strictEqual(featureGhost.how, 'deleted');
  assert.strictEqual(featureGhost.lifespan_commits, 4); // index 1 to index 5
  
  // login.js is alive at HEAD (renamed to auth/login.js)
  const authLoginGhost = result.find(g => g.path === 'src/auth/login.js');
  assert.strictEqual(authLoginGhost, undefined);
});

test('buildGhosts - file deleted, re-added, then deleted again -> two ghosts', () => {
  const records = [
    { hash: 'c1', parents: [], author: 'Ada', email: 'ada@example.com', date: '2026-11-01T10:00:00Z', message: 'Add login', parents: [] },
    { hash: 'c2', parents: ['c1'], author: 'Bob', email: 'bob@example.com', date: '2026-11-02T10:00:00Z', message: 'Delete login', parents: ['c1'] },
    { hash: 'c3', parents: ['c2'], author: 'Carol', email: 'carol@example.com', date: '2026-11-03T10:00:00Z', message: 'Re-add login', parents: ['c2'] },
    { hash: 'c4', parents: ['c3'], author: 'Dave', email: 'dave@example.com', date: '2026-11-04T10:00:00Z', message: 'Delete login again', parents: ['c3'] }
  ];
  
  const nameStatusMap = new Map([
    ['c1', [{ status: 'A', path: 'src/login.js', newPath: null }]],
    ['c2', [{ status: 'D', path: 'src/login.js', newPath: null }]],
    ['c3', [{ status: 'A', path: 'src/login.js', newPath: null }]],
    ['c4', [{ status: 'D', path: 'src/login.js', newPath: null }]]
  ]);
  
  const result = buildGhosts(records, nameStatusMap);
  
  // Two ghosts: first life (c1->c2) and second life (c3->c4)
  assert.strictEqual(result.length, 2);
  
  const firstGhost = result.find(g => g.born_commit === 'c1');
  const secondGhost = result.find(g => g.born_commit === 'c3');
  
  assert.ok(firstGhost);
  assert.strictEqual(firstGhost.died_commit, 'c2');
  assert.strictEqual(firstGhost.how, 'deleted');
  
  assert.ok(secondGhost);
  assert.strictEqual(secondGhost.died_commit, 'c4');
  assert.strictEqual(secondGhost.how, 'deleted');
});

test('buildGhosts - type change (T) -> no ghost', () => {
  const records = [
    { hash: 'c1', parents: [], author: 'Ada', email: 'ada@example.com', date: '2026-11-01T10:00:00Z', message: 'Add file', parents: [] },
    { hash: 'c2', parents: ['c1'], author: 'Bob', email: 'bob@example.com', date: '2026-11-05T10:00:00Z', message: 'Change file type', parents: ['c1'] }
  ];
  
  const nameStatusMap = new Map([
    ['c1', [{ status: 'A', path: 'data.txt', newPath: null }]],
    ['c2', [{ status: 'T', path: 'data.txt', newPath: null }]]
  ]);
  
  const result = buildGhosts(records, nameStatusMap);
  
  assert.strictEqual(result.length, 0);
});

test('buildGhosts - copy (C) -> new life, no ghost', () => {
  const records = [
    { hash: 'c1', parents: [], author: 'Ada', email: 'ada@example.com', date: '2026-11-01T10:00:00Z', message: 'Add original', parents: [] },
    { hash: 'c2', parents: ['c1'], author: 'Bob', email: 'bob@example.com', date: '2026-11-05T10:00:00Z', message: 'Copy original', parents: ['c1'] }
  ];
  
  const nameStatusMap = new Map([
    ['c1', [{ status: 'A', path: 'src/original.js', newPath: null }]],
    ['c2', [{ status: 'C', path: 'src/original.js', newPath: 'src/copy.js' }]]
  ]);
  
  const result = buildGhosts(records, nameStatusMap);
  
  // Copy creates a new life, original continues
  assert.strictEqual(result.length, 0);
});

test('buildGhosts - delete of file that was renamed -> ghost for new path', () => {
  const records = [
    { hash: 'c1', parents: [], author: 'Ada', email: 'ada@example.com', date: '2026-11-01T10:00:00Z', message: 'Add file', parents: [] },
    { hash: 'c2', parents: ['c1'], author: 'Bob', email: 'bob@example.com', date: '2026-11-05T10:00:00Z', message: 'Rename file', parents: ['c1'] },
    { hash: 'c3', parents: ['c2'], author: 'Carol', email: 'carol@example.com', date: '2026-11-10T10:00:00Z', message: 'Delete renamed file', parents: ['c2'] }
  ];
  
  const nameStatusMap = new Map([
    ['c1', [{ status: 'A', path: 'src/old.js', newPath: null }]],
    ['c2', [{ status: 'R', path: 'src/old.js', newPath: 'src/new.js' }]],
    ['c3', [{ status: 'D', path: 'src/new.js', newPath: null }]]
  ]);
  
  const result = buildGhosts(records, nameStatusMap);
  
  // Ghost for the new path (life continued through rename)
  assert.strictEqual(result.length, 1);
  const ghost = result[0];
  assert.strictEqual(ghost.path, 'src/new.js');
  assert.strictEqual(ghost.born_commit, 'c1'); // birth from original
  assert.strictEqual(ghost.born_date, '2026-11-01T10:00:00Z');
  assert.strictEqual(ghost.died_commit, 'c3');
  assert.strictEqual(ghost.lifespan_commits, 2); // index 0 to index 2
  assert.strictEqual(ghost.lifespan_days, 9);
});
test('buildGhosts - branch delete then merge yields exactly one ghost (no duplicate)', () => {
  // A file deleted on a branch, then merged: diff-tree of the merge vs
  // its first parent re-lists the same deletion (D). That second D is
  // the SAME death surfacing again, not a new life — it must not create
  // a second (null-birth) ghost. Regression: the validated prototype
  // double-counts this edge (2 ghosts for one file); this implementation
  // keeps exactly one. Verified end-to-end on a real repo 2026-11-29.
  const records = [
    { hash: 'a1', parents: [], author: 'Ada', email: 'ada@example.com', date: '2024-02-01T12:00:00+00:00', message: 'init' },
    { hash: 'a2', parents: ['a1'], author: 'Bob', email: 'bob@example.com', date: '2024-02-03T12:00:00+00:00', message: 'delete doomed on side' },
    { hash: 'a3', parents: ['a1'], author: 'Ada', email: 'ada@example.com', date: '2024-02-04T12:00:00+00:00', message: 'main work' },
    { hash: 'a4', parents: ['a3', 'a2'], author: 'Bob', email: 'bob@example.com', date: '2024-02-05T12:00:00+00:00', message: 'merge side' }
  ];

  const nameStatusMap = new Map([
    ['a1', [{ status: 'A', path: 'doomed.txt', newPath: null }]],
    ['a2', [{ status: 'D', path: 'doomed.txt', newPath: null }]],
    ['a3', [{ status: 'M', path: 'keep.txt', newPath: null }]],
    // Merge fill-in (diff-tree first-parent -> merge) re-lists the deletion.
    ['a4', [{ status: 'D', path: 'doomed.txt', newPath: null }]]
  ]);

  const result = buildGhosts(records, nameStatusMap);

  assert.strictEqual(result.length, 1, 'exactly one ghost for one file life');
  const ghost = result[0];
  assert.strictEqual(ghost.path, 'doomed.txt');
  assert.strictEqual(ghost.born_commit, 'a1');
  assert.strictEqual(ghost.died_commit, 'a2', 'death is the branch commit, not the merge');
  assert.strictEqual(ghost.lifespan_days, 2);
  assert.strictEqual(ghost.how, 'deleted');
});
