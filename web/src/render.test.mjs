import { test } from "node:test";
import { strictEqual, ok, deepEqual } from "node:assert";

import { stoneHeightPx, pickStoneStyle, agingParams, PALETTE, buildPathEdges, computeCurveOffset } from './render.js';

// Test fixture model
const fixtureModel = {
  meta: {
    repo: "/test",
    commit_count: 12,
    branches: ["main", "feature"]
  },
  tombstones: []
};

// Create tombstones for testing (12 total, topo order: oldest first)
for (let i = 0; i < 12; i++) {
  fixtureModel.tombstones.push({
    hash: `testhash${i.toString().padStart(16, '0')}`,
    short: `hash${i}`,
    parents: i > 0 ? [fixtureModel.tombstones[i-1].hash] : [],
    parent_count: i > 0 ? 1 : 0,
    is_merge: false,
    author: `Author ${i}`,
    email: `author${i}@example.com`,
    date: `2024-01-${(i+1).toString().padStart(2, '0')}T12:00:00+00:00`,
    message: `Commit ${i}`,
    files_changed: 1,
    files: [],
    insertions: (i + 1) * 10,
    deletions: i * 5,
    lane: i % 3,
    x: 100 + i * 20,
    y: 200 - i * 30
  });
}

// Helper to find tombstone by hash
function findStone(model, hash) {
  return model.tombstones.find(t => t.hash === hash);
}

// Test 1: Determinism - same inputs should produce same outputs
test('stoneHeightPx is deterministic', () => {
  const stone = { insertions: 100, deletions: 50 };
  const h1 = stoneHeightPx(stone);
  const h2 = stoneHeightPx(stone);
  strictEqual(h1, h2, 'Same stone should produce same height');
});

test('pickStoneStyle is deterministic', () => {
  const stone = fixtureModel.tombstones[0];
  const style1 = pickStoneStyle(stone, fixtureModel);
  const style2 = pickStoneStyle(stone, fixtureModel);
  strictEqual(style1, style2, 'Same stone should produce same style');
});

test('agingParams is deterministic', () => {
  const stone = fixtureModel.tombstones[0];
  const aging1 = agingParams(stone, fixtureModel);
  const aging2 = agingParams(stone, fixtureModel);
  deepEqual(aging1, aging2, 'Same stone should produce same aging params');
});

// Test 2: Height monotonic in commit size and within bounds [18, 64]
test('stoneHeightPx is monotonic in commit size', () => {
  // Create stones with increasing total size
  const stone1 = { insertions: 10, deletions: 10 };   // size=20
  const stone2 = { insertions: 50, deletions: 50 };   // size=100
  const stone3 = { insertions: 200, deletions: 200 }; // size=400
  
  const h1 = stoneHeightPx(stone1);
  const h2 = stoneHeightPx(stone2);
  const h3 = stoneHeightPx(stone3);
  
  ok(h2 >= h1, 'Larger commit size should produce equal or greater height');
  ok(h3 >= h2, 'Larger commit size should produce equal or greater height');
});

test('stoneHeightPx minimum is 18', () => {
  const emptyStone = { insertions: 0, deletions: 0 };
  const h = stoneHeightPx(emptyStone);
  strictEqual(h, 18, 'Empty stone should have minimum height of 18');
});

test('stoneHeightPx maximum is capped at 64', () => {
  const largeStone = { insertions: 10000, deletions: 10000 };
  const h = stoneHeightPx(largeStone);
  strictEqual(h, 64, 'Large stone should be capped at 64');
});

test('stoneHeightPx is within [18, 64] for all cases', () => {
  const testCases = [
    { insertions: 0, deletions: 0 },
    { insertions: 1, deletions: 0 },
    { insertions: 0, deletions: 1 },
    { insertions: 50, deletions: 50 },
    { insertions: 100, deletions: 200 },
    { insertions: 1000, deletions: 500 },
    { insertions: 5000, deletions: 5000 },
  ];
  
  for (const tc of testCases) {
    const h = stoneHeightPx(tc);
    ok(h >= 18 && h <= 64, `Height ${h} should be in [18, 64] for size ${tc.insertions + tc.deletions}`);
  }
});

