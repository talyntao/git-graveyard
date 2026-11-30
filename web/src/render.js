// Painter - renders the graveyard scene
// Pure function: paintScene(ctx, model, view) -> void
// No DOM, no external state (except view.time for animations)

import { mapBounds } from './walk.js';

// Palette A "Moonlit Slate" - DESIGN.md §6
const PALETTE = {
  sky: '#14182E',      // far background
  grassMid: '#3F4A3D', // ground
  shadow: '#1E2A24',   // deep shadow patches
  gravel: '#685E4F',   // branch paths
  stoneMid: '#8A9B98',    // tombstone mid
  stoneShadow: '#2B2E30', // tombstone shadow
  stoneHighlight: '#D4DCD9', // tombstone highlight
  bone: '#F2E1C7',     // text
  lanternOrange: '#FF7A00', // interactive ONLY
  candleAmber: '#B3661D', // lit candles
  ghostGlow: '#6E9F81', // ghosts
  mergePlum: '#893C73', // merge commits
  branchBlue: '#467392' // branch paths
};

// LANE_TINTS: muted rotation derived from the palette family
// stone/grass/blue/plum family
const LANE_TINTS = [
  PALETTE.grassMid,     // lane 0: grass
  PALETTE.branchBlue,   // lane 1: branch blue
  PALETTE.mergePlum,    // lane 2: plum
  '#5D6D7E',            // lane 3: gray-green
  '#634A38',            // lane 4: gravel brown
  '#7A6A7F',            // lane 5: muted plum
];

/**
 * Compute deterministic deep-shadow patch positions
 * Uses a stable hash of grid cell coordinates
 * @param {number} gridX - grid cell X coordinate
 * @param {number} gridY - grid cell Y coordinate
 * @param {number} cellSize - size of each grid cell
 * @returns {boolean} true if this cell should have a shadow patch
 */
function hasShadowPatch(gridX, gridY, cellSize = 64) {
  // Stable hash using a simple mixing function
  // Based on grid coordinates, deterministic across runs
  let h = (gridX * 73856093 ^ gridY * 19349663) >>> 0;
  h = (h ^ (h >> 16)) * 2246822507 >>> 0;
  h = (h ^ (h >> 13)) >>> 0;
  // Use low 8 bits for a 1-in-4 chance of shadow
  return (h & 3) === 0;
}

/**
 * Compute stone height based on commit size (insertions + deletions)
 * Monotonic in commit size, minimum 18, capped at 64.
 * Shape: clamp(18 + 2.2 * sqrt(ins + del), 18, 64)
 * @param {Object} tombstone - tombstone object with insertions and deletions
 * @returns {number} height in pixels, range [18, 64]
 */
export function stoneHeightPx(tombstone) {
  const size = (tombstone.insertions ?? 0) + (tombstone.deletions ?? 0);
  const raw = 18 + 2.2 * Math.sqrt(size);
  return Math.max(18, Math.min(64, Math.floor(raw)));
}

/**
 * Pick stone style based on era band (topo index tertile)
 * - First third (i/n < 1/3): {gothic, obelisk, cross}
 * - Middle third (1/3 <= i/n < 2/3): {rounded, square}
 * - Last third (i/n >= 2/3): {square, wooden, rounded}
 * Pick within band deterministically from hash char code sum mod band size.
 * @param {Object} tombstone - tombstone object
 * @param {Object} model - graveyard model with tombstones array
 * @returns {string} one of: "gothic", "obelisk", "cross", "rounded", "square", "wooden"
 */
export function pickStoneStyle(tombstone, model) {
  const tombstones = model.tombstones || [];
  const n = tombstones.length;
  if (n === 0) return 'square'; // fallback
  
  // Find tombstone index in topo order
  const idx = tombstones.findIndex(t => t.hash === tombstone.hash);
  if (idx === -1) return 'square'; // fallback
  
  const ratio = idx / n;
  let styles;
  
  if (ratio < 1/3) {
    styles = ['gothic', 'obelisk', 'cross'];
  } else if (ratio < 2/3) {
    styles = ['rounded', 'square'];
  } else {
    styles = ['square', 'wooden', 'rounded'];
  }
  
  // Deterministic pick from hash char code sum mod band size
  let hashSum = 0;
  for (let i = 0; i < tombstone.hash.length; i++) {
    hashSum += tombstone.hash.charCodeAt(i);
  }
  const pick = hashSum % styles.length;
  return styles[pick];
}

