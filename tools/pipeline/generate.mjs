#!/usr/bin/env node
// Git Graveyard - Data Pipeline CLI
// Generates graveyard.json from a git repository
// No external dependencies - uses only Node.js built-ins

import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { parseLog, parseNameStatus, parseNumstat, joinFileData } from './parse.mjs';
import { buildTombstones, buildPaths, buildGhosts } from './model.mjs';
import { assignLanes, layoutTombstones, layoutGhosts, layoutPaths } from './layout.mjs';

// Get __dirname equivalent in ES module
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Parse command line arguments
 * Returns: { repoPath, outPath, maxCommits } or exits with error
 */
function parseArgs() {
  const args = process.argv.slice(2);
  
  if (args.length < 2) {
    console.error('Usage: node generate.mjs <repoPath> <outPath> [--max-commits N]');
    process.exit(1);
  }
  
  let repoPath = args[0];
  let outPath = args[1];
  let maxCommits = 2000; // default per spec
  
  // Parse optional --max-commits flag
  for (let i = 2; i < args.length; i++) {
    if (args[i] === '--max-commits') {
      if (i + 1 >= args.length) {
        console.error('Error: --max-commits requires a numeric value');
        process.exit(1);
      }
      maxCommits = parseInt(args[i + 1], 10);
      if (isNaN(maxCommits) || maxCommits < 1) {
        console.error('Error: --max-commits must be a positive integer');
        process.exit(1);
      }
      i++; // skip the value
    } else {
      console.error(`Error: unexpected argument: ${args[i]}`);
      process.exit(1);
    }
  }
  
  return { repoPath, outPath, maxCommits };
}

/**
 * Validate that the path is a git repository
 * Returns: { valid: true, absPath } or exits with error
 */
