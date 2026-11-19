// Pure training logic: routines, sessions and history. No React or storage here.

// The user's confirmed routine, used until they edit it. Days use JavaScript numbering (0 = Sunday).
const defaultRoutine = {
  id: 'lazy-bowflex',
  name: 'Lazy Bowflex Workout',
  equipment: 'Bowflex PR3000',
  days: [1, 3, 5],
  time: '18:00',
  minutes: '10–15',
  exercises: [
    { id: 'chest-press', name: 'Chest Press', equipment: 'Bowflex', reps: '10–12', targets: 'Chest, shoulders, triceps' },
    { id: 'seated-row', name: 'Seated Row', equipment: 'Bowflex', reps: '10–12', targets: 'Back, biceps' },
    { id: 'lat-pulldown', name: 'Lat Pulldown', equipment: 'Bowflex', reps: '10–12', targets: 'Upper back, lats' },
    { id: 'leg-extension', name: 'Leg Extension', equipment: 'Bowflex', reps: '10–12', targets: 'Thighs, quadriceps' },
    { id: 'wall-push-ups', name: 'Wall Push-ups', equipment: 'Bodyweight', reps: '8–12', targets: 'Chest, shoulders, triceps' },
  ],
};

const weekdayOf = (day) => new Date(day + 'T12:00:00Z').getUTCDay();
const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function isScheduled(routine, day) {
  return routine.days.includes(weekdayOf(day));
}

// Next scheduled date on or after `day`.
function nextScheduled(routine, day) {
  for (let offset = 0; offset < 7; offset++) {
    const date = new Date(day + 'T12:00:00Z');
    date.setUTCDate(date.getUTCDate() + offset);
    if (routine.days.includes(date.getUTCDay())) return date.toISOString().slice(0, 10);
  }
  return null;
}

