import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..', '..');

/**
 * Comprehensive layout test that checks for overlaps between all fixed-position elements
 * at both 1600x900 and 1280x720 viewport sizes.
 */
async function parseCSS() {
  const cssPath = join(PROJECT_ROOT, 'web', 'styles.css');
  const css = await readFile(cssPath, 'utf8');
  
  // Extract rules for all relevant elements
  const rules = {};
  const selectorPattern = /(#[\w-]+|\.panel|\.controls|\.replay-caption)\s*\{([^}]+)\}/g;
  let match;
  
  while ((match = selectorPattern.exec(css)) !== null) {
    const [fullMatch, selector, content] = match;
    rules[selector] = content;
  }
  
  // Also get element-specific rules
  const specificSelectors = [
    '#minimap', '#legend', '#replay-controls', '#replay-caption', 
    '#dataset-toggle', '#keeper-panel', '#detail'
  ];
  
  for (const selector of specificSelectors) {
    const pattern = new RegExp(`${selector}\\s*\\{([^}]+)\\}`, 'g');
    const matches = css.match(pattern);
    if (matches) {
      // Combine all matches for this selector
      const combined = matches.map(m => m.replace(new RegExp(`${selector}\\s*\\{|\\}$`, 'g'), '')).join(';');
      rules[selector] = combined;
    }
  }
  
  // Parse .panel styles for padding/border
  const panelStyles = rules['.panel'] || '';
  
  return { css, rules, panelStyles };
}

function parseProperties(ruleText) {
  const props = {};
  const lines = ruleText.split(';').map(line => line.trim()).filter(line => line);
  for (const line of lines) {
    const [key, ...valueParts] = line.split(':').map(s => s.trim());
    if (key && valueParts.length > 0) {
      const value = valueParts.join(':').trim();
      props[key] = value;
    }
  }
  return props;
}

function parsePx(value) {
  if (typeof value !== 'string') return 0;
  const match = value.match(/^([\d.]+)px$/);
  return match ? parseFloat(match[1]) : 0;
}

function parseBorder(value) {
  if (typeof value !== 'string') return 0;
  const match = value.match(/^([\d.]+)px/);
  return match ? parseFloat(match[1]) : 0;
}

class ElementBox {
  constructor(id, props, panelProps = {}) {
    this.id = id;
    this.props = { ...props };
    
    // Set defaults based on element type
    if (id === '#minimap') {
      this.props.width = '200px';
      this.props.height = '200px';
    } else if (id === '#legend') {
      this.props.width = '180px'; // from CSS
    }
    
    // Apply .panel styles to panel elements
    if (id === '#legend' || id === '#detail' || id === '#keeper-panel') {
      Object.assign(this.props, panelProps);
    }
  }
  
  getComputedBox(viewportWidth, viewportHeight) {
    const left = parsePx(this.props.left || '0px');
    const right = parsePx(this.props.right || '0px');
    const top = parsePx(this.props.top || '0px');
    const bottom = parsePx(this.props.bottom || '0px');
    const width = parsePx(this.props.width || '0px');
    const height = parsePx(this.props.height || '0px');
    const padding = parsePx(this.props.padding || '0px');
    const border = parseBorder(this.props.border || '0px');
    
    // Calculate actual position
    let finalLeft, finalTop;
    
    if (this.props.left !== undefined) {
      finalLeft = left;
    } else if (this.props.right !== undefined) {
      finalLeft = viewportWidth - right - width - (padding * 2) - (border * 2);
    } else {
      finalLeft = 0;
    }
    
    if (this.props.top !== undefined) {
      finalTop = top;
    } else if (this.props.bottom !== undefined) {
      finalTop = viewportHeight - bottom - height - (padding * 2) - (border * 2);
    } else {
      finalTop = 0;
    }
    
    const totalWidth = width + (padding * 2) + (border * 2);
    const totalHeight = height + (padding * 2) + (border * 2);
    
    return {
      left: finalLeft,
      top: finalTop,
      width: totalWidth,
      height: totalHeight,
      right: finalLeft + totalWidth,
      bottom: finalTop + totalHeight
    };
  }
}

function boxesOverlap(box1, box2) {
  return !(box1.right <= box2.left || box2.right <= box1.left ||
           box1.bottom <= box2.top || box2.bottom <= box1.top);
}

async function runLayoutTest(viewportWidth, viewportHeight) {
  const { rules, panelStyles } = await parseCSS();
  const panelProps = parseProperties(panelStyles);
  
  // Define elements to check (only the ones that could potentially overlap)
  const elements = [
    { id: '#minimap', panel: false },
    { id: '#legend', panel: true },
    { id: '#replay-controls', panel: false },
    { id: '#replay-caption', panel: false },
    { id: '#dataset-toggle', panel: false },
    { id: '#keeper-panel', panel: true },
    { id: '#detail', panel: true }
  ];
  
  const boxes = [];
  for (const elem of elements) {
    const ruleText = rules[elem.id] || '';
    const props = parseProperties(ruleText);
    const box = new ElementBox(elem.id, props, elem.panel ? panelProps : {});
    boxes.push({
      id: elem.id,
      box: box.getComputedBox(viewportWidth, viewportHeight)
    });
  }
  
  // Check for overlaps
  const overlaps = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (boxesOverlap(boxes[i].box, boxes[j].box)) {
        overlaps.push(`${boxes[i].id} overlaps ${boxes[j].id}`);
      }
    }
  }
  
  return overlaps;
}

async function testAll() {
  console.log('Testing layout at 1600x900...');
  const overlaps1600 = await runLayoutTest(1600, 900);
  if (overlaps1600.length === 0) {
    console.log('✓ No overlaps at 1600x900');
  } else {
    console.log('✗ Overlaps at 1600x900:');
    overlaps1600.forEach(msg => console.log(`  - ${msg}`));
  }
  
  console.log('\nTesting layout at 1280x720...');
  const overlaps1280 = await runLayoutTest(1280, 720);
  if (overlaps1280.length === 0) {
    console.log('✓ No overlaps at 1280x720');
  } else {
    console.log('✗ Overlaps at 1280x720:');
    overlaps1280.forEach(msg => console.log(`  - ${msg}`));
  }
  
  if (overlaps1600.length > 0 || overlaps1280.length > 0) {
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  testAll().catch(err => {
    console.error('Test failed:', err);
    process.exit(1);
  });
}

export { runLayoutTest };