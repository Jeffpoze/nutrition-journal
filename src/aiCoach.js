// Builds a clean, token-efficient Markdown brief of nutrition, body composition, recovery,
// medication doses, and synced REPULSE workouts for ChatGPT, Gemini, or a personal sync endpoint.
const { dayTotals, shiftDay } = require('./foods');
const { dailyTotals, metricSeries, sleepByNight, weightSeries } = require('./healthData');
const { isRepulse, repulseEnergy } = require('./repulse');

const AI_GOALS = [
  'Lose fat & keep muscle',
  'Build muscle & strength',
  'Recomp & performance',
  'General health & longevity',
];

const AI_PRESETS = [
  {
    key: 'week',
    label: 'Review my week',
    instruction:
      'Review my last 7 days of nutrition, macros, hydration, body metrics, sleep/HRV, and workouts (including REPULSE sessions). Highlight what is working, any gaps in protein/calories/recovery, and give me 3 specific priorities for the next 7 days.',
  },
  {
    key: 'today',
    label: "Today's meals",
    instruction:
      'Look at what I have eaten today, my remaining calorie/protein/fiber/water targets, and any workouts I did today. Suggest practical meal or snack options to finish today strong.',
  },
  {
    key: 'body',
    label: 'Body & recovery',
    instruction:
      'Analyze my weight trend, body composition/scans, sleep, resting heart rate, HRV, medication doses, and calorie intake. Tell me whether my current calorie and protein targets are well calibrated for my goal.',
  },
  {
    key: 'training',
    label: 'Training & fueling',
    instruction:
      'Combine my REPULSE workouts, walks, and strength training with my actual daily calories, protein, and carbs. Give me actionable advice on pre/post-workout fueling, recovery, and next-session progression.',
  },
];

const GEMINI_URL = 'https://gemini.google.com/app';

const round1 = (value) => Math.round(value * 10) / 10;

function formatNutrient(val, goal, unit) {
  const main = val == null ? '—' : `${Math.round(val)} ${unit}`;
  return goal ? `${main} / ${Math.round(goal)} ${unit}` : main;
}