/**
 * Compute aging parameters for a tombstone
 * @param {Object} tombstone - tombstone object with date
 * @param {Object} model - graveyard model with tombstones array
 * @returns {{ tiltDeg: number, moss: number, chips: number, crack: number, desat: number }}
 *   - tiltDeg: -8..+8 degrees derived from hash, scaled by neglect
 *   - moss: probability (0..1) for moss patches, scaled by neglect
 *   - chips: probability (0..1) for corner chips, scaled by neglect
 *   - crack: probability (0..1) for crack line, scaled by neglect
 *   - desat: 0..0.6, neglect * 0.6
 */
export function agingParams(tombstone, model) {
  const tombstones = model.tombstones || [];
  if (tombstones.length === 0) {
    return { tiltDeg: 0, moss: 0, chips: 0, crack: 0, desat: 0 };
  }
  
  // Find newest and oldest dates
  let newestDate = null;
  let oldestDate = null;
  
  for (const stone of tombstones) {
    const date = new Date(stone.date);
    if (!newestDate || date > newestDate) newestDate = date;
    if (!oldestDate || date < oldestDate) oldestDate = date;
  }
  
  // Compute neglect: (newest - this) / (newest - oldest)
  // 0 for newest stone, 1 for oldest
  const thisDate = new Date(tombstone.date);
  let neglect = 0;
  
  if (newestDate && oldestDate && newestDate !== oldestDate) {
    neglect = (newestDate - thisDate) / (newestDate - oldestDate);
  }
  
  // Clamp to [0, 1]
  neglect = Math.max(0, Math.min(1, neglect));
  
  // Tilt: derive from hash, scale by (0.3 + 0.7 * neglect)
  // Sum of first 4 hex chars, map to [-8, +8]
  let hashVal = 0;
  for (let i = 0; i < Math.min(4, tombstone.hash.length); i++) {
    hashVal += tombstone.hash.charCodeAt(i);
  }
  const tiltBase = ((hashVal % 17) - 8); // [-8, +8]
  const tiltDeg = tiltBase * (0.3 + 0.7 * neglect);
  
  // Probabilities: derived from hash bytes, scaled by neglect
  // Byte 0-3: moss, Byte 4-7: chips, Byte 8-11: crack
  let moss = 0;
  let chips = 0;
  let crack = 0;
  
  if (tombstone.hash.length >= 4) {
    const mossByte = parseInt(tombstone.hash.slice(0, 2), 16);
    moss = (mossByte / 255) * neglect;
  }
  if (tombstone.hash.length >= 8) {
    const chipsByte = parseInt(tombstone.hash.slice(4, 6), 16);
    chips = (chipsByte / 255) * neglect;
  }
  if (tombstone.hash.length >= 12) {
    const crackByte = parseInt(tombstone.hash.slice(8, 10), 16);
    crack = (crackByte / 255) * neglect;
  }
  
  const desat = neglect * 0.6;
  
  return { tiltDeg, moss, chips, crack, desat };
}

/**
 * Path builders for the six stone silhouette types
 * Each draws a path relative to a (width, height) footprint,
 * with the base at y=0 and body rising upward (negative y).
 * All paths are closed for filling.
 */

/**
 * Rounded slab: wide, rounded corners, flat top
 */
function drawRoundedSlab(ctx, width, height) {
  const r = Math.min(width, height) / 4;
  ctx.roundRect(-width/2, -height, width, height, r);
}

/**
 * Square slab: rectangular with sharp corners
 */
function drawSquareSlab(ctx, width, height) {
  ctx.rect(-width/2, -height, width, height);
}

/**
 * Gothic point: narrow base, pointed top
 */
function drawGothicPoint(ctx, width, height) {
  const baseW = width;
  const topW = width * 0.4;
  const splitH = height * 0.7;
  
  ctx.beginPath();
  ctx.moveTo(-baseW/2, 0);           // bottom-left
  ctx.lineTo(baseW/2, 0);            // bottom-right
  ctx.lineTo(topW/2, -splitH);       // shoulder-right
  ctx.lineTo(0, -height);            // tip
  ctx.lineTo(-topW/2, -splitH);      // shoulder-left
  ctx.closePath();
}

/**
 * Cross: Latin cross shape with vertical and horizontal bars
 */