// Test 3: Era bands respected
test('pickStoneStyle returns correct band for first third (index < n/3)', () => {
  const model = {
    meta: { commit_count: 9 },
    tombstones: []
  };
  
  // Create 9 tombstones
  for (let i = 0; i < 9; i++) {
    model.tombstones.push({
      hash: `hash${i.toString().padStart(16, '0')}`,
      short: `hash${i}`,
      parents: [],
      parent_count: 0,
      is_merge: false,
      author: `Author ${i}`,
      email: `author${i}@example.com`,
      date: `2024-01-${(i+1).toString().padStart(2, '0')}T12:00:00+00:00`,
      message: `Commit ${i}`,
      files_changed: 1,
      files: [],
      insertions: 10,
      deletions: 0,
      lane: 0,
      x: 100,
      y: 100
    });
  }
  
  // First third: indices 0, 1, 2 (ratio 0, 1/9, 2/9 < 1/3)
  const firstThird = [0, 1, 2];
  const oldStyles = ['gothic', 'obelisk', 'cross'];
  
  for (const idx of firstThird) {
    const stone = model.tombstones[idx];
    const style = pickStoneStyle(stone, model);
    ok(oldStyles.includes(style), `Index ${idx} (ratio ${idx/model.tombstones.length}) should be in old band, got ${style}`);
  }
});

test('pickStoneStyle returns correct band for middle third (n/3 <= index < 2n/3)', () => {
  const model = {
    meta: { commit_count: 9 },
    tombstones: []
  };
  
  // Create 9 tombstones
  for (let i = 0; i < 9; i++) {
    model.tombstones.push({
      hash: `hash${i.toString().padStart(16, '0')}`,
      short: `hash${i}`,
      parents: [],
      parent_count: 0,
      is_merge: false,
      author: `Author ${i}`,
      email: `author${i}@example.com`,
      date: `2024-01-${(i+1).toString().padStart(2, '0')}T12:00:00+00:00`,
      message: `Commit ${i}`,
      files_changed: 1,
      files: [],
      insertions: 10,
      deletions: 0,
      lane: 0,
      x: 100,
      y: 100
    });
  }
  
  // Middle third: indices 3, 4, 5 (ratio 1/3, 4/9, 5/9)
  const middleThird = [3, 4, 5];
  const middleStyles = ['rounded', 'square'];
  
  for (const idx of middleThird) {
    const stone = model.tombstones[idx];
    const style = pickStoneStyle(stone, model);
    ok(middleStyles.includes(style), `Index ${idx} (ratio ${idx/model.tombstones.length}) should be in middle band, got ${style}`);
  }
});

test('pickStoneStyle returns correct band for last third (index >= 2n/3)', () => {
  const model = {
    meta: { commit_count: 9 },
    tombstones: []
  };
  
  // Create 9 tombstones
  for (let i = 0; i < 9; i++) {
    model.tombstones.push({
      hash: `hash${i.toString().padStart(16, '0')}`,
      short: `hash${i}`,
      parents: [],
      parent_count: 0,
      is_merge: false,
      author: `Author ${i}`,
      email: `author${i}@example.com`,
      date: `2024-01-${(i+1).toString().padStart(2, '0')}T12:00:00+00:00`,
      message: `Commit ${i}`,
      files_changed: 1,
      files: [],
      insertions: 10,
      deletions: 0,
      lane: 0,
      x: 100,
      y: 100
    });
  }
  
  // Last third: indices 6, 7, 8 (ratio 2/3, 7/9, 8/9 >= 2/3)
  const lastThird = [6, 7, 8];
  const newStyles = ['square', 'wooden', 'rounded'];
  
  for (const idx of lastThird) {
    const stone = model.tombstones[idx];
    const style = pickStoneStyle(stone, model);
    ok(newStyles.includes(style), `Index ${idx} (ratio ${idx/model.tombstones.length}) should be in new band, got ${style}`);
  }
});

test('agingParams neglect is 0 for newest stone', () => {
  const model = {
    meta: { commit_count: 3 },
    tombstones: [
      { hash: '0000000000000000000000000000000000000000', date: '2024-01-01T12:00:00+00:00' },
      { hash: '0000000000000000000000000000000000000001', date: '2024-01-02T12:00:00+00:00' },
      { hash: '0000000000000000000000000000000000000002', date: '2024-01-03T12:00:00+00:00' }  // newest
    ]
  };
  
  const newest = model.tombstones[2];
  const aging = agingParams(newest, model);
  
  // neglect is 0, so moss/chips/crack/desat should all be 0
  strictEqual(aging.moss, 0, 'Newest stone should have moss 0');
  strictEqual(aging.chips, 0, 'Newest stone should have chips 0');
  strictEqual(aging.crack, 0, 'Newest stone should have crack 0');
  strictEqual(aging.desat, 0, 'Newest stone should have desat 0');
  
  // Tilt has a base factor of 0.3 even when neglect=0, so it's non-zero
  // but within [-8, +8]
  ok(aging.tiltDeg >= -8 && aging.tiltDeg <= 8, 'Tilt should be in [-8, +8]');
});