function validateRepo(repoPath) {
  try {
    const absPath = path.resolve(repoPath);
    
    // Check if path exists
    if (!fs.existsSync(absPath)) {
      console.error(`Error: path does not exist: ${absPath}`);
      process.exit(2);
    }
    
    // Check if it's a directory
    const stat = fs.statSync(absPath);
    if (!stat.isDirectory()) {
      console.error(`Error: path is not a directory: ${absPath}`);
      process.exit(2);
    }
    
    // Try to run git rev-parse to validate it's a git repo
    const result = spawnSync('git', ['-C', absPath, 'rev-parse', '--git-dir'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    
    if (result.status !== 0) {
      console.error(`Error: not a git repository: ${absPath}`);
      process.exit(2);
    }
    
    return { valid: true, absPath };
  } catch (err) {
    console.error(`Error: failed to validate repository: ${err.message}`);
    process.exit(2);
  }
}

/**
 * Check if repo has zero commits
 */
function isEmptyRepo(repoPath) {
  const result = spawnSync('git', ['-C', repoPath, 'rev-list', '--count', '--all'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
  
  if (result.status !== 0) {
    // If git fails, assume not empty (error will be caught elsewhere)
    return false;
  }
  
  const count = parseInt(result.stdout.trim(), 10);
  return count === 0;
}

/**
 * Run git command and return stdout, or throw on error
 */
function runGit(repoPath, args, options = {}) {
  const result = spawnSync('git', ['-C', repoPath, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options
  });
  
  if (result.status !== 0) {
    throw new Error(`git command failed: ${result.stderr || result.stdout}`);
  }
  
  return result.stdout;
}

/**
 * Get list of branches with their tip commits
 */
function getBranches(repoPath) {
  const output = runGit(repoPath, ['branch', '-a', '--format=%(refname:short)%09%(objectname)']);
  const branches = [];
  
  for (const line of output.trim().split('\n')) {
    if (!line) continue;
    const idx = line.indexOf('\t');
    if (idx > 0) {
      const name = line.substring(0, idx);
      const tip = line.substring(idx + 1);
      branches.push({ name, tip });
    }
  }
  
  return branches;
}

/**
 * Get current HEAD branch name (null if detached HEAD)
 */
function getHeadBranch(repoPath) {
  try {
    const output = runGit(repoPath, ['symbolic-ref', '--short', 'HEAD']);
    return output.trim() || null;
  } catch {
    // Detached HEAD or other error
    return null;
  }
}

/**
 * Get all file paths currently in HEAD
 */
function getFilesAtHead(repoPath) {
  try {
    const output = runGit(repoPath, ['ls-tree', '-r', '--name-only', 'HEAD']);
    return new Set(output.trim().split('\n').filter(Boolean));
  } catch {
    return new Set();
  }
}

/**
 * Run git rev-list --all --count
 */
function getCommitCount(repoPath) {
  const result = spawnSync('git', ['-C', repoPath, 'rev-list', '--all', '--count'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
  
  if (result.status !== 0) {
    return 0;
  }
  
  return parseInt(result.stdout.trim(), 10);
}

/**
 * Get repo HEAD commit
 */
function getHeadCommit(repoPath) {
  try {
    const result = spawnSync('git', ['-C', repoPath, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    
    if (result.status !== 0) {
      return null;
    }
    
    return result.stdout.trim();
  } catch {
    return null;
  }
}

/**
 * Split a numstat rename path 'old => new' (incl. brace form
 * 'pre/{old => new}/post') into [old, new]. Non-rename paths return [p, p].
 * Mirrors the validated prototype's rename_paths.
 */
function splitRenamePath(p) {
  if (!p.includes(' => ')) return [p, p];
  const sep = p.indexOf(' => ');
  const left = p.slice(0, sep);
  const right = p.slice(sep + 4);
  if (left.includes('{') && right.includes('}')) {
    const pre = left.slice(0, left.indexOf('{'));
    const oldMid = left.slice(left.indexOf('{') + 1);
    const newMid = right.slice(0, right.indexOf('}'));
    const post = right.slice(right.indexOf('}') + 1);
    return [pre + oldMid + post, pre + newMid + post];
  }
  return [left, right];
}

/**
 * Get a merge commit's own file changes via diff-tree against its first
 * parent. Returns { entries, stats } in the same shapes as the log
 * passes: entries is FileChange[] ({status, path, newPath}), stats is
 * Map<newPath, {insertions, deletions}>.
 *
 * DIRECTION MATTERS: diff-tree runs FIRST PARENT -> MERGE
 * (`<merge>^1 <merge>`). The reversed order (`<merge> <merge>^1`) diffs
 * merge -> parent and reports the branch files as DELETED — the exact
 * phantom-ghost trap in DESIGN.md §4.1. Two separate diff-tree calls
 * are used because one call with both --name-status and --numstat
 * interleaves the two line formats, which cannot be parsed reliably.
 */
function getMergeDiff(repoPath, mergeHash) {
  const parent = `${mergeHash}^1`;
  const nsOut = runGit(repoPath, [
    'diff-tree', '-r', '-M', '--no-commit-id', '--name-status', parent, mergeHash
  ]);
  const entries = [];
  for (const line of nsOut.split('\n')) {
    if (!line) continue;
    const parts = line.split('\t');
    if (parts.length < 2) continue;
    // Status may carry a similarity index (e.g. R100) — strip it.
    const status = parts[0].replace(/\d+$/, '').trim();
    if (!['A', 'M', 'D', 'R', 'C', 'T'].includes(status)) continue;
    entries.push({
      status,
      path: parts[1],
      newPath: (status === 'R' || status === 'C') && parts.length >= 3 ? parts[2] : null
    });
  }

  const numOut = runGit(repoPath, [
    'diff-tree', '-r', '-M', '--no-commit-id', '--numstat', parent, mergeHash
  ]);
  const stats = new Map();
  for (const line of numOut.split('\n')) {
    const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
    if (!m) continue;
    const [, newPath] = splitRenamePath(m[3]);
    stats.set(newPath, {
      insertions: m[1] === '-' ? 0 : parseInt(m[1], 10),
      deletions: m[2] === '-' ? 0 : parseInt(m[2], 10)
    });
  }
  return { entries, stats };
}

/**
 * Fill in file data for merge commits (git log skips merge diffs).
 * Only fills merges whose log entry is missing or empty — parseNameStatus
 * creates an (empty) entry for every `commit:` header, so a plain
 * `.has()` check would wrongly skip every merge.
 */
function fillMergeFileData(repoPath, records, nameStatusMap, numstatMap) {
  for (const record of records) {
    if (record.parents.length <= 1) continue;
    const existing = nameStatusMap.get(record.hash);
    if (existing && existing.length > 0) continue;
    try {
      const { entries, stats } = getMergeDiff(repoPath, record.hash);
      nameStatusMap.set(record.hash, entries);
      numstatMap.set(record.hash, stats);
    } catch {
      // Keep whatever the log gave us (possibly nothing).
    }
  }
}

/**
 * Generate full graveyard from repo
 */
function generateGraveyard(repoPath, absPath, maxCommits) {
  // Get commit count and check truncation
  const repoCommitTotal = getCommitCount(repoPath);
  const truncated = repoCommitTotal > maxCommits;
  
  // Get HEAD branch info
  const headBranch = getHeadBranch(repoPath);
  const branches = getBranches(repoPath);
  
  // Get current HEAD commit
  const headCommit = getHeadCommit(repoPath);
  
  // Step 1: Get all commits in topo order (oldest first)
  const logArgs = ['log', '--all', '--topo-order', '--reverse'];
  logArgs.push(`--format=%H%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%s%x1e`);
  
  let logOutput;
  if (truncated) {
    // Get more than maxCommits to ensure we have the most recent N in topo order
    // We need all commits to build proper parent chains, then truncate
    logOutput = runGit(repoPath, logArgs);
  } else {
    logOutput = runGit(repoPath, logArgs);
  }
  
  const rawRecords = parseLog(logOutput);
  
  // Truncate: keep most recent N commits in topo order (which is reverse of array order now)
  let records = rawRecords;
  if (truncated && rawRecords.length > maxCommits) {
    // rawRecords is oldest-first, so slice from the end to get most recent N
    records = rawRecords.slice(rawRecords.length - maxCommits);
  }
  
  // Step 2: Get name-status data for all commits
  const nameStatusArgs = ['log', '--all', '--topo-order', '--reverse', '--name-status', '-M'];
  nameStatusArgs.push('--format=commit:%H');
  const nameStatusOutput = runGit(repoPath, nameStatusArgs);
  
  // Step 3: Get numstat data for all commits
  const numstatArgs = ['log', '--all', '--topo-order', '--reverse', '--numstat'];
  numstatArgs.push('--format=commit:%H');
  const numstatOutput = runGit(repoPath, numstatArgs);
  
  // Step 4: Parse the data
  const nameStatusMap = parseNameStatus(nameStatusOutput);
  const numstatMap = parseNumstat(numstatOutput);
  
  // Step 5: Fill in merge file data (diff-tree for merge commits)
  fillMergeFileData(repoPath, records, nameStatusMap, numstatMap);
  
  // Step 6: Join file data for each commit
  const fileDataByHash = new Map();
  for (const record of records) {
    const fileData = joinFileData(record, nameStatusMap, numstatMap);
    fileDataByHash.set(record.hash, fileData);
  }
  
  // Step 7: Build tombstones
  const tombstones = buildTombstones(records, fileDataByHash);
  
  // Step 8: Build paths
  const paths = buildPaths(branches, headBranch);
  
  // Step 9: Build ghosts from the SAME (possibly truncated) record set
  // and the same filled maps as the tombstones, mirroring the prototype:
  // births before the window surface as null-birth ghosts; deaths
  // before the window are out of scope. Ghosts whose death stone is
  // outside the window cannot exist here by construction.
  const ghosts = buildGhosts(records, nameStatusMap);
  
  // Step 10: Layout - assign lanes
  const lanes = assignLanes(records, branches.map(b => ({ name: b.name, tip: b.tip, is_head: b.name === headBranch })));
  
  // Step 11: Layout tombstones with coordinates
  const laidOutTombstones = layoutTombstones(tombstones, lanes);
  
  // Step 12: Layout ghosts (they use death stone positions)
  const tombstonesByHash = new Map();
  for (const stone of laidOutTombstones) {
    tombstonesByHash.set(stone.hash, stone);
  }
  const laidOutGhosts = layoutGhosts(ghosts, tombstonesByHash);
  
  // Step 13: Layout paths with lane
  const laidOutPaths = layoutPaths(paths, lanes);
  
  // Step 14: Build authors list (sorted unique)
  const authorsSet = new Set();
  for (const record of records) {
    if (record.author) authorsSet.add(record.author);
  }
  const authors = [...authorsSet].sort();
  
  // Step 15: Build meta object
  const meta = {
    repo: absPath,
    commit_count: laidOutTombstones.length,
    repo_commit_total: repoCommitTotal,
    truncated: truncated,
    empty: false,
    branches: branches.map(b => b.name).sort(),
    authors: authors,
    ghost_count: laidOutGhosts.length,
    generated_at: new Date().toISOString()
  };
  
  // Step 16: Build final graveyard object with keys in exact order
  const graveyard = {
    meta,
    tombstones: laidOutTombstones,
    paths: laidOutPaths,
    ghosts: laidOutGhosts
  };
  
  return graveyard;
}

/**
 * Generate empty graveyard JSON object
 */
function generateEmptyGraveyard(repoPath, absPath) {
  const now = new Date().toISOString();
  
  return {
    meta: {
      repo: absPath,
      commit_count: 0,
      repo_commit_total: 0,
      truncated: false,
      empty: true,
      branches: [],
      authors: [],
      ghost_count: 0,
      generated_at: now
    },
    tombstones: [],
    paths: [],
    ghosts: []
  };
}

/**
 * Write output atomically: temp file then rename
 */
function writeAtomically(outPath, data) {
  const dir = path.dirname(outPath);
  const tmpPath = path.join(dir, `.graveyard-tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  
  try {
    // Write to temp file
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
    
    // Rename onto target (atomic on same filesystem)
    fs.renameSync(tmpPath, outPath);
  } catch (err) {
    // Clean up temp file if it exists
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch (cleanupErr) {
        // Ignore cleanup errors
      }
    }
    throw err;
  }
}

/**
 * Main entry point
 */
function main() {
  // Parse arguments
  const { repoPath, outPath, maxCommits } = parseArgs();
  
  // Validate repo (exit 2 if not a git repo)
  const { valid, absPath } = validateRepo(repoPath);
  if (!valid) {
    // validateRepo already exits with 2
    return;
  }
  
  // Check for empty repo
  const empty = isEmptyRepo(absPath);
  if (empty) {
    const graveyard = generateEmptyGraveyard(repoPath, absPath);
    writeAtomically(outPath, graveyard);
    console.log(`Empty repository handled. Wrote empty graveyard to: ${outPath}`);
    process.exit(0);
  }
  
  // Generate full graveyard
  try {
    const graveyard = generateGraveyard(absPath, absPath, maxCommits);
    writeAtomically(outPath, graveyard);
    console.log(`Graveyard generated successfully. Wrote to: ${outPath}`);
    process.exit(0);
  } catch (err) {
    console.error(`Error generating graveyard: ${err.message}`);
    process.exit(1);
  }
}

main();
