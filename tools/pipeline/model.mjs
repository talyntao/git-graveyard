/**
 * Build graveyard model from parsed records and file data.
 * Pure functions only — no git calls, no dependencies beyond Node built-ins.
 */

/**
 * Build tombstones array from commit records and file data.
 * 
 * @param {Array} records - CommitRecord[] from parseLog
 * @param {Map} fileDataByHash - Map<hash, {files: [{path, status, insertions, deletions}]}>
 * @returns {Array} - Array of tombstone objects
 */
export function buildTombstones(records, fileDataByHash) {
  const emittedHashes = new Set(records.map(r => r.hash));
  
  return records.map(record => {
    // Filter parents to only those present in the emitted set
    const parents = record.parents.filter(p => emittedHashes.has(p));
    
    // Get file data for this commit. Accepts either the {files} object
    // shape or a bare FileChange[] (what joinFileData returns).
    const fileDataEntry = fileDataByHash.get(record.hash);
    const files = Array.isArray(fileDataEntry)
      ? fileDataEntry
      : (fileDataEntry ? fileDataEntry.files : []);
    
    // Compute totals
    let totalInsertions = 0;
    let totalDeletions = 0;
    for (const file of files) {
      totalInsertions += file.insertions;
      totalDeletions += file.deletions;
    }
    
    return {
      hash: record.hash,
      short: record.hash.substring(0, 7),
      parents,
      parent_count: record.parents.length,
      is_merge: record.parents.length > 1,
      author: record.author,
      email: record.email,
      date: record.date,
      message: record.message,
      files_changed: files.length,
      files,
      insertions: totalInsertions,
      deletions: totalDeletions
    };
  });
}

/**
 * Build paths array from branches and HEAD.
 * 
 * @param {Array} branches - [{name, tip}] from git branch -a
 * @param {string|null} headBranch - HEAD branch name (null if detached)
 * @returns {Array} - Array of path objects
 */
export function buildPaths(branches, headBranch) {
  // Sort branches by name for deterministic order
  const sortedBranches = [...branches].sort((a, b) => a.name.localeCompare(b.name));
  
  return sortedBranches.map(branch => ({
    name: branch.name,
    tip: branch.tip,
    tip_short: branch.tip.substring(0, 7),
    is_head: branch.name === headBranch
  }));
}

/**
 * @typedef {Object} FileChange
 * @property {string} status - File status: 'A', 'M', 'D', 'R', 'C', 'T'
 * @property {string} path - File path (old path for R/C)
 * @property {string|null} newPath - New path for renames/copies (R/C), null otherwise
 */

/**
 * Build ghosts array from commit records and file changes.
 * 
 * Walks file lives in topo order (oldest-first) using RAW name-status entries.
 * A ghost is emitted when a file is deleted or re-added after death.
 * 
 * @param {Array} records - CommitRecord[] from parseLog, in topo order oldest-first
 * @param {Map} nameStatusMap - Map<hash, FileChange[]> from parseNameStatus
 * @returns {Array} - Array of ghost objects
 */
export function buildGhosts(records, nameStatusMap) {
  const live = new Map(); // path -> { born_hash, born_date, born_index }
  const ghosts = [];
  
  // Walk records in topo order (oldest-first, which is array order)
  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    const changes = nameStatusMap.get(record.hash) || [];
    
    // Check if this is a merge commit (parents > 1)
    const isMerge = record.parents.length > 1;
    
    for (const change of changes) {
      const { status, path, newPath } = change;
      
      switch (status) {
        case 'A': {
          // Added: if path already live AND merge, ignore (merge arrival)
          // Else if path already live, close old life as ghost with how="replaced"
          // Else start new life
          const existing = live.get(path);
          
          if (existing && isMerge) {
            // Merge arrival: ignore (file arrived via merged branch)
            continue;
          }
          
          if (existing) {
            // Non-merge re-add without recorded death: close old life as ghost
            ghosts.push({
              path,
              born_commit: existing.born_hash,
              born_date: existing.born_date,
              died_commit: record.hash,
              died_date: record.date,
              died_by: record.author,
              lifespan_days: computeLifespanDays(existing.born_date, record.date),
              lifespan_commits: i - existing.born_index,
              how: 'replaced',
              x: 0, // layout fills these in
              y: 0
            });
          }
          
          // Start new life
          live.set(path, {
            born_hash: record.hash,
            born_date: record.date,
            born_index: i
          });
          break;
        }
        
        case 'D': {
          // Deleted: if path live, close as ghost with how="deleted"
          // Else (born before walked window) emit ghost with null birth
          // At a merge commit, if the file is already dead (not in live), skip it
          // - this is a "duplicate" deletion from the merged branch that was already handled
          const existing = live.get(path);
          
          if (isMerge && !existing) {
            // At merge commit, file already dead: skip (was already handled on merged branch)
            continue;
          }
          
          if (existing) {
            // Close existing life
            ghosts.push({
              path,
              born_commit: existing.born_hash,
              born_date: existing.born_date,
              died_commit: record.hash,
              died_date: record.date,
              died_by: record.author,
              lifespan_days: computeLifespanDays(existing.born_date, record.date),
              lifespan_commits: i - existing.born_index,
              how: 'deleted',
              x: 0,
              y: 0
            });
            live.delete(path);
          } else {
            // Born before observed window: emit ghost with null birth fields
            ghosts.push({
              path,
              born_commit: null,
              born_date: null,
              lifespan_days: null,
              lifespan_commits: null,
              died_commit: record.hash,
              died_date: record.date,
              died_by: record.author,
              how: 'deleted',
              x: 0,
              y: 0
            });
          }
          break;
        }
        
        case 'R':
        case 'C': {
          // Renamed/copied: move live entry from old path to new path
          // Birth date is kept; no ghost emitted
          const existing = live.get(path);
          
          if (existing && newPath) {
            // Move to new path, preserving birth info
            live.delete(path);
            live.set(newPath, {
              born_hash: existing.born_hash,
              born_date: existing.born_date,
              born_index: existing.born_index
            });
          }
          // If old path not live, do nothing
          break;
        }
        
        case 'M':
        case 'T': {
          // Modified/type-changed: no effect on lives
          break;
        }
      }
    }
  }
  
  // Files still in live map at end of walk are alive at HEAD - no ghosts
  // Each deleted path that was re-added kept exactly one ghost (for earlier life)
  
  return ghosts;
}

/**
 * Compute lifespan in days between two ISO date strings.
 * Returns float rounded to 2 decimals, or null if either date is invalid.
 * 
 * @param {string|null} bornDate - ISO 8601 date string
 * @param {string|null} diedDate - ISO 8601 date string
 * @returns {number|null} - Days between dates, or null
 */
function computeLifespanDays(bornDate, diedDate) {
  if (!bornDate || !diedDate) {
    return null;
  }
  
  const born = new Date(bornDate);
  const died = new Date(diedDate);
  
  if (isNaN(born.getTime()) || isNaN(died.getTime())) {
    return null;
  }
  
  const diffMs = died.getTime() - born.getTime();
  const diffDays = diffMs / (1000 * 60 * 60 * 24);
  
  return Math.round(diffDays * 100) / 100; // Round to 2 decimal places
}