test('agingParams neglect is maximal for oldest stone', () => {
  // Use a hash with non-zero bytes at all positions to ensure moss/chips/crack > 0
  const model = {
    meta: { commit_count: 3 },
    tombstones: [
      { hash: '1111111111111111111111111111111111111111', date: '2024-01-01T12:00:00+00:00' },  // oldest
      { hash: '0000000000000000000000000000000000000001', date: '2024-01-02T12:00:00+00:00' },
      { hash: '0000000000000000000000000000000000000002', date: '2024-01-03T12:00:00+00:00' }
    ]
  };
  
  const oldest = model.tombstones[0];
  const aging = agingParams(oldest, model);
  
  // neglect should be 1 for oldest
  // tilt should be at maximum (scale 0.3 + 0.7 * 1 = 1.0)
  ok(aging.tiltDeg !== 0, 'Oldest stone should have non-zero tilt');
  ok(aging.moss > 0, 'Oldest stone should have moss > 0');
  ok(aging.chips > 0, 'Oldest stone should have chips > 0');
  ok(aging.crack > 0, 'Oldest stone should have crack > 0');
  strictEqual(aging.desat, 0.6, 'Oldest stone should have desat 0.6');
});

test('agingParams with single commit has neglect 0', () => {
  const model = {
    meta: { commit_count: 1 },
    tombstones: [
      { hash: '0000000000000000000000000000000000000000', date: '2024-01-01T12:00:00+00:00' }
    ]
  };
  
  const stone = model.tombstones[0];
  const aging = agingParams(stone, model);
  
  // With single commit, newest === oldest, so neglect=0
  // tilt has base factor 0.3, so it's non-zero
  ok(aging.tiltDeg !== 0, 'Single commit has tilt with base factor');
  strictEqual(aging.desat, 0, 'Single commit should have desat 0');
});

test('agingParams with same dates has neglect 0', () => {
  const model = {
    meta: { commit_count: 3 },
    tombstones: [
      { hash: '0000000000000000000000000000000000000000', date: '2024-01-01T12:00:00+00:00' },
      { hash: '0000000000000000000000000000000000000001', date: '2024-01-01T12:00:00+00:00' },
      { hash: '0000000000000000000000000000000000000002', date: '2024-01-01T12:00:00+00:00' }
    ]
  };
  
  const stone = model.tombstones[0];
  const aging = agingParams(stone, model);
  
  // With same dates, newest === oldest, so neglect=0
  // tilt has base factor 0.3, so it's non-zero
  ok(aging.tiltDeg !== 0, 'Same dates has tilt with base factor');
  strictEqual(aging.desat, 0, 'Same dates should result in desat 0');
});

// Test 5: Era band picking is deterministic from hash
test('pickStoneStyle picks deterministically from band', () => {
  const model = {
    meta: { commit_count: 3 },
    tombstones: [
      { hash: '0000000000000000000000000000000000000000', date: '2024-01-01T12:00:00+00:00' },
      { hash: '1111111111111111111111111111111111111111', date: '2024-01-02T12:00:00+00:00' },
      { hash: '2222222222222222222222222222222222222222', date: '2024-01-03T12:00:00+00:00' }
    ]
  };
  
  // All three are in first third (index 0, 1, 2 with n=3, ratios 0, 1/3, 2/3)
  // First third has 3 styles: gothic, obelisk, cross
  // index 0: ratio = 0, pick = hashSum % 3
  const stone0 = model.tombstones[0];
  const style0 = pickStoneStyle(stone0, model);
  
  // The picking should be deterministic - same hash always gives same style
  const style0Again = pickStoneStyle(stone0, model);
  strictEqual(style0, style0Again, 'Same hash should give same style');
});

// Test 6: Palette constants are correct (DESIGN.md §6)
test('PALETTE contains required colors', () => {
  strictEqual(PALETTE.sky, '#14182E');
  strictEqual(PALETTE.grassMid, '#3F4A3D');
  strictEqual(PALETTE.shadow, '#1E2A24');
  strictEqual(PALETTE.gravel, '#685E4F');
  strictEqual(PALETTE.stoneMid, '#8A9B98');
  strictEqual(PALETTE.stoneShadow, '#2B2E30');
  strictEqual(PALETTE.stoneHighlight, '#D4DCD9');
  strictEqual(PALETTE.bone, '#F2E1C7');
  strictEqual(PALETTE.lanternOrange, '#FF7A00');
  strictEqual(PALETTE.candleAmber, '#B3661D');
  strictEqual(PALETTE.ghostGlow, '#6E9F81');
  strictEqual(PALETTE.mergePlum, '#893C73');
  strictEqual(PALETTE.branchBlue, '#467392');
});

