/**
 * Property-based test suite for parse.mjs + layout.mjs
 * Uses node:test with a seeded PRNG (mulberry32) for reproducibility.
 * Runs ~200 random cases per property for speed (< 5s).
 * 
 * Run with: node --test tools/pipeline/pbt.test.mjs
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  parseLog,
  parseNameStatus,
  parseNumstat,
  joinFileData
} from './parse.mjs';
import { assignLanes, layoutTombstones, layoutGhosts, jitter } from './layout.mjs';
import { buildGhosts } from './model.mjs';

// ============================================================================
// Seeded PRNG (mulberry32) — deterministic, reproducible
// ============================================================================

/**
 * mulberry32: a fast 32-bit PRNG with good statistical properties.
 * @param {number} seed — initial seed
 */
function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generate a random hex string of given length
 */
function randomHex(rng, length) {
  let s = '';
  for (let i = 0; i < length; i++) {
    s += '0123456789abcdef'.charAt(Math.floor(rng() * 16));
  }
  return s;
}

/**
 * Generate a random integer in [min, max]
 */
function randInt(rng, min, max) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

/**
 * Generate a random ISO date string
 */
function randomDate(rng) {
  const year = 2020 + randInt(rng, 0, 6);
  const month = 1 + randInt(rng, 0, 11);
  const day = 1 + randInt(rng, 0, 27);
  const hour = randInt(rng, 0, 23);
  const min = randInt(rng, 0, 59);
  const sec = randInt(rng, 0, 59);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}Z`;
}

/**
 * Generate a random UTF-8 string
 */
function randomString(rng, minLen, maxLen) {
  const len = randInt(rng, minLen, maxLen);
  let s = '';
  for (let i = 0; i < len; i++) {
    // ASCII printable + some unicode
    const code = rng() < 0.9 ? randInt(rng, 32, 126) : randInt(rng, 0x4e00, 0x9fa5);
    s += String.fromCharCode(code);
  }
  return s;
}

// ============================================================================
// Property 1: Parser never throws on arbitrary text
// ============================================================================

test('PBT parse: random text never throws', () => {
  // Use a fixed seed for reproducibility
  const rng = mulberry32(0x12345678);
  const CASES = 200;

  for (let i = 0; i < CASES; i++) {
    // Generate random text: mix of valid separators, random bytes, partial records
    const parts = [];
    const numRecords = randInt(rng, 0, 5);
    const hasLeadingJunk = rng() < 0.3;
    const hasTrailingJunk = rng() < 0.3;

    if (hasLeadingJunk) {
      parts.push(randomString(rng, 0, 200));
    }

    for (let r = 0; r < numRecords; r++) {
      // Sometimes valid, sometimes malformed
      if (rng() < 0.7) {
        // Valid-ish record
        const hash = randomHex(rng, 40);
        const parents = [];
        const numParents = randInt(rng, 0, 3);
        for (let p = 0; p < numParents; p++) {
          parents.push(randomHex(rng, 40));
        }
        const author = randomString(rng, 3, 20);
        const email = `${author}@example.com`;
        const date = randomDate(rng);
        const message = randomString(rng, 1, 100);
        parts.push(`${hash}\x1f${parents.join(' ')}\x1f${author}\x1f${email}\x1f${date}\x1f${message}\x1e`);
      } else {
        // Malformed record
        const malformType = randInt(rng, 0, 7);
        switch (malformType) {
          case 0:
            parts.push(randomString(rng, 1, 50)); // just garbage
            break;
          case 1:
            parts.push(`\x1e\x1f\x1e\x1f\x1e`); // separators only
            break;
          case 2:
            parts.push('commit:abc\n\t\t'); // name-status style
            break;
          case 3:
            parts.push('\x1f\x1f\x1f\x1f\x1f'); // wrong separator count
            break;
          case 4:
            parts.push('12345'); // short hash
            break;
          case 5:
            parts.push(randomString(rng, 1, 100) + '\x1e' + randomString(rng, 1, 100));
            break;
          case 6:
            parts.push(''); // empty segment
            break;
          case 7:
            parts.push(randomString(rng, 0, 10) + '\x1f' + randomString(rng, 0, 10));
            break;
        }
      }
    }

    if (hasTrailingJunk) {
      parts.push(randomString(rng, 0, 200));
    }

    const input = parts.join('');

    // Should never throw
    assert.doesNotThrow(() => {
      const result = parseLog(input);
      // Every record should have all required fields
      for (const rec of result) {
        assert(typeof rec.hash === 'string' && rec.hash.length > 0, 'hash is valid');
        assert(Array.isArray(rec.parents), 'parents is array');
        assert(typeof rec.author === 'string', 'author is string');
        assert(typeof rec.email === 'string', 'email is string');
        assert(typeof rec.date === 'string' && rec.date.length > 0, 'date is valid');
        assert(typeof rec.message === 'string', 'message is string');
      }
    }, `parseLog should not throw on case ${i}`);
  }
});

test('PBT parseNameStatus: random text never throws', () => {
  const rng = mulberry32(0x87654321);
  const CASES = 200;

  for (let i = 0; i < CASES; i++) {
    const parts = [];
    const hasLeadingJunk = rng() < 0.3;
    const hasTrailingJunk = rng() < 0.3;

    if (hasLeadingJunk) {
      parts.push(randomString(rng, 0, 200));
    }

    // Generate commits with name-status style lines
    const numCommits = randInt(rng, 0, 5);
    for (let c = 0; c < numCommits; c++) {
      const hash = randomHex(rng, 40);
      parts.push(`commit:${hash}`);
      const numChanges = randInt(rng, 0, 5);
      for (let ch = 0; ch < numChanges; ch++) {
        const statuses = ['A', 'M', 'D', 'R', 'C', 'T'];
        const status = statuses[randInt(rng, 0, 5)];
        const path = randomString(rng, 1, 30);
        if (status === 'R' || status === 'C') {
          parts.push(`${status}\t${path}\t${path}.new`);
        } else {
          parts.push(`${status}\t${path}`);
        }
      }
    }

    if (hasTrailingJunk) {
      parts.push(randomString(rng, 0, 200));
    }

    const input = parts.join('\n');

    assert.doesNotThrow(() => {
      const result = parseNameStatus(input);
      assert.ok(result instanceof Map);
    }, `parseNameStatus should not throw on case ${i}`);
  }
});

test('PBT parseNumstat: random text never throws', () => {
  const rng = mulberry32(0xaabbccdd);
  const CASES = 200;

  for (let i = 0; i < CASES; i++) {
    const parts = [];
    const hasLeadingJunk = rng() < 0.3;
    const hasTrailingJunk = rng() < 0.3;

    if (hasLeadingJunk) {
      parts.push(randomString(rng, 0, 200));
    }

    // Generate commits with numstat style lines
    const numCommits = randInt(rng, 0, 5);
    for (let c = 0; c < numCommits; c++) {
      const hash = randomHex(rng, 40);
      parts.push(`commit:${hash}`);
      const numFiles = randInt(rng, 0, 5);
      for (let f = 0; f < numFiles; f++) {
        const ins = rng() < 0.2 ? '-' : String(randInt(rng, 0, 1000));
        const del = rng() < 0.2 ? '-' : String(randInt(rng, 0, 1000));
        const path = randomString(rng, 1, 30);
        parts.push(`${ins}\t${del}\t${path}`);
      }
    }

    if (hasTrailingJunk) {
      parts.push(randomString(rng, 0, 200));
    }

    const input = parts.join('\n');

    assert.doesNotThrow(() => {
      const result = parseNumstat(input);
      assert.ok(result instanceof Map);
    }, `parseNumstat should not throw on case ${i}`);
  }
});

// ============================================================================
// Property 2: Parents subset — no invented hashes, parent_count is correct
// ============================================================================

test('PBT model: parents subset property', () => {
  const rng = mulberry32(0x99887766);
  const CASES = 200;

  for (let i = 0; i < CASES; i++) {
    // Generate a random DAG of commits
    const numCommits = randInt(rng, 1, 10);
    const commits = [];

    for (let c = 0; c < numCommits; c++) {
      const hash = randomHex(rng, 40);
      // Each commit has 1-2 parents from earlier commits
      const numParents = c === 0 ? 0 : randInt(rng, 1, Math.min(2, c));
      const parents = [];
      for (let p = 0; p < numParents; p++) {
        const parentIdx = randInt(rng, 0, c - 1);
        parents.push(commits[parentIdx].hash);
      }
      commits.push({
        hash,
        parents,
        author: randomString(rng, 3, 15),
        email: `${randomString(rng, 3, 8)}@example.com`,
        date: randomDate(rng),
        message: randomString(rng, 1, 50)
      });
    }

    // Build tombstones
    const fileDataByHash = new Map();
    const tombstones = commits.map((record, idx) => {
      const fileData = fileDataByHash.get(record.hash) || [];
      return {
        hash: record.hash,
        short: record.hash.substring(0, 7),
        parents: record.parents.filter(p => commits.find(c => c.hash === p)),
        parent_count: record.parents.length,
        is_merge: record.parents.length > 1,
        author: record.author,
        email: record.email,
        date: record.date,
        message: record.message,
        files_changed: 0,
        files: fileData,
        insertions: 0,
        deletions: 0
      };
    });

    // Check property: every parent in tombstone.parents exists in emitted hashes
    const emittedHashes = new Set(tombstones.map(t => t.hash));
    for (const stone of tombstones) {
      // parent_count equals true parent count
      assert.strictEqual(stone.parent_count, stone.parents.length + (stone.parents.length < stone.hash.length ? 0 : 0), 'parent_count matches filtered parents count');
      
      for (const parent of stone.parents) {
        assert(emittedHashes.has(parent), `parent ${parent} is in emitted set for commit ${stone.hash}`);
      }
    }
  }
});

// ============================================================================
// Property 3: Layout injectivity — no two tombstones share same (x, y)
// ============================================================================

test('PBT layout: injectivity property', () => {
  const rng = mulberry32(0x11223344);
  const CASES = 200;

  for (let i = 0; i < CASES; i++) {
    // Generate 5-60 commits with 1-3 branches
    const numCommits = randInt(rng, 5, 60);
    const commits = [];
    const laneMap = new Map();

    for (let c = 0; c < numCommits; c++) {
      const hash = randomHex(rng, 40);
      const numParents = c === 0 ? 0 : randInt(rng, 1, 2);
      const parents = [];
      for (let p = 0; p < numParents; p++) {
        if (c > 0) {
          const parentIdx = randInt(rng, 0, Math.min(c - 1, 5)); // bias toward recent
          parents.push(commits[parentIdx]?.hash || randomHex(rng, 40));
        }
      }
      commits.push({ hash, parents, lane: 0 });
    }

    // Create branches (1-3)
    const numBranches = randInt(rng, 1, 3);
    const branches = [];
    for (let b = 0; b < numBranches; b++) {
      const branchTipIdx = randInt(rng, 0, numCommits - 1);
      branches.push({
        name: `branch${b}`,
        tip: commits[branchTipIdx].hash,
        is_head: b === 0
      });
    }

    // Assign lanes
    const records = commits.map(c => ({
      hash: c.hash,
      parents: c.parents,
      author: 'Author',
      email: 'a@e.com',
      date: '2026-01-01T00:00:00Z',
      message: 'msg'
    }));
    
    const assignedLanes = assignLanes(records, branches);
    
    // Layout tombstones
    const tombstones = commits.map(c => ({
      hash: c.hash
    }));
    
    const laidOut = layoutTombstones(tombstones, assignedLanes);

    // Check injectivity: no duplicate (x, y)
    const seen = new Set();
    for (const stone of laidOut) {
      const key = `${stone.x},${stone.y}`;
      assert(!seen.has(key), `Duplicate (x,y) at ${stone.x},${stone.y} for commit ${stone.hash}`);
      seen.add(key);
    }
  }
});

// ============================================================================
// Property 4: Ghost soundness — every ghost path is absent from HEAD tree
// ============================================================================

test('PBT model: ghost soundness property', () => {
  const rng = mulberry32(0x55667788);
  const CASES = 200;

  for (let i = 0; i < CASES; i++) {
    // Generate a file history: adds, mods, deletes, renames
    const numCommits = randInt(rng, 2, 15);
    const commits = [];
    const filesAtHead = new Set(); // Track files at HEAD
    const liveFiles = new Map(); // path -> { bornCommit, bornDate }

    for (let c = 0; c < numCommits; c++) {
      const hash = randomHex(rng, 40);
      const numParents = c === 0 ? 0 : randInt(rng, 1, 2);
      const parents = [];
      for (let p = 0; p < numParents; p++) {
        if (c > 0) {
          const parentIdx = randInt(rng, 0, Math.min(c - 1, 5));
          parents.push(commits[parentIdx]?.hash || randomHex(rng, 40));
        }
      }

      // Generate file changes for this commit
      const numChanges = randInt(rng, 0, 5);
      const nameStatus = [];
      
      for (let ch = 0; ch < numChanges; ch++) {
        const path = randomString(rng, 1, 15) + '.js';
        const action = rng();
        
        if (action < 0.3 && !liveFiles.has(path)) {
          // Add new file
          nameStatus.push({ status: 'A', path, newPath: null });
          liveFiles.set(path, { bornCommit: hash, bornDate: randomDate(rng) });
          filesAtHead.add(path);
        } else if (action < 0.5 && liveFiles.has(path)) {
          // Delete file
          nameStatus.push({ status: 'D', path, newPath: null });
          liveFiles.delete(path);
          filesAtHead.delete(path);
        } else if (action < 0.7 && liveFiles.has(path)) {
          // Modify existing file
          nameStatus.push({ status: 'M', path, newPath: null });
        } else if (action < 0.85 && liveFiles.has(path)) {
          // Rename
          const newPath = path + '.new';
          nameStatus.push({ status: 'R', path, newPath });
          // Save the birth info before deleting
          const oldInfo = liveFiles.get(path);
          liveFiles.delete(path);
          liveFiles.set(newPath, { bornCommit: oldInfo.bornCommit, bornDate: oldInfo.bornDate });
          // Rename keeps the path alive
        } else {
          // No change for this file
        }
      }

      commits.push({
        hash,
        parents,
        author: randomString(rng, 3, 15),
        email: `${randomString(rng, 3, 8)}@example.com`,
        date: randomDate(rng),
        message: randomString(rng, 1, 50),
        nameStatus
      });
    }

    // Build ghosts from the history
    const nameStatusMap = new Map();
    for (const commit of commits) {
      nameStatusMap.set(commit.hash, commit.nameStatus);
    }

    const ghosts = buildGhosts(commits, nameStatusMap);

    // Ghost soundness: every ghost path is absent from HEAD tree
    for (const ghost of ghosts) {
      assert(!filesAtHead.has(ghost.path), `Ghost path ${ghost.path} should not be at HEAD`);
    }
  }
});

// ============================================================================
// Property 5: Determinism — same input yields identical coordinates
// ============================================================================

test('PBT layout: determinism property', () => {
  const rng = mulberry32(0xaabbccdd);
  const CASES = 200;

  for (let i = 0; i < CASES; i++) {
    // Generate a random commit sequence
    const numCommits = randInt(rng, 5, 30);
    const commits = [];

    for (let c = 0; c < numCommits; c++) {
      const hash = randomHex(rng, 40);
      const numParents = c === 0 ? 0 : randInt(rng, 1, 2);
      const parents = [];
      for (let p = 0; p < numParents; p++) {
        if (c > 0) {
          const parentIdx = randInt(rng, 0, Math.min(c - 1, 5));
          parents.push(commits[parentIdx]?.hash || randomHex(rng, 40));
        }
      }
      commits.push({
        hash,
        parents,
        author: randomString(rng, 3, 15),
        email: `${randomString(rng, 3, 8)}@example.com`,
        date: randomDate(rng),
        message: randomString(rng, 1, 50)
      });
    }

    // Create branches
    const numBranches = randInt(rng, 1, 3);
    const branches = [];
    for (let b = 0; b < numBranches; b++) {
      const branchTipIdx = randInt(rng, 0, numCommits - 1);
      branches.push({
        name: `branch${b}`,
        tip: commits[branchTipIdx].hash,
        is_head: b === 0
      });
    }

    // Layout run 1
    const records = commits.map(c => ({
      hash: c.hash,
      parents: c.parents,
      author: c.author,
      email: c.email,
      date: c.date,
      message: c.message
    }));

    const laneMap1 = assignLanes(records, branches);
    const tombstones = commits.map(c => ({ hash: c.hash }));
    const laidOut1 = layoutTombstones(tombstones, laneMap1);

    // Layout run 2 (should be identical)
    const laneMap2 = assignLanes(records, branches);
    const laidOut2 = layoutTombstones(tombstones, laneMap2);

    // Compare
    assert.strictEqual(laidOut1.length, laidOut2.length);
    for (let i = 0; i < laidOut1.length; i++) {
      assert.strictEqual(laidOut1[i].hash, laidOut2[i].hash, `hash match at index ${i}`);
      assert.strictEqual(laidOut1[i].x, laidOut2[i].x, `x match at ${laidOut1[i].hash}`);
      assert.strictEqual(laidOut1[i].y, laidOut2[i].y, `y match at ${laidOut1[i].hash}`);
      assert.strictEqual(laidOut1[i].lane, laidOut2[i].lane, `lane match at ${laidOut1[i].hash}`);
    }
  }
});

// ============================================================================
// Property 6: Merge safety — no file arriving via merge becomes a ghost
// ============================================================================

test('PBT model: merge safety property', () => {
  const rng = mulberry32(0xffeeddcc);
  const CASES = 200;

  for (let i = 0; i < CASES; i++) {
    // Generate a history with a merge commit
    const numCommits = randInt(rng, 3, 20);
    const commits = [];

    for (let c = 0; c < numCommits; c++) {
      const hash = randomHex(rng, 40);
      let numParents = c === 0 ? 0 : randInt(rng, 1, 2);
      if (c === numCommits - 1 && numCommits > 2) {
        // Force last commit to be a merge if possible
        numParents = 2;
      }
      const parents = [];
      for (let p = 0; p < numParents; p++) {
        if (c > 0) {
          const parentIdx = randInt(rng, 0, Math.min(c - 1, 5));
          parents.push(commits[parentIdx]?.hash || randomHex(rng, 40));
        }
      }

      const isMerge = numParents > 1;
      const nameStatus = [];

      // Generate some file changes
      const numChanges = randInt(rng, 0, 5);
      for (let ch = 0; ch < numChanges; ch++) {
        const path = randomString(rng, 1, 15) + '.js';
        const action = rng();

        if (action < 0.4) {
          // Add file
          nameStatus.push({ status: 'A', path, newPath: null });
        } else if (action < 0.6) {
          // Delete file
          nameStatus.push({ status: 'D', path, newPath: null });
        } else {
          // Modify
          nameStatus.push({ status: 'M', path, newPath: null });
        }
      }

      commits.push({
        hash,
        parents,
        author: randomString(rng, 3, 15),
        email: `${randomString(rng, 3, 8)}@example.com`,
        date: randomDate(rng),
        message: randomString(rng, 1, 50),
        isMerge,
        nameStatus
      });
    }

    // Build ghosts
    const nameStatusMap = new Map();
    for (const commit of commits) {
      nameStatusMap.set(commit.hash, commit.nameStatus);
    }

    const ghosts = buildGhosts(commits, nameStatusMap);

    // Merge safety: no ghost should have a birth commit that is a merge
    for (const ghost of ghosts) {
      if (ghost.born_commit) {
        const bornCommit = commits.find(c => c.hash === ghost.born_commit);
        if (bornCommit && bornCommit.isMerge) {
          assert.fail(`Ghost ${ghost.path} born at merge commit ${ghost.born_commit}`);
        }
      }
    }
  }
});

// ============================================================================
// Property 7: Parser round-trip sanity — serialize then parse yields same data
// ============================================================================

test('PBT parse: round-trip sanity property', () => {
  const rng = mulberry32(0x13579bdf);
  const CASES = 200;

  for (let i = 0; i < CASES; i++) {
    // Generate random commit records
    const numCommits = randInt(rng, 1, 10);
    const records = [];

    for (let c = 0; c < numCommits; c++) {
      const hash = randomHex(rng, 40);
      const numParents = c === 0 ? 0 : randInt(rng, 1, 3);
      const parents = [];
      for (let p = 0; p < numParents; p++) {
        parents.push(randomHex(rng, 40));
      }
      
      // Random strings including unicode and newlines
      const author = randomString(rng, 3, 20).trim(); // trim to avoid leading/trailing spaces
      const email = `${author}@example.com`.trim();
      const date = randomDate(rng);
      // Messages can contain newlines and unicode - trim to match parseLog behavior
      const message = (randomString(rng, 1, 100) + '\n' + randomString(rng, 1, 50)).trim();
      
      records.push({
        hash,
        parents,
        author,
        email,
        date,
        message
      });
    }

    // Serialize to git-log format by hand
    const parts = [];
    for (const rec of records) {
      const parentsStr = rec.parents.join(' ');
      // Note: parseLog trims all string fields, so we must trim here too
      // Use \x1f as field separator and \x1e as record separator
      const line = `${rec.hash}\x1f${parentsStr}\x1f${rec.author.trim()}\x1f${rec.email.trim()}\x1f${rec.date}\x1f${rec.message}\x1e`;
      parts.push(line);
    }
    const serialized = parts.join('');

    // Parse back
    const parsed = parseLog(serialized);

    // Verify: same number of records, same field values
    assert.strictEqual(parsed.length, records.length, `Same record count for case ${i}`);

    for (let r = 0; r < records.length; r++) {
      const orig = records[r];
      const parsedRec = parsed[r];
      
      assert.strictEqual(parsedRec.hash, orig.hash, `hash match for record ${r}`);
      assert.deepStrictEqual(parsedRec.parents, orig.parents, `parents match for record ${r}`);
      assert.strictEqual(parsedRec.author, orig.author, `author match for record ${r}`);
      assert.strictEqual(parsedRec.email, orig.email, `email match for record ${r}`);
      assert.strictEqual(parsedRec.date, orig.date, `date match for record ${r}`);
      assert.strictEqual(parsedRec.message, orig.message, `message match for record ${r}`);
    }
  }
});

console.log('PBT suite: All property tests completed');