// Main entry point - boot, state, input, loop
import { mapBounds, clampCamera, worldToScreen, screenToWorld } from './walk.js';
import { paintScene, PALETTE, LANE_TINTS, lanternPosition, worldToMinimap } from './render.js';
import { createKeeper } from './keeper.js';
import { buildStoneCard, buildGhostCard, renderCard } from './detail.js';

// State
let state = {
  model: null,
  camera: { x: 0, y: 0 },
  hoverStone: null,
  selectedStone: null,
  hoverGhost: null,
  selectedGhost: null,
  litStones: new Set(), // stones whose detail cards have been opened
  litLanes: new Set(),  // lanes whose stones have been revealed
  replay: {
    playing: false,
    step: 0,          // current step index
    stepStartedAt: 0  // timestamp when current step started
  },
  dataset: 'example' // 'example' or 'fixture'
};

// DOM elements
let canvas;
let ctx;
let minimapCanvas;
let minimapCtx;
let detailPanel;
let detailContent;
let keeperInput;
let keeperAskButton;
let keeperAnswerArea;
let errorLine;
let replayPlayButton;
let replayRestartButton;
let datasetExampleButton;
let datasetFixtureButton;

// Current view for rendering
let view = {
  camX: 0,
  camY: 0,
  width: 0,
  height: 0,
  time: 0,
  hoverHash: null,
  selectedHash: null,
  hoverGhost: null,
  selectedGhost: null,
  litStones: new Set(),
  litLanes: new Set(),
  replayStep: null,
  replayProgress: 0
};

// Track pointer position for hover detection
let pointerPosition = { x: 0, y: 0 };

// Load dataset JSON
async function loadDataset(path) {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`Failed to load ${path}: ${response.status} ${response.statusText}`);
  }
  return await response.json();
}

// Initialize UI elements
function initDOM() {
  canvas = document.getElementById('yard');
  ctx = canvas.getContext('2d', { alpha: false });
  
  minimapCanvas = document.getElementById('minimap');
  minimapCtx = minimapCanvas.getContext('2d', { alpha: false });
  
  detailPanel = document.getElementById('detail');
  detailContent = document.getElementById('detail-content');
  
  keeperInput = document.getElementById('keeper-input');
  keeperAskButton = document.getElementById('keeper-ask');
  keeperAnswerArea = document.getElementById('keeper-answer');
  
  errorLine = document.getElementById('error-line');
  
  replayPlayButton = document.getElementById('replay-play');
  replayRestartButton = document.getElementById('replay-restart');
  
  datasetExampleButton = document.getElementById('dataset-example');
  datasetFixtureButton = document.getElementById('dataset-fixture');
}

// Ask keeper
function askKeeper() {
  if (!state.keeper || !keeperInput) return;
  
  const question = keeperInput.value.trim();
  if (!question) return;
  
  const answer = state.keeper.answer(question);
  if (keeperAnswerArea) {
    keeperAnswerArea.textContent = answer;
  }
  
  // Clear input
  keeperInput.value = '';
}

// Resize canvas to viewport with devicePixelRatio
function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  
  // Set canvas size in device pixels
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  
  // Scale context for crisp rendering
  ctx.scale(dpr, dpr);
  
  // Store logical size
  view.width = window.innerWidth;
  view.height = window.innerHeight;
  
  // Minimap size (fixed 200x200 logical pixels)
  const miniDpr = window.devicePixelRatio || 1;
  minimapCanvas.width = 200 * miniDpr;
  minimapCanvas.height = 200 * miniDpr;
  minimapCtx.scale(miniDpr, miniDpr);
  minimapCanvas.style.width = '200px';
  minimapCanvas.style.height = '200px';
  
  // Re-clamp camera after resize
  if (state.model) {
    const bounds = mapBounds(state.model);
    state.camera = clampCamera(state.camera, bounds, view.width, view.height);
  }
}

