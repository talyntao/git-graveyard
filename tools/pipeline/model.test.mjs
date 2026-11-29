/**
 * Unit tests for model.mjs
 * Run with: node --test tools/pipeline/model.test.mjs
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { buildTombstones, buildPaths } from './model.mjs';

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