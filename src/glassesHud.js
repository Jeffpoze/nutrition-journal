// The card shown on Meta Ray-Ban Display glasses: today's calories, protein, water and macros against their goals.
// Plain data, so the native side only lays it out. The lens is 600 × 600 px, so every line stays short.

const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const number = (value) => whole.format(Math.round(value));
const litres = (ml) => String(Math.round(ml / 100) / 10);

// "48 left", "Goal reached" or "12 over".
function leftText(value, goal, unit = '') {
  const left = goal - value;
  if (Math.abs(left) < 0.5) return 'Goal reached';
  const amount = (count) => [count, unit].filter(Boolean).join(' ');
  return left > 0 ? `${amount(number(left))} left` : `${amount(number(-left))} over`;
}

function gramsRow(label, total, goal, empty) {
  const value = empty ? 0 : total?.value;
  const partial = !empty && total?.missing > 0;
  if (value == null && !goal) return null;
  const eaten = value ?? 0;
  return {
    label,
    value: goal ? `${number(eaten)} / ${number(goal)} g` : `${number(eaten)} g`,
    detail: partial ? 'partial' : goal ? leftText(eaten, goal) : undefined,
  };
}

function waterRow(ml, goal) {
  const drunk = ml ?? 0;
  if (!drunk && !goal) return { label: 'Water', value: '0 L' };
  const left = goal ? goal - drunk : null;
  return {
    label: 'Water',
    value: goal ? `${litres(drunk)} / ${litres(goal)} L` : `${litres(drunk)} L`,
    detail: left == null ? undefined : left <= 0 ? 'Goal reached' : `${litres(left)} L left`,
  };
}

function hudCard({ totals, goals = {}, water, waterGoal, empty, time }) {
  const kcal = empty ? 0 : totals?.kcal?.value ?? 0;
  const partial = !empty && totals?.kcal?.missing > 0;
  const kcalDetail = goals.kcal
    ? (Math.abs(goals.kcal - kcal) < 0.5 ? `Goal reached · ${number(goals.kcal)}`
      : kcal > goals.kcal ? `${number(kcal - goals.kcal)} over ${number(goals.kcal)}`
        : `${number(goals.kcal - kcal)} left of ${number(goals.kcal)}`)
    : 'No calorie goal set';
  const rows = [
    gramsRow('Protein', totals?.protein, goals.protein, empty) ?? { label: 'Protein', value: '0 g' },
    waterRow(water, waterGoal),
    goals.fiber ? gramsRow('Fiber', totals?.fiber, goals.fiber, empty) : null,
    gramsRow('Carbs', totals?.carbs, goals.carbs, empty),
    gramsRow('Fat', totals?.fat, goals.fat, empty),
  ].filter(Boolean);
  return {
    title: 'NutriJournal · Today',
    subtitle: time,
    hero: { label: 'Calories', value: `${number(kcal)} kcal`, detail: partial ? `${kcalDetail} · partial` : kcalDetail },
    rows,
    buttons: [
      { id: 'water', label: '+250 mL', icon: 'plus', primary: true },
      { id: 'refresh', label: 'Refresh', icon: 'refresh' },
    ],
  };
}

module.exports = { hudCard };