// Fetch and load the initial dataset
async function loadInitialDataset() {
  try {
    const path = state.dataset === 'fixture' 
      ? 'data/fixture-graveyard.json' 
      : 'data/graveyard.json';
    
    state.model = await loadDataset(path);
    
    // Initialize camera
    const bounds = mapBounds(state.model);
    view.width = window.innerWidth;
    view.height = window.innerHeight;
    state.camera = clampCamera(state.camera, bounds, view.width, view.height);
    
    // Initialize keeper
    state.keeper = createKeeper(state.model);
    
    updateUIForModel();
    updateSuggestionChips(state);
    
    // Show empty message if no burials
    if (state.model.meta.empty) {
      showEmptyMessage();
    }
    
  } catch (err) {
    console.error('Failed to load dataset:', err);
    showError(`Failed to load data: ${err.message}`);
  }
}

// Update UI based on loaded model
function updateUIForModel() {
  if (!state.model) return;
  
  // Update keeper panel with capabilities
  if (state.keeper && !state.model.meta.empty) {
    const caps = state.keeper.capabilities();
    if (caps && caps.length > 0) {
      // Keep the intro text, don't override
    }
  }
}

// Show error line
function showError(message) {
  if (errorLine) {
    errorLine.textContent = message;
    errorLine.classList.add('show');
  }
}

// Hide error line
function hideError() {
  if (errorLine) {
    errorLine.classList.remove('show');
  }
}

// Show empty message
function showEmptyMessage() {
  let msg = document.getElementById('empty-message');
  if (!msg) {
    msg = document.createElement('div');
    msg.id = 'empty-message';
    document.body.appendChild(msg);
  }
  msg.textContent = 'No burials yet.';
}

// Hide empty message
function hideEmptyMessage() {
  const msg = document.getElementById('empty-message');
  if (msg) {
    msg.remove();
  }
}

// Get camera clamped to current bounds
function getCurrentCamera() {
  if (!state.model) return { x: 0, y: 0 };
  const bounds = mapBounds(state.model);
  return clampCamera(state.camera, bounds, view.width, view.height);
}

// Pointer drag panning
let isDragging = false;
let dragStart = null;
let cameraStart = null;

function onPointerDown(e) {
  // Only left mouse button or touch
  if (e.button !== 0 && e.type !== 'touchstart') return;
  
  // Ignore clicks on interactive elements
  if (e.target.closest('.panel') || 
      e.target.closest('button') || 
      e.target.closest('input')) {
    return;
  }
  
  isDragging = true;
  dragStart = { x: e.clientX, y: e.clientY };
  cameraStart = { ...state.camera };
}

function onPointerMove(e) {
  if (!isDragging || !dragStart) return;
  
  const dx = e.clientX - dragStart.x;
  const dy = e.clientY - dragStart.y;
  
  state.camera = {
    x: cameraStart.x - dx,
    y: cameraStart.y - dy
  };
  
  // Clamp camera
  const bounds = mapBounds(state.model);
  state.camera = clampCamera(state.camera, bounds, view.width, view.height);
  
  // Update hover state
  updateHoverState(e.clientX, e.clientY);
}

function onPointerUp() {
  isDragging = false;
  dragStart = null;
  cameraStart = null;
}

function onWheel(e) {
  if (!state.model) return;
  
  e.preventDefault();
  
  const zoomSpeed = 20;
  const dx = e.deltaX * zoomSpeed;
  const dy = e.deltaY * zoomSpeed;
  
  state.camera = {
    x: state.camera.x - dx,
    y: state.camera.y - dy
  };
  
  // Clamp camera
  const bounds = mapBounds(state.model);
  state.camera = clampCamera(state.camera, bounds, view.width, view.height);
}

