import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..', '..');

/**
 * Parse CSS to extract computed dimensions and positions of #minimap and #legend
 * This is a static test that parses web/styles.css and asserts the boxes cannot overlap
 * given their anchors and sizes.
 */
async function parseCSS() {
  const cssPath = join(PROJECT_ROOT, 'web', 'styles.css');
  const css = await readFile(cssPath, 'utf8');
  
  // Extract rules for #minimap and #legend
  const minimapMatch = css.match(/#minimap\s*\{([^}]+)\}/);
  const legendMatch = css.match(/#legend\s*\{([^}]+)\}/);
  
  if (!minimapMatch || !legendMatch) {
    throw new Error('Could not find #minimap or #legend rules in CSS');
  }
  
  const parseProperties = (ruleText) => {
    const props = {};
    // Simple parser for key: value pairs
    const lines = ruleText.split(';').map(line => line.trim());
    for (const line of lines) {
      const [key, ...valueParts] = line.split(':').map(s => s.trim());
      if (key && valueParts.length > 0) {
        const value = valueParts.join(':').trim();
        props[key] = value;
      }
    }
    return props;
  };
  
  const minimapProps = parseProperties(minimapMatch[1]);
  const legendProps = parseProperties(legendMatch[1]);
  
  // Also need .panel styles for legend (padding, border)
  const panelMatch = css.match(/\.panel\s*\{([^}]+)\}/);
  const panelProps = panelMatch ? parseProperties(panelMatch[1]) : {};
  
  return { minimapProps, legendProps, panelProps };
}

function computeBox(props, panelProps = {}) {
  // Default values based on observed CSS
  const defaults = {
    position: 'absolute',
    bottom: '0px',
    left: '0px',
    width: '200px', // minimap canvas size from main.js
    height: '200px', // minimap canvas size from main.js
    border: '2px solid #685E4F',
    padding: '0px'
  };
  
  const merged = { ...defaults, ...props };
  
  // Parse numeric values (simplified - assumes px units)
  const parsePx = (value) => {
    if (typeof value !== 'string') return 0;
    const match = value.match(/^([\d.]+)px$/);
    return match ? parseFloat(match[1]) : 0;
  };
  
  const parseBorder = (value) => {
    // Simple: just get the width part
    if (typeof value !== 'string') return 0;
    const match = value.match(/^([\d.]+)px/);
    return match ? parseFloat(match[1]) : 0;
  };
  
  const borderWidth = parseBorder(merged.border);
  const padding = parsePx(merged.padding);
  
  // For legend, also include .panel styles
  const panelPadding = panelProps.padding ? parsePx(panelProps.padding) : 0;
  const panelBorder = panelProps.border ? parseBorder(panelProps.border) : 0;
  
  const actualPadding = Math.max(padding, panelPadding);
  const actualBorder = Math.max(borderWidth, panelBorder);
  
  const width = parsePx(merged.width) || 200; // minimap default
  const height = parsePx(merged.height) || 200; // minimap default
  
  // Actual rendered dimensions include padding and border
  const totalWidth = width + (actualPadding * 2) + (actualBorder * 2);
  const totalHeight = height + (actualPadding * 2) + (actualBorder * 2);
  
  // Position from bottom/left edges
  const bottom = parsePx(merged.bottom);
  const left = parsePx(merged.left);
  
  // Convert to top/left coordinates for overlap check
  // We'll need viewport dimensions for this
  return {
    left,
    bottom,
    width: totalWidth,
    height: totalHeight,
    actualWidth: width,
    actualHeight: height,
    padding: actualPadding,
    border: actualBorder
  };
}

function boxesOverlap(box1, box2, viewportWidth = 1600, viewportHeight = 900) {
  // Convert bottom-based coordinates to top-based
  const top1 = viewportHeight - box1.bottom - box1.height;
  const top2 = viewportHeight - box2.bottom - box2.height;
  
  // Check for overlap
  const horizontalOverlap = !(box1.left + box1.width <= box2.left || box2.left + box2.width <= box1.left);
  const verticalOverlap = !(top1 + box1.height <= top2 || top2 + box2.height <= top1);
  
  return horizontalOverlap && verticalOverlap;
}

// Test for 1600x900
async function test1600x900() {
  const { minimapProps, legendProps, panelProps } = await parseCSS();
  
  const minimapBox = computeBox(minimapProps, {});
  const legendBox = computeBox(legendProps, panelProps);
  
  // Legend width from CSS is 180px, plus padding/border
  const legendContentWidth = 180;
  const legendTotalWidth = legendContentWidth + (legendBox.padding * 2) + (legendBox.border * 2);
  legendBox.width = legendTotalWidth;
  
  // Overlap check
  const overlap = boxesOverlap(minimapBox, legendBox, 1600, 900);
  
  if (overlap) {
    throw new Error(`#minimap and #legend overlap at 1600x900. Minimap: left=${minimapBox.left}, bottom=${minimapBox.bottom}, width=${minimapBox.width}, height=${minimapBox.height}. Legend: left=${legendBox.left}, bottom=${legendBox.bottom}, width=${legendBox.width}, height=${legendBox.height}`);
  }
  
  return true;
}

// Test for 1280x720  
async function test1280x720() {
  const { minimapProps, legendProps, panelProps } = await parseCSS();
  
  const minimapBox = computeBox(minimapProps, {});
  const legendBox = computeBox(legendProps, panelProps);
  
  const legendContentWidth = 180;
  const legendTotalWidth = legendContentWidth + (legendBox.padding * 2) + (legendBox.border * 2);
  legendBox.width = legendTotalWidth;
  
  const overlap = boxesOverlap(minimapBox, legendBox, 1280, 720);
  
  if (overlap) {
    throw new Error(`#minimap and #legend overlap at 1280x720. Minimap: left=${minimapBox.left}, bottom=${minimapBox.bottom}, width=${minimapBox.width}, height=${minimapBox.height}. Legend: left=${legendBox.left}, bottom=${legendBox.bottom}, width=${legendBox.width}, height=${legendBox.height}`);
  }
  
  return true;
}

// Run tests if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    await test1600x900();
    console.log('✓ 1600x900: #minimap and #legend do not overlap');
    
    await test1280x720();
    console.log('✓ 1280x720: #minimap and #legend do not overlap');
  } catch (error) {
    console.error('✗', error.message);
    process.exit(1);
  }
}

export { test1600x900, test1280x720 };