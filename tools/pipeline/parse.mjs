/**
 * Parse git log output into CommitRecord[]
 * 
 * Format: %H%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%s%x1e
 * - Records separated by \x1e (RS - record separator)
 * - Fields separated by \x1f (US - unit separator)
 * - Fields: hash, parents (space-separated), author, email, date (ISO 8601), message (subject)
 */
export function parseLog(text) {
  if (!text || typeof text !== 'string') {
    return [];
  }

  const records = [];
  const lines = text.split('\x1e');

  for (const line of lines) {
    if (!line || line.trim() === '') {
      continue;
    }

    const parts = line.split('\x1f');
    
    // Expect exactly 6 fields
    if (parts.length !== 6) {
      continue; // Skip malformed record
    }

    const [hash, parentsStr, author, email, date, message] = parts;

    // Validate hash (should be non-empty hex, 40 chars for SHA-1)
    const trimmedHash = hash.trim();
    if (!trimmedHash || !/^[0-9a-fA-F]+$/.test(trimmedHash)) {
      continue; // Skip malformed record
    }

    // Parse parents (space-separated list of hashes)
    const parents = parentsStr
      .trim()
      .split(/\s+/)
      .filter(p => p.length > 0);

    // Trim all string fields
    const trimmedAuthor = author ? author.trim() : '';
    const trimmedEmail = email ? email.trim() : '';
    const trimmedDate = date ? date.trim() : '';
    
    // Validate date (should be non-empty ISO 8601 format)
    if (!trimmedDate || trimmedDate.length === 0) {
      continue; // Skip malformed record
    }

    // Use "(no message)" for empty subjects per requirements
    const trimmedMessage = message ? message.trim() : '(no message)';

    records.push({
      hash: trimmedHash,
      parents,
      author: trimmedAuthor,
      email: trimmedEmail,
      date: trimmedDate,
      message: trimmedMessage
    });
  }

  return records;
}

/**
 * Parse git log --name-status output into Map<hash, FileChange[]>
 * 
 * Format:
 *   commit:<hash>
 *   <status>\t<path>[\t<newPath>]
 *   ...
 * 
 * Status letters: A (added), M (modified), D (deleted), R (renamed), C (copied), T (type-changed)
 * For R/C, path is old path and newPath is new path
 */
export function parseNameStatus(text) {
  const result = new Map();
  
  if (!text || typeof text !== 'string') {
    return result;
  }

  const lines = text.split('\n');
  let currentHash = null;
  let currentChanges = null;

  for (const line of lines) {
    if (line.startsWith('commit:')) {
      // Save previous commit if exists
      if (currentHash !== null && currentChanges !== null) {
        result.set(currentHash, currentChanges);
      }
      
      currentHash = line.substring(7).trim();
      currentChanges = [];
    } else if (currentHash !== null && currentChanges !== null && line.length > 0) {
      const parts = line.split('\t');
      
      if (parts.length < 2) {
        continue; // Skip malformed line
      }

      // Status may have a similarity index (e.g., "R100", "C80") - strip it
      const rawStatus = parts[0];
      // Match letter followed by digits at the end (A/M/D/T followed by nothing, or R/C followed by digits)
      const status = rawStatus.replace(/\d+$/, '').trim();
      const path = parts[1];
      const newPath = parts.length >= 3 ? parts[2] : null;

      // Validate status letter
      if (!['A', 'M', 'D', 'R', 'C', 'T'].includes(status)) {
        continue; // Skip malformed line
      }

      currentChanges.push({
        status,
        path,
        newPath: (status === 'R' || status === 'C') ? newPath : null
      });
    }
  }

  // Don't forget the last commit
  if (currentHash !== null && currentChanges !== null) {
    result.set(currentHash, currentChanges);
  }

  return result;
}

/**
 * Parse git log --numstat output into Map<hash, Map<path, {insertions, deletions}>>
 * 
 * Format:
 *   commit:<hash>
 *   <insertions>\t<deletions>\t<path>
 *   ...
 * 
 * Binary files show "- -" and become 0/0
 */
export function parseNumstat(text) {
  const result = new Map();
  
  if (!text || typeof text !== 'string') {
    return result;
  }

  const lines = text.split('\n');
  let currentHash = null;
  let currentStats = null;

  for (const line of lines) {
    if (line.startsWith('commit:')) {
      // Save previous commit if exists
      if (currentHash !== null && currentStats !== null) {
        result.set(currentHash, currentStats);
      }
      
      currentHash = line.substring(7).trim();
      currentStats = new Map();
    } else if (currentHash !== null && currentStats !== null && line.length > 0) {
      const parts = line.split('\t');
      
      if (parts.length < 3) {
        continue; // Skip malformed line
      }

      const insertionsStr = parts[0];
      const deletionsStr = parts[1];
      const path = parts[2];

      // Binary files show "- -" and become 0/0
      let insertions = 0;
      let deletions = 0;

      if (insertionsStr !== '-') {
        insertions = parseInt(insertionsStr, 10) || 0;
      }
      if (deletionsStr !== '-') {
        deletions = parseInt(deletionsStr, 10) || 0;
      }

      currentStats.set(path, { insertions, deletions });
    }
  }

  // Don't forget the last commit
  if (currentHash !== null && currentStats !== null) {
    result.set(currentHash, currentStats);
  }

  return result;
}

/**
 * Helper: Join file changes and numstat data by hash
 * 
 * For renames, join on the NEW path (per requirements)
 * - numstat path should match the new path for renames
 * - name-status has both old (path) and new (newPath) paths
 */
export function joinFileData(commit, nameStatusMap, numstatMap) {
  const nameStatus = nameStatusMap.get(commit.hash) || [];
  const numstat = numstatMap.get(commit.hash) || new Map();

  const files = [];

  for (const change of nameStatus) {
    // For renames/copies, the file entry is keyed on the NEW path
    // (per DESIGN.md §1: joined on the new path for renames);
    // numstat is likewise joined on the new path.
    const joinPath = change.newPath || change.path;
    const stats = numstat.get(joinPath) || { insertions: 0, deletions: 0 };

    files.push({
      path: joinPath,
      status: change.status,
      insertions: stats.insertions,
      deletions: stats.deletions
    });
  }

  return files;
}