// Hit testing - find nearest tombstone within 45 world units
function hitTest(x, y) {
  if (!state.model) return null;
  
  const worldPos = screenToWorld({ x, y }, state.camera);
  const hoverRadius = 45; // 45 world units as per Task 5
  
  let nearestStone = null;
  let nearestStoneDist = Infinity;
  
  let nearestGhost = null;
  let nearestGhostDist = Infinity;
  
  // Check stones first (stones win overlaps) within hoverRadius
  for (const stone of state.model.tombstones || []) {
    const dx = worldPos.x - stone.x;
    const dy = worldPos.y - stone.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    
    if (dist < hoverRadius && dist < nearestStoneDist) {
      nearestStoneDist = dist;
      nearestStone = stone;
    }
  }
  
  // Check ghosts (only if no stone is within range)
  if (!nearestStone) {
    for (const ghost of state.model.ghosts || []) {
      const dx = worldPos.x - ghost.x;
      const dy = worldPos.y - ghost.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      
      if (dist < hoverRadius && dist < nearestGhostDist) {
        nearestGhostDist = dist;
        nearestGhost = ghost;
      }
    }
  }
  
  return { stone: nearestStone, ghost: nearestGhost };
}

function updateHoverState(screenX, screenY) {
  if (!state.model) return;
  
  const hit = hitTest(screenX, screenY);
  
  // Update hoverHash with stone hash (or null if none)
  if (hit.stone) {
    view.hoverHash = hit.stone.hash;
  } else if (hit.ghost) {
    view.hoverHash = null; // Ghosts don't have hoverHash, only stones do
  } else {
    view.hoverHash = null;
  }
  
  view.hoverStone = hit.stone;
  view.hoverGhost = hit.ghost;
  
  // Store pointer position for lantern calculation
  pointerPosition = { x: screenX, y: screenY };
}

// Click handling - returns true if click was handled (e.g., replay resume), false otherwise
function onClick(e) {
  if (e.target.closest('.panel') || 
      e.target.closest('button') || 
      e.target.closest('input')) {
    return false;
  }
  
  // Check if replay should resume (paused at middle step)
  if (state.replay.playing === false && 
      state.replay.step > 0 && 
      state.replay.step < (state.model?.tombstones?.length || 0) - 1) {
    toggleReplay();
    return true;
  }
  
  const hit = hitTest(e.clientX, e.clientY);
  
  if (hit.stone) {
    state.selectedStone = hit.stone;
    state.selectedGhost = null;
    
    // Mark as lit (restore color) - add to litStones and litLanes
    state.litStones.add(hit.stone.hash);
    if (hit.stone.lane != null) {
      state.litLanes = state.litLanes || new Set();
      state.litLanes.add(hit.stone.lane);
    }
    
    // Show detail card using detail.js
    showStoneDetail(hit.stone);
    return true;
  } else if (hit.ghost) {
    state.selectedGhost = hit.ghost;
    state.selectedStone = null;
    
    // Show ghost detail using detail.js
    showGhostDetail(hit.ghost);
    return true;
  } else {
    state.selectedStone = null;
    state.selectedGhost = null;
    view.hoverHash = null; // Clear hover hash on click outside
    hideDetailPanel();
    return true;
  }
}

// Show stone detail
function showStoneDetail(stone) {
  hideEmptyMessage();
  hideError();
  
  detailPanel.hidden = false;
  
  // Build card object and render
  const card = buildStoneCard(stone, state.model);
  renderCard(detailPanel, card);
}

// Show ghost detail
function showGhostDetail(ghost) {
  hideEmptyMessage();
  hideError();
  
  detailPanel.hidden = false;
  
  // Build card object and render
  const card = buildGhostCard(ghost, state.model);
  renderCard(detailPanel, card);
}

// Escape HTML to prevent XSS
function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Hide detail panel
function hideDetailPanel() {
  detailPanel.hidden = true;
}

// Toggle dataset
async function toggleDataset(dataset) {
  if (state.dataset === dataset) return;
  
  state.dataset = dataset;
  hideEmptyMessage();
  hideError();
  hideDetailPanel();
  
  // Update button classes
  if (datasetExampleButton) {
    datasetExampleButton.classList.toggle('active', dataset === 'example');
  }
  if (datasetFixtureButton) {
    datasetFixtureButton.classList.toggle('active', dataset === 'fixture');
  }
  
  try {
    await loadInitialDataset();
    updateSuggestionChips(state);
  } catch (err) {
    // Error already shown by loadInitialDataset
  }
}

