/**
 * End-to-end test for the git data pipeline (task 7).
 *
 * Builds the deterministic fixture repo with tools/fixtures/
 * make-fixture.sh, runs tools/pipeline/generate.mjs on it, and asserts
 * the full expected model (DESIGN.md §5 acceptance #2).
 *
 * Run: node --test tools/pipeline/e2e.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const GENERATE = path.join(__dirname, 'generate.mjs');
const FIXTURE_SCRIPT = path.join(REPO_ROOT, 'tools', 'fixtures', 'make-fixture.sh');

function tmpdir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runGenerate(repoPath, outPath, extraArgs = []) {
  return spawnSync(process.execPath, [GENERATE, repoPath, outPath, ...extraArgs], {
    encoding: 'utf8'
  });
}

function stripGeneratedAt(doc) {
  const copy = JSON.parse(JSON.stringify(doc));
  delete copy.meta.generated_at;
  return copy;
}

test('e2e: fixture repo produces the full expected model', (t) => {
  const work = tmpdir('gg-e2e-');
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const repo = path.join(work, 'fixture');
  const out1 = path.join(work, 'out1.json');
  const out2 = path.join(work, 'out2.json');

  execFileSync('bash', [FIXTURE_SCRIPT, repo], { encoding: 'utf8' });

  // The fixture script itself must produce the known history.
  const count = spawnSync('git', ['-C', repo, 'rev-list', '--all', '--count'], { encoding: 'utf8' });
  assert.equal(count.stdout.trim(), '12', 'fixture has 12 commits');

  const r1 = runGenerate(repo, out1);
  assert.equal(r1.status, 0, `generate.mjs exits 0 (stderr: ${r1.stderr})`);
  const doc = JSON.parse(fs.readFileSync(out1, 'utf8'));

  // Meta
  assert.equal(doc.meta.commit_count, 12);
  assert.equal(doc.meta.repo_commit_total, 12);
  assert.equal(doc.meta.truncated, false);
  assert.equal(doc.meta.empty, false);
  assert.deepEqual(doc.meta.branches, ['feature', 'main']);
  assert.deepEqual(doc.meta.authors, ['Ada Grave', 'Bob Tomb']);
  assert.equal(doc.meta.ghost_count, 4);

  // Tombstones: 12, merge has 2 parents and the merge arrival file.
  assert.equal(doc.tombstones.length, 12);
  const merges = doc.tombstones.filter((s) => s.is_merge);
  assert.equal(merges.length, 1, 'exactly one merge commit');
  assert.equal(merges[0].parent_count, 2);
  assert.equal(merges[0].parents.length, 2);
  const mergeFiles = merges[0].files.map((f) => f.path);
  assert.ok(mergeFiles.includes('src/feature.py'), 'merge carries src/feature.py');
  const feat = merges[0].files.find((f) => f.path === 'src/feature.py');
  assert.equal(feat.status, 'A');
  assert.ok(feat.insertions > 0, 'merge arrival has insertions');

  // Ghosts: exactly 4, lifespans {1, 2, 4, 11}.
  assert.equal(doc.ghosts.length, 4);
  const lifespans = doc.ghosts.map((g) => g.lifespan_days).sort((a, b) => a - b);
  assert.deepEqual(lifespans, [1, 2, 4, 11]);
  const byPath = new Map(doc.ghosts.map((g) => [g.path, g]));
  assert.equal(byPath.get('src/login.py').lifespan_days, 11);
  assert.equal(byPath.get('src/login.py').died_by, 'Bob Tomb');
  assert.equal(byPath.get('temp.txt').lifespan_days, 2);
  assert.equal(byPath.get('legacy.py').lifespan_days, 4);
  assert.equal(byPath.get('phoenix.py').lifespan_days, 1);

  // Phoenix: exactly one ghost, and it is alive at HEAD.
  assert.equal(doc.ghosts.filter((g) => g.path === 'phoenix.py').length, 1);
  const headTree = spawnSync('git', ['-C', repo, 'ls-tree', '-r', '--name-only', 'HEAD'], { encoding: 'utf8' });
  assert.ok(headTree.stdout.split('\n').includes('phoenix.py'), 'phoenix.py alive at HEAD');

  // Merge arrival never produces a ghost.
  assert.ok(!byPath.has('src/feature.py'), 'no ghost for merge arrival src/feature.py');

  // Lanes: >= 2 used; HEAD branch on lane 0.
  const lanes = new Set(doc.tombstones.map((s) => s.lane));
  assert.ok(lanes.size >= 2, `>= 2 lanes used (got ${[...lanes]})`);
  const mainPath = doc.paths.find((p) => p.name === 'main');
  assert.equal(mainPath.lane, 0);
  assert.equal(mainPath.is_head, true);

  // Referential integrity.
  const hashes = new Set(doc.tombstones.map((s) => s.hash));
  for (const g of doc.ghosts) {
    assert.ok(hashes.has(g.died_commit), `ghost ${g.path} died_commit exists`);
  }
  for (const s of doc.tombstones) {
    for (const p of s.parents) {
      assert.ok(hashes.has(p), `tombstone ${s.short} parent ${p} exists`);
    }
  }

  // Coordinates are injective.
  const coords = new Set(doc.tombstones.map((s) => `${s.x},${s.y}`));
  assert.equal(coords.size, doc.tombstones.length, 'no two stones share (x, y)');

  // Determinism: a second run is identical except generated_at.
  const r2 = runGenerate(repo, out2);
  assert.equal(r2.status, 0);
  const doc2 = JSON.parse(fs.readFileSync(out2, 'utf8'));
  assert.deepEqual(stripGeneratedAt(doc), stripGeneratedAt(doc2));
});

test('e2e: non-git path exits 2 and writes no file', (t) => {
  const work = tmpdir('gg-e2e-err-');
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const notGit = path.join(work, 'notgit');
  fs.mkdirSync(notGit);
  const out = path.join(work, 'out.json');
  const r = runGenerate(notGit, out);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not a git repository/);
  assert.ok(!fs.existsSync(out), 'no output file written');
});

test('e2e: empty repo yields a valid empty graveyard', (t) => {
  const work = tmpdir('gg-e2e-empty-');
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const repo = path.join(work, 'empty');
  fs.mkdirSync(repo);
  spawnSync('git', ['-C', repo, 'init', '-q', '-b', 'main'], { encoding: 'utf8' });
  const out = path.join(work, 'out.json');
  const r = runGenerate(repo, out);
  assert.equal(r.status, 0, `exit 0 (stderr: ${r.stderr})`);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.meta.empty, true);
  assert.equal(doc.meta.commit_count, 0);
  assert.equal(doc.meta.ghost_count, 0);
  assert.deepEqual(doc.tombstones, []);
  assert.deepEqual(doc.paths, []);
  assert.deepEqual(doc.ghosts, []);
});

test('e2e: truncation keeps the most recent N with truncated flag', (t) => {
  const work = tmpdir('gg-e2e-trunc-');
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const repo = path.join(work, 'fixture');
  execFileSync('bash', [FIXTURE_SCRIPT, repo], { encoding: 'utf8' });
  const out = path.join(work, 'out.json');
  const r = runGenerate(repo, out, ['--max-commits', '5']);
  assert.equal(r.status, 0);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.meta.truncated, true);
  assert.equal(doc.meta.commit_count, 5);
  assert.equal(doc.meta.repo_commit_total, 12);
  // Ghosts born before the window surface with null birth fields.
  const nullBirth = doc.ghosts.filter((g) => g.born_commit === null);
  assert.ok(nullBirth.length >= 1, 'truncated window yields null-birth ghosts');
  // Every tombstone parent is inside the emitted set.
  const hashes = new Set(doc.tombstones.map((s) => s.hash));
  for (const s of doc.tombstones) {
    for (const p of s.parents) assert.ok(hashes.has(p));
  }
});
