// Keeper Q&A — local, rule-based question answering over graveyard model.
// Pure ES module: no imports, no DOM, no network, no Date.now()/Math.random().
// Deterministic: same model + question → identical answer.

// Intent table: ordered list of (regex pattern string, intent name).
// Order: path intents first (specific), then superlatives, then counts.
const INTENTS = [
  // 1. when-did-die
  [/when did ([^?]+?) (?:die|died|perish|pass away)/i, 'when-did-die'],
  [/when was ([^?]+?) (?:deleted|removed|killed|buried)/i, 'when-did-die'],
  [/when did ([^?]+?) get (?:deleted|removed)/i, 'when-did-die'],
  // 2. who-buried
  [/who (?:buried|killed|deleted|removed) ([^?]+)/i, 'who-buried'],
  // 3. who-changed-most
  [/who (?:changed|touched|edited) ([^?]+?) (?:the )?most/i, 'who-changed-most'],
  // 4. how-long-lived
  [/how long did ([^?]+?) live/i, 'how-long-lived'],
  // 5. oldest-commit
  [/^(?:what is the )?(?:oldest|first|earliest) commit/i, 'oldest-commit'],
  // 6. newest-commit
  [/^(?:what is the )?(?:newest|latest|last|most recent) commit/i, 'newest-commit'],
  // 7. died-young
  [/died young|short-lived|shortest-lived|youngest deaths/i, 'died-young'],
  // 7. count-commits
  [/how many commits/i, 'count-commits'],
  // 8. count-ghosts
  [/how many ghosts/i, 'count-ghosts'],
  // 9. count-branches
  [/how many branches/i, 'count-branches'],
  // 10. branch-list
  [/^(?:what|which|list) branches/i, 'branch-list'],
  // 11. most-active
  [/most active author|who committed (?:the )?most|who has the most commits/i, 'most-active'],
];

// Templates
const EMPTY_YARD_ANSWER = 'This yard is empty — no burials yet, nothing to exhume.';
export const NOT_A_GHOST_ANSWER = 'It still walks among the living, or died before my memory begins.';
export const FALLBACK_PREFIX = 'I do not know that. I can answer questions about burials, branches, and authors. Try one of these:\n';

// Build capability list (questions that map to intents)
function buildCapabilities() {
  return [
    'When did <path> die?',
    'Who buried <path>?',
    'Who changed <path> most?',
    'What is the oldest commit?',
    'What is the newest commit?',
    'Which files died young?',
    'How many commits are there?',
    'How many ghosts are there?',
    'How many branches are there?',
    'What branches are there?',
    'Who committed the most?',
  ];
}

export const CAPABILITIES = buildCapabilities();

// Resolve a ghost from a token (exact > basename > substring-longest, path-ascending ties)
function resolveGhost(token, ghosts) {
  const normalized = token.trim();
  if (!normalized) return null;

  // 1. exact path match
  for (const ghost of ghosts) {
    if (ghost.path === normalized) return ghost;
  }

  // 2. basename match
  const base = normalized.split('/').pop();
  for (const ghost of ghosts) {
    if (ghost.path.split('/').pop() === base) return ghost;
  }

  // 3. substring: pick longest, tie → path ascending
  const matches = ghosts.filter(g => g.path.toLowerCase().includes(normalized.toLowerCase()));
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];

  // Sort by path length desc, then path asc
  matches.sort((a, b) => {
    const lenDiff = b.path.length - a.path.length;
    if (lenDiff !== 0) return lenDiff;
    return a.path.localeCompare(b.path);
  });

  return matches[0];
}

// Stop words to strip from end of token
const STOP_WORDS = new Set(['die', 'died', 'perish', 'most', 'file', 'files', 'away', 'get', 'got', 'pass', 'live', 'lived', 'buried', 'deleted', 'removed', 'killed']);