function scheduleText(routine) {
  const names = routine.days.map((day) => dayNames[day].slice(0, 3));
  const [hours, minutes] = routine.time.split(':').map(Number);
  const time = `${((hours + 11) % 12) + 1}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
  return `${names.join(' · ')} at ${time}`;
}

// A session copies the routine's exercises so later edits to the routine never rewrite history.
function startSession(routine, { id, day, startedAt }) {
  return {
    id, day, startedAt, finishedAt: null, routineId: routine.id, name: routine.name,
    exercises: routine.exercises.map((exercise) => ({ ...exercise, done: false, sets: [] })),
  };
}

function updateExercise(session, exerciseId, change) {
  return { ...session, exercises: session.exercises.map((exercise) =>
    exercise.id === exerciseId ? { ...exercise, ...change(exercise) } : exercise) };
}

const toggleDone = (session, exerciseId) => updateExercise(session, exerciseId, (exercise) => ({ done: !exercise.done }));

// Reps must be a positive whole number. Resistance (lb) is optional; Bowflex rods are rated in pounds.
function addSet(session, exerciseId, { reps, resistance }) {
  const count = Number(reps);
  if (!Number.isInteger(count) || count <= 0) throw new Error('Enter the reps as a whole number.');
  const load = String(resistance ?? '').trim() === '' ? null : Number(String(resistance).replace(',', '.'));
  if (load !== null && (!Number.isFinite(load) || load < 0)) throw new Error('Enter the resistance in pounds or leave it blank.');
  return updateExercise(session, exerciseId, (exercise) => ({ sets: [...exercise.sets, { reps: count, resistance: load }], done: true }));
}

const removeSet = (session, exerciseId, index) =>
  updateExercise(session, exerciseId, (exercise) => ({ sets: exercise.sets.filter((_, position) => position !== index) }));

const progress = (session) => ({ done: session.exercises.filter((exercise) => exercise.done).length, total: session.exercises.length });

// Most recent finished performance of an exercise before this session, newest sessions first.
function lastPerformance(sessions, exerciseId, beforeId) {
  for (const session of sessions) {
    if (session.id === beforeId || !session.finishedAt) continue;
    const exercise = session.exercises.find((item) => item.id === exerciseId);
    if (exercise?.done) return { day: session.day, sets: exercise.sets };
  }
  return null;
}

function setsText(sets) {
  if (!sets.length) return 'Completed';
  return sets.map((set) => set.resistance == null ? `${set.reps} reps` : `${set.reps} × ${set.resistance} lb`).join(', ');
}

// Finished sessions in the Monday-first week containing `day`.
function weekCount(sessions, routine, day) {
  const date = new Date(day + 'T12:00:00Z');
  const offset = (date.getUTCDay() + 6) % 7;
  const start = new Date(date); start.setUTCDate(date.getUTCDate() - offset);
  const end = new Date(start); end.setUTCDate(start.getUTCDate() + 6);
  const from = start.toISOString().slice(0, 10);
  const to = end.toISOString().slice(0, 10);
  const done = new Set(sessions.filter((session) => session.finishedAt && session.day >= from && session.day <= to)
    .map((session) => session.day));
  return { done: done.size, planned: routine.days.length };
}

// Every finished session of one exercise, newest first, with its heaviest set.
function exerciseHistory(sessions, exerciseId) {
  return sessions.filter((session) => session.finishedAt && session.exercises?.length)
    .map((session) => ({ session, exercise: session.exercises.find((item) => item.id === exerciseId) }))
    .filter(({ exercise }) => exercise?.done)
    .map(({ session, exercise }) => {
      const loaded = exercise.sets.filter((set) => set.resistance != null);
      const best = loaded.length ? loaded.reduce((a, b) => (b.resistance > a.resistance || (b.resistance === a.resistance && b.reps > a.reps) ? b : a)) : null;
      return { day: session.day, id: session.id, sets: exercise.sets, best };
    })
    .sort((a, b) => (a.day < b.day ? 1 : -1));
}

// A walk is a workout record with no checklist: duration, optional distance and notes.
function makeWalk({ id, day, minutes, distance, unit = 'km', notes = '', startedAt }) {
  const length = Number(String(minutes).replace(',', '.'));
  if (!Number.isFinite(length) || length <= 0 || length > 24 * 60) throw new Error('Enter how many minutes you walked.');
  const far = String(distance ?? '').trim() === '' ? null : Number(String(distance).replace(',', '.'));
  if (far !== null && (!Number.isFinite(far) || far < 0 || far > 200)) throw new Error('Enter the distance or leave it blank.');
  return { id, day, kind: 'walk', name: 'Walk', minutes: Math.round(length), distance: far, unit, notes: notes.trim(),
    startedAt, finishedAt: startedAt, exercises: [] };
}

const walkText = (walk) => [`${walk.minutes} min`, walk.distance != null ? `${walk.distance} ${walk.unit}` : null].filter(Boolean).join(' · ');
const isWalk = (session) => session.kind === 'walk';

// Checks an edited routine and gives new exercises stable ids so history keeps lining up.
function cleanRoutine(routine, makeId) {
  const name = routine.name.trim();
  if (!name) throw new Error('Give the routine a name.');
  if (!routine.days.length) throw new Error('Pick at least one day.');
  if (!/^\d{2}:\d{2}$/.test(routine.time)) throw new Error('Pick a time.');
  const exercises = routine.exercises.map((exercise) => ({ ...exercise, name: exercise.name.trim(), reps: exercise.reps.trim(),
    targets: (exercise.targets ?? '').trim() })).filter((exercise) => exercise.name);
  if (!exercises.length) throw new Error('Add at least one exercise.');
  return { ...routine, name, days: [...routine.days].sort(), exercises: exercises.map((exercise) => ({
    ...exercise, id: exercise.id || makeId(exercise.name), equipment: exercise.equipment || 'Bowflex' })) };
}

module.exports = {
  exerciseHistory, makeWalk, walkText, isWalk, cleanRoutine,
  defaultRoutine, isScheduled, nextScheduled, scheduleText, startSession, toggleDone, addSet, removeSet, progress,
  lastPerformance, setsText, weekCount, dayNames,
};
