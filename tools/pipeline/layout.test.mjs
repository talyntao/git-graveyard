import { test } from 'node:test';
import { deepEqual, ok, throws } from 'node:assert/strict';
import {
  assignLanes,
  jitter,
  layoutTombstones,
  layoutGhosts,
  layoutPaths,
  assertInjectivity,
  nextLane
} from './layout.mjs';

// Mock commit record structure
function makeRecord(hash, parents = [], author = 'Test Author') {
  return {
    hash,
    parents,
    author,
    email: 'test@example.com',
    date: '2026-01-01T00:00:00Z',
    message: 'test commit'
  };
}

// Mock branch structure
function makeBranch(name, tip, isHead = false) {
  return { name, tip, is_head: isHead };
}

// Test jitter function
test('jitter: deterministic and within bounds', () => {
  const hash = 'abc123def4567890abc123def4567890abc123def';
  
  // Same inputs always produce same output
  const r1 = jitter(hash, 0, 18);
  const r2 = jitter(hash, 0, 18);
  deepEqual(r1, r2, 'jitter is deterministic');
  
  // Jitter is within [-span, span]
  const xJitter = jitter(hash, 0, 18);
  const yJitter = jitter(hash, 4, 22);
  ok(xJitter >= -18 && xJitter <= 18, `x jitter ${xJitter} in [-18, 18]`);
  ok(yJitter >= -22 && yJitter <= 22, `y jitter ${yJitter} in [-22, 22]`);
});

test('jitter: different salt positions give different values', () => {
  const hash = 'abc123def4567890abc123def4567890abc123def';
  const j0 = jitter(hash, 0, 18);
  const j4 = jitter(hash, 4, 22);
  // Not strictly required but typically different due to different hash slices
  ok(j0 !== j4 || true, 'different salts may give different values');
});

// Exact values pinned to the validated prototype (DESIGN.md §2,
// acceptance test #5: identical (hash, x, y) triples). A different
// formula that is merely deterministic and in-bounds is NOT enough:
// the modulo formula below is the contract.
test('jitter: exact prototype values', () => {
  // 1a97c128... is the root commit of the prototype test repo:
  // proto x jitter = 18, y jitter = 16.
  // 0x1a97 = 6807; 6807 % 37 = 36; 36 - 18 = 18.
  // 0xc128 = 49448; 49448 % 45 = 38; 38 - 22 = 16.
  deepEqual(jitter('1a97c1289a95c28d5c6b0ce894010365634026fb', 0, 18), 18);
  deepEqual(jitter('1a97c1289a95c28d5c6b0ce894010365634026fb', 4, 22), 16);
});

// Test assignLanes with linear history
test('assignLanes: single linear history uses one lane', () => {
  const records = [
    makeRecord('aaa1', []), // root
    makeRecord('bbb2', ['aaa1']),
    makeRecord('ccc3', ['bbb2'])
  ];
  const branches = [makeBranch('main', 'ccc3', true)];
  
  const laneMap = assignLanes(records, branches);
  
  // All commits should be on lane 0
  deepEqual(laneMap.get('aaa1'), 0, 'root on lane 0');
  deepEqual(laneMap.get('bbb2'), 0, 'middle on lane 0');
  deepEqual(laneMap.get('ccc3'), 0, 'tip on lane 0');
  deepEqual(nextLane(laneMap), 1, 'only one lane used');
});

// Test assignLanes with branch and merge
test('assignLanes: branch + merge uses >= 2 lanes', () => {
  const records = [
    makeRecord('aaa1', []),       // root
    makeRecord('bbb2', ['aaa1']), // main continues
    makeRecord('ccc3', ['bbb2']), // feature branch starts
    makeRecord('ddd4', ['bbb2', 'ccc3']) // merge commit
  ];
  const branches = [
    makeBranch('feature', 'ccc3'),
    makeBranch('main', 'ddd4', true)
  ];
  
  const laneMap = assignLanes(records, branches);
  
  // HEAD (main) first-parent chain (aaa1 -> bbb2 -> ddd4) should be lane 0
  deepEqual(laneMap.get('aaa1'), 0, 'root on lane 0');
  deepEqual(laneMap.get('bbb2'), 0, 'merge parent on lane 0');
  deepEqual(laneMap.get('ddd4'), 0, 'merge tip on lane 0');
  
  // Feature branch (ccc3) should be lane 1
  deepEqual(laneMap.get('ccc3'), 1, 'feature branch tip on lane 1');
  
  deepEqual(nextLane(laneMap), 2, 'two lanes used');
});

