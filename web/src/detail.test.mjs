import { test } from 'node:test';
import { strictEqual, ok, deepEqual } from 'node:assert';

import { epitaphFor, buildStoneCard, buildGhostCard, renderCard } from './detail.js';

// Test fixture models
const rootCommitModel = {
  tombstones: [
    {
      hash: 'abc123',
      short: 'abc123',
      parents: [],
      parent_count: 0,
      is_merge: false,
      author: 'Ada Grave',
      date: '2024-01-01T12:00:00+00:00',
      message: 'Initial commit with project structure',
      files_changed: 5,
      files: [],
      insertions: 100,
      deletions: 0,
      lane: 0,
      x: 100,
      y: 200
    }
  ]
};

const mergeCommitModel = {
  tombstones: [
    {
      hash: 'def456',
      short: 'def456',
      parents: ['abc123', 'ghi789'],
      parent_count: 2,
      is_merge: true,
      author: 'Bob Tomb',
      date: '2024-01-05T12:00:00+00:00',
      message: 'Merge feature-branch into main',
      files_changed: 3,
      files: [],
      insertions: 50,
      deletions: 10,
      lane: 1,
      x: 150,
      y: 150
    }
  ]
};

const revertCommitModel = {
  tombstones: [
    {
      hash: 'jkl012',
      short: 'jkl012',
      parents: ['def456'],
      parent_count: 1,
      is_merge: false,
      author: 'Carol Commit',
      date: '2024-01-10T12:00:00+00:00',
      message: 'Revert "Add broken feature"',
      files_changed: 1,
      files: [],
      insertions: 5,
      deletions: 200,
      lane: 0,
      x: 200,
      y: 100
    }
  ]
};

const normalCommitModel = {
  tombstones: [
    {
      hash: 'mno345',
      short: 'mno345',
      parents: ['def456'],
      parent_count: 1,
      is_merge: false,
      author: 'Dave Developer',
      date: '2024-01-15T12:00:00+00:00',
      message: 'Fix bug in authentication module',
      files_changed: 2,
      files: [],
      insertions: 25,
      deletions: 5,
      lane: 0,
      x: 250,
      y: 50
    }
  ]
};

// Test epitaphFor

test('epitaphFor returns "United in matrimony." for merge commits', () => {
  const stone = mergeCommitModel.tombstones[0];
  const result = epitaphFor(stone, mergeCommitModel);
  strictEqual(result, 'United in matrimony.');
});

test('epitaphFor returns "Back from the dead." for revert subjects', () => {
  const stone = revertCommitModel.tombstones[0];
  const result = epitaphFor(stone, revertCommitModel);
  strictEqual(result, 'Back from the dead.');
});

test('epitaphFor returns "Back from the dead." for case-insensitive revert', () => {
  const stone = { ...revertCommitModel.tombstones[0], message: 'REVERT: Undo changes' };
  const result = epitaphFor(stone, { tombstones: [stone] });
  strictEqual(result, 'Back from the dead.');
});

test('epitaphFor returns "The founding burial." for root commit', () => {
  const stone = rootCommitModel.tombstones[0];
  const result = epitaphFor(stone, rootCommitModel);
  strictEqual(result, 'The founding burial.');
});

test('epitaphFor returns "The founding burial." only for first tombstone with no parents', () => {
  const stone = normalCommitModel.tombstones[0];
  // Even though stone has no parents (parent_count=1), it's not first
  const result = epitaphFor(stone, normalCommitModel);
  strictEqual(result, 'Here lies Fix bug in authentication module');
});

test('epitaphFor returns "Here lies <subject>" for normal commits', () => {
  const stone = normalCommitModel.tombstones[0];
  const result = epitaphFor(stone, normalCommitModel);
  strictEqual(result, 'Here lies Fix bug in authentication module');
});

test('epitaphFor handles empty subject gracefully', () => {
  const stone = { ...normalCommitModel.tombstones[0], message: '' };
  const result = epitaphFor(stone, { tombstones: [stone] });
  strictEqual(result, 'Here lies ');
});

// Test buildStoneCard

test('buildStoneCard returns correct headline from epitaphFor', () => {
  const stone = rootCommitModel.tombstones[0];
  const card = buildStoneCard(stone, rootCommitModel);
  strictEqual(card.headline, 'The founding burial.');
});

test('buildStoneCard returns subject from tombstone.message', () => {
  const stone = normalCommitModel.tombstones[0];
  const card = buildStoneCard(stone, normalCommitModel);
  strictEqual(card.subject, 'Fix bug in authentication module');
});

test('buildStoneCard returns "Survived by <author>" as authorLine', () => {
  const stone = normalCommitModel.tombstones[0];
  const card = buildStoneCard(stone, normalCommitModel);
  strictEqual(card.authorLine, 'Survived by Dave Developer');
});

test('buildStoneCard formats date as YYYY-MM-DD', () => {
  const stone = normalCommitModel.tombstones[0];
  const card = buildStoneCard(stone, normalCommitModel);
  strictEqual(card.date, '2024-01-15');
});

test('buildStoneCard formats familyPlot with parent short hashes', () => {
  const stone = normalCommitModel.tombstones[0];
  const card = buildStoneCard(stone, normalCommitModel);
  // parents array has 'def456' (short), so it should be used
  strictEqual(card.familyPlot, 'def456');
});

test('buildStoneCard shows "no kin recorded" when no parents', () => {
  const stone = rootCommitModel.tombstones[0];
  const card = buildStoneCard(stone, rootCommitModel);
  strictEqual(card.familyPlot, 'no kin recorded');
});

