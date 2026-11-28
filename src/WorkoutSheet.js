import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, gutter, radius, space } from './theme';
import { Button, Card, Field, IconButton, Notice, Press, Progress, Row, T, styles as ui } from './ui';
import { addSet, lastPerformance, progress, removeSet, setsText, toggleDone } from './training';
import { shortDay } from './format';
import { RestTimer } from './TrainingViews';
import { ExerciseIcon } from './ItemIcons';

const REST = 45;

function elapsed(startedAt, now) {
  const seconds = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

function ExerciseCard({ exercise, index, last, open, onOpen, onToggle, onAddSet, onRemoveSet }) {
  const [reps, setReps] = useState('');
  const [resistance, setResistance] = useState('');
  const [error, setError] = useState('');
  function add() {
    try {
      onAddSet({ reps, resistance });
      setReps('');
      setError('');
    } catch (problem) {
      setError(problem.message);
    }
  }
  return <Card padded={false} style={[styles.exercise, exercise.done && styles.exerciseDone]}>
    <Row style={styles.exerciseHeader}>
      <Press onPress={onToggle} label={`${exercise.name}, ${exercise.done ? 'complete' : 'not complete'}`}
        hint="Marks the exercise complete" role="checkbox" selected={exercise.done} style={styles.check}>
        <View style={[styles.checkCircle, exercise.done && styles.checkCircleDone]}>
          {exercise.done ? <Ionicons name="checkmark" size={20} color={colors.background} /> : <T variant="caption" weight="semibold">{index + 1}</T>}
        </View>
      </Press>
      <Press onPress={onOpen} label={`${exercise.name} details`} hint={open ? 'Collapses' : 'Shows sets and last time'} style={styles.exerciseTitle}>
        <ExerciseIcon name={exercise.name} />
        <View style={ui.grow}>
          <T weight="semibold" color={exercise.done ? colors.secondary : colors.text}>{exercise.name}</T>
          <T variant="caption">{exercise.reps} reps · {exercise.targets}</T>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={colors.secondary} />
      </Press>
    </Row>
    {open ? <View style={styles.exerciseBody}>
      <Row>
        <Ionicons name="time-outline" size={16} color={colors.secondary} />
        <T variant="caption" style={ui.grow}>{last ? `Last time (${shortDay(last.day)}): ${setsText(last.sets)}` : 'First time logging this exercise'}</T>
      </Row>
      {exercise.sets.map((set, position) => <Row key={position} style={styles.set}>
        <T variant="caption" weight="semibold" style={styles.setLabel}>Set {position + 1}</T>
        <T weight="semibold" style={[ui.grow, styles.tabular]}>{set.reps} reps{set.resistance == null ? '' : ` × ${set.resistance} lb`}</T>
        <IconButton icon="close" label={`Remove set ${position + 1}`} onPress={() => onRemoveSet(position)} />
      </Row>)}
      <Row style={styles.setInputs}>
        <View style={ui.grow}><Field label="Reps" value={reps} onChangeText={setReps} keyboardType="number-pad" placeholder={exercise.reps} /></View>
        <View style={ui.grow}><Field label="Resistance (lb)" value={resistance} onChangeText={setResistance} keyboardType="decimal-pad" placeholder="Optional" /></View>
        <Button icon="add" onPress={add} label={`Add set to ${exercise.name}`} />
      </Row>
      {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
      <Button kind={exercise.done ? 'secondary' : 'primary'} icon={exercise.done ? 'refresh' : 'checkmark'} onPress={onToggle}>
        {exercise.done ? 'Mark not done' : 'Mark complete'}
      </Button>
    </View> : null}
  </Card>;
}

export default function WorkoutSheet({ session, history, onChange, onFinish, onDiscard, onClose }) {
  const [open, setOpen] = useState(null);
  const [now, setNow] = useState(Date.now());
  // Rest countdown after each set or checked-off exercise. Kept as an end time so it survives re-renders.
  const [rest, setRest] = useState(null);
  const restLeft = rest ? Math.max(0, Math.ceil((rest.end - now) / 1000)) : null;
  const buzzed = useRef(false);
  useEffect(() => {
    if (restLeft === 0 && !buzzed.current) {
      buzzed.current = true;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      AccessibilityInfo.announceForAccessibility('Rest done. Next exercise.');
    }
  }, [restLeft]);
  const startRest = () => { buzzed.current = false; setRest({ end: Date.now() + REST * 1000, total: REST }); setNow(Date.now()); };
  useEffect(() => {
    if (!session) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [session?.id]);
  if (!session) return null;
  const { done, total } = progress(session);
  const update = (next) => onChange(next);
  function finish() {
    const save = () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onFinish();
    };
    if (done === total) save();
    else Alert.alert(`Finish with ${done} of ${total}?`, 'Unchecked exercises are saved as not done.', [
      { text: 'Keep going', style: 'cancel' }, { text: 'Finish', onPress: save }]);
  }
  return <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={ui.grow} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Row style={styles.header}>
        <IconButton icon="chevron-down" label="Minimize workout" onPress={onClose} filled />
        <View style={[ui.grow, styles.headerText]}>
          <T weight="semibold" numberOfLines={1}>{session.name}</T>
          <T variant="caption" style={styles.tabular}>{session.finishedAt ? 'Finished' : elapsed(session.startedAt, now)}</T>
        </View>
        <IconButton icon="trash-outline" label="Discard workout" tone={colors.danger} onPress={() => Alert.alert('Discard this workout?',
          'The checklist and sets from this session will be removed.', [{ text: 'Cancel', style: 'cancel' },
            { text: 'Discard', style: 'destructive', onPress: onDiscard }])} />
      </Row>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <View style={styles.summary}>
          <Row style={styles.baseline}>
            <T variant="hero">{done}</T>
            <T variant="caption">of {total} complete</T>
          </Row>
          <Progress value={done} goal={total} label={`${done} of ${total} exercises complete`} />
          <T variant="caption">Tap a circle to check off an exercise, or open it to log sets. A 45-second rest timer starts after each set.</T>
        </View>
        {session.exercises.map((exercise, index) => <ExerciseCard key={exercise.id} exercise={exercise} index={index}
          open={open === exercise.id} onOpen={() => setOpen(open === exercise.id ? null : exercise.id)}
          last={lastPerformance(history, exercise.id, session.id)}
          onToggle={() => {
            Haptics.selectionAsync().catch(() => {});
            if (!exercise.done) startRest();
            update(toggleDone(session, exercise.id));
          }}
          onAddSet={(values) => { update(addSet(session, exercise.id, values)); startRest(); }}
          onRemoveSet={(position) => update(removeSet(session, exercise.id, position))} />)}
      </ScrollView>
      <View style={styles.footer}>
        <RestTimer seconds={restLeft} total={rest?.total ?? REST} onSkip={() => setRest(null)}
          onAdd={() => setRest((current) => current && { end: Math.max(current.end, Date.now()) + 15_000, total: current.total + 15 })} />
        <Button kind="primary" icon="checkmark-done" onPress={finish}>{done === total ? 'Finish workout' : `Finish workout · ${done}/${total}`}</Button>
      </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  tabular: { fontVariant: ['tabular-nums'] },
  baseline: { alignItems: 'baseline' },
  header: { paddingHorizontal: gutter - 8, paddingVertical: space.sm },
  headerText: { alignItems: 'center' },
  body: { paddingHorizontal: gutter, paddingBottom: space.lg, gap: space.sm + 4 },
  summary: { gap: space.sm, paddingVertical: space.sm },
  exercise: { overflow: 'hidden' },
  exerciseDone: { opacity: 0.85 },
  exerciseHeader: { paddingRight: space.sm, gap: 0 },
  check: { width: 64, minHeight: 72, alignItems: 'center', justifyContent: 'center' },
  checkCircle: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: colors.border, alignItems: 'center',
    justifyContent: 'center' },
  checkCircleDone: { backgroundColor: colors.accent, borderColor: colors.accent },
  exerciseTitle: { flex: 1, minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  exerciseBody: { paddingHorizontal: space.md, paddingBottom: space.md, gap: space.sm + 4, borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border, paddingTop: space.md },
  set: { minHeight: 44, paddingLeft: space.sm + 4, borderRadius: radius.control, backgroundColor: colors.elevated },
  setLabel: { width: 48 },
  setInputs: { alignItems: 'flex-end' },
  footer: { paddingHorizontal: gutter, paddingTop: space.sm, paddingBottom: space.sm, gap: space.sm },
});