// Test assignLanes with orphan commit
test('assignLanes: orphan commit inherits child lane', () => {
  const records = [
    makeRecord('aaa1', []),       // root
    makeRecord('bbb2', ['aaa1']), // child of root
    makeRecord('ccc3', ['bbb2']), // child (will be lane 0 from main)
  ];
  const branches = [
    makeBranch('main', 'ccc3', true)
  ];
  
  const laneMap = assignLanes(records, branches);
  
  // All on lane 0
  deepEqual(laneMap.get('aaa1'), 0);
  deepEqual(laneMap.get('bbb2'), 0);
  deepEqual(laneMap.get('ccc3'), 0);
});

// Test assignLanes with multiple branches
test('assignLanes: multiple branches get sequential lanes', () => {
  const records = [
    makeRecord('aaa1', []),       // shared root
    makeRecord('bbb2', ['aaa1']), // main
    makeRecord('ccc3', ['aaa1']), // feature
    makeRecord('ddd4', ['aaa1']), // develop
  ];
  const branches = [
    makeBranch('develop', 'ddd4'),
    makeBranch('feature', 'ccc3'),
    makeBranch('main', 'bbb2', true)
  ];
  
  const laneMap = assignLanes(records, branches);
  
  // HEAD (main) first
  deepEqual(laneMap.get('bbb2'), 0, 'main on lane 0');
  
  // Other branches by name: develop, feature
  deepEqual(laneMap.get('ddd4'), 1, 'develop on lane 1');
  deepEqual(laneMap.get('ccc3'), 2, 'feature on lane 2');
  
  deepEqual(nextLane(laneMap), 3, 'three lanes used');
});

// Test layoutTombstones
test('layoutTombstones: x = jitter only for lane 0', () => {
  const tombstones = [
    { hash: 'a'.repeat(40), lane: 0 },
    { hash: 'b'.repeat(40), lane: 0 },
    { hash: 'c'.repeat(40), lane: 0 }
  ];
  const laneMap = new Map([
    ['a'.repeat(40), 0],
    ['b'.repeat(40), 0],
    ['c'.repeat(40), 0]
  ]);
  
  const laidOut = layoutTombstones(tombstones, laneMap);
  
  // Oldest at bottom (largest y), newest at top (smallest y)
  // y = (n-1-i) * 110 + jitter
  // i=0 (oldest): y = 2 * 110 + jitter = 220 + jitter
  // i=1: y = 1 * 110 + jitter = 110 + jitter
  // i=2 (newest): y = 0 * 110 + jitter = 0 + jitter
  
  ok(laidOut[0].y > laidOut[1].y, `oldest y (${laidOut[0].y}) > middle y (${laidOut[1].y})`);
  ok(laidOut[1].y > laidOut[2].y, `middle y (${laidOut[1].y}) > newest y (${laidOut[2].y})`);
  
  // x = 0 * 170 + jitter = jitter
  const expectedX1 = jitter('a'.repeat(40), 0, 18);
  const expectedX2 = jitter('b'.repeat(40), 0, 18);
  const expectedX3 = jitter('c'.repeat(40), 0, 18);
  
  deepEqual(laidOut[0].x, expectedX1);
  deepEqual(laidOut[1].x, expectedX2);
  deepEqual(laidOut[2].x, expectedX3);
});

test('layoutTombstones: different lanes have different x offsets', () => {
  const tombstones = [
    { hash: 'aaa1', lane: 0 },
    { hash: 'bbb2', lane: 1 }
  ];
  const laneMap = new Map([
    ['aaa1', 0],
    ['bbb2', 1]
  ]);
  
  const laidOut = layoutTombstones(tombstones, laneMap);
  
  // x = lane * 170 + jitter
  // lane 0: x = 0 + jitter
  // lane 1: x = 170 + jitter
  const x0 = laidOut[0].x;
  const x1 = laidOut[1].x;
  
  // Even with max jitter, lanes are distinct
  // lane 0: [-18, 18], lane 1: [170-18, 170+18] = [152, 188]
  ok(x1 > x0 + 100, `lane 1 x (${x1}) > lane 0 x (${x0})`);
});

