/**
 * Layout algorithm for graveyard model.
 * Pure functions only — no git calls, no dependencies beyond Node built-ins.
 * 
 * Implements DESIGN.md §2: branch lanes + hash jitter.
 * - HEAD branch's first-parent chain = lane 0
 * - Other branches (name order) get next lanes
 * - Orphan commits inherit first child's lane (hash order) or get fresh lane
 * - x = lane × 170 + jitter(hash, 0, 18), y = (n−1−i) × 110 + jitter(hash, 4, 22)
 */

/**
 * Assign lane numbers to commits based on branch structure.
 * 
 * Algorithm:
 * 1. Order branches: HEAD first, then remaining by name
 * 2. For each branch whose tip has no lane yet:
 *    - Walk first-parent chain from tip, assign next lane to unlaned commits
 *    - Branch gets that lane number
 * 3. Leftover commits (newest-first, reverse topo order):
 *    - Inherit lane of first child (hash order) that has a lane
 *    - Else get fresh lane number
 * 
 * @param {Array} records - CommitRecord[] in topo order (oldest-first)
 * @param {Array} branches - [{name, tip, is_head}] from buildPaths input
 * @returns {Map<string, number>} - Map<hash, lane>
 */
export function assignLanes(records, branches) {
  const laneMap = new Map();
  const recordsByHash = new Map();
  
  // Build lookup map
  for (const record of records) {
    recordsByHash.set(record.hash, record);
  }
  
  // Sort branches: HEAD first, then by name
  const sortedBranches = [...branches].sort((a, b) => {
    if (a.is_head && !b.is_head) return -1;
    if (!a.is_head && b.is_head) return 1;
    return a.name.localeCompare(b.name);
  });
  
  // Assign lanes to branch first-parent chains
  let nextLane = 0;
  for (const branch of sortedBranches) {
    // If tip already has a lane, skip this branch
    if (laneMap.has(branch.tip)) {
      continue;
    }
    
    // Walk first-parent chain from tip
    let currentHash = branch.tip;
    while (currentHash) {
      // Only assign to commits in our records set
      if (recordsByHash.has(currentHash)) {
        if (!laneMap.has(currentHash)) {
          laneMap.set(currentHash, nextLane);
        }
      } else {
        // Commit not in our set (e.g., outside truncated window)
        // Check first parent anyway to continue the chain
      }
      
      const record = recordsByHash.get(currentHash);
      if (!record || !record.parents || record.parents.length === 0) {
        break;
      }
      
      // Follow first parent (parents[0])
      currentHash = record.parents[0];
    }
    
    nextLane++;
  }
  
  // Process leftover commits (newest-first)
  // Reverse topo order means we start with newest
  for (let i = records.length - 1; i >= 0; i--) {
    const record = records[i];
    
    if (laneMap.has(record.hash)) {
      // Already assigned
      continue;
    }
    
    // Find first child (by hash) that has a lane
    // Children are commits where this commit is in their parents list
    // Sort children by hash for determinism
    const children = [];
    for (const other of records) {
      if (other.parents.includes(record.hash)) {
        children.push(other);
      }
    }
    children.sort((a, b) => a.hash.localeCompare(b.hash));
    
    // Look for a child with a lane
    let childLane = null;
    for (const child of children) {
      if (laneMap.has(child.hash)) {
        childLane = laneMap.get(child.hash);
        break;
      }
    }
    
    if (childLane !== null) {
      laneMap.set(record.hash, childLane);
    } else {
      // Fresh lane
      laneMap.set(record.hash, nextLane);
      nextLane++;
    }
  }
  
  return laneMap;
}

/**
 * Compute jitter offset for a hash.
 * Deterministic: same hash + salt + span always give same offset.
 * 
 * @param {string} hash - Full commit hash (hex string)
 * @param {number} salt - Byte offset into hash (e.g., 0 for first 4 chars, 4 for next 4)
 * @param {number} span - Maximum absolute jitter value (e.g., 18 for x, 22 for y)
 * @returns {number} - Jitter offset in range [-span, span]
 */
