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
  stone: '#8A9B98',    // tombstone mid
  stoneShadow: '#2B2E30', // tombstone shadow
  stoneHighlight: '#D4DCD9', // tombstone highlight
  bone: '#F2E1C7',     // text
  lanternOrange: '#FF7A00', // interactive ONLY
  candleAmber: '#B3661D', // lit candles
  ghostGlow: '#6E9F81', // ghosts
  mergePlum: '#893C73', // merge commits
  branchBlue: '#467392' // branch paths
};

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
 * Paint the ground scene
 * - Sky band (#14182E) beyond map bounds
 * - Grass base (#3F4A3D) inside bounds
 * - Deterministic shadow patches (#1E2A24) based on grid hash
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
}

// Export palette for tests
export { PALETTE };
