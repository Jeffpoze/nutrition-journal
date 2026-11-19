// Training extras: edit the routine, see one exercise's full history, and log a walk.
import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, space } from './theme';
import { Button, Chip, Field, IconButton, Notice, Row, Segmented, T, styles as ui } from './ui';
import { Sheet } from './components';
import { DateField } from './DateField';
import { cleanRoutine, dayNames, exerciseHistory, makeWalk, setsText } from './training';
import { shortDay } from './format';

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Date.now().toString(36);
const timeDate = (time) => { const [h, m] = time.split(':').map(Number); const date = new Date(); date.setHours(h, m, 0, 0); return date; };
const timeText = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
const clock = (time) => timeDate(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export function TimeField({ label, value, onChange }) {
  const [picking, setPicking] = useState(false);
  return <Row>
    <T variant="caption" weight="semibold" style={ui.grow}>{label}</T>
    {Platform.OS === 'ios'
      ? <DateTimePicker value={timeDate(value)} mode="time" display="compact" themeVariant="dark" accentColor={colors.accent}
        onChange={(_, date) => date && onChange(timeText(date))} />
      : <Button compact icon="time-outline" onPress={() => setPicking(true)}>{clock(value)}</Button>}
    {picking ? <DateTimePicker value={timeDate(value)} mode="time" onChange={(event, date) => {
      setPicking(false); if (event.type === 'set' && date) onChange(timeText(date));
    }} /> : null}
  </Row>;
}

export function RoutineEditor({ routine, visible, onClose, onSave, onReset }) {
  const [draft, setDraft] = useState(routine);
  const [error, setError] = useState('');
  useEffect(() => { if (visible) { setDraft(routine); setError(''); } }, [visible]);
  if (!visible) return null;
  const change = (patch) => setDraft((current) => ({ ...current, ...patch }));
  const changeExercise = (index, patch) => setDraft((current) => ({ ...current,
    exercises: current.exercises.map((exercise, position) => position === index ? { ...exercise, ...patch } : exercise) }));
  const move = (index, delta) => setDraft((current) => {
    const exercises = [...current.exercises];
    const [item] = exercises.splice(index, 1);
    exercises.splice(index + delta, 0, item);
    return { ...current, exercises };
  });
  function save() {
    try { onSave(cleanRoutine(draft, slug)); } catch (problem) { setError(problem.message); }
  }
  return <Sheet visible onClose={onClose} title="Edit routine" subtitle="Past workouts keep the exercises they had"
    footer={<Button kind="primary" icon="checkmark" onPress={save}>Save routine</Button>}>
    <Field label="Name" value={draft.name} onChangeText={(name) => change({ name })} />
    <T variant="caption" weight="semibold">Days</T>
    <Row style={styles.wrap}>{dayNames.map((name, day) => {
      const on = draft.days.includes(day);
      return <Chip key={name} selected={on} onPress={() => change({ days: on ? draft.days.filter((item) => item !== day) : [...draft.days, day] })}>{name.slice(0, 3)}</Chip>;
    })}</Row>
    <TimeField label="Time" value={draft.time} onChange={(time) => change({ time })} />
    <Field label="About how long (minutes)" value={draft.minutes ?? ''} onChangeText={(minutes) => change({ minutes })} placeholder="10–15" />
    <T variant="caption" weight="semibold">Exercises</T>
    {draft.exercises.map((exercise, index) => <View key={exercise.id || index} style={styles.exercise}>
      <Row>
        <T variant="caption" weight="semibold" style={ui.grow}>{index + 1}</T>
        <IconButton icon="arrow-up" label={`Move ${exercise.name || 'exercise'} up`} disabled={index === 0} onPress={() => move(index, -1)} />
        <IconButton icon="arrow-down" label={`Move ${exercise.name || 'exercise'} down`} disabled={index === draft.exercises.length - 1} onPress={() => move(index, 1)} />
        <IconButton icon="trash-outline" tone={colors.danger} label={`Remove ${exercise.name || 'exercise'}`}
          onPress={() => setDraft((current) => ({ ...current, exercises: current.exercises.filter((_, position) => position !== index) }))} />
      </Row>
      <Field label="Exercise" value={exercise.name} onChangeText={(name) => changeExercise(index, { name })} autoCapitalize="words" />
      <Row>
        <View style={ui.grow}><Field label="Reps" value={exercise.reps} onChangeText={(reps) => changeExercise(index, { reps })} placeholder="10–12" /></View>
        <View style={ui.grow}><Field label="Works" value={exercise.targets ?? ''} onChangeText={(targets) => changeExercise(index, { targets })} placeholder="Chest, back…" /></View>
      </Row>
    </View>)}
    <Button icon="add" onPress={() => change({ exercises: [...draft.exercises, { id: '', name: '', reps: '10–12', targets: '', equipment: 'Bowflex' }] })}>Add exercise</Button>
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
    <Button kind="ghost" icon="refresh" onPress={onReset}>Go back to the Lazy Bowflex Workout</Button>
  </Sheet>;
}

export function ExerciseHistorySheet({ exercise, sessions, onClose }) {
  if (!exercise) return null;
  const history = exerciseHistory(sessions, exercise.id);
  const best = history.filter((item) => item.best).reduce((top, item) => (!top || item.best.resistance > top.best.resistance ? item : top), null);
  return <Sheet visible onClose={onClose} title={exercise.name} subtitle={`${history.length} ${history.length === 1 ? 'session' : 'sessions'} · ${exercise.targets ?? ''}`}
    footer={<Button kind="primary" onPress={onClose}>Done</Button>}>
    {best ? <Notice icon="trophy-outline" tone={colors.accent}>{`Heaviest: ${best.best.reps} × ${best.best.resistance} lb on ${shortDay(best.day)}`}</Notice> : null}
    {history.length ? history.map((item) => <Row key={item.id} style={styles.history}>
      <T style={styles.historyDay}>{shortDay(item.day)}</T>
      <T variant="caption" style={ui.grow}>{setsText(item.sets)}</T>
    </Row>) : <T variant="caption">No finished sessions with this exercise yet.</T>}
  </Sheet>;
}

export function WalkSheet({ visible, today, onClose, onSave }) {
  const [day, setDay] = useState(today);
  const [minutes, setMinutes] = useState('');
  const [distance, setDistance] = useState('');
  const [unit, setUnit] = useState('km');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { if (visible) { setDay(today); setMinutes(''); setDistance(''); setNotes(''); setError(''); } }, [visible]);
  function save() {
    try {
      onSave(makeWalk({ id: 'walk-' + Date.now().toString(36), day, minutes, distance, unit, notes, startedAt: new Date(day + 'T12:00:00').toISOString() }));
    } catch (problem) { setError(problem.message); }
  }
  return <Sheet visible={visible} onClose={onClose} title="Log a walk" subtitle="Steps still come from Apple Health"
    footer={<Button kind="primary" icon="checkmark" onPress={save}>Save walk</Button>}>
    <DateField label="Day" value={day} max={today} onChange={setDay} />
    <Field label="Minutes" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" placeholder="30" />
    <Row style={styles.bottom}>
      <View style={ui.grow}><Field label="Distance (optional)" value={distance} onChangeText={setDistance} keyboardType="decimal-pad" placeholder="2.5" /></View>
      <View style={styles.unit}><Segmented label="Distance unit" value={unit} onChange={setUnit} options={[{ value: 'km', label: 'km' }, { value: 'mi', label: 'mi' }]} /></View>
    </Row>
    <Field label="Notes (optional)" value={notes} onChangeText={setNotes} placeholder="Route, pace, how it felt" multiline />
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
  </Sheet>;
}

