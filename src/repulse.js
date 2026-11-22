const isRepulse = (workout) => workout?.source === 'REPULSE';

function repulseEnergy(workouts, day, eaten) {
  const byId = new Map(workouts.filter((w) =>
    isRepulse(w) && !w.hidden && w.finishedAt && w.day === day && Number.isFinite(w.activeCalories) && w.activeCalories >= 0
  ).map((w) => [w.id, w.activeCalories]));
  if (!byId.size) return null;
  const burned = [...byId.values()].reduce((a, b) => a + b, 0);
  return { burned, net: Number.isFinite(eaten) ? eaten - burned : null };
}

module.exports = { isRepulse, repulseEnergy };
