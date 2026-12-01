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
 * Mix a color toward the sky color #14182E by a darkness factor
 * @param {string} color - source color (hex)
 * @param {number} darkness - darkness factor in [0, 1]
 * @returns {string} mixed color (hex)
 */
function mixColor(color, darkness) {
  if (darkness <= 0) return color;
  if (darkness >= 1) return '#14182E';
  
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
  
  // Sky color #14182E
  const skyR = 20, skyG = 24, skyB = 46;
  
  // Mix toward sky
  r = Math.round(r + (skyR - r) * darkness);
  g = Math.round(g + (skyG - g) * darkness);
  b = Math.round(b + (skyB - b) * darkness);
  
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Create a radial gradient for light pools
 * @param {CanvasRenderingContext2D} ctx - canvas context
 * @param {number} centerX - center X
 * @param {number} centerY - center Y
 * @param {number} radius - max radius
 * @param {string} coreColor - core color
 * @param {number} coreAlpha - core alpha (0-1)
 * @returns {CanvasGradient} - radial gradient
 */
function createRadialGradient(ctx, centerX, centerY, radius, coreColor, coreAlpha = 0.6) {
  const gradient = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius);
  
  // Parse core color to get RGB
  let r = 0, g = 0, b = 0;
  if (coreColor.length === 7) {
    r = parseInt(coreColor.slice(1, 3), 16);
    g = parseInt(coreColor.slice(3, 5), 16);
    b = parseInt(coreColor.slice(5, 7), 16);
  }
  
  // Core at low alpha
  gradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${coreAlpha})`);
  // Fade to transparent at edge
  gradient.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
  
  return gradient;
}

/**
 * Create a pre-rendered offscreen tile for the mist layer
 * Draws a few soft white/bone blobs at very low alpha, positioned so they wrap seamlessly
 * @param {number} width - tile width (256)
 * @param {number} height - tile height (256)
 * @returns {HTMLCanvasElement} - offscreen canvas
 */
function createMistTile(width = 256, height = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  
  // Fill with fully transparent
  ctx.fillStyle = 'rgba(255, 255, 255, 0)';
  ctx.fillRect(0, 0, width, height);
  
  // Draw a few soft bone/white blobs at very low alpha
  // These should be positioned so they look continuous across tile boundaries
  const blobCount = 5;
  for (let i = 0; i < blobCount; i++) {
    const x = Math.random() * width;
    const y = Math.random() * height;
    const radius = 30 + Math.random() * 40;
    
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, 'rgba(242, 225, 199, 0.08)'); // bone #F2E1C7 at low alpha
    gradient.addColorStop(1, 'rgba(242, 225, 199, 0)');
    
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  
  return canvas;
}

// Cache for mist tile (created lazily)
let mistTileCache = null;

/**
 * Get or create the mist tile
 * @returns {HTMLCanvasElement} - pre-rendered mist tile
 */
function getMistTile() {
  if (!mistTileCache) {
    mistTileCache = createMistTile(256, 256);
  }
  return mistTileCache;
}

/**
 * Compute lantern position
 * When replaying (view.replayStep is a number), prefer the current step's stone.
 * Otherwise, if view.selectedHash matches a tombstone, return its (x, y).
 * Otherwise, return the center of the map bounds.
 * @param {{camX: number, camY: number, replayStep: number|null, selectedHash: string|null}} view - view with camera and replay state
 * @param {Object} model - graveyard model with tombstones array
 * @returns {{x: number, y: number}} - lantern world coordinates
 */
export function lanternPosition(view, model) {
  // When replaying, prefer the current step's stone
  const tombstones = model.tombstones || [];
  if (view.replayStep != null && view.replayStep >= 0 && view.replayStep < tombstones.length) {
    const stone = tombstones[view.replayStep];
    if (stone) {
      return { x: stone.x, y: stone.y };
    }
  }
  
  // If selectedHash is set and matches a tombstone, use that stone's position
  if (view.selectedHash) {
    const stone = tombstones.find(t => t.hash === view.selectedHash);
    if (stone) {
      return { x: stone.x, y: stone.y };
    }
  }
  
  // Otherwise, center of the map bounds
  const bounds = mapBounds(model);
  return {
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2
  };
}

/**
 * Compute darkness factor based on distance from lantern
 * 0 at distance <= 150, rising smoothly to max 0.45 at distance >= 700
 * Clamped, monotonic.
 * @param {number} distance - distance from lantern
 * @returns {number} darkness factor in [0, 0.45]
 */
export function darknessFactor(distance) {
  if (distance <= 150) return 0;
  if (distance >= 700) return 0.45;
  
  // Smooth interpolation from 150 to 700
  // factor = 0.45 * ((distance - 150) / (700 - 150))
  const t = (distance - 150) / (700 - 150);
  return 0.45 * t;
}

/**
 * Compute mist offset for seamless drifting
 * x = (timeMs * 0.006) % 256, y = (timeMs * 0.0021) % 256
 * @param {number} timeMs - current time in milliseconds
 * @returns {{x: number, y: number}} - mist offset
 */
export function mistOffset(timeMs) {
  return {
    x: (timeMs * 0.006) % 256,
    y: (timeMs * 0.0021) % 256
  };
}

/**
 * Paint a single tombstone with light/darkness effects
 * @param {CanvasRenderingContext2D} ctx - canvas context
 * @param {Object} tombstone - tombstone object
 * @param {Object} model - graveyard model
 * @param {number} x - screen X position
 * @param {number} y - screen Y position (base)
 * @param {{camX: number, camY: number, selectedHash: string, hoverHash: string, litLanes: Set, litStones: Set, replayStep: number|null, replayProgress: number}} view - view with camera and selection info
 * @param {number} scale - scale factor for height (1.0 for full height, 0.2-1.0 for rise animation)
 */
function paintStone(ctx, tombstone, model, x, y, view, scale = 1) {
  const width = 40;
  const baseHeight = stoneHeightPx(tombstone);
  const height = baseHeight * scale;
  const style = pickStoneStyle(tombstone, model);
  const aging = agingParams(tombstone, model);
  const lane = tombstone.lane ?? 0;
  
  // Get lane tint and apply
  const laneTint = LANE_TINTS[lane % LANE_TINTS.length] || PALETTE.grassMid;
  
  // Apply lane tint to stone colors
  // Check if lane is lit; if not, add extra desaturation (0.45)
  const laneLit = view.litLanes && view.litLanes.has(lane);
  const laneDesat = laneLit ? 0 : 0.45;
  
  const stoneMidTinted = desaturate(PALETTE.stoneMid, aging.desat * 0.5 + laneDesat);
  const stoneShadowTinted = desaturate(PALETTE.stoneShadow, aging.desat + laneDesat);
  const stoneHighlightTinted = desaturate(PALETTE.stoneHighlight, aging.desat + laneDesat);
  
  // Compute distance from lantern for value layering
  const lantern = lanternPosition(view, model);
  const camX = view.camX;
  const camY = view.camY;
  const distance = Math.sqrt(Math.pow(x + camX - lantern.x, 2) + Math.pow(y + camY - lantern.y, 2));
  const darkness = darknessFactor(distance);
  
  // Apply darkness/mixing for value layering
  const stoneMidDark = mixColor(stoneMidTinted, darkness);
  const stoneShadowDark = mixColor(stoneShadowTinted, darkness);
  const stoneHighlightDark = mixColor(stoneHighlightTinted, darkness);
  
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
  ctx.fillStyle = stoneShadowDark;
  ctx.beginPath();
  drawPath(ctx, width, height);
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = PALETTE.shadow;
  ctx.stroke();
  
  // Highlight overlay for 3D effect (top-left)
  ctx.fillStyle = stoneHighlightDark;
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
  
  // Draw candle flame dot if this stone is in litStones
  if (view.litStones && view.litStones.has(tombstone.hash)) {
    ctx.save();
    ctx.translate(0, 0); // Base of the stone
    ctx.fillStyle = PALETTE.candleAmber;
    // Draw a tiny amber candle flame dot (radius ~3)
    ctx.beginPath();
    ctx.arc(0, 2, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  
  ctx.restore();
}

/**
 * Paint ghosts with light/darkness effects
 * @param {CanvasRenderingContext2D} ctx - canvas context
 * @param {Object} model - graveyard model with ghosts array
 * @param {{camX: number, camY: number, time: number, view: Object}} view - view parameters
 */
function paintGhosts(ctx, model, view) {
  const { camX, camY, time = 0, view: fullView = {} } = view;
  const ghosts = model.ghosts || [];
  
  // Extract selection info from full view
  const { selectedHash, hoverHash } = fullView;
  
  for (const ghost of ghosts) {
    const screenX = ghost.x - camX;
    const screenY = ghost.y - camY;
    
    // Only draw if within viewport (with padding)
    if (screenX >= -50 && screenX <= 50 + 1000 &&
        screenY >= -50 && screenY <= 50 + 1000) {
      // Compute distance from lantern for value layering
      const lantern = lanternPosition(fullView, model);
      const distance = Math.sqrt(Math.pow(screenX + camX - lantern.x, 2) + Math.pow(screenY + camY - lantern.y, 2));
      const darkness = darknessFactor(distance);
      
      // Compute deterministic phase from died_commit hash
      let hashSum = 0;
      for (let i = 0; i < Math.min(8, ghost.died_commit.length); i++) {
        hashSum += ghost.died_commit.charCodeAt(i);
      }
      const phase = (hashSum % 100) / 100; // 0.0 to 0.99
      
      const scale = ghostScale(ghost, model);
      
      // Paint ghost with darkness applied to body color
      paintGhost(ctx, ghost, model, screenX, screenY, scale, time, phase, darkness);
    }
  }
}

/**
 * Draw a bedsheet ghost with darkness effect on body color
 * @param {CanvasRenderingContext2D} ctx - canvas context
 * @param {Object} ghost - ghost object with x, y, died_commit, path
 * @param {Object} model - graveyard model
 * @param {number} x - screen X position
 * @param {number} y - screen Y position
 * @param {number} scale - scale factor from ghostScale
 * @param {number} time - render time in ms
 * @param {number} phase - deterministic phase from hash
 * @param {number} darkness - darkness factor for value layering
 */
function paintGhost(ctx, ghost, model, x, y, scale, time, phase, darkness = 0) {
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
  // Mix of #D4DCD9 and ghost glow #6E9F81, then apply darkness
  let bodyColor = '#9FB5AA'; // approx mix of #D4DCD9 and #6E9F81
  if (darkness > 0) {
    bodyColor = mixColor(bodyColor, darkness);
  }
  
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
 * Paint the ground scene
 * - Sky band (#14182E) beyond map bounds
 * - Grass base (#3F4A3D) inside bounds
 * - Deterministic shadow patches (#1E2A24) based on grid hash
 * - Branch paths (dashed gravel curves) BEFORE tombstones
 * - Branch labels at tip stones
 * - Light pools AFTER stones and ghosts (with "lighter" composite)
 * - Mist layer AFTER light pools
 * @param {CanvasRenderingContext2D} ctx - canvas context
 * @param {Object} model - graveyard model
 * @param {{camX: number, camY: number, width: number, height: number, time: number, hoverHash: string, selectedHash: string}} view - view parameters
 */
export function paintScene(ctx, model, view) {
  const { camX, camY, width, height, time = 0, hoverHash, selectedHash } = view;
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
  
  // Pre-compute tombstones array for reuse
  const tombstones = model.tombstones || [];
  
  // Draw branch paths BEFORE tombstones (paths run under the stones)
  // During replay, only draw paths when both endpoints are visible
  const pathEdges = buildPathEdges(model);
  const isReplaying = view.replayStep != null && view.replayStep >= 0;
  const visibleStonesSet = isReplaying ? replayVisibility(model, view.replayStep).stones : null;
  
  for (const edge of pathEdges) {
    // Find the topo indices of from and to stones
    const fromIndex = tombstones.findIndex(t => t.hash === edge.from.hash);
    const toIndex = tombstones.findIndex(t => t.hash === edge.to.hash);
    
    // During replay, only draw path if both endpoints are visible
    if (isReplaying && (!visibleStonesSet.has(fromIndex) || !visibleStonesSet.has(toIndex))) {
      continue;
    }
    
    // Convert to screen coordinates, preserving hash for curve offset
    const fromScreen = { 
      x: edge.from.x - camX, 
      y: edge.from.y - camY,
      hash: edge.from.hash 
    };
    const toScreen = { 
      x: edge.to.x - camX, 
      y: edge.to.y - camY,
      hash: edge.to.hash 
    };
    
    // Only draw if either endpoint is within viewport (with padding)
    if ((fromScreen.x >= -50 && fromScreen.x <= width + 50 &&
         fromScreen.y >= -50 && fromScreen.y <= height + 50) ||
        (toScreen.x >= -50 && toScreen.x <= width + 50 &&
         toScreen.y >= -50 && toScreen.y <= height + 50)) {
      drawPathEdge(ctx, fromScreen, toScreen);
    }
  }
  
  // Draw branch labels at tip stones (above stones)
  // Only draw labels when the tip stone is visible
  if (isReplaying) {
    drawBranchLabels(ctx, model, { camX, camY }, visibleStonesSet, tombstones);
  } else {
    drawBranchLabels(ctx, model, { camX, camY }, null, tombstones);
  }
  
  // Draw tombstones AFTER the ground and paths (tombstones declared above)
  
  for (let i = 0; i < tombstones.length; i++) {
    const stone = tombstones[i];
    const screenX = stone.x - camX;
    const screenY = stone.y - camY;
    
    // Only draw if within viewport (with padding)
    if (screenX < -50 || screenX > width + 50 ||
        screenY < -50 || screenY > height + 50) {
      continue;
    }
    
    // During replay, only draw stones that are visible
    if (isReplaying && !visibleStonesSet.has(i)) {
      continue;
    }
    
    // Compute scale for this stone
    let scale = 1;
    // If this is the current step, apply rise animation
    if (isReplaying && i === view.replayStep && view.replayProgress != null) {
      // Scale from 0.2 (at step start) to 1 (at step end)
      scale = 0.2 + view.replayProgress * 0.8;
    }
    
    paintStone(ctx, stone, model, screenX, screenY, view, scale);
  }
  
  // Draw ghosts AFTER tombstones
  const ghosts = model.ghosts || [];
  const visibleGhostsSet = isReplaying ? replayVisibility(model, view.replayStep).ghosts : null;
  
  for (let i = 0; i < ghosts.length; i++) {
    const ghost = ghosts[i];
    const screenX = ghost.x - camX;
    const screenY = ghost.y - camY;
    
    // Only draw if within viewport (with padding)
    if (screenX < -50 || screenX > width + 50 ||
        screenY < -50 || screenY > height + 50) {
      continue;
    }
    
    // During replay, only draw ghosts that are visible
    if (isReplaying && !visibleGhostsSet.has(i)) {
      continue;
    }
    
    paintGhost(ctx, ghost, model, screenX, screenY, ghostScale(ghost, model), time, 0, 0);
  }
  
  // === LIGHT POOLS (painted AFTER stones and ghosts) ===
  // Save context for composite operation
  ctx.save();
  ctx.globalCompositeOperation = 'lighter'; // or 'screen' for softer effect
  
  // Compute lantern position
  const lantern = lanternPosition(view, model);
  const lanternScreenX = lantern.x - camX;
  const lanternScreenY = lantern.y - camY;
  
  // Lantern glow: radial gradient with #FF7A00 core at low alpha, radius ~190
  const lanternGradient = createRadialGradient(ctx, lanternScreenX, lanternScreenY, 190, PALETTE.lanternOrange, 0.3);
  ctx.fillStyle = lanternGradient;
  ctx.beginPath();
  ctx.arc(lanternScreenX, lanternScreenY, 190, 0, Math.PI * 2);
  ctx.fill();
  
  // Candle glow on hover/selected stone
  const hoverStone = (model.tombstones || []).find(t => t.hash === hoverHash);
  const selectedStone = (model.tombstones || []).find(t => t.hash === selectedHash);
  
  // Draw candle glow on selected stone (if different from hover)
  if (selectedStone && selectedStone !== hoverStone) {
    const selScreenX = selectedStone.x - camX;
    const selScreenY = selectedStone.y - camY;
    const candleGradient = createRadialGradient(ctx, selScreenX, selScreenY, 70, PALETTE.candleAmber, 0.5);
    ctx.fillStyle = candleGradient;
    ctx.beginPath();
    ctx.arc(selScreenX, selScreenY, 70, 0, Math.PI * 2);
    ctx.fill();
  }
  
  // Draw candle glow on hover stone (if not already done as selected)
  if (hoverStone) {
    const hoverScreenX = hoverStone.x - camX;
    const hoverScreenY = hoverStone.y - camY;
    
    // Don't draw if this is the selected stone (already handled above)
    if (selectedStone !== hoverStone) {
      const candleGradient = createRadialGradient(ctx, hoverScreenX, hoverScreenY, 70, PALETTE.candleAmber, 0.4);
      ctx.fillStyle = candleGradient;
      ctx.beginPath();
      ctx.arc(hoverScreenX, hoverScreenY, 70, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  
  ctx.restore();
  
  // === MIST LAYER (painted AFTER light pools) ===
  // Get pre-rendered mist tile
  const mistTile = getMistTile();
  
  // Compute mist offset
  const offset = mistOffset(time);
  
  // Calculate visible world rect
  const worldX = camX;
  const worldY = camY;
  const worldW = width;
  const worldH = height;
  
  // Calculate how many tile copies we need to cover the visible area
  // Account for the offset and the tile size
  const tileW = 256;
  const tileH = 256;
  
  // Determine starting grid position (negative to cover offset)
  const startGridX = Math.floor((worldX - offset.x) / tileW) - 1;
  const startGridY = Math.floor((worldY - offset.y) / tileH) - 1;
  const endGridX = Math.ceil((worldX + worldW - offset.x) / tileW) + 1;
  const endGridY = Math.ceil((worldY + worldH - offset.y) / tileH) + 1;
  
  // Paint tiled mist at low alpha
  ctx.globalAlpha = 0.07; // Low alpha for subtle effect
  ctx.globalCompositeOperation = 'source-over'; // Reset from lighter
  
  for (let gy = startGridY; gy < endGridY; gy++) {
    for (let gx = startGridX; gx < endGridX; gx++) {
      const tileX = gx * tileW + offset.x;
      const tileY = gy * tileH + offset.y;
      
      // Draw this tile
      ctx.drawImage(mistTile, tileX, tileY);
    }
  }
  
  ctx.globalAlpha = 1.0; // Reset
}

/**
 * Compute visibility for a specific replay step
 * @param {Object} model - graveyard model with tombstones and ghosts arrays
 * @param {number} step - replay step index (0-based, clamped to [0, tombstones.length-1])
 * @returns {{stones: Set<number>, ghosts: Set<number>}} - sets of visible indices
 */
export function replayVisibility(model, step) {
  const tombstones = model.tombstones || [];
  const ghosts = model.ghosts || [];
  
  // Clamp step to valid range
  const clampedStep = Math.max(0, Math.min(step, tombstones.length - 1));
  
  const visibleStones = new Set();
  const visibleGhosts = new Set();
  
  // Stones with topo index <= clampedStep are visible
  for (let i = 0; i <= clampedStep; i++) {
    visibleStones.add(i);
  }
  
  // Ghosts are visible when their died_commit's topo index <= clampedStep
  // A ghost whose died_commit is not in the model is visible only at the final step
  for (let i = 0; i < ghosts.length; i++) {
    const ghost = ghosts[i];
    const diedCommit = ghost.died_commit;
    
    // Find the topo index of the died_commit
    const diedIndex = tombstones.findIndex(t => t.hash === diedCommit);
    
    if (diedIndex === -1) {
      // Ghost's died_commit is not in the model - visible only at final step
      if (clampedStep === tombstones.length - 1) {
        visibleGhosts.add(i);
      }
    } else if (diedIndex <= clampedStep) {
      visibleGhosts.add(i);
    }
  }
  
  return { stones: visibleStones, ghosts: visibleGhosts };
}

/**
 * Compute the number of steps in a replay
 * @param {Object} model - graveyard model with tombstones array
 * @returns {number} - number of tombstones (steps)
 */
export function replayStepCount(model) {
  return (model.tombstones || []).length;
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
 * @param {Set<number>|null} visibleStonesSet - optional set of visible stone indices (for replay mode)
 * @param {Array} tombstones - array of tombstones (for lookup)
 */
function drawBranchLabels(ctx, model, view, visibleStonesSet = null, tombstones = []) {
  const { camX, camY } = view;
  
  // For each path, draw label at the tip
  for (const path of model.paths || []) {
    // Find the tip stone
    const tipStone = tombstones.find(t => t.hash === path.tip);
    if (!tipStone) continue;
    
    // During replay, only draw if the tip stone is visible
    if (visibleStonesSet !== null && visibleStonesSet.size > 0) {
      const tipIndex = tombstones.findIndex(t => t.hash === path.tip);
      if (!visibleStonesSet.has(tipIndex)) {
        continue;
      }
    }
    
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

// Export palette for tests
export { PALETTE, LANE_TINTS };

/**
 * Transform world coordinates to minimap coordinates
 * @param {{x: number, y: number}} world - world position
 * @param {{minX: number, minY: number, maxX: number, maxY: number}} bounds - model bounds
 * @param {number} mapW - minimap width
 * @param {number} mapH - minimap height
 * @returns {{x: number, y: number}} minimap position
 */
export function worldToMinimap(world, bounds, mapW, mapH) {
  const scale = Math.min(mapW / (bounds.maxX - bounds.minX), mapH / (bounds.maxY - bounds.minY));
  
  // Add margin for better framing
  const mapWAdjusted = (bounds.maxX - bounds.minX) * scale;
  const mapHAdjusted = (bounds.maxY - bounds.minY) * scale;
  const marginX = (mapW - mapWAdjusted) / 2;
  const marginY = (mapH - mapHAdjusted) / 2;
  
  return {
    x: marginX + (world.x - bounds.minX) * scale,
    y: marginY + (world.y - bounds.minY) * scale
  };
}

/**
 * Transform minimap coordinates to world coordinates
 * @param {{x: number, y: number}} minimap - minimap position
 * @param {{minX: number, minY: number, maxX: number, maxY: number}} bounds - model bounds
 * @param {number} mapW - minimap width
 * @param {number} mapH - minimap height
 * @returns {{x: number, y: number}} world position
 */
export function minimapToWorld(minimap, bounds, mapW, mapH) {
  const scale = Math.min(mapW / (bounds.maxX - bounds.minX), mapH / (bounds.maxY - bounds.minY));
  
  // Add margin for better framing
  const mapWAdjusted = (bounds.maxX - bounds.minX) * scale;
  const mapHAdjusted = (bounds.maxY - bounds.minY) * scale;
  const marginX = (mapW - mapWAdjusted) / 2;
  const marginY = (mapH - mapHAdjusted) / 2;
  
  return {
    x: bounds.minX + (minimap.x - marginX) / scale,
    y: bounds.minY + (minimap.y - marginY) / scale
  };
}
