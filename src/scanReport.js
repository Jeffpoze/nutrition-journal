// Reads an Arboleaf "Body Composition Analysis" report from text recognised on the phone (Apple Vision on iPhone,
// ML Kit on Android). The report's PDF is pictures of pages, so text recognition is the only way in.
// It returns the values it is confident about and a list of what needs a look; the person reviews everything
// before it is saved. Numbers are taken from the report as written, never computed, except where two of the
// report's own numbers must agree (they are used as a check, not as a value).

// Common misreads of "lb": "Ib", "1b", "b". "281b" is "28lb"; "25.21b" is "25.2lb".
function normalise(text) {
  return text
    .replace(/[|•_~—–-]{2,}/g, ' ')
    // Some recognisers read the range sign "~" as a dash: "50.2-65.2" is a range, not a subtraction.
    .replace(/(\d)\s?[-–]\s?(\d)/g, '$1~$2')
    // Unit labels under the table's row names, such as "(lb)", "(Ib)", "(1b)", "(L)" or "(kg/m²)", aren't values.
    .replace(/\((?:[1lI]?b|L|kg\/m[^)]{0,3})\)/g, ' ')
    .replace(/(\d+(?:\.\d+)?)\s?[1lI]b\b/g, '$1lb')
    .replace(/(\d)\s?kca[l1I]\b/gi, '$1 kcal')
    .replace(/\s+/g, ' ');
}

const num = (value) => (value == null ? null : Number(String(value).replace(',', '.')));
const pick = (text, pattern) => {
  const match = text.match(pattern);
  return match ? num(match[1]) : null;
};
const near = (a, b, tolerance) => a != null && b != null && Math.abs(a - b) <= tolerance;

function readDate(text) {
  const match = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const [, month, day, year, hour, minute] = match.map(Number);
  return new Date(year, month - 1, day, hour, minute).toISOString();
}

// The first table lists, in order: body water, body water again, soft lean mass, protein, bone mass, body fat mass,
// then fat-free mass and weight. Ranges ("50.2~65.2") are skipped.
function readTable(text) {
  const start = text.search(/Body Composition Analysis\s+Values/i);
  if (start < 0) return null;
  const end = text.search(/Muscle Fat Analysis/i);
  const slice = text.slice(start, end > start ? end : start + 800).replace(/\d+(?:\.\d+)?~\d+(?:\.\d+)?/g, ' ');
  const numbers = [...slice.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d)?)(?![\d.%~])/g)].map((match) => num(match[1]));
  if (numbers.length < 8) return null;
  const [bodyWater, , softLeanMass, protein, boneMass, fatMass, leanMass, weight] = numbers;
  return { bodyWater, softLeanMass, protein, boneMass, fatMass, leanMass, weight };
}

// Segments come row by row across the two body drawings: arms (muscle L, R, fat L, R), trunk (muscle, fat),
// legs (muscle L, R, fat L, R). Each is a pound value; "Weight Control" values after them are not segments.
function readSegments(text) {
  const start = text.search(/Muscle Balance/i);
  if (start < 0) return null;
  const endMatch = text.slice(start).search(/Nutrition Evaluation|Weight Control|Normal weight/i);
  const slice = text.slice(start, endMatch > 0 ? start + endMatch : undefined);
  const pounds = [...slice.matchAll(/(?<![\d.+-])(\d{1,3}(?:\.\d)?)lb/g)].map((match) => num(match[1]));
  if (pounds.length < 10) return null;
  const [lArmM, rArmM, lArmF, rArmF, trunkM, trunkF, lLegM, rLegM, lLegF, rLegF] = pounds;
  return {
    segmentMuscle: { leftArm: lArmM, rightArm: rArmM, trunk: trunkM, leftLeg: lLegM, rightLeg: rLegM },
    segmentFat: { leftArm: lArmF, rightArm: rArmF, trunk: trunkF, leftLeg: lLegF, rightLeg: rLegF },
  };
}

function parseArboleafReport(lines) {
  const text = normalise(Array.isArray(lines) ? lines.join(' ') : String(lines));
  if (!/Body Composition Analysis/i.test(text)) {
    return { ok: false, values: {}, checks: ['This doesn\'t look like an Arboleaf body composition report.'] };
  }
  const values = {};
  const checks = [];
  const table = readTable(text);
  if (table) Object.assign(values, table);
  else checks.push('The main table couldn\'t be read: enter weight, water, protein, bone and fat mass from the report.');

  const skeletal = pick(text, /Skeletal\s+(?:Muscle\s+)?(\d{2,3}(?:\.\d)?)lb/i) ?? pick(text, /(\d{2,3}(?:\.\d)?)lb\s+Muscle/i);
  if (skeletal != null) values.skeletalMuscle = skeletal;
  const lbm = pick(text, /LBM[^0-9]{0,40}(\d{2,3}(?:\.\d)?)lb/i);
  if (lbm != null) values.leanMass = values.leanMass ?? lbm;
  const bmr = pick(text, /(\d{3,4}(?:\.\d)?)\s?kcal/i);
  if (bmr != null) values.bmr = bmr;
  const subcutaneous = pick(text, /Subcutaneous\s+Fat\s+(\d{1,2}(?:\.\d)?)%/i);
  if (subcutaneous != null) values.subcutaneousFat = subcutaneous;
  const metabolicAge = pick(text, /Metabolic\s+Age\s+(\d{2,3})\b/i);
  if (metabolicAge != null) values.metabolicAge = metabolicAge;
  // The fat analysis ends with BMI, its normal range, a scale mark, body fat % and visceral fat, then "Body Balance".
  const fat = text.match(/(\d{2}\.\d)\s+[\d.]+~[\d.]+\s+\d{2}\s+(\d{1,2}\.\d)\s+(\d{1,2})\s+Body Balance/i)
    ?? text.match(/()(\d{1,2}\.\d)\s+(\d{1,2})\s+Body Balance/i);
  if (fat) {
    if (fat[1]) values.bmi = num(fat[1]);
    values.bodyFat = num(fat[2]);
    values.visceralFat = num(fat[3]);
  }

  // The report's own numbers must agree; if they don't, something was misread.
  if (values.weight != null && values.fatMass != null && values.leanMass != null
    && !near(values.fatMass + values.leanMass, values.weight, 1)) {
    checks.push('Weight, fat mass and fat-free mass don\'t add up: check them against the report.');
  }
  if (values.bodyFat != null && values.fatMass != null && values.weight
    && !near((values.fatMass / values.weight) * 100, values.bodyFat, 1)) {
    checks.push('Body fat % doesn\'t match fat mass and weight: check it.');
  }
  if (skeletal == null) checks.push('Skeletal muscle wasn\'t found.');

  const segments = readSegments(text);
  if (segments) Object.assign(values, segments);
  else checks.push('Muscle and fat by segment couldn\'t be read; they can be left blank.');
  if (segments) checks.push('Check the arm, leg and trunk values: they\'re read from around the body drawings.');

  return { ok: Object.keys(values).length > 0, takenAt: readDate(text), values, checks };
}

module.exports = { parseArboleafReport, normalise };