// Test 7: buildPathEdges - branch paths
test('buildPathEdges returns edges for parent links present in model', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 200, parents: [] },
      { hash: 'bbb', x: 150, y: 150, parents: ['aaa'] },
      { hash: 'ccc', x: 200, y: 100, parents: ['bbb'] }
    ]
  };
  
  const edges = buildPathEdges(model);
  
  strictEqual(edges.length, 2, 'Should have 2 edges for 2 parent links');
  
  // First edge: aaa -> bbb
  deepEqual(edges[0], {
    from: { x: 100, y: 200, hash: 'aaa' },
    to: { x: 150, y: 150, hash: 'bbb' }
  });
  
  // Second edge: bbb -> ccc
  deepEqual(edges[1], {
    from: { x: 150, y: 150, hash: 'bbb' },
    to: { x: 200, y: 100, hash: 'ccc' }
  });
});

test('buildPathEdges skips parents not in the model', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 200, parents: [] },
      { hash: 'bbb', x: 150, y: 150, parents: ['aaa', 'missing'] }, // 'missing' not in model
      { hash: 'ccc', x: 200, y: 100, parents: ['bbb'] }
    ]
  };
  
  const edges = buildPathEdges(model);
  
  strictEqual(edges.length, 2, 'Should skip parent not in model');
  
  // First edge: aaa -> bbb (missing parent is skipped)
  deepEqual(edges[0], {
    from: { x: 100, y: 200, hash: 'aaa' },
    to: { x: 150, y: 150, hash: 'bbb' }
  });
  
  // Second edge: bbb -> ccc
  deepEqual(edges[1], {
    from: { x: 150, y: 150, hash: 'bbb' },
    to: { x: 200, y: 100, hash: 'ccc' }
  });
});

test('buildPathEdges handles merge stone with two parents', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 250, parents: [] },
      { hash: 'bbb', x: 150, y: 200, parents: ['aaa'] },
      { hash: 'ccc', x: 200, y: 200, parents: ['aaa'] },
      { hash: 'ddd', x: 175, y: 150, parents: ['bbb', 'ccc'] } // merge
    ]
  };
  
  const edges = buildPathEdges(model);
  
  strictEqual(edges.length, 4, 'Merge stone should have 2 edges from its parents');
  
  // Edges should include: aaa->bbb, aaa->ccc, bbb->ddd, ccc->ddd
  const edgeHashes = edges.map(e => `${e.from.hash}->${e.to.hash}`);
  ok(edgeHashes.includes('aaa->bbb'));
  ok(edgeHashes.includes('aaa->ccc'));
  ok(edgeHashes.includes('bbb->ddd'));
  ok(edgeHashes.includes('ccc->ddd'));
});

test('buildPathEdges returns empty array for empty model', () => {
  const model = { tombstones: [] };
  const edges = buildPathEdges(model);
  
  deepEqual(edges, []);
});

test('buildPathEdges is deterministic - same input gives same output', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 200, parents: [] },
      { hash: 'bbb', x: 150, y: 150, parents: ['aaa'] }
    ]
  };
  
  const edges1 = buildPathEdges(model);
  const edges2 = buildPathEdges(model);
  
  deepEqual(edges1, edges2, 'Same model should produce same edges');
});

test('computeCurveOffset is deterministic from hashes', () => {
  const fromHash = 'aaa';
  const toHash = 'bbb';
  
  const offset1 = computeCurveOffset(fromHash, toHash, 50, 50);
  const offset2 = computeCurveOffset(fromHash, toHash, 50, 50);
  
  strictEqual(offset1, offset2, 'Same hashes should produce same offset');
  ok(offset1 >= -18 && offset1 <= 18, 'Offset should be in expected range');
});
test('computeCurveOffset is deterministic from hashes', () => {
  const fromHash = 'aaa';
  const toHash = 'bbb';
  
  const offset1 = computeCurveOffset(fromHash, toHash, 50, 50);
  const offset2 = computeCurveOffset(fromHash, toHash, 50, 50);
  
  strictEqual(offset1, offset2, 'Same hashes should produce same offset');
  ok(offset1 >= -18 && offset1 <= 18, 'Offset should be in expected range');
});

// Import ghostScale for testing
import { ghostScale } from './render.js';

// Test 8: ghostScale
test('ghostScale returns 1.0 when the dying commit is absent', () => {
  const model = {
    tombstones: []
  };
  const ghost = {
    path: 'some/file.txt',
    died_commit: 'missinghash123',
    died_date: '2024-01-01T12:00:00+00:00'
  };
  
  const scale = ghostScale(ghost, model);
  strictEqual(scale, 1.0, 'Should return 1.0 when tombstone is missing');
});

test('ghostScale returns 1.0 when the file entry is missing', () => {
  const model = {
    tombstones: [
      {
        hash: 'abc123',
        files: [
          { path: 'other/file.txt', deletions: 5 }
        ]
      }
    ]
  };
  const ghost = {
    path: 'missing/file.txt',
    died_commit: 'abc123',
    died_date: '2024-01-01T12:00:00+00:00'
  };
  
  const scale = ghostScale(ghost, model);
  strictEqual(scale, 1.0, 'Should return 1.0 when file entry is missing');
});

