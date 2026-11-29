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