function avg(values) {
  const nums = values.filter((v) => Number.isFinite(v));
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function buildAiBrief({
  today,
  entries = [],
  goals = {},
  bodyGoals = null,
  workouts = [],
  records = [],
  drinks = [],
  doses = [],
  scans = [],
  notes = [],
  goal = AI_GOALS[0],
  preset = 'week',
}) {
  const visibleEntries = entries.filter((e) => !e.hidden);
  const activeWorkouts = workouts.filter((w) => !w.hidden);
  const chosenPreset = AI_PRESETS.find((p) => p.key === preset) ?? AI_PRESETS[0];

  const lines = [
    '# NutriJournal + REPULSE Health & Nutrition Brief',
    `Date: ${today}`,
    `Primary goal: ${goal || AI_GOALS[0]}`,
    '',
    '## Coaching Request',
    chosenPreset.instruction,
    '',
  ];

  // 1. Today's Nutrition, Water & REPULSE Net Energy
  const todayEntries = visibleEntries.filter((e) => e.day === today);
  const todayTot = dayTotals(todayEntries);
  const loggedWaterToday = drinks.filter((d) => !d.hidden && d.day === today).reduce((s, d) => s + (d.ml ?? 0), 0);
  const healthWater = dailyTotals(records, 'water').get(today)?.value ?? 0;
  const waterToday = Math.max(loggedWaterToday, healthWater);
  const repulseToday = repulseEnergy(activeWorkouts, today, todayTot.kcal.value);

  lines.push(`## Today (${today})`);
  lines.push(`- Calories eaten: ${formatNutrient(todayTot.kcal.value, goals.kcal, 'kcal')}`);
  if (repulseToday) {
    const netPart = repulseToday.net != null ? ` (net ${Math.round(repulseToday.net)} kcal)` : '';
    lines.push(`- REPULSE active burn today: ${Math.round(repulseToday.burned)} kcal${netPart}`);
  }
  lines.push(`- Protein: ${formatNutrient(todayTot.protein.value, goals.protein, 'g')}`);
  lines.push(`- Carbs: ${formatNutrient(todayTot.carbs.value, goals.carbs, 'g')} | Fat: ${formatNutrient(todayTot.fat.value, goals.fat, 'g')} | Fiber: ${formatNutrient(todayTot.fiber.value, goals.fiber, 'g')}`);
  if (waterToday > 0 || bodyGoals?.water) {
    lines.push(`- Water: ${formatNutrient(waterToday || null, bodyGoals?.water, 'mL')}`);
  }

  if (todayEntries.length) {
    const byMeal = new Map();
    for (const item of todayEntries) {
      const meal = item.meal || 'Foods';
      if (!byMeal.has(meal)) byMeal.set(meal, []);
      byMeal.get(meal).push(item);
    }
    lines.push('- Logged today:');
    for (const [meal, items] of byMeal) {
      const list = items.slice(0, 8).map((item) => {
        const parts = [item.name];
        if (item.kcal != null) parts.push(`${Math.round(item.kcal)} kcal`);
        if (item.protein != null) parts.push(`${Math.round(item.protein)}g P`);
        return parts.join(' (') + (parts.length > 1 ? ')' : '');
      });
      lines.push(`  - ${meal}: ${list.join(', ')}`);
    }
  } else {
    lines.push('- Logged today: nothing logged yet');
  }
  lines.push('');

  // 2. Last 7 Days Nutrition
  const last7 = Array.from({ length: 7 }, (_, i) => shiftDay(today, -(6 - i)));
  const weekRows = last7.map((day) => {
    const tot = dayTotals(visibleEntries.filter((e) => e.day === day));
    const burned = repulseEnergy(activeWorkouts, day, tot.kcal.value)?.burned ?? 0;
    return { day, tot, burned };
  });
  const loggedWeek = weekRows.filter((row) => row.tot.kcal.count > 0);
  lines.push('## Last 7 Days Nutrition');
  if (loggedWeek.length) {
    const avgKcal = avg(loggedWeek.map((r) => r.tot.kcal.value));
    const avgProt = avg(loggedWeek.map((r) => r.tot.protein.value));
    const avgCarbs = avg(loggedWeek.map((r) => r.tot.carbs.value));
    const avgFat = avg(loggedWeek.map((r) => r.tot.fat.value));
    const avgFiber = avg(loggedWeek.map((r) => r.tot.fiber.value));
    lines.push(`- Logged days: ${loggedWeek.length} / 7`);
    lines.push(`- 7-day avg: ${formatNutrient(avgKcal, goals.kcal, 'kcal')} | Protein ${formatNutrient(avgProt, goals.protein, 'g')} | Carbs ${formatNutrient(avgCarbs, goals.carbs, 'g')} | Fat ${formatNutrient(avgFat, goals.fat, 'g')} | Fiber ${formatNutrient(avgFiber, goals.fiber, 'g')}`);
    for (const row of loggedWeek) {
      const burnStr = row.burned > 0 ? ` | REPULSE -${Math.round(row.burned)} kcal` : '';
      lines.push(`  - ${row.day}: ${Math.round(row.tot.kcal.value ?? 0)} kcal, P ${Math.round(row.tot.protein.value ?? 0)}g, C ${Math.round(row.tot.carbs.value ?? 0)}g, F ${Math.round(row.tot.fat.value ?? 0)}g, Fiber ${Math.round(row.tot.fiber.value ?? 0)}g${burnStr}`);
    }
  } else {
    lines.push('- No food entries logged in the last 7 days.');
  }
  lines.push('');

  // 3. Body Composition, Apple Health Recovery, Scans & Doses
  const weights = weightSeries(records);
  const latestWeight = weights[weights.length - 1];
  const weekAgoCutoff = shiftDay(today, -7);
  const weekWeights = weights.filter((p) => p.day >= weekAgoCutoff);
  const bodyFat = metricSeries(records, 'bodyFat').slice(-1)[0];
  const leanMass = metricSeries(records, 'leanMass').slice(-1)[0];
  const recentSteps = [...dailyTotals(records, 'steps', { dedupeSources: true })]
    .filter(([day]) => day >= weekAgoCutoff)
    .map(([, item]) => item.value);
  const recentSleep = [...sleepByNight(records)]
    .filter(([day]) => day >= weekAgoCutoff)
    .map(([, item]) => item.minutes);
  const recentRhr = records.filter((r) => r.type === 'restingHeartRate' && r.day >= weekAgoCutoff).map((r) => r.value);
  const recentHrv = records.filter((r) => r.type === 'hrv' && r.day >= weekAgoCutoff).map((r) => r.value);

  const bodyLines = [];
  if (latestWeight) {
    const delta = weekWeights.length >= 2 ? round1(weekWeights[weekWeights.length - 1].trend - weekWeights[0].trend) : null;
    const deltaStr = delta != null ? ` (${delta > 0 ? '+' : ''}${delta} lb over 7d)` : '';
    const goalStr = bodyGoals?.weight ? ` | Goal: ${bodyGoals.weight} lb${bodyGoals.date ? ' by ' + bodyGoals.date : ''}` : '';
    bodyLines.push(`- Weight: ${round1(latestWeight.value)} lb (7d trend ${latestWeight.trend} lb${deltaStr})${goalStr}`);
  }
  if (bodyFat) bodyLines.push(`- Body fat: ${round1(bodyFat.value)}% (trend ${bodyFat.trend}%)`);
  if (leanMass) bodyLines.push(`- Lean mass: ${round1(leanMass.value)} lb (trend ${leanMass.trend} lb)`);
  const avgSteps = avg(recentSteps);
  const avgSleepMin = avg(recentSleep);
  const avgRhr = avg(recentRhr);
  const avgHrv = avg(recentHrv);
  if (avgSteps != null) bodyLines.push(`- 7d avg steps: ${Math.round(avgSteps).toLocaleString()}/day`);
  if (avgSleepMin != null) bodyLines.push(`- 7d avg sleep: ${round1(avgSleepMin / 60)} hrs/night`);
  if (avgRhr != null || avgHrv != null) {
    const bits = [];
    if (avgRhr != null) bits.push(`Resting HR ${Math.round(avgRhr)} bpm`);
    if (avgHrv != null) bits.push(`HRV ${Math.round(avgHrv)} ms`);
    bodyLines.push(`- Recovery (7d avg): ${bits.join(' | ')}`);
  }

  const latestScan = scans.filter((s) => !s.hidden).sort((a, b) => (a.day < b.day ? 1 : -1))[0];
  if (latestScan) {
    const scanBits = [latestScan.day];
    if (latestScan.weightLb != null) scanBits.push(`${latestScan.weightLb} lb`);
    if (latestScan.bodyFatPct != null) scanBits.push(`BF ${latestScan.bodyFatPct}%`);
    if (latestScan.muscleMassLb != null) scanBits.push(`Muscle ${latestScan.muscleMassLb} lb`);
    if (latestScan.visceralFat != null) scanBits.push(`Visceral ${latestScan.visceralFat}`);
    bodyLines.push(`- Latest body scan: ${scanBits.join(' | ')}`);
  }

  const recentDoses = doses.filter((d) => !d.hidden && d.day >= shiftDay(today, -14)).slice(0, 5);
  if (recentDoses.length) {
    const doseList = recentDoses.map((d) => `${d.day}: ${[d.medication || d.name || 'Dose', d.dose || d.amount].filter(Boolean).join(' ')}`);
    bodyLines.push(`- Recent medication doses: ${doseList.join('; ')}`);
  }

  if (bodyLines.length) {
    lines.push('## Body, Recovery & Health');
    lines.push(...bodyLines);
    lines.push('');
  }

  // 4. Workouts (Last 14 Days — REPULSE synced + NutriJournal)
  const workoutCutoff = shiftDay(today, -14);
  const recentWorkouts = activeWorkouts
    .filter((w) => w.finishedAt && w.day >= workoutCutoff)
    .sort((a, b) => (a.day < b.day ? 1 : -1))
    .slice(0, 12);

  lines.push('## Workouts (Last 14 Days — REPULSE & Journal)');
  if (recentWorkouts.length) {
    for (const w of recentWorkouts) {
      const parts = [w.day, w.title || w.name || (w.kind === 'walk' ? 'Walk' : 'Workout')];
      if (isRepulse(w)) parts.push('[REPULSE]');
      if (w.minutes) parts.push(`${Math.round(w.minutes)} min`);
      else if (w.activeSeconds) parts.push(`${Math.max(1, Math.round(w.activeSeconds / 60))} min`);
      if (w.activeCalories != null && w.activeCalories > 0) parts.push(`${Math.round(w.activeCalories)} kcal`);
      if (w.avgHr) parts.push(`avg HR ${Math.round(w.avgHr)}`);
      if (w.distanceKm) parts.push(`${round1(w.distanceKm)} km`);
      else if (w.meters > 50) parts.push(`${round1(w.meters / 1000)} km`);
      if (w.sets) parts.push(`${w.sets} sets`);
      lines.push('- ' + parts.join(' | '));
    }
  } else {
    lines.push('- No finished workouts recorded in the last 14 days.');
  }

  // 5. Recent Daily Notes (last 7 days)
  const recentNotes = notes.filter((n) => !n.hidden && n.text?.trim() && n.day >= weekAgoCutoff).slice(0, 4);
  if (recentNotes.length) {
    lines.push('');
    lines.push('## Recent Journal Notes');
    for (const n of recentNotes) {
      lines.push(`- ${n.day}: ${n.text.trim()}`);
    }
  }

  return lines.join('\n');
}

function chatGptUrl(brief) {
  const text = brief.length <= 3200 ? brief : brief.slice(0, 3140) + '\n\n(Trimmed for URL — use Save .md for full log)';
  return 'https://chatgpt.com/?q=' + encodeURIComponent(text);
}

function isValidSyncUrl(url) {
  const trimmed = String(url ?? '').trim();
  return /^https?:\/\/[^/\s]+/i.test(trimmed);
}

async function pushAiWebhook({ url, token, brief, meta = {} }) {
  const trimmed = String(url ?? '').trim();
  if (!isValidSyncUrl(trimmed)) throw new Error('Enter a valid https:// sync endpoint URL first.');
  const headers = { 'content-type': 'application/json' };
  const cleanToken = String(token ?? '').trim();
  if (cleanToken) headers.authorization = 'Bearer ' + cleanToken;
  const response = await fetch(trimmed, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      source: 'nutrijournal',
      generatedAt: new Date().toISOString(),
      ...meta,
      markdown: brief,
    }),
  });
  if (!response.ok) throw new Error(`Sync failed (HTTP ${response.status}). Check your endpoint URL and token.`);
  return true;
}

module.exports = { AI_GOALS, AI_PRESETS, GEMINI_URL, buildAiBrief, chatGptUrl, isValidSyncUrl, pushAiWebhook };