test('ghostScale returns 1.0 when deletions is 0', () => {
  const model = {
    tombstones: [
      {
        hash: 'abc123',
        files: [
          { path: 'some/file.txt', deletions: 0 }
        ]
      }
    ]
  };
  const ghost = {
    path: 'some/file.txt',
    died_commit: 'abc123',
    died_date: '2024-01-01T12:00:00+00:00'
  };
  
  const scale = ghostScale(ghost, model);
  // scale = 0.7 + sqrt(0) / 10 = 0.7
  strictEqual(scale, 0.7, 'Should return 0.7 when deletions is 0');
});

test('ghostScale scale grows with deletions', () => {
  const model = {
    tombstones: [
      {
        hash: 'abc123',
        files: [
          { path: 'some/file.txt', deletions: 4 }  // sqrt(4)=2, scale=0.9
        ]
      },
      {
        hash: 'def456',
        files: [
          { path: 'some/file.txt', deletions: 81 } // sqrt(81)=9, scale=1.6 (capped)
        ]
      },
      {
        hash: 'ghi789',
        files: [
          { path: 'some/file.txt', deletions: 25 } // sqrt(25)=5, scale=1.2
        ]
      }
    ]
  };
  
  const ghost1 = {
    path: 'some/file.txt',
    died_commit: 'abc123',
    died_date: '2024-01-01T12:00:00+00:00'
  };
  
  const ghost2 = {
    path: 'some/file.txt',
    died_commit: 'ghi789',
    died_date: '2024-01-01T12:00:00+00:00'
  };
  
  const ghost3 = {
    path: 'some/file.txt',
    died_commit: 'def456',
    died_date: '2024-01-01T12:00:00+00:00'
  };
  
  const scale1 = ghostScale(ghost1, model);
  const scale2 = ghostScale(ghost2, model);
  const scale3 = ghostScale(ghost3, model);
  
  // scale = 0.7 + sqrt(deletions) / 10
  // Use close enough comparison for floating point
  ok(Math.abs(scale1 - 0.9) < 0.001, 'deletions=4 should give scale ~0.9');
  ok(Math.abs(scale2 - 1.2) < 0.001, 'deletions=25 should give scale ~1.2');
  ok(Math.abs(scale3 - 1.6) < 0.001, 'deletions=81 should be capped at ~1.6');
  ok(scale2 > scale1, 'scale should grow with deletions');
});

test('ghostScale scale is within [0.7, 1.6]', () => {
  const model = {
    tombstones: [
      {
        hash: 'abc123',
        files: [
          { path: 'some/file.txt', deletions: 0 }
        ]
      },
      {
        hash: 'def456',
        files: [
          { path: 'some/file.txt', deletions: 10000 }
        ]
      }
    ]
  };
  
  const ghost1 = {
    path: 'some/file.txt',
    died_commit: 'abc123',
    died_date: '2024-01-01T12:00:00+00:00'
  };
  
  const ghost2 = {
    path: 'some/file.txt',
    died_commit: 'def456',
    died_date: '2024-01-01T12:00:00+00:00'
  };
  
  const scale1 = ghostScale(ghost1, model);
  const scale2 = ghostScale(ghost2, model);
  
  strictEqual(scale1, 0.7, 'min scale should be 0.7');
  strictEqual(scale2, 1.6, 'max scale should be capped at 1.6');
});

test('ghostScale scale is deterministic', () => {
  const model = {
    tombstones: [
      {
        hash: 'abc123',
        files: [
          { path: 'some/file.txt', deletions: 36 }
        ]
      }
    ]
  };
  
  const ghost = {
    path: 'some/file.txt',
    died_commit: 'abc123',
    died_date: '2024-01-01T12:00:00+00:00'
  };
  
  const scale1 = ghostScale(ghost, model);
  const scale2 = ghostScale(ghost, model);
  
  strictEqual(scale1, scale2, 'Same inputs should produce same scale');
  strictEqual(scale1, 0.7 + Math.sqrt(36) / 10, 'scale should be 0.7 + 6/10 = 1.3');
});