function drawCross(ctx, width, height) {
  const crossW = width * 0.4;
  const barY = height * 0.65;
  const barH = height * 0.15;
  
  ctx.beginPath();
  // Vertical stem
  ctx.rect(-width/6, -height, width/3, height);
  // Horizontal bar
  ctx.rect(-crossW/2, -barY - barH/2, crossW, barH);
  ctx.closePath();
}

/**
 * Obelisk: tapered pyramid with pointed top
 */
function drawObelisk(ctx, width, height) {
  const topW = width * 0.3;
  const splitH = height * 0.85;
  
  ctx.beginPath();
  ctx.moveTo(-width/2, 0);           // bottom-left
  ctx.lineTo(width/2, 0);            // bottom-right
  ctx.lineTo(topW/2, -splitH);       // shoulder-right
  ctx.lineTo(0, -height);            // tip
  ctx.lineTo(-topW/2, -splitH);      // shoulder-left
  ctx.closePath();
}

/**
 * Wooden marker: simple upright plank with pointed top
 */
function drawWoodenMarker(ctx, width, height) {
  const topW = width * 0.3;
  const splitH = height * 0.8;
  
  ctx.beginPath();
  ctx.moveTo(-width/2, 0);           // bottom-left
  ctx.lineTo(width/2, 0);            // bottom-right
  ctx.lineTo(width/4, -splitH);      // shoulder-right
  ctx.lineTo(0, -height);            // tip
  ctx.lineTo(-width/4, -splitH);     // shoulder-left
  ctx.closePath();
}

/**
 * Get path builder function by style name
 * @param {string} style - one of the six style names
 * @returns {Function} - function(ctx, width, height)
 */
function getPathBuilder(style) {
  switch (style) {
    case 'rounded': return drawRoundedSlab;
    case 'square': return drawSquareSlab;
    case 'gothic': return drawGothicPoint;
    case 'cross': return drawCross;
    case 'obelisk': return drawObelisk;
    case 'wooden': return drawWoodenMarker;
    default: return drawSquareSlab;
  }
}

/**
 * Apply aging transform: rotation, moss patches, chips, crack, desaturation
 * @param {Object} params - aging parameters
 * @param {number} width - stone width
 * @param {number} height - stone height
 * @returns {{ transform: string, fillStyle: string, outline: boolean }}
 */
function applyAging(ctx, params, width, height) {
  const { tiltDeg, moss, chips, crack, desat } = params;
  
  // Apply rotation (tilt) around the base center
  // Rotate around bottom center: translate to (-width/2, 0), rotate, translate back
  ctx.transform(1, 0, Math.tan((tiltDeg * Math.PI / 180) * 0.3), 1, -width/2 * (1 - Math.cos(tiltDeg * Math.PI / 180)), 0);
  
  // Desaturation: mix stone colors toward gray
  // We'll handle this at the fill stage by adjusting the fill color
  return { desat };
}

/**
 * Draw moss patches at the base
 */