// Extract path token from question (quoted span or verb-phrase remainder)
function extractToken(question, intentName) {
  // Try quoted span first (single or double quotes)
  const quoted = question.match(/["']([^"']+)["']/);
  if (quoted) {
    return quoted[1];
  }

  // Generic extraction for path intents
  if (intentName === 'when-did-die' || intentName === 'who-buried' || intentName === 'how-long-lived') {
    let pattern;
    if (intentName === 'when-did-die') {
      // Match "when did X ..." or "when was X ..." patterns
      pattern = /(?:when did|when was) (.+?)(?:\?|$)/i;
    } else if (intentName === 'who-buried') {
      // Match "who buried/killed/deleted/removed X"
      pattern = /who (?:buried|killed|deleted|removed) (.+?)(?:\?|$)/i;
    } else if (intentName === 'how-long-lived') {
      // Match "how long did X live"
      pattern = /how long did (.+?)(?:\?|$)/i;
    }
    
    const m = question.match(pattern);
    if (m) {
      let token = m[1].trim();
      // Remove trailing "?"
      token = token.replace(/[?]+$/, '').trim();
      // Remove trailing stop words
      const words = token.split(/\s+/);
      while (words.length > 0 && STOP_WORDS.has(words[words.length - 1].toLowerCase())) {
        words.pop();
      }
      token = words.join(' ').trim();
      // Remove leading "the "
      if (token.toLowerCase().startsWith('the ')) {
        token = token.slice(4);
      }
      return token.trim();
    }
  } else if (intentName === 'who-changed-most') {
    // Match "who changed/touched/edited X most"
    const m = question.match(/who (?:changed|touched|edited) (.+?) (?:the )?most/i);
    if (m) {
      let token = m[1].trim();
      // Remove trailing "?"
      token = token.replace(/[?]+$/, '').trim();
      // Remove leading "the "
      if (token.toLowerCase().startsWith('the ')) {
        token = token.slice(4);
      }
      return token.trim();
    }
  }

  return null;
}

// Count per-author touches for a fragment over tombstones.files[]
function countAuthorTouches(fragment, tombstones) {
  const counts = new Map();
  const lowerFrag = fragment.toLowerCase();

  for (const ts of tombstones) {
    if (!ts.files || !ts.files.length) continue;
    for (const f of ts.files) {
      if (f.path.toLowerCase().includes(lowerFrag)) {
        counts.set(ts.author, (counts.get(ts.author) || 0) + 1);
        break; // count tombstone once per author
      }
    }
  }

  return counts;
}

// Export resolveGhost for tests
export { resolveGhost };