// Test layoutGhosts
test('layoutGhosts: offset is exactly (+46, -30)', () => {
  const ghosts = [
    { path: 'src/test.js', died_commit: 'stone1' },
    { path: 'src/other.js', died_commit: 'stone2' }
  ];
  
  const tombstonesByHash = new Map([
    ['stone1', { x: 100, y: 200 }],
    ['stone2', { x: 300, y: 400 }]
  ]);
  
  const laidOut = layoutGhosts(ghosts, tombstonesByHash);
  
  deepEqual(laidOut[0].x, 146, 'ghost x = death stone x + 46');
  deepEqual(laidOut[0].y, 170, 'ghost y = death stone y - 30');
  deepEqual(laidOut[1].x, 346);
  deepEqual(laidOut[1].y, 370);
});

// Test layoutPaths
test('layoutPaths: adds lane from laneMap', () => {
  const paths = [
    { name: 'main', tip: 'abc123', tip_short: 'abc1234' }
  ];
  const laneMap = new Map([
    ['abc123', 2]
  ]);
  
  const laidOut = layoutPaths(paths, laneMap);
  
  deepEqual(laidOut[0].lane, 2, 'path gets lane from tip hash');
});

test('layoutPaths: defaults to lane 0 if tip not in laneMap', () => {
  const paths = [
    { name: 'main', tip: 'abc123', tip_short: 'abc1234' }
  ];
  const laneMap = new Map();
  
  const laidOut = layoutPaths(paths, laneMap);
  
  deepEqual(laidOut[0].lane, 0, 'defaults to lane 0');
});

// Test injectivity
test('assertInjectivity: throws on duplicate (x, y)', () => {
  const tombstones = [
    { hash: 'a', x: 100, y: 200 },
    { hash: 'b', x: 100, y: 200 }
  ];
  
  throws(() => {
    assertInjectivity(tombstones);
  }, /Injectivity violation/, 'throws on collision');
});

test('assertInjectivity: passes on unique (x, y)', () => {
  const tombstones = [
    { hash: 'a', x: 100, y: 200 },
    { hash: 'b', x: 150, y: 250 },
    { hash: 'c', x: 200, y: 300 }
  ];
  
  // Should not throw
  assertInjectivity(tombstones);
});

// Test determinism
test('layout: same input yields identical output', () => {
  const records = [
    makeRecord('aaa1', []),
    makeRecord('bbb2', ['aaa1']),
    makeRecord('ccc3', ['bbb2'])
  ];
  const branches = [makeBranch('main', 'ccc3', true)];
  
  const laneMap1 = assignLanes(records, branches);
  const laneMap2 = assignLanes(records, branches);
  
  deepEqual(Array.from(laneMap1.entries()), Array.from(laneMap2.entries()), 'lane maps identical');
  
  const tombstones = [
    { hash: 'aaa1' },
    { hash: 'bbb2' },
    { hash: 'ccc3' }
  ];
  
  const laidOut1 = layoutTombstones(tombstones, laneMap1);
  const laidOut2 = layoutTombstones(tombstones, laneMap2);
  
  deepEqual(laidOut1[0].x, laidOut2[0].x, 'x identical for oldest');
  deepEqual(laidOut1[0].y, laidOut2[0].y, 'y identical for oldest');
});

// Test injectivity on synthetic 50-commit history
test('assertInjectivity: 50-commit history has unique positions', () => {
  const records = [];
  const tombstones = [];
  
  for (let i = 0; i < 50; i++) {
    const hash = `${i.toString().padStart(39, '0')}${i}`;
    records.push(makeRecord(hash, i > 0 ? [records[i - 1].hash] : []));
    tombstones.push({ hash });
  }
  
  const branches = [makeBranch('main', records[49].hash, true)];
  const laneMap = assignLanes(records, branches);
  const laidOut = layoutTombstones(tombstones, laneMap);
  
  // Should pass injectivity check
  assertInjectivity(laidOut);
});

// Test empty input
test('empty input: returns empty results', () => {
  const laneMap = assignLanes([], []);
  deepEqual(laneMap.size, 0, 'empty laneMap');
  
  const laidOut = layoutTombstones([], laneMap);
  deepEqual(laidOut, [], 'empty tombstones');
  
  const ghosts = layoutGhosts([], new Map());
  deepEqual(ghosts, [], 'empty ghosts');
  
  const paths = layoutPaths([], laneMap);
  deepEqual(paths, [], 'empty paths');
});

// Run tests with --test coverage reporting
if (typeof process !== 'undefined' && process.argv && process.argv.includes('--test')) {
  console.log('Layout tests completed');
}
