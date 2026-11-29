#!/usr/bin/env node
// Git Graveyard - Data Pipeline CLI
// Generates graveyard.json from a git repository
// No external dependencies - uses only Node.js built-ins

import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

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
  
  // Non-empty repo - skeleton implementation
  console.error('Error: pipeline implementation not complete yet. Only empty repositories are supported in this skeleton.');
  process.exit(1);
}

main();
