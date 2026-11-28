// Reads an Arboleaf "Body Composition Analysis" report from text recognised on the phone (Apple Vision on iPhone,
// ML Kit on Android). The report's PDF is pictures of pages, so text recognition is the only way in.
//
// Recognisers return the same words in different orders (by line, by column, by block) and misread small print,
// so values are not read by position. They are found by the report's own arithmetic, which holds in any order:
//   weight = body fat mass + fat-free mass        body fat % = fat mass ÷ weight
//   fat-free mass = soft lean mass + bone mass     body water is printed twice in a row
//   BMI = weight ÷ height² (height is on the report)
// Everything is returned for review before saving; nothing is computed into a value — the arithmetic only picks
// which printed number is which.

// Common misreads of "lb": "Ib", "1b", "b", and "16"/"10" glued to a decimal ("109.216" is "109.2lb").
function normalise(text) {
  return text
    .replace(/[|•_~—–-]{2,}/g, ' ')
    .replace(/(\d)\s?[-–]\s?(\d)/g, '$1~$2')
    .replace(/\((?:[1lI]?b|L|kg\/m[^)]{0,3})\)/g, ' ')
    .replace(/(\d+(?:\.\d+)?)\s?[1lI]b\b/g, '$1lb')
    .replace(/(\d+\.\d)1[06]\b/g, '$1lb')
    .replace(/(?<![\d.])(\d{2,3})1[06](?![\d.%~])/g, (match, value) => (Number(value) >= 20 ? value + 'lb' : match))
    .replace(/(\d)\s?kca[l1I]\b/gi, '$1 kcal')
    .replace(/\s+/g, ' ');
}

const num = (value) => (value == null ? null : Number(String(value).replace(',', '.')));
const near = (a, b, tolerance) => a != null && b != null && Math.abs(a - b) <= tolerance;
const between = (value, low, high) => value != null && value >= low && value <= high;

function readDate(text) {
  const match = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?:\s*([AP]M)\b)?/i);
  if (!match) return null;
  const [, month, day, year, hour, minute] = match.map(Number);
  const meridiem = match[6]?.toUpperCase();
  if (year < 1900 || hour > 23 || minute > 59 || (meridiem && (hour < 1 || hour > 12))) return null;
  const time = meridiem ? (hour % 12) + (meridiem === 'PM' ? 12 : 0) : hour;
  const date = new Date(year, month - 1, day, time, minute);
  return date.getMonth() === month - 1 && date.getDate() === day ? date.toISOString() : null;
}