// Create the Keeper
export function createKeeper(model) {
  // Handle null/undefined model
  if (!model || typeof model !== 'object') {
    const emptyModel = {
      meta: { empty: true },
      tombstones: [],
      ghosts: [],
      paths: [],
    };
    return createKeeper(emptyModel);
  }

  // Capture model once; normalize missing arrays
  const meta = model.meta || {};
  const tombstones = Array.isArray(model.tombstones) ? model.tombstones : [];
  const ghosts = Array.isArray(model.ghosts) ? model.ghosts : [];
  const paths = Array.isArray(model.paths) ? model.paths : [];

  const isEmpty = meta.empty === true || (tombstones.length === 0 && ghosts.length === 0);

  // Lazily computed indexes (lightweight, cached once)
  let authorHistogram = null;
  function getAuthorHistogram() {
    if (authorHistogram === null) {
      authorHistogram = new Map();
      for (const ts of tombstones) {
        authorHistogram.set(ts.author, (authorHistogram.get(ts.author) || 0) + 1);
      }
    }
    return authorHistogram;
  }

  // Find tombstone by hash
  function findTombstone(hash) {
    for (const ts of tombstones) {
      if (ts.hash === hash) return ts;
    }
    return null;
  }

  // Build short hash from tombstone (or truncate)
  function shortHashFromTombstone(ts) {
    if (!ts) return null;
    return ts.short || (ts.hash ? ts.hash.slice(0, 7) : null);
  }

  // Get date string from ISO
  function formatDate(iso) {
    if (!iso) return null;
    return iso.slice(0, 10);
  }

  // Helper to format lifespan
  function formatLifespan(days) {
    if (days == null) return null;
    const val = Number(days);
    if (Number.isInteger(val)) {
      return val === 1 ? '1 day' : `${val} days`;
    }
    // For non-integer, show as-is
    return `${days} days`;
  }

  // Intents — handlers that return { text, done } or undefined to fall through
  const intentHandlers = {
    'when-did-die': (token) => {
      if (!token) return undefined;
      const ghost = resolveGhost(token, ghosts);
      if (!ghost) {
        return { text: NOT_A_GHOST_ANSWER, done: true };
      }

      // Found ghost
      const deathDate = formatDate(ghost.died_date);
      const burier = ghost.died_by || 'unknown';
      const deathTombstone = findTombstone(ghost.died_commit);
      const deathHash = shortHashFromTombstone(deathTombstone) || (ghost.died_commit ? ghost.died_commit.slice(0, 7) : null);

      // Build the answer parts
      const parts = [`${ghost.path} died on ${deathDate} and was buried by ${burier}.`];
      if (deathHash) {
        parts[0] += ` (commit ${deathHash}).`;
      }

      // Handle birth and lifespan
      if (ghost.born_commit === null || ghost.born_date === null) {
        // Birth is lost/unrecorded
        parts.push(`Its birth is lost to time. It lived no days.`);
      } else if (ghost.lifespan_days != null) {
        // Both birth and lifespan known
        const birthDate = formatDate(ghost.born_date);
        const lifespan = formatLifespan(ghost.lifespan_days);
        parts.push(`It was born on ${birthDate} and lived ${lifespan}.`);
      } else {
        // Birth known but lifespan null
        const birthDate = formatDate(ghost.born_date);
        parts.push(`It was born on ${birthDate} and its birth is unrecorded. It lived no days.`);
      }

      return { text: parts.join(' '), done: true };
    },

    'who-buried': (token) => {
      if (!token) return undefined;
      const ghost = resolveGhost(token, ghosts);
      if (!ghost) {
        return { text: NOT_A_GHOST_ANSWER, done: true };
      }

      const deathDate = formatDate(ghost.died_date);
      const burier = ghost.died_by || 'unknown';
      const deathTombstone = findTombstone(ghost.died_commit);
      const deathHash = shortHashFromTombstone(deathTombstone) || (ghost.died_commit ? ghost.died_commit.slice(0, 7) : null);

      const parts = [`${ghost.path} was buried by ${burier} on ${deathDate}.`];
      if (deathHash) {
        parts[0] += ` (commit ${deathHash}).`;
      }

      return { text: parts[0], done: true };
    },

    'who-changed-most': (fragment) => {
      if (!fragment) return undefined;
      const counts = countAuthorTouches(fragment, tombstones);
      if (counts.size === 0) {
        return { text: `No stone records that name.`, done: true };
      }

      // Sort by count desc, then name asc
      const sorted = Array.from(counts.entries()).sort((a, b) => {
        const diff = b[1] - a[1];
        if (diff !== 0) return diff;
        return a[0].localeCompare(b[0]);
      });

      const top = sorted[0];
      return { text: `${top[0]} has changed ${fragment} in ${top[1]} commit${top[1] === 1 ? '' : 's'}.`, done: true };
    },

    'how-long-lived': (token) => {
      // Route to when-did-die handler which already includes lifespan facts
      return intentHandlers['when-did-die'](token);
    },

    'oldest-commit': () => {
      if (tombstones.length === 0) {
        return { text: EMPTY_YARD_ANSWER, done: true };
      }
      // Min date; ties by topo order (first in array, since it's topo order)
      let oldest = tombstones[0];
      for (let i = 1; i < tombstones.length; i++) {
        if (tombstones[i].date < oldest.date) {
          oldest = tombstones[i];
        }
      }
      return {
        text: `The oldest commit is "${oldest.message}" by ${oldest.author} on ${formatDate(oldest.date)} (commit ${oldest.short || oldest.hash.slice(0, 7)}).`,
        done: true,
      };
    },

    'newest-commit': () => {
      if (tombstones.length === 0) {
        return { text: EMPTY_YARD_ANSWER, done: true };
      }
      // Max date; ties by topo order (last in array)
      let newest = tombstones[tombstones.length - 1];
      for (let i = tombstones.length - 2; i >= 0; i--) {
        if (tombstones[i].date > newest.date) {
          newest = tombstones[i];
        }
      }
      return {
        text: `The newest commit is "${newest.message}" by ${newest.author} on ${formatDate(newest.date)} (commit ${newest.short || newest.hash.slice(0, 7)}).`,
        done: true,
      };
    },

    'died-young': () => {
      if (ghosts.length === 0) {
        return { text: 'There are no ghosts in this yard.', done: true };
      }

      // Filter ghosts with known lifespan
      const withLifespan = ghosts.filter(g => g.lifespan_days != null);
      const unknownLifespanCount = ghosts.length - withLifespan.length;

      if (withLifespan.length === 0) {
        return { text: 'No ghost has a known lifespan.', done: true };
      }

      // Sort by lifespan asc, then path asc
      withLifespan.sort((a, b) => {
        const diff = a.lifespan_days - b.lifespan_days;
        if (diff !== 0) return diff;
        return a.path.localeCompare(b.path);
      });

      const top5 = withLifespan.slice(0, 5);
      const lines = top5.map(g => {
        const lifespan = formatLifespan(g.lifespan_days);
        return `- ${g.path} (${lifespan})`;
      });

      let result = `The shortest-lived files:\n${lines.join('\n')}`;
      if (unknownLifespanCount > 0) {
        result += `\n\n${unknownLifespanCount} ghost${unknownLifespanCount === 1 ? '' : 's'} is of unknown age.`;
      }

      return { text: result, done: true };
    },

    'count-commits': () => {
      return { text: `There are ${meta.commit_count ?? 0} commits in this graveyard.`, done: true };
    },

    'count-ghosts': () => {
      return { text: `There are ${meta.ghost_count ?? 0} ghosts haunting this yard.`, done: true };
    },

    'count-branches': () => {
      return { text: `There are ${paths.length} branches in this repository.`, done: true };
    },

    'branch-list': () => {
      if (paths.length === 0) {
        return { text: 'There are no branches recorded.', done: true };
      }
      const names = paths.map(p => p.name).join(', ');
      return { text: `The branches are: ${names}.`, done: true };
    },

    'most-active': () => {
      const hist = getAuthorHistogram();
      if (hist.size === 0) {
        return { text: 'No commits recorded, so no most active author.', done: true };
      }

      // Sort by count desc, then name asc
      const sorted = Array.from(hist.entries()).sort((a, b) => {
        const diff = b[1] - a[1];
        if (diff !== 0) return diff;
        return a[0].localeCompare(b[0]);
      });

      const top = sorted[0];
      return { text: `${top[0]} committed the most, with ${top[1]} commits.`, done: true };
    },
  };

  // Answer a question
  function answer(question) {
    // Normalize input
    const q = typeof question === 'string' ? question : '';
    const trimmed = q.trim();

    // Empty-yard handling: if empty, return empty-yard answer for any input
    if (isEmpty) {
      return EMPTY_YARD_ANSWER;
    }

    // Try intents in order
    for (const [pattern, intentName] of INTENTS) {
      const match = trimmed.match(pattern);
      if (match) {
        // Extract token/fragment depending on intent
        let token = null;
        if (intentName === 'when-did-die' || intentName === 'who-buried' || intentName === 'how-long-lived') {
          token = extractToken(trimmed, intentName);
        } else if (intentName === 'who-changed-most') {
          token = extractToken(trimmed, intentName);
        }

        const handler = intentHandlers[intentName];
        if (handler) {
          const result = handler(token);
          if (result && result.done) {
            return result.text;
          }
        }
      }
    }

    // Fallback: no intent matched
    return FALLBACK_PREFIX + CAPABILITIES.map((c, i) => `  ${i + 1}. ${c}`).join('\n');
  }

  // Return capabilities list
  function capabilities() {
    return CAPABILITIES.slice();
  }

  return { answer, capabilities };
}
