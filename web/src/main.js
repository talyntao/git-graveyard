// Main entry point - boot, state, input, loop
import { mapBounds, clampCamera, worldToScreen, screenToWorld } from './walk.js';
import { paintScene, PALETTE, lanternPosition } from './render.js';
import { createKeeper } from './keeper.js';

// State
let state = {
  model: null,
  camera: { x: 0, y: 0 },
  hoverStone: null,
  selectedStone: null,
  hoverGhost: null,
  selectedGhost: null,
  litStones: new Set(), // stones whose detail cards have been opened
  replay: {
    enabled: false,
    step: -1, // -1 = live mode
    playing: false,
    lastFrameTime: 0,
    stepInterval: 450 // ms per step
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
  replayStep: -1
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

// Click handling
function onClick(e) {
  if (e.target.closest('.panel') || 
      e.target.closest('button') || 
      e.target.closest('input')) {
    return;
  }
  
  const hit = hitTest(e.clientX, e.clientY);
  
  if (hit.stone) {
    state.selectedStone = hit.stone;
    state.selectedGhost = null;
    
    // Mark as lit (restore color)
    state.litStones.add(hit.stone.hash);
    
    // Show detail card
    showStoneDetail(hit.stone);
  } else if (hit.ghost) {
    state.selectedGhost = hit.ghost;
    state.selectedStone = null;
    
    // Show ghost detail
    showGhostDetail(hit.ghost);
  } else {
    state.selectedStone = null;
    state.selectedGhost = null;
    view.hoverHash = null; // Clear hover hash on click outside
    hideDetailPanel();
  }
}

// Show stone detail
function showStoneDetail(stone) {
  hideEmptyMessage();
  hideError();
  
  detailPanel.hidden = false;
  detailContent.innerHTML = buildStoneDetailHTML(stone);
}

// Build stone detail HTML
function buildStoneDetailHTML(stone) {
  const commitDate = stone.date ? stone.date.slice(0, 10) : 'unknown';
  const parents = stone.parents || [];
  const parentStr = parents.length > 0 
    ? parents.map(p => p.slice(0, 7)).join(', ') 
    : 'none';
  
  let epitaph = `Here lies <strong>${escapeHtml(stone.message)}</strong>`;
  if (stone.message.toLowerCase().startsWith('revert')) {
    epitaph = `<strong>Back from the dead</strong>`;
  } else if (stone.parent_count === 0) {
    epitaph = `<strong>The founding burial</strong>`;
  } else if (stone.is_merge) {
    epitaph = `<strong>United in matrimony</strong>`;
  }
  
  let filesHtml = '';
  if (stone.files && stone.files.length > 0) {
    filesHtml = '<h3>Autopsy report</h3><ul>';
    for (const f of stone.files) {
      filesHtml += `<li>${escapeHtml(f.path)}: ${f.status} (${f.insertions || 0}+ ${f.deletions || 0}-)</li>`;
    }
    filesHtml += '</ul>';
  }
  
  return `
    <h3>${epitaph}</h3>
    <p><strong>Born:</strong> ${commitDate}</p>
    <p><strong>Survived by:</strong> ${escapeHtml(stone.author)}</p>
    <p><strong>Family plot:</strong> ${parentStr}</p>
    ${filesHtml}
    <p><em>Hash: ${stone.hash}</em></p>
  `;
}

// Show ghost detail
function showGhostDetail(ghost) {
  hideEmptyMessage();
  hideError();
  
  detailPanel.hidden = false;
  detailContent.innerHTML = buildGhostDetailHTML(ghost);
}

// Build ghost detail HTML
function buildGhostDetailHTML(ghost) {
  const deathDate = ghost.died_date ? ghost.died_date.slice(0, 10) : 'unknown';
  const burier = ghost.died_by || 'unknown';
  
  let bornHtml = '';
  if (ghost.born_date) {
    bornHtml = `<p><strong>Born:</strong> ${ghost.born_date.slice(0, 10)}</p>`;
  } else {
    bornHtml = `<p><strong>Born:</strong> birth lost to time</p>`;
  }
  
  let lifespanHtml = '';
  if (ghost.lifespan_days != null) {
    lifespanHtml = `<p><strong>Lifespan:</strong> ${ghost.lifespan_days} day${ghost.lifespan_days === 1 ? '' : 's'}</p>`;
  } else {
    lifespanHtml = `<p><strong>Lifespan:</strong> unknown</p>`;
  }
  
  return `
    <h3><strong>Ghost of ${escapeHtml(ghost.path)}</strong></h3>
    ${bornHtml}
    <p><strong>Died:</strong> ${deathDate}</p>
    <p><strong>Buried by:</strong> ${escapeHtml(burier)}</p>
    ${lifespanHtml}
    <p><em>Hash: ${ghost.died_commit || 'unknown'}</em></p>
  `;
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
    state.replay.lastFrameTime = performance.now();
  } else {
    replayPlayButton.textContent = '▶ Play';
  }
}

function restartReplay() {
  if (!state.model) return;
  
  state.replay.playing = false;
  state.replay.step = -1;
  replayPlayButton.textContent = '▶ Play';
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
  view.replayStep = state.replay.step;
  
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
  
  const stepTime = state.replay.lastFrameTime + state.replay.stepInterval;
  if (timestamp < stepTime) return;
  
  state.replay.lastFrameTime = timestamp;
  
  // Advance step
  const tombstones = state.model.tombstones || [];
  if (state.replay.step === -1) {
    state.replay.step = 0;
  } else if (state.replay.step < tombstones.length - 1) {
    state.replay.step++;
  } else {
    // End of replay
    state.replay.playing = false;
    state.replay.step = -1; // Go back to live mode
    replayPlayButton.textContent = '▶ Play';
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
}

function paintMinimap() {
  if (!minimapCtx || !state.model) return;
  
  const w = 200;
  const h = 200;
  
  // Clear
  minimapCtx.fillStyle = '#F2E1C7'; // Bone (aged paper)
  minimapCtx.fillRect(0, 0, w, h);
  
  const bounds = mapBounds(state.model);
  
  // Map model coords to minimap coords
  const mapW = bounds.maxX - bounds.minX;
  const mapH = bounds.maxY - bounds.minY;
  const scale = Math.min(w / mapW, h / mapH);
  
  // Add margin for better framing
  const marginX = (w - mapW * scale) / 2;
  const marginY = (h - mapH * scale) / 2;
  
  function toMinimap(x, y) {
    return {
      x: marginX + (x - bounds.minX) * scale,
      y: marginY + (y - bounds.minY) * scale
    };
  }
  
  // Draw stones
  const laneColors = {};
  (state.model.paths || []).forEach((p, i) => {
    laneColors[i] = PALETTE.branchBlue;
  });
  
  for (const stone of state.model.tombstones || []) {
    const pos = toMinimap(stone.x, stone.y);
    const color = laneColors[stone.lane] || PALETTE.bone;
    
    minimapCtx.fillStyle = color;
    minimapCtx.beginPath();
    minimapCtx.arc(pos.x, pos.y, 3, 0, Math.PI * 2);
    minimapCtx.fill();
  }
  
  // Draw viewport rectangle
  const camPos = toMinimap(state.camera.x, state.camera.y);
  const camPos2 = toMinimap(state.camera.x + view.width, state.camera.y + view.height);
  
  minimapCtx.strokeStyle = PALETTE.lanternOrange;
  minimapCtx.lineWidth = 2;
  minimapCtx.strokeRect(
    Math.max(0, camPos.x),
    Math.max(0, camPos.y),
    Math.min(w - camPos.x, camPos2.x - camPos.x),
    Math.min(h - camPos.y, camPos2.y - camPos.y)
  );
  
  // Draw lantern (camera center)
  const centerX = w / 2;
  const centerY = h / 2;
  minimapCtx.fillStyle = PALETTE.lanternOrange;
  minimapCtx.beginPath();
  minimapCtx.arc(centerX, centerY, 4, 0, Math.PI * 2);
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
  
  // Initial resize
  resizeCanvas();
  
  // Load initial dataset
  await loadInitialDataset();
  
  // Start animation loop
  requestAnimationFrame(animate);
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

// Boot
init();