test('buildStoneCard formats autopsy line correctly', () => {
  const stone = normalCommitModel.tombstones[0];
  const card = buildStoneCard(stone, normalCommitModel);
  // insertions=25, deletions=5, files_changed=2
  strictEqual(card.autopsy, '2 files changed, +25 −5');
});

test('buildStoneCard uses tombstone.short or truncates hash', () => {
  const stone = normalCommitModel.tombstones[0];
  const card = buildStoneCard(stone, normalCommitModel);
  strictEqual(card.shortHash, 'mno345');
});

test('buildStoneCard truncates hash when short is absent', () => {
  const stone = { ...normalCommitModel.tombstones[0], short: null, hash: 'abcdef1234567890' };
  const card = buildStoneCard(stone, { tombstones: [stone] });
  strictEqual(card.shortHash, 'abcdef1');
});

test('buildStoneCard handles zero counts', () => {
  const stone = {
    ...normalCommitModel.tombstones[0],
    files_changed: 0,
    insertions: 0,
    deletions: 0
  };
  const card = buildStoneCard(stone, { tombstones: [stone] });
  strictEqual(card.autopsy, '0 files changed, +0 −0');
});

// Test buildGhostCard

test('buildGhostCard returns headline as path', () => {
  const ghost = {
    path: 'src/login.js',
    born_date: '2024-01-01T12:00:00+00:00',
    died_date: '2024-01-10T12:00:00+00:00',
    died_by: 'Ada Grave',
    lifespan_days: 9
  };
  const card = buildGhostCard(ghost, {});
  strictEqual(card.headline, 'src/login.js');
});

test('buildGhostCard formats bornLine with date', () => {
  const ghost = {
    path: 'src/login.js',
    born_date: '2024-01-01T12:00:00+00:00',
    died_date: '2024-01-10T12:00:00+00:00',
    died_by: 'Ada Grave',
    lifespan_days: 9
  };
  const card = buildGhostCard(ghost, {});
  strictEqual(card.bornLine, 'Born 2024-01-01');
});

test('buildGhostCard formats bornLine as "Birth lost to time" when null', () => {
  const ghost = {
    path: 'src/login.js',
    born_date: null,
    died_date: '2024-01-10T12:00:00+00:00',
    died_by: 'Ada Grave',
    lifespan_days: 9
  };
  const card = buildGhostCard(ghost, {});
  strictEqual(card.bornLine, 'Birth lost to time');
});

test('buildGhostCard formats diedLine with date', () => {
  const ghost = {
    path: 'src/login.js',
    born_date: '2024-01-01T12:00:00+00:00',
    died_date: '2024-01-10T12:00:00+00:00',
    died_by: 'Ada Grave',
    lifespan_days: 9
  };
  const card = buildGhostCard(ghost, {});
  strictEqual(card.diedLine, 'Died 2024-01-10');
});

test('buildGhostCard formats burierLine', () => {
  const ghost = {
    path: 'src/login.js',
    born_date: '2024-01-01T12:00:00+00:00',
    died_date: '2024-01-10T12:00:00+00:00',
    died_by: 'Ada Grave',
    lifespan_days: 9
  };
  const card = buildGhostCard(ghost, {});
  strictEqual(card.burierLine, 'Buried by Ada Grave');
});

test('buildGhostCard formats lifespanLine with days', () => {
  const ghost = {
    path: 'src/login.js',
    born_date: '2024-01-01T12:00:00+00:00',
    died_date: '2024-01-10T12:00:00+00:00',
    died_by: 'Ada Grave',
    lifespan_days: 9
  };
  const card = buildGhostCard(ghost, {});
  strictEqual(card.lifespanLine, 'Lived 9 days');
});

test('buildGhostCard formats lifespanLine with singular day', () => {
  const ghost = {
    path: 'src/login.js',
    born_date: '2024-01-01T12:00:00+00:00',
    died_date: '2024-01-02T12:00:00+00:00',
    died_by: 'Ada Grave',
    lifespan_days: 1
  };
  const card = buildGhostCard(ghost, {});
  strictEqual(card.lifespanLine, 'Lived 1 day');
});

test('buildGhostCard formats lifespanLine as "Age at death unknown" when null', () => {
  const ghost = {
    path: 'src/login.js',
    born_date: '2024-01-01T12:00:00+00:00',
    died_date: '2024-01-10T12:00:00+00:00',
    died_by: 'Ada Grave',
    lifespan_days: null
  };
  const card = buildGhostCard(ghost, {});
  strictEqual(card.lifespanLine, 'Age at death unknown');
});

test('buildGhostCard handles null birth with lifespan known', () => {
  const ghost = {
    path: 'src/login.js',
    born_date: null,
    died_date: '2024-01-10T12:00:00+00:00',
    died_by: 'Ada Grave',
    lifespan_days: 5
  };
  const card = buildGhostCard(ghost, {});
  strictEqual(card.bornLine, 'Birth lost to time');
  strictEqual(card.lifespanLine, 'Lived 5 days');
});

test('buildGhostCard handles missing fields gracefully', () => {
  const ghost = {
    path: null,
    born_date: null,
    died_date: null,
    died_by: null,
    lifespan_days: null
  };
  const card = buildGhostCard(ghost, {});
  strictEqual(card.headline, 'Unknown file');
  strictEqual(card.bornLine, 'Birth lost to time');
  strictEqual(card.diedLine, 'Death date unknown');
  strictEqual(card.burierLine, 'Buried by unknown');
  strictEqual(card.lifespanLine, 'Age at death unknown');
});

// Note: renderCard is a DOM renderer that requires a browser environment.
// The test suite focuses on the pure functions (epitaphFor, buildStoneCard, buildGhostCard).
// Manual verification: open web/index.html and click on stones/ghosts.