// Replay controls
function toggleReplay() {
  if (!state.model) return;
  
  state.replay.playing = !state.replay.playing;
  
  if (state.replay.playing) {
    replayPlayButton.textContent = '⏸ Pause';
    // Set stepStartedAt to current time if not already set (first frame)
    if (state.replay.stepStartedAt === 0) {
      state.replay.stepStartedAt = performance.now();
    }
  } else {
    replayPlayButton.textContent = '▶ Play';
  }
}

function restartReplay() {
  if (!state.model) return;
  
  state.replay.playing = false;
  state.replay.step = 0;
  state.replay.stepStartedAt = 0;
  replayPlayButton.textContent = '▶ Play';
}

// Update replay caption in the UI
function updateReplayCaption() {
  const caption = document.getElementById('replay-caption');
  if (!caption || !state.model) return;
  
  const tombstones = state.model.tombstones || [];
  
  if (state.replay.step >= 0 && state.replay.step < tombstones.length) {
    const currentStone = tombstones[state.replay.step];
    if (currentStone) {
      caption.textContent = currentStone.message;
    }
  } else {
    caption.textContent = '';
  }
}

// Main animation loop
let lastTime = 0;
function animate(timestamp) {
  if (!lastTime) lastTime = timestamp;
  const delta = timestamp - lastTime;
  lastTime = timestamp;
  
  view.time = timestamp;
  
  if (state.replay.playing) {
    handleReplay(timestamp, delta);
  }
  
  // Update view with current camera and hover
  view.camX = state.camera.x;
  view.camY = state.camera.y;
  view.hoverHash = view.hoverHash || null;
  view.selectedHash = state.selectedStone ? state.selectedStone.hash : null;
  view.hoverStone = state.hoverStone;
  view.selectedStone = state.selectedStone;
  view.hoverGhost = state.hoverGhost;
  view.selectedGhost = state.selectedGhost;
  view.litStones = state.litStones;
  view.litLanes = state.litLanes || new Set();
  
  // Update replayStep and replayProgress in view
  if (state.replay.step >= 0) {
    view.replayStep = state.replay.step;
    view.replayProgress = state.replayProgress || 0;
  } else {
    view.replayStep = null;
    view.replayProgress = 0;
  }
  
  // Paint scene
  paintScene(ctx, state.model, view);
  
  // Paint minimap if we have a model
  if (state.model) {
    paintMinimap();
  }
  
  requestAnimationFrame(animate);
}

function handleReplay(timestamp, delta) {
  if (!state.model) return;
  
  const tombstones = state.model.tombstones || [];
  
  // Calculate progress within current step
  // stepStartedAt is set when we start playing or when we first enter a step
  if (state.replay.stepStartedAt === 0) {
    state.replay.stepStartedAt = timestamp;
  }
  
  const timeInStep = timestamp - state.replay.stepStartedAt;
  const progress = Math.min(timeInStep / 450, 1); // 450ms per step
  state.replayProgress = progress;
  
  // If we've completed this step, advance to the next
  if (progress >= 1) {
    // Advance step
    if (state.replay.step < tombstones.length - 1) {
      state.replay.step++;
      state.replay.stepStartedAt = timestamp;
    } else {
      // End of replay - show full yard
      state.replay.playing = false;
      state.replay.step = -1; // Back to live mode
      state.replay.stepStartedAt = 0;
      state.replayProgress = 0;
      replayPlayButton.textContent = '▶ Play';
      updateReplayCaption();
      return;
    }
  }
  
  // Move camera to current step's stone if in replay
  if (state.replay.step >= 0 && state.replay.step < tombstones.length) {
    const currentStone = tombstones[state.replay.step];
    if (currentStone) {
      const bounds = mapBounds(state.model);
      const targetX = currentStone.x - view.width / 2;
      const targetY = currentStone.y - view.height / 2;
      
      // Smooth camera movement toward target
      const ease = 0.1;
      state.camera.x += (targetX - state.camera.x) * ease;
      state.camera.y += (targetY - state.camera.y) * ease;
      
      // Clamp
      state.camera = clampCamera(state.camera, bounds, view.width, view.height);
    }
  }
  
  updateReplayCaption();
}