function readHeightInches(text) {
  const feet = text.match(/Height\s*:?\s*(\d)\s?['’]\s?(\d{1,2})/i)
    ?? text.match(/\b([4-7])\s?['’]\s?(\d{1,2})\s*(?:["”]|'')\s*\d{1,2}\//);
  if (feet) return Number(feet[1]) * 12 + Number(feet[2]);
  const cm = text.match(/Height\s*:?\s*(\d{3})\s?cm/i);
  return cm ? Number(cm[1]) / 2.54 : null;
}

// Plain numbers in a stretch of text: ranges ("50.2~65.2"), percentages and kcal are left out.
function plainNumbers(slice) {
  const cleaned = slice.replace(/\d+(?:\.\d+)?~\d+(?:\.\d+)?/g, ' ').replace(/\d+(?:\.\d+)?\s?(%|kcal)/g, ' ');
  return [...cleaned.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d)?)(?:lb)?(?![\d.])/g)].map((match) => num(match[1]));
}

// The first table ends where the bar charts start; their scale ticks ("85 115 145…") would otherwise look like values.
function tableNumbers(text, until) {
  const end = text.search(until);
  const table = text.slice(0, end > 0 ? end : undefined);
  const headings = [...table.matchAll(/Body Composition Analysis/gi)];
  const start = headings.at(-1)?.index ?? 0;
  return plainNumbers(table.slice(start));
}

function readCore(text) {
  const narrow = tableNumbers(text, /Muscle Fat Analysis/i);
  const wide = tableNumbers(text, /Muscle Balance|Segmental Fat/i);
  const values = readTable(text, narrow);
  return values.weight != null ? values : readTable(text, wide);
}

function readTable(text, table) {
  const decimals = [...text.matchAll(/(?<![\d.])(\d{1,2}\.\d)(?![\d.~])/g)].map((match) => num(match[1]));
  const values = {};
  const fatChart = sectionBetween(text, /(?:^|\s)Fat Analysis/i, /Muscle Balance|Segmental Fat Analysis|Additional Data/i);
  const fatPercentDecimals = fatChart
    ? [...fatChart.matchAll(/(?<![\d.])\d{1,2}\.\d(?![\d.~])/g)].map((match) => num(match[0]))
    : [];
  const labeledWeight = text.match(/(?<!Body )\bWeight\s+(\d{2,3}(?:\.\d)?)(?:lb)?(?=\s+\d+(?:\.\d)?~)/i);
  const reportedWeight = num(labeledWeight?.[1]);

  // Weight, fat mass and fat-free mass: the weight for which two other printed numbers add up to it,
  // preferring one confirmed by a printed body fat %.
  let best = null;
  for (const weight of table) {
    if (!between(weight, 60, 700)) continue;
    for (const fat of table) {
      if (!between(fat, 2, weight * 0.75)) continue;
      const lean = table.find((value) => between(value, 30, weight) && value !== fat && near(fat + value, weight, 0.6));
      if (lean == null) continue;
      const percent = fatPercentDecimals.find((value) => near((fat / weight) * 100, value, 0.3));
      const matchesWeight = reportedWeight != null && near(weight, reportedWeight, 0.35);
      // A table can add up in two ways (soft lean + bone, or total lean + fat).
      // Corroborate which total the report actually called weight before pre-filling it.
      if (!matchesWeight && percent == null) continue;
      if (reportedWeight != null && !matchesWeight) continue;
      const score = weight + (matchesWeight ? 2000 : 0) + (percent != null ? 1000 : 0);
      if (!best || score > best.score) best = { weight, fat, lean, percent, score };
    }
  }
  if (best) {
    Object.assign(values, { weight: best.weight, fatMass: best.fat, leanMass: best.lean });
    if (best.percent != null) values.bodyFat = best.percent;
  }

  // Body water is printed twice in a row (its value and its column).
  for (let i = 0; i + 1 < table.length; i++) {
    if (table[i] === table[i + 1] && between(table[i], 10, 120) && table[i] !== values.weight) { values.bodyWater = table[i]; break; }
  }
  // Soft lean mass + bone mass = fat-free mass.
  if (values.leanMass != null) {
    // Printed values carry a decimal; prefer pairs where both do.
    const ordered = [...table].sort((a, b) => Number(Number.isInteger(a)) - Number(Number.isInteger(b)));
    for (const bone of ordered) {
      if (!between(bone, 1, 30)) continue;
      const soft = table.find((value) => between(value, 20, values.leanMass) && near(value + bone, values.leanMass, 0.6));
      if (soft != null) { values.boneMass = bone; values.softLeanMass = soft; break; }
    }
    if (values.boneMass == null) {
      // Without soft lean mass on the page, bone is the small decimal in the table that isn't anything else.
      const bone = table.find((value) => between(value, 1, 30) && !Number.isInteger(value) && value !== values.bodyFat);
      if (bone != null) values.boneMass = bone;
    }
  }
  // Protein: the remaining decimal in the table, in its plausible range.
  const used = new Set([values.weight, values.fatMass, values.leanMass, values.bodyWater, values.softLeanMass, values.boneMass, values.bodyFat]);
  const candidates = [...new Set(table.filter((value) => between(value, 5, 150) && !used.has(value) && !Number.isInteger(value)))];
  const protein = values.bodyWater != null && values.weight != null && candidates.length === 1 ? candidates[0] : null;
  if (protein != null) values.protein = protein;

  // BMI must match the weight and the height printed on the report.
  const inches = readHeightInches(text);
  if (inches && values.weight) {
    const expected = (703 * values.weight) / (inches * inches);
    const bmi = decimals.find((value) => between(value, 12, 70) && near(value, expected, 0.4));
    if (bmi != null) values.bmi = bmi;
  }
  // Visceral fat is a small whole number printed right after body fat % (sometimes with a range between).
  if (values.bodyFat != null) {
    const visceral = text.match(new RegExp(`(?<![\\d.])${String(values.bodyFat).replace('.', '\\.')}\\s+(?:[\\d.]+~[\\d.]+\\s+)?(\\d{1,2})(?![\\d.%~])`));
    const labeledVisceral = fatChart?.match(/Visceral\s*Fat\s+Under\s+\d{1,2}\s+Over\s+(\d{1,2})(?![\d.%~])/i);
    const visceralValue = num(labeledVisceral?.[1] ?? visceral?.[1]);
    if (between(visceralValue, 1, 59)) values.visceralFat = visceralValue;
  }
  return values;
}

function readExtras(text, values) {
  // The Additional Data table repeats these values with units, away from the bar chart tick labels.
  const additional = sectionBetween(text, /Additional Data/i, /Fat Analysis|Body Balance|Body Strength|Weight Control/i);
  const labelledLean = num(additional?.match(/(?:LBM\s+)?Fat[- ]free Body Weight\s+(\d{2,3}(?:\.\d)?)\s*lb\b/i)?.[1]);
  const labelledMuscle = num(additional?.match(/Skeletal\s+Muscle\s+(\d{2,3}(?:\.\d)?)\s*lb\b/i)?.[1]);
  if (between(labelledLean, 30, 400) && between(labelledMuscle, 20, 250) && labelledMuscle < labelledLean
      && (values.leanMass == null || near(labelledLean, values.leanMass, 0.6))
      && (values.softLeanMass == null || labelledMuscle < values.softLeanMass)) {
    values.leanMass ??= labelledLean;
    values.skeletalMuscle = labelledMuscle;
  }
  const bmr = text.match(/(\d{3,4}(?:\.\d)?)\s?kcal/i);
  if (bmr && between(num(bmr[1]), 500, 5000)) values.bmr = num(bmr[1]);

  // Skeletal muscle: a decimal or pound value after the label; scale ticks on the bar chart are whole numbers.
  const skeletal = [...text.matchAll(/Skeletal[^0-9]{0,40}(\d{2,3}(?:\.\d)?)(lb)?(?![\d%~])/gi)]
    .map((match) => ({ value: num(match[1]), sure: Boolean(match[2]) || match[1].includes('.') }))
    .filter((item) => item.sure && between(item.value, 20, 250) && item.value < values.leanMass
      && (values.softLeanMass == null || item.value < values.softLeanMass));
  // Without a verified total, a nearby number can be the fat-free mass in the adjacent column.
  if (values.skeletalMuscle == null && values.weight != null && values.leanMass != null && skeletal.length) values.skeletalMuscle = skeletal[0].value;

  const subcutaneous = text.match(/Subcutaneous[^%]{0,120}?(?<![\d.])(\d{1,2}(?:\.\d)?)%/i);
  if (subcutaneous && between(num(subcutaneous[1]), 2, 70)) values.subcutaneousFat = num(subcutaneous[1]);

  // Metabolic age: the first bare whole number after the label (not a %, kcal, pounds or a range).
  const after = text.split(/Metabolic\s+Age/i)[1];
  if (after) {
    const age = after.slice(0, 220).replace(/\d+(?:\.\d+)?~\d+(?:\.\d+)?/g, ' ').replace(/\d+(?:\.\d+)?\s?(%|kcal|lb)/g, ' ')
      .match(/(?<![\d.])(\d{2,3})(?![\d.])/);
    if (age && between(num(age[1]), 15, 110)) values.metabolicAge = num(age[1]);
  }
}

// Segments, read row by row across the two body drawings (arms, trunk, legs; muscle then fat). Only kept when
// they agree with the report: fat by segment adds up to about the body fat mass, the two sides are close, and the
// trunk carries the most muscle.
function readSegments(text, values) {
  const start = text.search(/Muscle Balance/i);
  if (start < 0) return null;
  const endMatch = text.slice(start).search(/Nutrition Evaluation|Weight Control|Normal weight/i);
  const slice = text.slice(start, endMatch > 0 ? start + endMatch : undefined);
  const pounds = [...slice.matchAll(/(?<![\d.+-])(\d{1,3}(?:\.\d)?)lb/g)].map((match) => num(match[1]));
  if (pounds.length < 10) return null;
  const [lArmM, rArmM, lArmF, rArmF, trunkM, trunkF, lLegM, rLegM, lLegF, rLegF] = pounds;
  const fatSum = lArmF + rArmF + trunkF + lLegF + rLegF;
  const sides = near(lArmM, rArmM, 3) && near(lLegM, rLegM, 6) && near(lArmF, rArmF, 3) && near(lLegF, rLegF, 4);
  const shape = trunkM > lLegM && lLegM > lArmM;
  const fatAgrees = values.fatMass == null || near(fatSum, values.fatMass, Math.max(4, values.fatMass * 0.12));
  if (!sides || !shape || !fatAgrees) return null;
  const result = {
    segmentMuscle: { leftArm: lArmM, rightArm: rArmM, trunk: trunkM, leftLeg: lLegM, rightLeg: rLegM },
    segmentFat: { leftArm: lArmF, rightArm: rArmF, trunk: trunkF, leftLeg: lLegF, rightLeg: rLegF },
  };
  // Each pound value has its "compared to normal" % in the same order. Used only when all ten are there and
  // muscle reads as muscle (around 100%) and fat as fat; otherwise left out.
  const normals = [...slice.matchAll(/(?<![\d.])(\d{2,3}(?:\.\d)?)\s?%/g)].map((match) => Number(match[1])).filter((value) => between(value, 40, 600));
  if (normals.length === 10) {
    const [nlArmM, nrArmM, nlArmF, nrArmF, ntrunkM, ntrunkF, nlLegM, nrLegM, nlLegF, nrLegF] = normals;
    const muscleOk = [nlArmM, nrArmM, ntrunkM, nlLegM, nrLegM].every((value) => between(value, 50, 160));
    if (muscleOk) {
      const info = (byPart) => Object.fromEntries(Object.entries(byPart).map(([key, normal]) => [key, { normal }]));
      result.segmentMuscleInfo = info({ leftArm: nlArmM, rightArm: nrArmM, trunk: ntrunkM, leftLeg: nlLegM, rightLeg: nrLegM });
      result.segmentFatInfo = info({ leftArm: nlArmF, rightArm: nrArmF, trunk: ntrunkF, leftLeg: nlLegF, rightLeg: nrLegF });
    }
  }
  return result;
}

function parseArboleafReport(lines) {
  const text = normalise(Array.isArray(lines) ? lines.join(' ') : String(lines));
  if (!/Body Composition Analysis/i.test(text)) {
    if (/In-depth Report|Muscle balance|Segmental fat analysis|Other Measurements/i.test(text)) return parseInDepth(text);
    return { ok: false, values: {}, checks: ['This doesn\'t look like an Arboleaf body composition report.'] };
  }
  const values = readCore(text);
  readExtras(text, values);
  const checks = [];
  if (values.weight == null) checks.push('Weight, fat mass and fat-free mass couldn\'t be matched: enter them from the report.');
  const missing = [['bodyWater', 'body water'], ['protein', 'protein'], ['boneMass', 'bone mass'], ['skeletalMuscle', 'skeletal muscle'],
    ['visceralFat', 'visceral fat'], ['softLeanMass', 'soft lean mass']].filter(([key]) => values[key] == null).map(([, label]) => label);
  if (missing.length) checks.push(`Not read: ${missing.join(', ')}. Type them in from the report if you want them.`);
  const segments = readSegments(text, values);
  if (segments) {
    Object.assign(values, segments);
    checks.push('Check the arm, leg and trunk values: they\'re read from around the body drawings.');
  } else {
    checks.push('Muscle and fat by segment couldn\'t be read reliably; they\'re left blank.');
  }
  return { ok: Object.keys(values).length > 0, takenAt: readDate(text), values, checks };
}

// The Arboleaf app's own "In-depth Report" screens (screenshots, one or several). Here every value sits next to
// its label, so it's read by label: each body part's pounds, and the "Other Measurements" list. These screens
// don't show weight, body fat % or the date; weight and body fat come from Apple Health, and the date is today
// unless changed.
const parts = [
  ['leftArm', /Left Upper\s+Extremity/i], ['rightArm', /Right Upper\s+Extremity/i], ['trunk', /Trunk/i],
  ['leftLeg', /Left Lower\s+Extremity/i], ['rightLeg', /Right Lower\s+Extremity/i],
];

// The first pound value in a body part's block: not a percentage, and a glued misread ("25.611") cut to one decimal.
function partPounds(block) {
  const cleaned = block.replace(/\d+(?:\.\d+)?\s?%/g, ' ');
  const match = cleaned.match(/(?<![\d.])(\d{1,3}(?:\.\d+)?)/);
  if (!match) return null;
  const value = Math.floor(Number(match[1]) * 10) / 10;
  return between(value, 0.5, 150) ? Number(match[1].replace(/^(\d+\.\d)\d+$/, '$1')) : null;
}

// Each part also shows its share of body weight (the small %) and how it compares to normal (the large one), and
// a rating word.
function partPercents(block) {
  const all = [...block.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d)?)\s?%/g)].map((match) => Number(match[1]));
  const shares = all.filter((value) => value > 0 && value < 50);
  const normals = all.filter((value) => value >= 40 && value <= 600);
  return { share: shares.length ? Math.min(...shares) : null, normal: normals.length ? Math.max(...normals) : null };
}
const partStatus = (block) => block.match(/\b(Normal|High|Low)\b/i)?.[1].replace(/^./, (c) => c.toUpperCase()) ?? null;