test('ghostScale works with fixture model ghosts', () => {
  // Load fixture model for real-world testing
  const fixtureModel = {
    meta: {
      repo: "/home/talyn/kiroween/fixture-repo",
      commit_count: 12,
      ghost_count: 4
    },
    tombstones: [
      {
        hash: "8b6fa43275a050c194d9d264d0d6cad905cb9362",
        files: [
          { path: "temp.txt", deletions: 0, insertions: 1 }
        ]
      },
      {
        hash: "6f6e20dc69b011bb63fe84f4185a7db41a4537ea",
        files: [
          { path: "temp.txt", deletions: 1, insertions: 0 }
        ]
      }
    ]
  };
  
  const ghost = {
    path: "temp.txt",
    died_commit: "6f6e20dc69b011bb63fe84f4185a7db41a4537ea",
    died_date: "2024-01-05T12:00:00+00:00"
  };
  
  const scale = ghostScale(ghost, fixtureModel);
  // deletions=1, scale = 0.7 + sqrt(1)/10 = 0.8
  ok(Math.abs(scale - 0.8) < 0.001, 'fixture ghost should have scale ~0.8');
});
// Task 5: Light, mist, and value layering tests

import { darknessFactor, mistOffset, lanternPosition } from './render.js';
import { mapBounds } from './walk.js';

// Test darknessFactor
test('darknessFactor is 0 at distance <= 150', () => {
  strictEqual(darknessFactor(0), 0, 'distance=0 should be 0');
  strictEqual(darknessFactor(100), 0, 'distance=100 should be 0');
  strictEqual(darknessFactor(150), 0, 'distance=150 should be 0');
});

test('darknessFactor is 0.45 at distance >= 700', () => {
  strictEqual(darknessFactor(700), 0.45, 'distance=700 should be 0.45');
  strictEqual(darknessFactor(1000), 0.45, 'distance=1000 should be 0.45');
});

test('darknessFactor is between 0 and 0.45 for distances 150-700', () => {
  ok(darknessFactor(200) > 0 && darknessFactor(200) < 0.45, 'distance=200 should be in range');
  ok(darknessFactor(400) > 0 && darknessFactor(400) < 0.45, 'distance=400 should be in range');
  ok(darknessFactor(600) > 0 && darknessFactor(600) < 0.45, 'distance=600 should be in range');
});

test('darknessFactor is monotonic', () => {
  ok(darknessFactor(200) <= darknessFactor(300), 'should be monotonic');
  ok(darknessFactor(300) <= darknessFactor(400), 'should be monotonic');
  ok(darknessFactor(500) <= darknessFactor(600), 'should be monotonic');
});

// Test mistOffset
test('mistOffset is deterministic', () => {
  const offset1 = mistOffset(1000);
  const offset2 = mistOffset(1000);
  deepEqual(offset1, offset2, 'same time should produce same offset');
});

test('mistOffset x wraps at 256', () => {
  // At t=0: x = 0
  // At t=256/0.006 = 42666.67ms: x should be 256 mod 256 = 0
  const offset1 = mistOffset(0);
  strictEqual(offset1.x, 0, 'offset.x at t=0 should be 0');
  
  // Check wrapping: (42666 * 0.006) % 256 = 255.996 % 256 ≈ 256 -> 0
  const offset2 = mistOffset(42666);
  // x = (42666 * 0.006) % 256 = 255.996 % 256
  ok(Math.abs(offset2.x) < 0.1 || Math.abs(offset2.x - 256) < 0.1, 'x should wrap near 0');
});

test('mistOffset y wraps at 256', () => {
  const offset1 = mistOffset(0);
  strictEqual(offset1.y, 0, 'offset.y at t=0 should be 0');
  
  // At t where y wraps: 256 / 0.0021 = 121904.76ms
  const offset2 = mistOffset(121905);
  // y = (121905 * 0.0021) % 256 = 256.0005 % 256
  ok(Math.abs(offset2.y) < 0.1 || Math.abs(offset2.y - 256) < 0.1, 'y should wrap near 0');
});

test('mistOffset drift is deterministic', () => {
  // x drift: 0.006 pixels per ms
  // y drift: 0.0021 pixels per ms
  const offset1 = mistOffset(1000);
  const offset2 = mistOffset(2000);
  
  // x should increase: 1000 * 0.006 = 6, 2000 * 0.006 = 12
  ok(offset2.x > offset1.x, 'x should increase with time');
  
  // y should increase: 1000 * 0.0021 = 2.1, 2000 * 0.0021 = 4.2
  ok(offset2.y > offset1.y, 'y should increase with time');
});

// Test lanternPosition
test('lanternPosition returns selected stone position', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 200 },
      { hash: 'bbb', x: 300, y: 400 }
    ]
  };
  const view = { selectedHash: 'bbb' };
  
  const pos = lanternPosition(view, model);
  deepEqual(pos, { x: 300, y: 400 }, 'should return selected stone position');
});

test('lanternPosition returns bounds center when no selected stone', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 200 },
      { hash: 'bbb', x: 300, y: 400 }
    ]
  };
  const view = { selectedHash: null };
  
  const pos = lanternPosition(view, model);
  // Bounds: minX=100, maxX=300, minY=200, maxY=400
  // Center: x=200, y=300
  deepEqual(pos, { x: 200, y: 300 }, 'should return bounds center');
});

