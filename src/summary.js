// One week at a glance: average calories and protein on logged days, weight change, workouts, walks and doses.
const { isRepulse } = require('./repulse');
const { dayTotals } = require('./foods');
const { weightSeries } = require('./healthData');

function weekSummary({ days, entries, records, workouts, routine, doses }) {
  const from = days[0];
  const to = days[days.length - 1];
  const inWeek = (day) => day >= from && day <= to;
  const logged = days.map((day) => dayTotals(entries.filter((entry) => !entry.hidden && entry.day === day)))
    .filter((totals) => totals.kcal.count > 0);
  const average = (key) => {
    const values = logged.filter((totals) => totals[key].value != null && !totals[key].missing).map((totals) => totals[key].value);
    return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
  };
  const weights = weightSeries(records).filter((point) => inWeek(point.day));
  const sessions = workouts.filter((session) => session.finishedAt && inWeek(session.day));
  const strength = new Set(sessions.filter((session) => !isRepulse(session) && session.kind !== 'walk').map((session) => session.day));
  const walks = sessions.filter((session) => session.kind === 'walk');
  return {
    from, to,
    loggedDays: logged.length,
    kcal: average('kcal'),
    protein: average('protein'),
    weight: weights.length ? { start: weights[0].trend, end: weights[weights.length - 1].trend,
      change: Math.round((weights[weights.length - 1].trend - weights[0].trend) * 10) / 10, readings: weights.length } : null,
    workouts: { done: strength.size, planned: routine.days.filter((weekday) => days.some((day) => new Date(day + 'T12:00:00Z').getUTCDay() === weekday)).length },
    walks: { count: walks.length, minutes: walks.reduce((sum, walk) => sum + (walk.minutes ?? 0), 0) },
    doses: doses.filter((dose) => inWeek(dose.day)).length,
  };
}

module.exports = { weekSummary };