function readParts(section) {
  if (!section) return null;
  const found = {};
  const positions = parts.map(([key, pattern]) => ({ key, at: section.search(pattern) })).filter((item) => item.at >= 0)
    .sort((a, b) => a.at - b.at);
  positions.forEach((item, index) => {
    const end = positions[index + 1]?.at ?? section.length;
    const block = section.slice(item.at, end).replace(parts.find(([key]) => key === item.key)[1], ' ');
    const value = partPounds(block);
    if (value != null) found[item.key] = { value, ...partPercents(block), status: partStatus(block) };
  });
  return Object.keys(found).length ? found : null;
}

// A bullet read as a leading "1" also hits the compared-to-normal % ("• 90.2%" → "190.2%"). Left and right are
// close to each other, so a value far from its other side that matches it once the "1" is dropped is repaired.
const pairs = { leftArm: 'rightArm', rightArm: 'leftArm', leftLeg: 'rightLeg', rightLeg: 'leftLeg' };
function checkNormals(found) {
  for (const [key, part] of Object.entries(found)) {
    const other = found[pairs[key]]?.normal;
    if (part.normal == null || other == null) continue;
    const close = (value) => Math.abs(value - other) / other < 0.2;
    if (!close(part.normal) && part.normal >= 100 && close(part.normal - 100)) part.normal = Math.round((part.normal - 100) * 10) / 10;
  }
}

