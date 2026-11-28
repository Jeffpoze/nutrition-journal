const test = require('node:test');
const assert = require('node:assert/strict');
const { AI_GOALS, AI_PRESETS, buildAiBrief, chatGptUrl, isValidSyncUrl } = require('../src/aiCoach');

test('buildAiBrief combines nutrition, body metrics, scans, doses, and REPULSE workouts', () => {
  const brief = buildAiBrief({
    today: '2026-11-24',
    goal: AI_GOALS[1],
    preset: 'week',
    goals: { kcal: 2400, protein: 180, carbs: 240, fat: 75, fiber: 35 },
    bodyGoals: { weight: 190, date: '2027-02-01', water: 3000 },
    entries: [
      { id: '1', day: '2026-11-24', meal: 'Breakfast', name: 'Greek Yogurt & Berries', kcal: 420, protein: 38, carbs: 44, fat: 9, fiber: 6 },
      { id: '2', day: '2026-11-23', meal: 'Dinner', name: 'Salmon Bowl', kcal: 780, protein: 52, carbs: 70, fat: 28, fiber: 8 },
    ],
    drinks: [{ id: 'd1', day: '2026-11-24', ml: 1500 }],
    records: [
      { id: 'w1', type: 'weight', day: '2026-11-24', value: 196.4, start: '2026-11-24T07:00:00Z', source: 'Scale' },
      { id: 's1', type: 'sleep', day: '2026-11-24', value: 3, start: '2026-11-24T00:00:00Z', end: '2026-11-24T07:30:00Z', source: 'Watch' },
      { id: 'r1', type: 'restingHeartRate', day: '2026-11-24', value: 56, start: '2026-11-24T07:00:00Z', source: 'Watch' },
    ],
    scans: [{ id: 'sc1', day: '2026-11-20', weightLb: 197, bodyFatPct: 19.5, muscleMassLb: 88.2 }],
    doses: [{ id: 'do1', day: '2026-11-22', medication: 'Vitamin D', dose: '2000 IU' }],
    workouts: [
      { id: 'rp1', source: 'REPULSE', day: '2026-11-24', title: 'Bowflex PR3000', finishedAt: '2026-11-24T08:00:00Z', minutes: 42, activeCalories: 310, avgHr: 134, sets: 15 },
    ],
    notes: [{ id: 'n1', day: '2026-11-24', text: 'Felt strong on chest press.' }],
  });

  assert.match(brief, /Build muscle & strength/);
  assert.match(brief, /Greek Yogurt & Berries/);
  assert.match(brief, /REPULSE active burn today: 310 kcal/);
  assert.match(brief, /Bowflex PR3000 \| \[REPULSE\] \| 42 min \| 310 kcal/);
  assert.match(brief, /Weight: 196\.4 lb/);
  assert.match(brief, /7d avg sleep: 7\.5 hrs\/night/);
  assert.match(brief, /Resting HR 56 bpm/);
  assert.match(brief, /Latest body scan: 2026-11-20/);
  assert.match(brief, /Felt strong on chest press/);
});

test('chatGptUrl encodes and caps long briefs cleanly', () => {
  const shortUrl = chatGptUrl('Hello coach');
  assert.equal(shortUrl, 'https://chatgpt.com/?q=Hello%20coach');
  const longUrl = chatGptUrl('x'.repeat(5000));
  assert.ok(longUrl.startsWith('https://chatgpt.com/?q='));
  assert.ok(decodeURIComponent(longUrl.split('?q=')[1]).includes('Trimmed for URL'));
  assert.equal(isValidSyncUrl('https://worker.example.com/sync'), true);
  assert.equal(isValidSyncUrl('not-a-url'), false);
  assert.equal(AI_PRESETS.length, 4);
});