export function jitter(hash, salt, span) {
  // Extract 4 hex characters starting at salt offset.
  // Modulo formula — MUST match the validated prototype exactly
  // (DESIGN.md §2: jitter derives from hash bytes; acceptance test #5
  // requires identical (hash, x, y) triples across implementations).
  const hexPart = hash.slice(salt, salt + 4);
  const value = parseInt(hexPart, 16);

  // Map to [-span, span] via modulo over the 2*span+1 possible offsets.
  return (value % (2 * span + 1)) - span;
}

/**
 * Layout tombstones with x, y coordinates.
 * 
 * @param {Array} tombstones - Array of tombstone objects from buildTombstones
 * @param {Map<string, number>} laneMap - Map<hash, lane> from assignLanes
 * @returns {Array} - NEW array with lane, x, y added to each tombstone
 */
export function layoutTombstones(tombstones, laneMap) {
  const n = tombstones.length;
  
  return tombstones.map((tombstone, i) => {
    const lane = laneMap.get(tombstone.hash) ?? 0;
    const x = lane * 170 + jitter(tombstone.hash, 0, 18);
    const y = (n - 1 - i) * 110 + jitter(tombstone.hash, 4, 22);
    
    return {
      ...tombstone,
      lane,
      x,
      y
    };
  });
}

/**
 * Layout ghosts with x, y coordinates based on their death stone.
 * 
 * @param {Array} ghosts - Array of ghost objects from buildGhosts
 * @param {Map<string, Object>} tombstonesByHash - Map<hash, tombstone> for lookup
 * @returns {Array} - NEW array with x, y added to each ghost
 */
export function layoutGhosts(ghosts, tombstonesByHash) {
  return ghosts.map(ghost => {
    const deathStone = tombstonesByHash.get(ghost.died_commit);
    
    if (!deathStone) {
      // Fallback: place at origin if stone not found
      return {
        ...ghost,
        x: 0,
        y: 0
      };
    }
    
    return {
      ...ghost,
      x: deathStone.x + 46,
      y: deathStone.y - 30
    };
  });
}

/**
 * Layout paths with lane numbers.
 * 
 * @param {Array} paths - Array of path objects from buildPaths
 * @param {Map<string, number>} laneMap - Map<hash, lane> from assignLanes
 * @returns {Array} - NEW array with lane added to each path
 */
export function layoutPaths(paths, laneMap) {
  return paths.map(path => {
    const lane = laneMap.get(path.tip) ?? 0;
    // Key order matches the DESIGN.md §1 schema (lane before is_head),
    // so the emitted JSON is byte-identical to the prototype's for the
    // same repo (except meta.generated_at).
    return {
      name: path.name,
      tip: path.tip,
      tip_short: path.tip_short,
      lane,
      is_head: path.is_head
    };
  });
}

/**
 * Determine the next available lane number from a laneMap.
 * 
 * @param {Map<string, number>} laneMap - Map<hash, lane>
 * @returns {number} - Maximum lane + 1
 */
export function nextLane(laneMap) {
  let maxLane = -1;
  for (const lane of laneMap.values()) {
    if (lane > maxLane) {
      maxLane = lane;
    }
  }
  return maxLane + 1;
}

/**
 * Assert injectivity: no two tombstones share the same (x, y) position.
 * Throws an error if collision is detected.
 * 
 * @param {Array} tombstones - Array of tombstones with x, y properties
 */
export function assertInjectivity(tombstones) {
  const seen = new Set();
  
  for (const stone of tombstones) {
    const key = `${stone.x},${stone.y}`;
    if (seen.has(key)) {
      throw new Error(`Injectivity violation: (${stone.x}, ${stone.y}) appears more than once`);
    }
    seen.add(key);
  }
}