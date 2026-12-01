/**
 * Regression test for the worldToMinimap import bug.
 * Boots the real page in headless Chromium and asserts that:
 * - No page errors occur within 3 seconds of load
 * - Play button works: clicking Play advances the replay
 * - Screenshots taken during replay differ
 * - Minimap canvas is not blank
 * 
 * This test requires Playwright to be installed and available.
 * If Playwright is not available, the test will be skipped.
 */

import { test } from 'node:test';
import { strictEqual, ok, notStrictEqual } from 'node:assert';
import { spawn } from 'child_process';
import { readFile } from 'fs/promises';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

test('browser regression test for worldToMinimap bug', { skip: !process.env.RUN_BROWSER_TESTS }, async (t) => {
  try {
    // Try to import playwright
    const { chromium } = await import('playwright');
    
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();
    
    // Track page errors
    const pageErrors = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error);
    });
    
    // Load the HTML file
    const htmlPath = join(__dirname, '..', 'index.html');
    await page.goto(`file://${htmlPath}`);
    
    // Wait for page to load and initialize
    await page.waitForFunction(() => window.state?.model !== undefined, { timeout: 3000 });
    
    // Check for page errors within 3 seconds
    await page.waitForTimeout(3000);
    strictEqual(pageErrors.length, 0, `Should have no page errors, got: ${pageErrors.map(e => e.message).join(', ')}`);
    
    // Check initial state
    const initialCaption = await page.evaluate(() => {
      const replayCaption = document.querySelector('.replay-caption');
      return replayCaption ? replayCaption.textContent.trim() : '';
    });
    
    // Click Play button
    await page.click('.replay-play');
    
    // Wait for replay to start
    await page.waitForFunction(() => {
      const replayCaption = document.querySelector('.replay-caption');
      return replayCaption && replayCaption.textContent.trim() !== '';
    }, { timeout: 5000 });
    
    // Check that caption changed (non-empty)
    const playingCaption = await page.evaluate(() => {
      const replayCaption = document.querySelector('.replay-caption');
      return replayCaption ? replayCaption.textContent.trim() : '';
    });
    ok(playingCaption.length > 0, 'Replay caption should be non-empty after clicking Play');
    
    // Take a screenshot 1 second after starting
    const screenshot1 = await page.screenshot();
    
    // Wait 2 seconds for replay to progress
    await page.waitForTimeout(2000);
    
    // Take another screenshot
    const screenshot2 = await page.screenshot();
    
    // Screenshots should differ (replay should be animating)
    notStrictEqual(screenshot1.toString('base64'), screenshot2.toString('base64'), 
      'Screenshots taken 2 seconds apart should differ during replay');
    
    // Check minimap canvas is not blank
    const minimapNotEmpty = await page.evaluate(() => {
      const minimapCanvas = document.querySelector('.minimap-canvas');
      if (!minimapCanvas) return false;
      
      const ctx = minimapCanvas.getContext('2d');
      const imageData = ctx.getImageData(0, 0, minimapCanvas.width, minimapCanvas.height);
      const data = imageData.data;
      
      // Check if any pixel is not the background color (bone color)
      // The background is PALETTE.bone which is #F0EAD6
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        // Skip fully transparent pixels
        if (data[i + 3] === 0) continue;
        // Check if not bone color (#F0EAD6 = rgb(240, 234, 214))
        if (!(r === 240 && g === 234 && b === 214)) {
          return true;
        }
      }
      return false;
    });
    
    ok(minimapNotEmpty, 'Minimap canvas should not be blank (should have stone dots or viewport rectangle)');
    
    // Wait for replay to finish (12 steps * 450ms = 5400ms)
    await page.waitForTimeout(6000);
    
    // Button should return to Play state
    const finalButtonText = await page.evaluate(() => {
      const playButton = document.querySelector('.replay-play');
      return playButton ? playButton.textContent.trim() : '';
    });
    
    ok(finalButtonText.includes('Play') || finalButtonText === '▶', 
      `Play button should return to Play state after replay finishes, got: "${finalButtonText}"`);
    
    await browser.close();
    
  } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND' && error.message.includes('playwright')) {
      t.skip('Playwright not installed. Run with RUN_BROWSER_TESTS=1 to enable browser tests.');
    } else {
      throw error;
    }
  }
});

// Alternative: simple check that the import fix works
test('worldToMinimap import in main.js', async () => {
  // Read the main.js file and check that worldToMinimap is imported
  const mainJsContent = await readFile(join(__dirname, 'main.js'), 'utf8');
  
  // Check that worldToMinimap is in the import statement
  const importRegex = /import\s*{[^}]*worldToMinimap[^}]*}\s*from\s*['"]\.\/render\.js['"]/;
  ok(importRegex.test(mainJsContent), 'main.js should import worldToMinimap from render.js');
  
  // Check that it's not just commented out or in a string
  const lines = mainJsContent.split('\n');
  let foundImport = false;
  for (const line of lines) {
    if (line.includes('import') && line.includes('from') && line.includes('./render.js')) {
      if (line.includes('worldToMinimap')) {
        foundImport = true;
        break;
      }
    }
  }
  
  ok(foundImport, 'worldToMinimap should be in the import from render.js');
});