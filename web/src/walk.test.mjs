// Unit tests for walk.js - camera math
import { mapBounds, clampCamera, worldToScreen, screenToWorld } from './walk.js';

// Simple test runner
const tests = [];
let passed = 0;
let failed = 0;

function test(name, fn) {
  tests.push({ name, fn });
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message || 'Assertion failed');
  }
}

function runTests() {
  console.log('Running walk.js tests...\n');
  
  for (const { name, fn } of tests) {
    try {
      fn();
      console.log(`✓ ${name}`);
      passed++;
    } catch (err) {
      console.log(`✗ ${name}`);
      console.log(`  ${err.message}`);
      failed++;
    }
  }
  
  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  
  // Exit with appropriate code
  process.exit(failed > 0 ? 1 : 0);
}

// ===== Tests =====

test('mapBounds returns default bounds for empty model', () => {
  const bounds = mapBounds({});
  
  assert(bounds.minX === -120, `minX should be -120, got ${bounds.minX}`);
  assert(bounds.minY === -120, `minY should be -120, got ${bounds.minY}`);
  assert(bounds.maxX === 120, `maxX should be 120, got ${bounds.maxX}`);
  assert(bounds.maxY === 120, `maxY should be 120, got ${bounds.maxY}`);
});

test('mapBounds includes all tombstones with margin', () => {
  const model = {
    tombstones: [
      { x: 100, y: 200 },
      { x: 300, y: 400 },
      { x: 50, y: 150 }
    ]
  };
  
  const bounds = mapBounds(model);
  
  // With margin 120:
  // minX should be 50 - 120 = -70
  // minY should be 150 - 120 = 30
  // maxX should be 300 + 120 = 420
  // maxY should be 400 + 120 = 520
  
  assert(bounds.minX === -70, `minX should be -70, got ${bounds.minX}`);
  assert(bounds.minY === 30, `minY should be 30, got ${bounds.minY}`);
  assert(bounds.maxX === 420, `maxX should be 420, got ${bounds.maxX}`);
  assert(bounds.maxY === 520, `maxY should be 520, got ${bounds.maxY}`);
});

test('mapBounds includes ghosts with margin', () => {
  const model = {
    tombstones: [],
    ghosts: [
      { x: 0, y: 0 }
    ]
  };
  
  const bounds = mapBounds(model);
  
  assert(bounds.minX === -120, `minX should be -120, got ${bounds.minX}`);
  assert(bounds.minY === -120, `minY should be -120, got ${bounds.minY}`);
  assert(bounds.maxX === 120, `maxX should be 120, got ${bounds.maxX}`);
  assert(bounds.maxY === 120, `maxY should be 120, got ${bounds.maxY}`);
});

test('mapBounds uses custom margin', () => {
  const model = {
    tombstones: [
      { x: 100, y: 100 }
    ]
  };
  
  const bounds = mapBounds(model, 50);
  
  assert(bounds.minX === 50, `minX should be 50, got ${bounds.minX}`);
  assert(bounds.minY === 50, `minY should be 50, got ${bounds.minY}`);
  assert(bounds.maxX === 150, `maxX should be 150, got ${bounds.maxX}`);
  assert(bounds.maxY === 150, `maxY should be 150, got ${bounds.maxY}`);
});

test('clampCamera keeps camera within bounds when map is larger than view', () => {
  const bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };
  const viewW = 800;
  const viewH = 600;
  
  // Camera too far left
  let cam = clampCamera({ x: -100, y: 0 }, bounds, viewW, viewH);
  assert(cam.x === 0, `x should be 0, got ${cam.x}`);
  
  // Camera too far right
  cam = clampCamera({ x: 500, y: 0 }, bounds, viewW, viewH);
  assert(cam.x === 200, `x should be 200, got ${cam.x}`);
  
  // Camera centered
  cam = clampCamera({ x: 100, y: 100 }, bounds, viewW, viewH);
  assert(cam.x === 100, `x should be 100, got ${cam.x}`);
});

test('clampCamera centers camera when map is smaller than view', () => {
  const bounds = { minX: 0, minY: 0, maxX: 200, maxY: 150 };
  const viewW = 800;
  const viewH = 600;
  
  const cam = clampCamera({ x: 0, y: 0 }, bounds, viewW, viewH);
  
  // Should be centered: (200 - 800) / 2 = -300
  assert(cam.x === -300, `x should be -300, got ${cam.x}`);
  assert(cam.y === -225, `y should be -225, got ${cam.y}`);
});

test('worldToScreen converts world to screen coordinates', () => {
  const world = { x: 100, y: 200 };
  const cam = { x: 50, y: 100 };
  
  const screen = worldToScreen(world, cam);
  
  assert(screen.x === 50, `screen.x should be 50, got ${screen.x}`);
  assert(screen.y === 100, `screen.y should be 100, got ${screen.y}`);
});

test('screenToWorld converts screen to world coordinates', () => {
  const screen = { x: 50, y: 100 };
  const cam = { x: 50, y: 100 };
  
  const world = screenToWorld(screen, cam);
  
  assert(world.x === 100, `world.x should be 100, got ${world.x}`);
  assert(world.y === 200, `world.y should be 200, got ${world.y}`);
});

test('worldToScreen and screenToWorld are inverses', () => {
  const originalWorld = { x: 375, y: 823 };
  const cam = { x: 100, y: 200 };
  
  const screen = worldToScreen(originalWorld, cam);
  const recoveredWorld = screenToWorld(screen, cam);
  
  assert(recoveredWorld.x === originalWorld.x, `Round-trip x failed: ${recoveredWorld.x} !== ${originalWorld.x}`);
  assert(recoveredWorld.y === originalWorld.y, `Round-trip y failed: ${recoveredWorld.y} !== ${originalWorld.y}`);
});

// Run tests
runTests();