/**
 * Paint the minimap (surveyor's plot map)
 * - Aged paper background (#F2E1C7)
 * - One dot per stone in its lane tint
 * - Branch section labels from paths[].name
 * - Viewport rectangle (lantern orange)
 * - Lantern as orange icon at the keeper's position
 * - Click-to-center with clamped camera
 */
function paintMinimap() {
  if (!minimapCtx || !state.model) return;
  
  const w = 200;
  const h = 200;
  
  // Clear with aged paper background
  minimapCtx.fillStyle = PALETTE.bone;
  minimapCtx.fillRect(0, 0, w, h);
  
  const bounds = mapBounds(state.model);
  
  // Map model coords to minimap coords (reuse helper from render.js)
  function toMinimap(x, y) {
    return worldToMinimap({ x, y }, bounds, w, h);
  }
  
  // Draw stones - each dot uses its lane tint
  for (const stone of state.model.tombstones || []) {
    const pos = toMinimap(stone.x, stone.y);
    const lane = stone.lane ?? 0;
    const color = LANE_TINTS[lane % LANE_TINTS.length] || PALETTE.grassMid;
    
    minimapCtx.fillStyle = color;
    minimapCtx.beginPath();
    minimapCtx.arc(pos.x, pos.y, 2, 0, Math.PI * 2);
    minimapCtx.fill();
  }
  
  // Draw branch section labels - label each lane's section with branch name
  // Find which branches use each lane
  const laneToBranch = new Map();
  for (const path of state.model.paths || []) {
    const lane = path.lane ?? 0;
    // Only draw if we don't have a label for this lane yet (first branch on lane)
    if (!laneToBranch.has(lane)) {
      laneToBranch.set(lane, path.name);
    }
  }
  
  // Draw labels near the lane's stones
  minimapCtx.fillStyle = PALETTE.bone;
  minimapCtx.strokeStyle = PALETTE.branchBlue;
  minimapCtx.lineWidth = 1;
  minimapCtx.font = '10px monospace, system-ui, sans-serif';
  minimapCtx.textAlign = 'left';
  minimapCtx.textBaseline = 'top';
  
  // Draw a label for each lane that has a branch
  for (const [lane, branchName] of laneToBranch) {
    // Find the first stone in this lane for label placement
    const laneStone = state.model.tombstones.find(s => (s.lane ?? 0) === lane);
    if (laneStone) {
      const pos = toMinimap(laneStone.x, laneStone.y);
      // Offset label slightly above and left of the first stone in this lane
      minimapCtx.fillText(branchName, pos.x - 15, pos.y - 12);
      // Draw a small branch-blue marker line
      minimapCtx.fillRect(pos.x - 15, pos.y - 10, 8, 1);
    }
  }
  
  // Draw viewport rectangle (current view in world coordinates)
  const viewBounds = {
    minX: state.camera.x,
    minY: state.camera.y,
    maxX: state.camera.x + view.width,
    maxY: state.camera.y + view.height
  };
  
  const camPos = toMinimap(viewBounds.minX, viewBounds.minY);
  const camPos2 = toMinimap(viewBounds.maxX, viewBounds.maxY);
  
  minimapCtx.strokeStyle = PALETTE.lanternOrange;
  minimapCtx.lineWidth = 1.5;
  minimapCtx.strokeRect(
    Math.max(0, camPos.x),
    Math.max(0, camPos.y),
    Math.min(w, camPos2.x) - Math.max(0, camPos.x),
    Math.min(h, camPos2.y) - Math.max(0, camPos.y)
  );
  
  // Draw lantern at the actual keeper position (lanternPosition helper from render.js)
  const keeperPos = lanternPosition(view, state.model);
  const keeperMinimapPos = toMinimap(keeperPos.x, keeperPos.y);
  
  // Draw lantern as an orange icon (small diamond shape)
  minimapCtx.fillStyle = PALETTE.lanternOrange;
  minimapCtx.beginPath();
  const lanternSize = 6;
  minimapCtx.moveTo(keeperMinimapPos.x, keeperMinimapPos.y - lanternSize);
  minimapCtx.lineTo(keeperMinimapPos.x + lanternSize, keeperMinimapPos.y);
  minimapCtx.lineTo(keeperMinimapPos.x, keeperMinimapPos.y + lanternSize);
  minimapCtx.lineTo(keeperMinimapPos.x - lanternSize, keeperMinimapPos.y);
  minimapCtx.closePath();
  minimapCtx.fill();
}