function drawMoss(ctx, width, height, mossAmount) {
  if (mossAmount <= 0) return;
  
  ctx.fillStyle = PALETTE.grassMid;
  const patchCount = Math.floor(mossAmount * 4) + 1;
  
  for (let i = 0; i < patchCount; i++) {
    const x = -width/2 + (i * width / patchCount) + (width / patchCount) * 0.2;
    const w = width / patchCount * 0.6;
    const h = height * 0.15 * mossAmount;
    
    ctx.beginPath();
    ctx.ellipse(x, 0, w/2, h, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draw corner chips
 */
function drawChips(ctx, width, height, chipsAmount) {
  if (chipsAmount <= 0) return;
  
  ctx.fillStyle = PALETTE.shadow;
  const chipCount = Math.floor(chipsAmount * 3);
  
  for (let i = 0; i < chipCount; i++) {
    const corner = i % 4;
    const size = (width + height) / 20 * chipsAmount;
    const offset = (width + height) / 15;
    
    ctx.beginPath();
    if (corner === 0) { // bottom-left
      ctx.moveTo(-width/2, -offset);
      ctx.lineTo(-width/2 + size, 0);
      ctx.lineTo(-width/2, 0);
    } else if (corner === 1) { // bottom-right
      ctx.moveTo(width/2 - size, 0);
      ctx.lineTo(width/2, -offset);
      ctx.lineTo(width/2, 0);
    } else if (corner === 2) { // top-left
      ctx.moveTo(-width/2, -height + offset);
      ctx.lineTo(-width/2 + size, -height);
      ctx.lineTo(-width/2, -height);
    } else { // top-right
      ctx.moveTo(width/2 - size, -height);
      ctx.lineTo(width/2, -height + offset);
      ctx.lineTo(width/2, -height);
    }
    ctx.fill();
  }
}

/**
 * Draw a crack polyline - deterministic based on hash
 */
function drawCrack(ctx, width, height, crackAmount, tombstone) {
  if (crackAmount <= 0) return;
  
  ctx.strokeStyle = PALETTE.shadow;
  ctx.lineWidth = 1;
  
  ctx.beginPath();
  ctx.moveTo(0, -height * 0.2);
  
  const segments = 5 + Math.floor(crackAmount * 5);
  let x = 0;
  let y = -height * 0.2;
  
  // Deterministic pseudo-random from hash bytes
  let hashIdx = 12; // Start after crack-related bytes
  for (let i = 1; i <= segments; i++) {
    let byteVal = 0;
    if (hashIdx + 1 < tombstone.hash.length) {
      byteVal = parseInt(tombstone.hash.slice(hashIdx, hashIdx + 2), 16);
      hashIdx += 2;
    } else {
      // Wrap around if needed
      hashIdx = 12;
      byteVal = parseInt(tombstone.hash.slice(hashIdx, hashIdx + 2), 16);
      hashIdx += 2;
    }
    const randomX = (byteVal / 255 - 0.5) * width * 0.3;
    x += randomX;
    y -= height / segments;
    ctx.lineTo(x, y);
  }
  ctx.stroke();
}

/**
 * Draw author initials as stroke marks
 * First letters of first and last name parts, max 2 glyphs
 * Centered on the stone
 */
function drawAuthorInitials(ctx, tombstone, width, height) {
  const author = tombstone.author || '';
  const parts = author.split(/\s+/);
  
  if (parts.length === 0) return;
  
  // Get first letter of first part and last part (if different)
  let initials = parts[0][0] || '';
  if (parts.length > 1 && parts[0] !== parts[parts.length - 1]) {
    initials += parts[parts.length - 1][0] || '';
  }
  
  if (!initials) return;
  
  ctx.fillStyle = PALETTE.bone;
  ctx.font = `bold ${Math.min(width, height) * 0.25}px monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  
  // Slight offset upward from center
  ctx.fillText(initials, 0, -height * 0.15);
}

/**
 * Merge accent: small plum finial on top
 */
function drawMergeAccent(ctx, width, height) {
  ctx.fillStyle = PALETTE.mergePlum;
  
  // Draw a small diamond/finial at the top center
  const size = Math.min(width, height) * 0.2;
  const y = -height - size * 0.5;
  
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(size/2, y + size/2);
  ctx.lineTo(0, y + size);
  ctx.lineTo(-size/2, y + size/2);
  ctx.closePath();
  ctx.fill();
}

/**
 * Apply lane tint to stone colors
 * @param {Object} baseColor - original color string
 * @param {number} lane - lane index
 * @param {number} desat - desaturation factor
 * @returns {string} tinted color
 */
function applyLaneTint(baseColor, lane, desat) {
  // Simple implementation: mix toward lane tint
  // In a real implementation, we'd parse RGB and mix
  // For now, return base - lane tint adds subtle color variation
  return baseColor;
}

/**
 * Apply desaturation to a color by mixing toward gray
 * @param {string} color - CSS color string
 * @param {number} amount - 0=none, 1=full gray
 * @returns {string} desaturated color
 */
function desaturate(color, amount) {
  if (amount <= 0) return color;
  
  // Parse hex to RGB
  let r = 0, g = 0, b = 0;
  if (color.length === 7) {
    r = parseInt(color.slice(1, 3), 16);
    g = parseInt(color.slice(3, 5), 16);
    b = parseInt(color.slice(5, 7), 16);
  } else if (color.length === 4) {
    r = parseInt(color[1] + color[1], 16);
    g = parseInt(color[2] + color[2], 16);
    b = parseInt(color[3] + color[3], 16);
  }
  
  // Mix toward gray (average of RGB)
  const gray = (r + g + b) / 3;
  r = Math.round(r + (gray - r) * amount);
  g = Math.round(g + (gray - g) * amount);
  b = Math.round(b + (gray - b) * amount);
  
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Paint a single tombstone
 * @param {CanvasRenderingContext2D} ctx - canvas context
 * @param {Object} tombstone - tombstone object
 * @param {Object} model - graveyard model
 * @param {number} x - screen X position
 * @param {number} y - screen Y position (base)
 */
function paintStone(ctx, tombstone, model, x, y) {
  const width = 40;
  const height = stoneHeightPx(tombstone);
  const style = pickStoneStyle(tombstone, model);
  const aging = agingParams(tombstone, model);
  const lane = tombstone.lane ?? 0;
  
  // Get lane tint and apply
  const laneTint = LANE_TINTS[lane % LANE_TINTS.length] || PALETTE.grassMid;
  
  // Apply lane tint to stone colors
  const stoneMidTinted = desaturate(PALETTE.stoneMid, aging.desat * 0.5);
  const stoneShadowTinted = desaturate(PALETTE.stoneShadow, aging.desat);
  const stoneHighlightTinted = desaturate(PALETTE.stoneHighlight, aging.desat);
  
  ctx.save();
  
  // Translate to stone position
  ctx.translate(x, y);
  
  // Apply rotation (tilt) around base center
  // Use a slight tilt factor for visual effect
  const tiltRad = (aging.tiltDeg * Math.PI) / 180;
  ctx.transform(1, 0, Math.sin(tiltRad) * 0.5, 1, 0, 0);
  
  // Get path builder
  const drawPath = getPathBuilder(style);
  
  // Draw stone body with shadow and highlight layers
  // Base shadow layer
  ctx.fillStyle = stoneShadowTinted;
  ctx.beginPath();
  drawPath(ctx, width, height);
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = PALETTE.shadow;
  ctx.stroke();
  
  // Highlight overlay for 3D effect (top-left)
  ctx.fillStyle = stoneHighlightTinted;
  ctx.beginPath();
  drawPath(ctx, width * 0.85, height * 0.85);
  ctx.translate(width * 0.05, -height * 0.05);
  ctx.fill();
  
  // Apply aging
  drawMoss(ctx, width, height, aging.moss);
  drawChips(ctx, width, height, aging.chips);
  drawCrack(ctx, width, height, aging.crack, tombstone);
  
  // Draw author initials
  drawAuthorInitials(ctx, tombstone, width, height);
  
  // Merge accent if applicable
  if (tombstone.is_merge) {
    drawMergeAccent(ctx, width, height);
  }
  
  ctx.restore();
}

/**
 * Build path edges from the model for testing and rendering
 * Returns an array of {from: {x, y, hash}, to: {x, y, hash}} covering
 * exactly the parent links present in the model (skip parents not in the model).
 * @param {Object} model - graveyard model with tombstones array
 * @returns {Array<{from: {x: number, y: number, hash: string}, to: {x: number, y: number, hash: string}}>}
 */
export function buildPathEdges(model) {
  const edges = [];
  const stoneMap = new Map();
  
  // Build hash -> stone map for O(1) lookup
  for (const stone of model.tombstones || []) {
    stoneMap.set(stone.hash, stone);
  }
  
  // For each tombstone, add edges to its present parents
  for (const stone of model.tombstones || []) {
    for (const parentHash of stone.parents || []) {
      const parent = stoneMap.get(parentHash);
      if (parent) {
        edges.push({
          from: { x: parent.x, y: parent.y, hash: parent.hash },
          to: { x: stone.x, y: stone.y, hash: stone.hash }
        });
      }
    }
  }
  
  return edges;
}

/**
 * Compute perpendicular offset for a path curve
 * Deterministic based on the two hashes
 * @param {string} fromHash - parent hash
 * @param {string} toHash - child hash
 * @param {number} dx - x distance
 * @param {number} dy - y distance
 * @returns {number} perpendicular offset amount
 */
export function computeCurveOffset(fromHash, toHash, dx, dy) {
  // Compute a stable offset from hash bytes
  // Use first 8 chars of each hash to derive a value
  let hashVal = 0;
  for (let i = 0; i < Math.min(8, fromHash.length); i++) {
    hashVal = (hashVal * 31 + fromHash.charCodeAt(i)) >>> 0;
  }
  for (let i = 0; i < Math.min(8, toHash.length); i++) {
    hashVal = (hashVal * 31 + toHash.charCodeAt(i)) >>> 0;
  }
  
  // Map to [-18, +18] for a gentle curve
  return ((hashVal % 37) - 18) * 0.5;
}

/**
 * Draw a dashed gravel path from parent to child
 * @param {CanvasRenderingContext2D} ctx - canvas context
 * @param {{x: number, y: number}} from - parent position
 * @param {{x: number, y: number}} to - child position
 */
function drawPathEdge(ctx, from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  
  // Compute perpendicular offset for quadratic curve
  const offset = computeCurveOffset(from.hash, to.hash, dx, dy);
  
  // Control point: midpoint with perpendicular offset
  const cx = (from.x + to.x) / 2 - (dy ? -dy : dx) * 0.2 * (offset / 18);
  const cy = (from.y + to.y) / 2 + (dx ? dx : dy) * 0.2 * (offset / 18);
  
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.quadraticCurveTo(cx, cy, to.x, to.y);
  
  // Dashed gravel path: #685E4F, line width ~10, dash [14, 10]
  ctx.strokeStyle = PALETTE.gravel;
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.setLineDash([14, 10]);
  ctx.stroke();
  ctx.setLineDash([]);
}

/**
 * Draw branch path labels near tip stones
 * @param {CanvasRenderingContext2D} ctx - canvas context
 * @param {Object} model - graveyard model with paths array
 * @param {{camX: number, camY: number}} view - camera offset
 */
function drawBranchLabels(ctx, model, view) {
  const { camX, camY } = view;
  const stoneMap = new Map();
  
  // Build hash -> stone map
  for (const stone of model.tombstones || []) {
    stoneMap.set(stone.hash, stone);
  }
  
  // For each path, draw label at the tip
  for (const path of model.paths || []) {
    const tipStone = stoneMap.get(path.tip);
    if (!tipStone) continue;
    
    // Screen position
    const screenX = tipStone.x - camX;
    const screenY = tipStone.y - camY - 20; // Offset above stone
    
    // Draw branch name in bone text
    ctx.fillStyle = PALETTE.bone;
    ctx.font = '12px monospace, system-ui, sans-serif';
    ctx.textAlign = 'center';
    
    // Draw branch name
    ctx.fillText(path.name, screenX, screenY);
    
    // Draw branch-blue marker under text (short underline)
    const textWidth = ctx.measureText(path.name).width;
    const markerY = screenY + 2;
    
    ctx.fillStyle = PALETTE.branchBlue;
    ctx.fillRect(screenX - textWidth / 2 - 4, markerY, textWidth + 8, 2);
  }
}

/**
 * Paint the ground scene
 * - Sky band (#14182E) beyond map bounds
 * - Grass base (#3F4A3D) inside bounds
 * - Deterministic shadow patches (#1E2A24) based on grid hash
 * - Branch paths (dashed gravel curves) BEFORE tombstones
 * - Branch labels at tip stones
 * @param {CanvasRenderingContext2D} ctx - canvas context
 * @param {Object} model - graveyard model
 * @param {{camX: number, camY: number, width: number, height: number, time: number}} view - view parameters
 */
export function paintScene(ctx, model, view) {
  const { camX, camY, width, height, time } = view;
  const bounds = mapBounds(model);
  
  // Clear canvas with sky color
  ctx.fillStyle = PALETTE.sky;
  ctx.fillRect(0, 0, width, height);
  
  // Convert bounds to screen coordinates for clipping
  const boundsScreenMin = {
    x: bounds.minX - camX,
    y: bounds.minY - camY
  };
  const boundsScreenMax = {
    x: bounds.maxX - camX,
    y: bounds.maxY - camY
  };
  
  // Paint sky band beyond map bounds
  // Left side
  if (boundsScreenMin.x > 0) {
    ctx.fillStyle = PALETTE.sky;
    ctx.fillRect(0, 0, boundsScreenMin.x, height);
  }
  // Right side
  if (boundsScreenMax.x < width) {
    ctx.fillStyle = PALETTE.sky;
    ctx.fillRect(boundsScreenMax.x, 0, width - boundsScreenMax.x, height);
  }
  // Top side
  if (boundsScreenMin.y > 0) {
    ctx.fillStyle = PALETTE.sky;
    ctx.fillRect(0, 0, width, boundsScreenMin.y);
  }
  // Bottom side
  if (boundsScreenMax.y < height) {
    ctx.fillStyle = PALETTE.sky;
    ctx.fillRect(0, boundsScreenMax.y, width, height - boundsScreenMax.y);
  }
  
  // Paint grass base inside bounds
  const grassX = Math.max(0, boundsScreenMin.x);
  const grassY = Math.max(0, boundsScreenMin.y);
  const grassW = Math.min(width, boundsScreenMax.x) - grassX;
  const grassH = Math.min(height, boundsScreenMax.y) - grassY;
  
  if (grassW > 0 && grassH > 0) {
    ctx.fillStyle = PALETTE.grassMid;
    ctx.fillRect(grassX, grassY, grassW, grassH);
    
    // Paint deterministic shadow patches
    const cellSize = 64;
    const startX = Math.floor(boundsScreenMin.x / cellSize) * cellSize;
    const startY = Math.floor(boundsScreenMin.y / cellSize) * cellSize;
    const endX = boundsScreenMax.x;
    const endY = boundsScreenMax.y;
    
    ctx.fillStyle = PALETTE.shadow;
    
    for (let gy = startY; gy < endY; gy += cellSize) {
      for (let gx = startX; gx < endX; gx += cellSize) {
        // Convert screen position to grid cell coordinates
        const gridX = Math.floor(gx / cellSize);
        const gridY = Math.floor(gy / cellSize);
        
        if (hasShadowPatch(gridX, gridY, cellSize)) {
          // Only draw if within bounds
          const cellX = Math.max(grassX, gx);
          const cellY = Math.max(grassY, gy);
          const cellW = Math.min(grassX + grassW, gx + cellSize) - cellX;
          const cellH = Math.min(grassY + grassH, gy + cellSize) - cellY;
          
          if (cellW > 0 && cellH > 0) {
            ctx.fillRect(cellX, cellY, cellW, cellH);
          }
        }
      }
    }
  }
  
  // Draw branch paths BEFORE tombstones (paths run under the stones)
  const pathEdges = buildPathEdges(model);
  for (const edge of pathEdges) {
    // Convert to screen coordinates
    const fromScreen = { x: edge.from.x - camX, y: edge.from.y - camY };
    const toScreen = { x: edge.to.x - camX, y: edge.to.y - camY };
    
    // Only draw if either endpoint is within viewport (with padding)
    if ((fromScreen.x >= -50 && fromScreen.x <= width + 50 &&
         fromScreen.y >= -50 && fromScreen.y <= height + 50) ||
        (toScreen.x >= -50 && toScreen.x <= width + 50 &&
         toScreen.y >= -50 && toScreen.y <= height + 50)) {
      drawPathEdge(ctx, fromScreen, toScreen);
    }
  }
  
  // Draw branch labels at tip stones (above stones)
  drawBranchLabels(ctx, model, { camX, camY });
  
  // Draw tombstones AFTER the ground and paths
  // Tombstones are at model coordinates (x, y), need to convert to screen
  for (const stone of model.tombstones || []) {
    const screenX = stone.x - camX;
    const screenY = stone.y - camY;
    
    // Only draw if within viewport (with padding)
    if (screenX >= -50 && screenX <= width + 50 &&
        screenY >= -50 && screenY <= height + 50) {
      paintStone(ctx, stone, model, screenX, screenY);
    }
  }
  
  // Draw ghosts AFTER tombstones
  paintGhosts(ctx, model, { camX, camY, time });
}

/**
 * Compute ghost scale based on the dying commit's deletions for this path
 * scale = clamp(0.7 + sqrt(deletions) / 10, 0.7, 1.6)
 * @param {Object} ghost - ghost object with died_commit and path
 * @param {Object} model - graveyard model with tombstones array
 * @returns {number} scale factor in [0.7, 1.6]
 */
export function ghostScale(ghost, model) {
  // Find the tombstone with hash === ghost.died_commit
  const tombstone = (model.tombstones || []).find(t => t.hash === ghost.died_commit);
  
  if (!tombstone) {
    return 1.0;
  }
  
  // Find the files[] entry with path === ghost.path
  const fileEntry = (tombstone.files || []).find(f => f.path === ghost.path);
  
  if (!fileEntry) {
    return 1.0;
  }
  
  // deletions is the number of deletions in that file's commit
  const deletions = fileEntry.deletions || 0;
  const rawScale = 0.7 + Math.sqrt(deletions) / 10;
  
  // Clamp to [0.7, 1.6]
  return Math.max(0.7, Math.min(1.6, rawScale));
}

/**
 * Draw a bedsheet ghost (cute, not scary)
 * @param {CanvasRenderingContext2D} ctx - canvas context
 * @param {Object} ghost - ghost object with x, y, died_commit, path
 * @param {Object} model - graveyard model
 * @param {number} x - screen X position
 * @param {number} y - screen Y position
 * @param {number} scale - scale factor from ghostScale
 * @param {number} time - render time in ms
 * @param {number} phase - deterministic phase from hash
 */
function paintGhost(ctx, ghost, model, x, y, scale, time, phase) {
  // Base size ~26 world units wide before scaling
  const baseWidth = 26;
  const width = baseWidth * scale;
  const height = (baseWidth * 1.3) * scale; // ~34 units tall
  
  // Bob and drift calculations
  // bobY = sin(time/900 + phase) * 3
  // driftX = sin(time/1400 + phase * 2) * 2
  const bobY = Math.sin(time / 900 + phase) * 3;
  const driftX = Math.sin(time / 1400 + phase * 2) * 2;
  
  const drawX = x + driftX;
  const drawY = y + bobY;
  
  // Save context for transforms
  ctx.save();
  ctx.translate(drawX, drawY);
  
  // Radial glow behind ghost in #6E9F81 at low alpha
  const glowGradient = ctx.createRadialGradient(0, -height/2, 0, 0, -height/2, width * 0.8);
  glowGradient.addColorStop(0, 'rgba(110, 159, 129, 0.3)');
  glowGradient.addColorStop(1, 'rgba(110, 159, 129, 0)');
  ctx.fillStyle = glowGradient;
  ctx.beginPath();
  ctx.arc(0, -height/2, width * 0.8, 0, Math.PI * 2);
  ctx.fill();
  
  // Ghost body: dome (arc top) in near-white sage
  // Mix of #D4DCD9 and ghost glow #6E9F81
  const bodyColor = '#9FB5AA'; // approx mix of #D4DCD9 and #6E9F81
  
  ctx.fillStyle = bodyColor;
  ctx.strokeStyle = '#6E9F81';
  ctx.lineWidth = 1;
  
  // Dome body (arc top)
  ctx.beginPath();
  ctx.arc(0, -height/2, width/2, Math.PI, 0); // top dome
  ctx.lineTo(width/2, height/2); // right side down
  ctx.lineTo(-width/2, height/2); // bottom center
  ctx.closePath();
  ctx.fill();
  
  // Wavy hem at bottom (3-point wave)
  ctx.beginPath();
  ctx.moveTo(-width/2, height/2);
  ctx.quadraticCurveTo(-width/4, height/2 + 3, 0, height/2);
  ctx.quadraticCurveTo(width/4, height/2 + 3, width/2, height/2);
  ctx.stroke();
  
  // Two big dark eyes (#2B2E30)
  ctx.fillStyle = '#2B2E30';
  const eyeY = -height/4;
  const eyeOffset = width * 0.25;
  const eyeSize = width * 0.12;
  
  // Left eye
  ctx.beginPath();
  ctx.ellipse(-eyeOffset, eyeY, eyeSize, eyeSize * 1.2, 0, 0, Math.PI * 2);
  ctx.fill();
  
  // Right eye
  ctx.beginPath();
  ctx.ellipse(eyeOffset, eyeY, eyeSize, eyeSize * 1.2, 0, 0, Math.PI * 2);
  ctx.fill();
  
  ctx.restore();
}

/**
 * Paint ghosts AFTER tombstones
 * Ghosts are drawn with bobbing animation using view.time
 * @param {CanvasRenderingContext2D} ctx - canvas context
 * @param {Object} model - graveyard model with ghosts array
 * @param {{camX: number, camY: number}} view - view parameters (camX, camY, time)
 */
function paintGhosts(ctx, model, view) {
  const { camX, camY, time = 0 } = view;
  const ghosts = model.ghosts || [];
  
  for (const ghost of ghosts) {
    const screenX = ghost.x - camX;
    const screenY = ghost.y - camY;
    
    // Only draw if within viewport (with padding)
    if (screenX >= -50 && screenX <= 50 + 1000 &&
        screenY >= -50 && screenY <= 50 + 1000) {
      // Compute deterministic phase from died_commit hash
      let hashSum = 0;
      for (let i = 0; i < Math.min(8, ghost.died_commit.length); i++) {
        hashSum += ghost.died_commit.charCodeAt(i);
      }
      const phase = (hashSum % 100) / 100; // 0.0 to 0.99
      
      const scale = ghostScale(ghost, model);
      paintGhost(ctx, ghost, model, screenX, screenY, scale, time, phase);
    }
  }
}

// Export palette for tests
export { PALETTE, LANE_TINTS };
