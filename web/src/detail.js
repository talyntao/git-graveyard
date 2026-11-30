// Detail card builder - renders tombstone and ghost detail cards
// Pure ES module: no imports, no DOM, no network, no Date.now()/Math.random().
// Deterministic: same tombstone/model → identical card object.

/**
 * Generate epitaph text for a tombstone based on its properties.
 * Follows DESIGN.md §6 microcopy templates:
 * - merge commits → "United in matrimony."
 * - subjects starting with "revert" → "Back from the dead."
 * - root commit (no parents, first in array) → "The founding burial."
 * - otherwise → "Here lies <subject>"
 * @param {Object} tombstone - tombstone object with message, is_merge, parents
 * @param {Object} model - graveyard model with tombstones array (for first-check)
 * @returns {string} epitaph text
 */
export function epitaphFor(tombstone, model) {
  const tombstones = model.tombstones || [];
  
  // Check if this is the first tombstone in the array
  const isFirst = tombstones.length > 0 && tombstones[0].hash === tombstone.hash;
  
  if (tombstone.is_merge) {
    return 'United in matrimony.';
  }
  
  const subject = tombstone.message || '';
  if (subject.toLowerCase().startsWith('revert')) {
    return 'Back from the dead.';
  }
  
  if (tombstone.parent_count === 0 && isFirst) {
    return 'The founding burial.';
  }
  
  return `Here lies ${subject}`;
}

/**
 * Build a stone detail card object from a tombstone and model.
 * Returns: { headline, subject, authorLine, date, familyPlot, autopsy, shortHash }
 * @param {Object} tombstone - tombstone object
 * @param {Object} model - graveyard model
 * @returns {{
 *   headline: string,
 *   subject: string,
 *   authorLine: string,
 *   date: string,
 *   familyPlot: string,
 *   autopsy: string,
 *   shortHash: string
 * }}
 */
export function buildStoneCard(tombstone, model) {
  const subject = tombstone.message || '';
  const commitDate = tombstone.date ? tombstone.date.slice(0, 10) : 'unknown';
  const shortHash = tombstone.short || (tombstone.hash ? tombstone.hash.slice(0, 7) : '');
  
  // Family plot: parent short hashes joined
  const parents = tombstone.parents || [];
  const parentHashes = parents.map(p => {
    // If parent has a short hash, use it; otherwise truncate
    return p.slice(0, 7);
  });
  const familyPlot = parentHashes.length > 0 ? parentHashes.join(', ') : 'no kin recorded';
  
  // Autopsy: "<n> files changed, +<insertions> −<deletions>"
  const filesChanged = tombstone.files_changed || 0;
  const insertions = tombstone.insertions || 0;
  const deletions = tombstone.deletions || 0;
  const autopsy = `${filesChanged} files changed, +${insertions} −${deletions}`;
  
  return {
    headline: epitaphFor(tombstone, model),
    subject: subject,
    authorLine: `Survived by ${tombstone.author || 'unknown'}`,
    date: commitDate,
    familyPlot: familyPlot,
    autopsy: autopsy,
    shortHash: shortHash
  };
}

/**
 * Build a ghost detail card object from a ghost and model.
 * Returns: { headline, bornLine, diedLine, burierLine, lifespanLine }
 * @param {Object} ghost - ghost object with path, born_date, died_date, died_by, lifespan_days
 * @param {Object} model - graveyard model (not used, but kept for API consistency)
 * @returns {{
 *   headline: string,
 *   bornLine: string,
 *   diedLine: string,
 *   burierLine: string,
 *   lifespanLine: string
 * }}
 */
export function buildGhostCard(ghost, model) {
  const headline = ghost.path || 'Unknown file';
  
  // Born line
  let bornLine;
  if (ghost.born_date) {
    const date = ghost.born_date.slice(0, 10);
    bornLine = `Born ${date}`;
  } else {
    bornLine = 'Birth lost to time';
  }
  
  // Died line
  let diedLine;
  if (ghost.died_date) {
    const date = ghost.died_date.slice(0, 10);
    diedLine = `Died ${date}`;
  } else {
    diedLine = 'Death date unknown';
  }
  
  // Burier line
  const burierLine = `Buried by ${ghost.died_by || 'unknown'}`;
  
  // Lifespan line
  let lifespanLine;
  if (ghost.lifespan_days != null) {
    const days = Number(ghost.lifespan_days);
    const formatted = days === 1 ? '1 day' : `${days} days`;
    lifespanLine = `Lived ${formatted}`;
  } else {
    lifespanLine = 'Age at death unknown';
  }
  
  return {
    headline: headline,
    bornLine: bornLine,
    diedLine: diedLine,
    burierLine: burierLine,
    lifespanLine: lifespanLine
  };
}

/**
 * Render a card into the #detail DOM container.
 * Uses plain DOM API with textContent only (no innerHTML with model data).
 * @param {HTMLElement} container - the #detail DOM element
 * @param {Object} card - card object from buildStoneCard or buildGhostCard
 */
export function renderCard(container, card) {
  if (!container) return;
  
  // Clear existing content
  container.textContent = '';
  
  // Create element helper
  function el(tag, text) {
    const elem = document.createElement(tag);
    elem.textContent = text;
    return elem;
  }
  
  // Create structure based on card type
  // Detect if it's a stone card or ghost card by checking for 'subject' field
  if (card.subject !== undefined) {
    // Stone card
    container.appendChild(el('h3', card.headline));
    container.appendChild(el('p', card.authorLine));
    container.appendChild(el('p', card.date));
    container.appendChild(el('p', `Family plot: ${card.familyPlot}`));
    container.appendChild(el('p', card.autopsy));
    container.appendChild(el('small', `Hash: ${card.shortHash}`));
  } else if (card.headline !== undefined) {
    // Ghost card
    container.appendChild(el('h3', card.headline));
    container.appendChild(el('p', card.bornLine));
    container.appendChild(el('p', card.diedLine));
    container.appendChild(el('p', card.burierLine));
    container.appendChild(el('p', card.lifespanLine));
  }
}
