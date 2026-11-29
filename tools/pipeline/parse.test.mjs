/**
 * Unit tests for parse.mjs
 * Run with: node --test tools/pipeline/parse.test.mjs
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  parseLog,
  parseNameStatus,
  parseNumstat,
  joinFileData
} from './parse.mjs';

// ============================================================================
// parseLog() tests
// ============================================================================

test('parseLog - empty input returns empty array', () => {
  assert.deepStrictEqual(parseLog(''), []);
  assert.deepStrictEqual(parseLog(null), []);
  assert.deepStrictEqual(parseLog(undefined), []);
  assert.deepStrictEqual(parseLog(0), []);
  assert.deepStrictEqual(parseLog({}), []);
});

test('parseLog - single commit with minimal data', () => {
  const input = 'abc123def456abc123def456abc123def456abc1\x1f\x1fAda Grave\x1fada@example.com\x1f2026-11-28T10:00:00Z\x1fInitial commit\x1e';
  const result = parseLog(input);
  
  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].hash, 'abc123def456abc123def456abc123def456abc1');
  assert.deepStrictEqual(result[0].parents, []);
  assert.strictEqual(result[0].author, 'Ada Grave');
  assert.strictEqual(result[0].email, 'ada@example.com');
  assert.strictEqual(result[0].date, '2026-11-28T10:00:00Z');
  assert.strictEqual(result[0].message, 'Initial commit');
});

test('parseLog - commit with multiple parents (merge)', () => {
  const input = 'abc123def456abc123def456abc123def456abc1\x1fparent1 parent2 parent3\x1fBob Tomb\x1fbob@example.com\x1f2026-11-28T12:00:00Z\x1fMerge feature\x1e';
  const result = parseLog(input);
  
  assert.strictEqual(result.length, 1);
  assert.deepStrictEqual(result[0].parents, ['parent1', 'parent2', 'parent3']);
  assert.strictEqual(result[0].parents.length, 3);
});

test('parseLog - empty subject becomes "(no message)"', () => {
  const input = 'abc123def456abc123def456abc123def456abc1\x1f\x1fAda Grave\x1fada@example.com\x1f2026-11-28T10:00:00Z\x1f\x1e';
  const result = parseLog(input);
  
  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].message, '(no message)');
});

test('parseLog - multi-line message extracts subject only', () => {
  const input = 'abc123def456abc123def456abc123def456abc1\x1f\x1fAda Grave\x1fada@example.com\x1f2026-11-28T10:00:00Z\x1fSubject line\n\nBody line 1\nBody line 2\x1e';
  const result = parseLog(input);
  
  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].message, 'Subject line\n\nBody line 1\nBody line 2');
});

test('parseLog - skips malformed records with wrong field count', () => {
  const input = 'abc123def456abc123def456abc123def456abc1\x1fparent\x1fAda\x1fada@example.com\x1f2026-11-28T10:00:00Z\x1e';
  const result = parseLog(input);
  
  // Only 5 fields (missing message), should be skipped
  assert.deepStrictEqual(result, []);
});

test('parseLog - skips records with invalid hash', () => {
  const input = 'invalid\x1f\x1fAda\x1fada@example.com\x1f2026-11-28T10:00:00Z\x1fSubject\x1e';
  const result = parseLog(input);
  
  assert.deepStrictEqual(result, []);
});

test('parseLog - skips empty fields gracefully', () => {
  const input = '\x1f\x1f\x1f\x1f\x1e';
  const result = parseLog(input);
  
  assert.deepStrictEqual(result, []);
});

test('parseLog - multiple commits in one call', () => {
  const input = [
    'aaa111\x1f\x1fAda\x1fada@example.com\x1f2026-11-28T10:00:00Z\x1fFirst\x1e',
    'bbb222\x1faaa111\x1fBob\x1fbob@example.com\x1f2026-11-28T11:00:00Z\x1fSecond\x1e',
    'ccc333\x1fbbb222 aaa111\x1fCarol\x1fcarol@example.com\x1f2026-11-28T12:00:00Z\x1fThird\x1e'
  ].join('');
  
  const result = parseLog(input);
  
  assert.strictEqual(result.length, 3);
  assert.strictEqual(result[0].hash, 'aaa111');
  assert.deepStrictEqual(result[0].parents, []);
  assert.strictEqual(result[1].hash, 'bbb222');
  assert.deepStrictEqual(result[1].parents, ['aaa111']);
  assert.strictEqual(result[2].hash, 'ccc333');
  assert.deepStrictEqual(result[2].parents, ['bbb222', 'aaa111']);
  assert.strictEqual(result[2].parents.length, 2);
});

test('parseLog - handles whitespace around fields', () => {
  const input = '  abc123  \x1f  parent1 parent2  \x1f  Ada Grave  \x1f  ada@example.com  \x1f  2026-11-28T10:00:00Z  \x1f  Subject  \x1e';
  const result = parseLog(input);
  
  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].hash, 'abc123');
  assert.deepStrictEqual(result[0].parents, ['parent1', 'parent2']);
  assert.strictEqual(result[0].author, 'Ada Grave');
  assert.strictEqual(result[0].email, 'ada@example.com');
  assert.strictEqual(result[0].date, '2026-11-28T10:00:00Z');
  assert.strictEqual(result[0].message, 'Subject');
});

test('parseLog - property test: random text never crashes', () => {
  const randomInputs = [
    'garbage in, garbage out',
    '\x1e\x1f\x1e\x1f',
    'random' + String.fromCharCode(0x1f) + String.fromCharCode(0x1f) + 'ext' + String.fromCharCode(0x1f),
    'commit:abc123\nparent\tauthor\temail\tdate\tsubject',
    '1234567890123456789012345678901234567890\x1f',
    '',
    '\x1e\x1e\x1e',
    '\x1f\x1f\x1f\x1f\x1f\x1f\x1f'
  ];
  
  for (const input of randomInputs) {
    assert.doesNotThrow(() => {
      const result = parseLog(input);
      assert.ok(Array.isArray(result));
    }, `Should not throw on: ${JSON.stringify(input.substring(0, 50))}`);
  }
});

// ============================================================================
// parseNameStatus() tests
// ============================================================================

test('parseNameStatus - empty input returns empty map', () => {
  const result = parseNameStatus('');
  assert.deepStrictEqual(result, new Map());
});

test('parseNameStatus - single file added', () => {
  const input = 'commit:abc123\nA\tsrc/main.js\n';
  const result = parseNameStatus(input);
  
  assert.strictEqual(result.size, 1);
  const changes = result.get('abc123');
  assert.deepStrictEqual(changes, [
    { status: 'A', path: 'src/main.js', newPath: null }
  ]);
});

test('parseNameStatus - file deleted', () => {
  const input = 'commit:abc123\nD\tlib/old.js\n';
  const result = parseNameStatus(input);
  
  const changes = result.get('abc123');
  assert.deepStrictEqual(changes, [
    { status: 'D', path: 'lib/old.js', newPath: null }
  ]);
});

test('parseNameStatus - file modified', () => {
  const input = 'commit:abc123\nM\tsrc/utils.ts\n';
  const result = parseNameStatus(input);
  
  const changes = result.get('abc123');
  assert.deepStrictEqual(changes, [
    { status: 'M', path: 'src/utils.ts', newPath: null }
  ]);
});

test('parseNameStatus - file renamed (R status)', () => {
  const input = 'commit:abc123\nR100\told/path.js\tnew/path.js\n';
  const result = parseNameStatus(input);
  
  const changes = result.get('abc123');
  assert.deepStrictEqual(changes, [
    { status: 'R', path: 'old/path.js', newPath: 'new/path.js' }
  ]);
});

test('parseNameStatus - file copied (C status)', () => {
  const input = 'commit:abc123\nC100\tsource.js\tcopy.js\n';
  const result = parseNameStatus(input);
  
  const changes = result.get('abc123');
  assert.deepStrictEqual(changes, [
    { status: 'C', path: 'source.js', newPath: 'copy.js' }
  ]);
});

test('parseNameStatus - file type changed', () => {
  const input = 'commit:abc123\nT\tscript.sh\tscript.sh\n';
  const result = parseNameStatus(input);
  
  const changes = result.get('abc123');
  assert.deepStrictEqual(changes, [
    { status: 'T', path: 'script.sh', newPath: null }
  ]);
});

test('parseNameStatus - multiple files in one commit', () => {
  const input = 'commit:abc123\nA\tfile1.js\nM\tfile2.js\nD\tfile3.js\n';
  const result = parseNameStatus(input);
  
  const changes = result.get('abc123');
  assert.strictEqual(changes.length, 3);
  assert.deepStrictEqual(changes[0], { status: 'A', path: 'file1.js', newPath: null });
  assert.deepStrictEqual(changes[1], { status: 'M', path: 'file2.js', newPath: null });
  assert.deepStrictEqual(changes[2], { status: 'D', path: 'file3.js', newPath: null });
});

test('parseNameStatus - multiple commits', () => {
  const input = [
    'commit:aaa111',
    'A\tfirst.js',
    'commit:bbb222',
    'M\tsecond.js',
    'commit:ccc333',
    'D\tthird.js'
  ].join('\n');
  
  const result = parseNameStatus(input);
  
  assert.strictEqual(result.size, 3);
  assert.strictEqual(result.get('aaa111').length, 1);
  assert.strictEqual(result.get('bbb222').length, 1);
  assert.strictEqual(result.get('ccc333').length, 1);
});

test('parseNameStatus - skips malformed lines', () => {
  const input = 'commit:abc123\nA\tfile1.js\nBADLINE\nM\tfile2.js\n';
  const result = parseNameStatus(input);
  
  const changes = result.get('abc123');
  assert.strictEqual(changes.length, 2);
});

test('parseNameStatus - property test: random text never crashes', () => {
  const randomInputs = [
    'garbage',
    'commit:\n',
    'commit:abc\nX\tfile',
    '\n\n\n',
    'commit:abc\ntoo few fields',
    'commit:abc\ntoo\tmany\tfields\textra'
  ];
  
  for (const input of randomInputs) {
    assert.doesNotThrow(() => {
      const result = parseNameStatus(input);
      assert.ok(result instanceof Map);
    }, `Should not throw on: ${JSON.stringify(input.substring(0, 50))}`);
  }
});

// ============================================================================
// parseNumstat() tests
// ============================================================================

test('parseNumstat - empty input returns empty map', () => {
  const result = parseNumstat('');
  assert.deepStrictEqual(result, new Map());
});

test('parseNumstat - single file with insertions and deletions', () => {
  const input = 'commit:abc123\n10\t5\tsrc/main.js\n';
  const result = parseNumstat(input);
  
  const stats = result.get('abc123');
  assert.ok(stats instanceof Map);
  assert.deepStrictEqual(stats.get('src/main.js'), { insertions: 10, deletions: 5 });
});

test('parseNumstat - binary file (shows - -)', () => {
  const input = 'commit:abc123\n-\t-\tbin/binary.png\n';
  const result = parseNumstat(input);
  
  const stats = result.get('abc123');
  assert.deepStrictEqual(stats.get('bin/binary.png'), { insertions: 0, deletions: 0 });
});

test('parseNumstat - file with only insertions', () => {
  const input = 'commit:abc123\n50\t0\tlib/utils.js\n';
  const result = parseNumstat(input);
  
  const stats = result.get('abc123');
  assert.deepStrictEqual(stats.get('lib/utils.js'), { insertions: 50, deletions: 0 });
});

test('parseNumstat - file with only deletions', () => {
  const input = 'commit:abc123\n0\t25\told/file.js\n';
  const result = parseNumstat(input);
  
  const stats = result.get('abc123');
  assert.deepStrictEqual(stats.get('old/file.js'), { insertions: 0, deletions: 25 });
});

test('parseNumstat - multiple files in one commit', () => {
  const input = 'commit:abc123\n10\t5\tfile1.js\n20\t0\tfile2.js\n0\t15\tfile3.js\n';
  const result = parseNumstat(input);
  
  const stats = result.get('abc123');
  assert.strictEqual(stats.size, 3);
  assert.deepStrictEqual(stats.get('file1.js'), { insertions: 10, deletions: 5 });
  assert.deepStrictEqual(stats.get('file2.js'), { insertions: 20, deletions: 0 });
  assert.deepStrictEqual(stats.get('file3.js'), { insertions: 0, deletions: 15 });
});

test('parseNumstat - multiple commits', () => {
  const input = [
    'commit:aaa111',
    '10\t5\tfirst.js',
    'commit:bbb222',
    '20\t0\tsecond.js',
    'commit:ccc333',
    '0\t15\tthird.js'
  ].join('\n');
  
  const result = parseNumstat(input);
  
  assert.strictEqual(result.size, 3);
  assert.strictEqual(result.get('aaa111').size, 1);
  assert.strictEqual(result.get('bbb222').size, 1);
  assert.strictEqual(result.get('ccc333').size, 1);
});

test('parseNumstat - skips malformed lines', () => {
  const input = 'commit:abc123\n10\t5\tfile1.js\nBADLINE\n20\t0\tfile2.js\n';
  const result = parseNumstat(input);
  
  const stats = result.get('abc123');
  assert.strictEqual(stats.size, 2);
});

test('parseNumstat - property test: random text never crashes', () => {
  const randomInputs = [
    'garbage',
    'commit:\n',
    'commit:abc\n',
    'commit:abc\n10\t5',
    'commit:abc\nnot_a_number\t5\tfile.js',
    '\n\n\n'
  ];
  
  for (const input of randomInputs) {
    assert.doesNotThrow(() => {
      const result = parseNumstat(input);
      assert.ok(result instanceof Map);
    }, `Should not throw on: ${JSON.stringify(input.substring(0, 50))}`);
  }
});

// ============================================================================
// joinFileData() tests
// ============================================================================

test('joinFileData - joins name-status and numstat by path', () => {
  const commit = { hash: 'abc123' };
  const nameStatus = new Map([
    ['abc123', [{ status: 'A', path: 'src/main.js', newPath: null }]]
  ]);
  const numstat = new Map([
    ['abc123', new Map([
      ['src/main.js', { insertions: 10, deletions: 5 }]
    ])]
  ]);
  
  const result = joinFileData(commit, nameStatus, numstat);
  
  assert.deepStrictEqual(result, [
    { path: 'src/main.js', status: 'A', insertions: 10, deletions: 5 }
  ]);
});

test('joinFileData - joins renames on new path', () => {
  const commit = { hash: 'abc123' };
  const nameStatus = new Map([
    ['abc123', [{ status: 'R', path: 'old/path.js', newPath: 'new/path.js' }]]
  ]);
  const numstat = new Map([
    ['abc123', new Map([
      ['new/path.js', { insertions: 10, deletions: 5 }]
    ])]
  ]);
  
  const result = joinFileData(commit, nameStatus, numstat);
  
  assert.deepStrictEqual(result, [
    { path: 'new/path.js', status: 'R', insertions: 10, deletions: 5 }
  ]);
});

test('joinFileData - binary file becomes 0/0', () => {
  const commit = { hash: 'abc123' };
  const nameStatus = new Map([
    ['abc123', [{ status: 'A', path: 'bin/file.bin', newPath: null }]]
  ]);
  const numstat = new Map([
    ['abc123', new Map([
      ['bin/file.bin', { insertions: 0, deletions: 0 }]
    ])]
  ]);
  
  const result = joinFileData(commit, nameStatus, numstat);
  
  assert.deepStrictEqual(result, [
    { path: 'bin/file.bin', status: 'A', insertions: 0, deletions: 0 }
  ]);
});

test('joinFileData - missing numstat entry defaults to 0/0', () => {
  const commit = { hash: 'abc123' };
  const nameStatus = new Map([
    ['abc123', [{ status: 'A', path: 'src/main.js', newPath: null }]]
  ]);
  const numstat = new Map([['abc123', new Map()]]);
  
  const result = joinFileData(commit, nameStatus, numstat);
  
  assert.deepStrictEqual(result, [
    { path: 'src/main.js', status: 'A', insertions: 0, deletions: 0 }
  ]);
});

test('joinFileData - empty inputs work', () => {
  const commit = { hash: 'abc123' };
  const result = joinFileData(commit, new Map(), new Map());
  
  assert.deepStrictEqual(result, []);
});