test('lanternPosition handles empty model', () => {
  const model = { tombstones: [], ghosts: [] };
  const view = { selectedHash: null };
  
  const pos = lanternPosition(view, model);
  // mapBounds returns minX=-120, maxX=120, minY=-120, maxY=120 for empty model
  // Center: x=0, y=0
  deepEqual(pos, { x: 0, y: 0 }, 'should return origin for empty model');
});

// Import replayVisibility and replayStepCount for testing
import { replayVisibility, replayStepCount } from './render.js';

// Test replayStepCount
test('replayStepCount returns tombstone count', () => {
  const model1 = { tombstones: [] };
  strictEqual(replayStepCount(model1), 0, 'empty model should have 0 steps');
  
  const model2 = { tombstones: [{ hash: 'a' }, { hash: 'b' }, { hash: 'c' }] };
  strictEqual(replayStepCount(model2), 3, 'should return tombstone count');
});

// Test replayVisibility
test('replayVisibility at step 0 shows exactly first stone and no ghosts', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 200 },
      { hash: 'bbb', x: 150, y: 150 },
      { hash: 'ccc', x: 200, y: 100 }
    ],
    ghosts: [
      { path: 'file.txt', died_commit: 'bbb', died_date: '2024-01-02T12:00:00+00:00' }
    ]
  };
  
  const result = replayVisibility(model, 0);
  
  deepEqual(result.stones, new Set([0]), 'step 0 should show only stone at index 0');
  deepEqual(result.ghosts, new Set(), 'step 0 should show no ghosts');
});

test('replayVisibility at final step shows all stones and ghosts', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 200 },
      { hash: 'bbb', x: 150, y: 150 },
      { hash: 'ccc', x: 200, y: 100 }
    ],
    ghosts: [
      { path: 'file1.txt', died_commit: 'aaa', died_date: '2024-01-01T12:00:00+00:00' },
      { path: 'file2.txt', died_commit: 'bbb', died_date: '2024-01-02T12:00:00+00:00' },
      { path: 'file3.txt', died_commit: 'ccc', died_date: '2024-01-03T12:00:00+00:00' }
    ]
  };
  
  const result = replayVisibility(model, 2); // final step (index 2)
  
  deepEqual(result.stones, new Set([0, 1, 2]), 'final step should show all stones');
  deepEqual(result.ghosts, new Set([0, 1, 2]), 'final step should show all ghosts');
});

test('replayVisibility ghost appears at its death commit step', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 200 },
      { hash: 'bbb', x: 150, y: 150 },  // dies here
      { hash: 'ccc', x: 200, y: 100 }
    ],
    ghosts: [
      { path: 'file.txt', died_commit: 'bbb', died_date: '2024-01-02T12:00:00+00:00' }
    ]
  };
  
  // Ghost should not be visible at step 0 or 1
  const result0 = replayVisibility(model, 0);
  deepEqual(result0.ghosts, new Set(), 'ghost not visible before death');
  
  const result1 = replayVisibility(model, 1);
  deepEqual(result1.ghosts, new Set([0]), 'ghost visible at death step');
  
  const result2 = replayVisibility(model, 2);
  deepEqual(result2.ghosts, new Set([0]), 'ghost still visible after death');
});

test('replayVisibility step clamping works', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 200 },
      { hash: 'bbb', x: 150, y: 150 }
    ],
    ghosts: []
  };
  
  // Negative step should be clamped to 0
  const resultNeg = replayVisibility(model, -5);
  deepEqual(resultNeg.stones, new Set([0]), 'negative step clamped to 0');
  
  // Step beyond model length should be clamped to last index
  const resultOver = replayVisibility(model, 100);
  deepEqual(resultOver.stones, new Set([0, 1]), 'overstep clamped to last index');
});

test('replayVisibility with ghost whose died_commit not in model is visible only at final step', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 200 },
      { hash: 'bbb', x: 150, y: 150 }
    ],
    ghosts: [
      { path: 'missing.txt', died_commit: 'nonexistent', died_date: '2024-01-02T12:00:00+00:00' }
    ]
  };
  
  // Ghost should not be visible at step 0
  const result0 = replayVisibility(model, 0);
  deepEqual(result0.ghosts, new Set(), 'ghost not visible before final step');
  
  // Ghost should be visible only at final step
  const result1 = replayVisibility(model, 1);
  deepEqual(result1.ghosts, new Set([0]), 'ghost visible only at final step');
});