// Initialize and start
async function init() {
  initDOM();
  
  // Event listeners
  window.addEventListener('resize', resizeCanvas);
  
  canvas.addEventListener('mousedown', onPointerDown);
  canvas.addEventListener('mousemove', onPointerMove);
  window.addEventListener('mouseup', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('click', onClick);
  
  // Touch support
  canvas.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) {
      onPointerDown({ 
        clientX: e.touches[0].clientX,
        clientY: e.touches[0].clientY,
        type: 'touchstart',
        button: 0
      });
    }
  });
  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (e.touches.length === 1) {
      onPointerMove({ 
        clientX: e.touches[0].clientX,
        clientY: e.touches[0].clientY
      });
    }
  });
  window.addEventListener('touchend', onPointerUp);
  
  // Keeper panel
  if (keeperAskButton) {
    keeperAskButton.addEventListener('click', () => {
      askKeeper();
    });
  }
  
  if (keeperInput) {
    keeperInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        askKeeper();
      }
    });
  }
  
  // Setup suggestion chips
  setupSuggestionChips(keeperInput, keeperAnswerArea, state, toggleDataset);
  
  // Replay controls
  if (replayPlayButton) {
    replayPlayButton.addEventListener('click', toggleReplay);
  }
  
  if (replayRestartButton) {
    replayRestartButton.addEventListener('click', restartReplay);
  }
  
  // Dataset toggle
  if (datasetExampleButton) {
    datasetExampleButton.addEventListener('click', () => toggleDataset('example'));
  }
  
  if (datasetFixtureButton) {
    datasetFixtureButton.addEventListener('click', () => toggleDataset('fixture'));
  }
  
  // Minimap click handling
  minimapCanvas.addEventListener('click', (e) => {
    if (!state.model) return;
    
    // Get click position relative to minimap
    const rect = minimapCanvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;
    
    // Convert minimap coordinates to world coordinates
    const bounds = mapBounds(state.model);
    const minimapW = 200;
    const minimapH = 200;
    
    // Use the same transformation as paintMinimap
    const scale = Math.min(minimapW / (bounds.maxX - bounds.minX), minimapH / (bounds.maxY - bounds.minY));
    const mapWAdjusted = (bounds.maxX - bounds.minX) * scale;
    const mapHAdjusted = (bounds.maxY - bounds.minY) * scale;
    const marginX = (minimapW - mapWAdjusted) / 2;
    const marginY = (minimapH - mapHAdjusted) / 2;
    
    const worldX = bounds.minX + (clickX - marginX) / scale;
    const worldY = bounds.minY + (clickY - marginY) / scale;
    
    // Center camera on clicked position, clamped to bounds
    const targetCamX = worldX - view.width / 2;
    const targetCamY = worldY - view.height / 2;
    
    const newCamera = { x: targetCamX, y: targetCamY };
    state.camera = clampCamera(newCamera, bounds, view.width, view.height);
  });
  
  // Initial resize
  resizeCanvas();
  
  // Load initial dataset
  await loadInitialDataset();
  
  // Start animation loop
  requestAnimationFrame(animate);
}

// Boot
init();