export function RestTimer({ seconds, total, onSkip, onAdd }) {
  if (seconds == null) return null;
  return <View style={styles.rest} accessibilityLiveRegion="polite">
    <Ionicons name="hourglass-outline" size={20} color={colors.accent} />
    <View style={ui.grow}>
      <T weight="semibold" style={styles.tabular}>{seconds > 0 ? `Rest ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : 'Rest done, next exercise'}</T>
      <View style={styles.restTrack}><View style={[styles.restFill, { width: `${Math.max(0, seconds / total) * 100}%` }]} /></View>
    </View>
    <Button compact onPress={onAdd} label="Add 15 seconds">+15 s</Button>
    <Button compact kind="ghost" onPress={onSkip}>{seconds > 0 ? 'Skip' : 'Close'}</Button>
  </View>;
}

const styles = StyleSheet.create({
  wrap: { flexWrap: 'wrap' },
  exercise: { gap: space.sm, padding: space.sm + 4, borderRadius: radius.control, backgroundColor: colors.elevated },
  history: { minHeight: 40, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  historyDay: { width: 110 },
  bottom: { alignItems: 'flex-end' },
  unit: { width: 120 },
  tabular: { fontVariant: ['tabular-nums'] },
  rest: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm + 4, borderRadius: radius.control,
    backgroundColor: colors.elevated, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.accent },
  restTrack: { height: 4, borderRadius: 2, backgroundColor: colors.border, marginTop: 6, overflow: 'hidden' },
  restFill: { height: 4, backgroundColor: colors.accent },
});