// Pounds ÷ share of body weight gives the same body weight for every part. A part that disagrees was misread,
// most often the bullet dot read as a leading "1" ("• 7.4lb" → "17.4lb"): drop that "1" if it then agrees,
// otherwise leave the part blank rather than guess. Returns each section as pounds plus the rating details.
function checkParts(sections) {
  const implied = sections.flatMap((found) => Object.values(found ?? {}))
    .filter((part) => part.share).map((part) => (part.value / part.share) * 100).sort((a, b) => a - b);
  const weight = implied.length >= 3 ? implied[Math.floor(implied.length / 2)] : null;
  const agrees = (value, share) => Math.abs((value / share) * 100 - weight) / weight < 0.06;
  let repaired = false;
  const results = sections.map((found) => {
    if (!found) return { pounds: null, info: null };
    checkNormals(found);
    const pounds = {};
    const info = {};
    for (const [key, { value, share, normal, status }] of Object.entries(found)) {
      let kept = value;
      if (weight && share && !agrees(value, share)) {
        const fixed = /^1\d/.test(String(value)) ? Number(String(value).slice(1)) : null;
        kept = fixed && agrees(fixed, share) ? fixed : null;
        repaired = true;
      }
      if (kept == null) continue;
      pounds[key] = kept;
      const details = Object.fromEntries(Object.entries({ status, normal, share }).filter(([, item]) => item != null));
      if (Object.keys(details).length) info[key] = details;
    }
    return { pounds: Object.keys(pounds).length ? pounds : null, info: Object.keys(info).length ? info : null };
  });
  return { results, repaired };
}

