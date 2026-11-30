// Camera math - pure functions, no DOM
// mapBounds, clampCamera, worldToScreen, screenToWorld

/**
 * Compute map bounds from model (tombstones + ghosts) with margin
 * @param {Object} model - graveyard model with tombstones and ghosts arrays
 * @param {number} margin - extra padding around the bounds (default 120)
 * @returns {{minX: number, minY: number, maxX: number, maxY: number}}
 */
export function mapBounds(model, margin = 120) {
  const tombstones = model.tombstones || [];
  const ghosts = model.ghosts || [];
  
  if (tombstones.length === 0 && ghosts.length === 0) {
    // Empty model - return a default bounds centered at origin
    const half = margin;
    return {
      minX: -half,
      minY: -half,
      maxX: half,
      maxY: half
    };
  }
  
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  
  // Include tombstones
  for (const stone of tombstones) {
    const x = stone.x ?? 0;
    const y = stone.y ?? 0;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  
  // Include ghosts
  for (const ghost of ghosts) {
    const x = ghost.x ?? 0;
    const y = ghost.y ?? 0;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  
  // Add margin
  return {
    minX: minX - margin,
    minY: minY - margin,
    maxX: maxX + margin,
    maxY: maxY + margin
  };
}

/**
 * Clamp camera so view stays inside bounds
 * If map is smaller than view on an axis, center it
 * @param {{x: number, y: number}} cam - current camera position
 * @param {{minX: number, minY: number, maxX: number, maxY: number}} bounds - map bounds
 * @param {number} viewW - viewport width
 * @param {number} viewH - viewport height
 * @returns {{x: number, y: number}} clamped camera
 */
export function clampCamera(cam, bounds, viewW, viewH) {
  const mapW = bounds.maxX - bounds.minX;
  const mapH = bounds.maxY - bounds.minY;
  
  // Compute clamped positions
  let newX = cam.x;
  let newY = cam.y;
  
  // X axis: clamp to keep view within bounds
  if (mapW >= viewW) {
    // Map wider than view - clamp to bounds
    newX = Math.max(bounds.minX, Math.min(cam.x, bounds.maxX - viewW));
  } else {
    // Map narrower than view - center it
    const centerX = bounds.minX + (mapW - viewW) / 2;
    newX = centerX;
  }
  
  // Y axis: clamp to keep view within bounds
  if (mapH >= viewH) {
    // Map taller than view - clamp to bounds
    newY = Math.max(bounds.minY, Math.min(cam.y, bounds.maxY - viewH));
  } else {
    // Map shorter than view - center it
    const centerY = bounds.minY + (mapH - viewH) / 2;
    newY = centerY;
  }
  
  return { x: newX, y: newY };
}

/**
 * Convert world coordinates to screen coordinates
 * @param {{x: number, y: number}} world - world position
 * @param {{x: number, y: number}} cam - camera position (top-left of view)
 * @returns {{x: number, y: number}} screen position (canvas pixels)
 */
export function worldToScreen(world, cam) {
  return {
    x: world.x - cam.x,
    y: world.y - cam.y
  };
}

/**
 * Convert screen coordinates to world coordinates
 * @param {{x: number, y: number}} screen - screen position (canvas pixels)
 * @param {{x: number, y: number}} cam - camera position (top-left of view)
 * @returns {{x: number, y: number}} world position
 */
export function screenToWorld(screen, cam) {
  return {
    x: screen.x + cam.x,
    y: screen.y + cam.y
  };
}
