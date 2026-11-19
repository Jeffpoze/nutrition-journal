// Weekly dose schedule: when the next one is due and whether this week's is logged. It records what you
// planned with your prescriber; it never suggests a dose or a change.

const WEEK = 7 * 86_400_000;

function atTime(date, time) {
  const [hours, minutes] = time.split(':').map(Number);
  const value = new Date(date);
  value.setHours(hours, minutes, 0, 0);
  return value;
}

// The scheduled moment of the current cycle (the most recent scheduled time at or before now) and the next one.
function cycle(schedule, now = new Date()) {
  const due = atTime(now, schedule.time);
  due.setDate(due.getDate() - ((due.getDay() - schedule.weekday + 7) % 7));
  if (due > now) due.setDate(due.getDate() - 7);
  const next = new Date(due);
  next.setDate(next.getDate() + 7);
  return { due, next };
}

// `logged` is true when a dose of this medication was taken within 3 days either side of this cycle's time.
function doseStatus(schedule, doses, now = new Date()) {
  if (!schedule?.medication) return null;
  const { due, next } = cycle(schedule, now);
  const name = schedule.medication.trim().toLowerCase();
  const matching = doses.filter((dose) => (dose.medication ?? '').trim().toLowerCase() === name);
  const near = (moment) => matching.find((dose) => Math.abs(new Date(dose.takenAt) - moment) <= 3 * 86_400_000);
  const thisCycle = near(due);
  // Before the scheduled time, a dose already taken a little early counts for the coming one.
  const upcomingDone = near(next);
  return {
    due, next, logged: Boolean(thisCycle), upcomingDone: Boolean(upcomingDone),
    // Show "Log it" from the scheduled time until it's logged, for up to 3 days.
    needsLog: !thisCycle && now - due <= 3 * 86_400_000,
    lastTaken: matching.map((dose) => dose.takenAt).sort().at(-1) ?? null,
  };
}

function scheduleText(schedule) {
  const day = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][schedule.weekday];
  const time = atTime(new Date(), schedule.time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${schedule.medication}${schedule.dose ? ' ' + schedule.dose : ''} · ${day} at ${time}`;
}

module.exports = { doseStatus, scheduleText, cycle, WEEK };