// Recording stub 2D context for smoke tests
// Counts calls per method, no-ops for gradients and other non-critical operations
export function createRecordingContext() {
  const calls = [];
  
  return new Proxy({}, {
    get: (target, prop) => {
      calls.push({ method: prop, args: [] });
      
      // Return no-op functions for canvas operations
      if (typeof prop === 'string') {
        // Methods that return values
        if (prop === 'createRadialGradient' || prop === 'createLinearGradient') {
          return () => ({ addColorStop: () => {}, type: 'gradient' });
        }
        if (prop === 'createPattern') {
          return () => ({ type: 'pattern' });
        }
        if (prop === 'measureText') {
          return () => ({ width: 10, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 0, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 0 });
        }
        
        // Methods that return context for chaining
        return () => target;
      }
      
      return target[prop];
    },
    apply: (target, thisArg, args) => {
      return target;
    }
  });
}

// Setup suggestion chips for keeper panel
function setupSuggestionChips(input, answerArea, state, onDatasetToggle) {
  // Clear any existing chips container
  if (input) {
    const chipsContainer = input.closest('.keeper-input-area')?.querySelector('.keeper-chips');
    if (chipsContainer) {
      chipsContainer.remove();
    }
  }
  
  if (!input || !state.model || !state.keeper) return;
  
  const chipsContainer = document.createElement('div');
  chipsContainer.className = 'keeper-chips';
  input.closest('.keeper-input-area')?.appendChild(chipsContainer);
  
  const model = state.model;
  const tombstones = model.tombstones || [];
  const ghosts = model.ghosts || [];
  const keeper = state.keeper;
  
  const chips = [];
  
  // (a) A when-did-die question for the FIRST ghost when ghosts exist
  if (ghosts.length > 0) {
    const firstGhost = ghosts[0];
    chips.push({
      label: `When did ${firstGhost.path} die?`,
      question: `when did ${firstGhost.path} die?`
    });
  }
  
  // (b) A who-changed-most question for the MOST-TOUCHED file
  if (tombstones.length > 0 && tombstones[0].files && tombstones[0].files.length > 0) {
    // Find the most touched file by counting author touches across all tombstones
    const fileTouchCounts = new Map();
    for (const ts of tombstones) {
      if (ts.files) {
        for (const f of ts.files) {
          fileTouchCounts.set(f.path, (fileTouchCounts.get(f.path) || 0) + 1);
        }
      }
    }
    
    // Find the most touched file
    let mostTouchedPath = null;
    let maxCount = 0;
    for (const [path, count] of fileTouchCounts) {
      if (count > maxCount) {
        maxCount = count;
        mostTouchedPath = path;
      }
    }
    
    if (mostTouchedPath) {
      chips.push({
        label: `Who changed ${mostTouchedPath} most?`,
        question: `who changed ${mostTouchedPath} most?`
      });
    }
  }
  
  // (c) "oldest commit" — only if the router can answer it (not empty yard)
  if (tombstones.length > 0) {
    const testAnswer = keeper.answer('what is the oldest commit?');
    if (testAnswer !== 'This yard is empty — no burials yet, nothing to exhume.' &&
        !testAnswer.includes('I do not know that')) {
      chips.push({
        label: 'Oldest commit',
        question: 'what is the oldest commit?'
      });
    }
  }
  
  // Add chips to container
  for (const chip of chips) {
    // Verify this chip's question can actually be answered by the keeper
    const answer = keeper.answer(chip.question);
    if (answer.includes('I do not know that') && !answer.includes('oldest commit')) {
      // Skip chips that would show the fallback answer
      continue;
    }
    
    const chipEl = document.createElement('button');
    chipEl.type = 'button';
    chipEl.className = 'keeper-chip';
    chipEl.textContent = chip.label;
    chipEl.addEventListener('click', () => {
      if (input) {
        input.value = chip.question;
        askKeeper();
      }
    });
    chipsContainer.appendChild(chipEl);
  }
}

// Update suggestion chips when model changes
function updateSuggestionChips(state) {
  const chipsContainer = document.querySelector('.keeper-chips');
  if (chipsContainer) {
    chipsContainer.remove();
  }
  
  const input = document.getElementById('keeper-input');
  const answerArea = document.getElementById('keeper-answer');
  
  if (input && state.model && state.keeper) {
    setupSuggestionChips(input, answerArea, state);
  }
}