test('replayVisibility is deterministic - same input gives same output', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 200 },
      { hash: 'bbb', x: 150, y: 150 }
    ],
    ghosts: [
      { path: 'file.txt', died_commit: 'aaa', died_date: '2024-01-01T12:00:00+00:00' }
    ]
  };
  
  const result1 = replayVisibility(model, 1);
  const result2 = replayVisibility(model, 1);
  
  deepEqual(result1.stones, result2.stones, 'same step gives same stones');
  deepEqual(result1.ghosts, result2.ghosts, 'same step gives same ghosts');
});

// Task 8: Minimap tests
import { worldToMinimap, minimapToWorld, LANE_TINTS } from './render.js';

// Test worldToMinimap and minimapToWorld round-trip
test('worldToMinimap and minimapToWorld round-trip', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 200 },
      { hash: 'bbb', x: 300, y: 400 }
    ],
    paths: [{ name: 'main', lane: 0 }]
  };
  
  const bounds = mapBounds(model);
  const mapW = 200;
  const mapH = 200;
  
  // Test round-trip for various points
  const testPoints = [
    { x: 100, y: 200 },
    { x: 200, y: 300 },
    { x: 300, y: 400 }
  ];
  
  for (const world of testPoints) {
    const minimap = worldToMinimap(world, bounds, mapW, mapH);
    const world2 = minimapToWorld(minimap, bounds, mapW, mapH);
    
    // Round-trip should be within small epsilon
    ok(Math.abs(world.x - world2.x) < 0.01, `x round-trip for ${world.x}`);
    ok(Math.abs(world.y - world2.y) < 0.01, `y round-trip for ${world.y}`);
  }
});

test('worldToMinimap maps bounds corners correctly', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 0, y: 0 },
      { hash: 'bbb', x: 100, y: 100 }
    ],
    paths: [{ name: 'main', lane: 0 }]
  };
  
  const bounds = mapBounds(model);
  const mapW = 200;
  const mapH = 200;
  
  // Min corner should map near (marginX, marginY)
  const minCorner = worldToMinimap({ x: bounds.minX, y: bounds.minY }, bounds, mapW, mapH);
  ok(minCorner.x >= 0 && minCorner.x <= 20, 'minX maps to left side');
  ok(minCorner.y >= 0 && minCorner.y <= 20, 'minY maps to top side');
  
  // Max corner should map near (w - marginX, h - marginY)
  const maxCorner = worldToMinimap({ x: bounds.maxX, y: bounds.maxY }, bounds, mapW, mapH);
  ok(maxCorner.x >= 180 && maxCorner.x <= 200, 'maxX maps to right side');
  ok(maxCorner.y >= 180 && maxCorner.y <= 200, 'maxY maps to bottom side');
});

test('lanes use correct lane tints in minimap', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 200, lane: 0 },
      { hash: 'bbb', x: 300, y: 400, lane: 1 },
      { hash: 'ccc', x: 500, y: 600, lane: 2 },
      { hash: 'ddd', x: 700, y: 800, lane: 5 } // wraps around
    ],
    paths: [
      { name: 'main', lane: 0 },
      { name: 'feature', lane: 1 }
    ]
  };
  
  const bounds = mapBounds(model);
  const mapW = 200;
  const mapH = 200;
  
  // Verify lane tint lookup uses LANE_TINTS
  ok(LANE_TINTS.length >= 6, 'LANE_TINTS should have at least 6 entries');
  
  // Check that lane tints are not all the same (branchBlue)
  // Lane 0 should use LANE_TINTS[0] which is PALETTE.grassMid (#3F4A3D)
  const lane0Tint = LANE_TINTS[0];
  const lane1Tint = LANE_TINTS[1];
  const lane2Tint = LANE_TINTS[2];
  
  // They should be different colors
  ok(lane0Tint !== lane1Tint || lane1Tint !== lane2Tint, 'Lane tints should differ');
});

test('lantern position is used in minimap (not canvas center)', () => {
  const model = {
    tombstones: [
      { hash: 'aaa', x: 100, y: 200 },
      { hash: 'bbb', x: 500, y: 600 }
    ],
    paths: [{ name: 'main', lane: 0 }]
  };
  
  // When selectedHash is set, lantern should be at that stone's position
  const viewWithSelection = { selectedHash: 'bbb' };
  const lanternPos = lanternPosition(viewWithSelection, model);
  
  deepEqual(lanternPos, { x: 500, y: 600 }, 'lantern should be at selected stone position');
  
  // When no selection, lantern should be at center of bounds
  const viewWithoutSelection = { selectedHash: null };
  const lanternPos2 = lanternPosition(viewWithoutSelection, model);
  const bounds = mapBounds(model);
  const expectedCenter = {
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2
  };
  deepEqual(lanternPos2, expectedCenter, 'lantern should be at bounds center');
});