function sectionBetween(text, start, ends) {
  const at = text.search(start);
  if (at < 0) return null;
  const rest = text.slice(at);
  const end = rest.slice(1).search(ends);
  return end >= 0 ? rest.slice(0, end + 1) : rest;
}

function parseInDepth(text) {
  const values = {};
  const { results: [muscleRead, fatRead], repaired } = checkParts([
    readParts(sectionBetween(text, /Muscle balance/i, /Segmental fat analysis|Other Measurements|Weight Control/i)),
    readParts(sectionBetween(text, /Segmental fat analysis/i, /Fat mass\s+Body Fat|Compared to normal|Other Measurements|Muscle balance/i)),
  ]);
  const muscle = muscleRead.pounds;
  const fat = fatRead.pounds;
  if (muscle) values.segmentMuscle = muscle;
  if (fat) values.segmentFat = fat;
  if (muscleRead.info) values.segmentMuscleInfo = muscleRead.info;
  if (fatRead.info) values.segmentFatInfo = fatRead.info;
  const pick = (pattern, low, high) => {
    const match = text.match(pattern);
    const value = match ? num(match[1]) : null;
    return between(value, low, high) ? value : null;
  };
  const found = {
    softLeanMass: pick(/Muscle Mass\s+(\d{2,3}(?:\.\d)?)\s?lb/i, 20, 400),
    bmr: pick(/BMR\s+(\d{3,4}(?:\.\d)?)\s?kcal/i, 500, 5000),
    leanMass: pick(/Fat-?free Body Weight\s+(\d{2,3}(?:\.\d)?)\s?lb/i, 30, 400),
    subcutaneousFat: pick(/Subcutaneous Fat Percentage\s+(\d{1,2}(?:\.\d)?)\s?%/i, 2, 70),
    metabolicAge: pick(/Metabolic Age\s+(\d{2,3})(?![\d.])/i, 15, 110),
  };
  for (const [key, value] of Object.entries(found)) if (value != null) values[key] = value;
  const checks = [];
  if (!muscle && !fat && !Object.keys(found).some((key) => found[key] != null)) {
    return { ok: false, values: {}, checks: ['No values found. Screenshot the Muscle balance, Segmental fat analysis and Other Measurements sections.'] };
  }
  const missingParts = [muscle ? null : 'muscle by body part', fat ? null : 'fat by body part'].filter(Boolean);
  if (missingParts.length) checks.push(`Not on these screenshots: ${missingParts.join(' and ')}. Add the screenshot of that section too.`);
  if (repaired) checks.push('A body part value didn\'t match its % of body weight and was corrected or left blank: check the arms, trunk and legs.');
  checks.push('These screens don\'t show the date, weight or body fat %: set the scan date; weight and body fat come from Apple Health.');
  return { ok: true, takenAt: null, values, checks };
}

function parseArboleafLayouts(natural, rows = []) {
  const original = parseArboleafReport(natural);
  if (!rows.length) return original;
  const aligned = parseArboleafReport(rows);
  const coverage = ({ values }) => Object.values(values).reduce((count, value) =>
    count + (typeof value === 'object' ? Object.keys(value).length : 1), 0);
  const score = (result) => (result.takenAt ? 2 : 0) + (result.values.weight != null ? 8 : 0) + coverage(result);
  const primary = score(aligned) > score(original) ? aligned : original;
  const alternate = primary === aligned ? original : aligned;
  return { ...primary, takenAt: primary.takenAt ?? alternate.takenAt };
}

module.exports = { parseArboleafLayouts, parseArboleafReport, normalise };
