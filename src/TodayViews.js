// Today extras: what's next (protein to go, dose due, workout), quick water, and a note for the day.
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, space } from './theme';
import { Button, Card, Field, Press, Row, T, styles as ui } from './ui';
import { FoodIcon } from './ItemIcons';
import { NutrientIcon } from './charts';
import { number } from './format';

function NextRow({ icon, iconNode, title, detail, action }) {
  return <Row style={styles.next}>
    <View style={styles.nextIcon}>{iconNode ?? <Ionicons name={icon} size={20} color={colors.accent} />}</View>
    <View style={ui.grow}>
      <T weight="semibold">{title}</T>
      {detail ? <T variant="caption">{detail}</T> : null}
    </View>
    {action}
  </Row>;
}

// The few things worth doing next today, in order. Hidden when there's nothing to do.
export function NextUp({ protein, picks, dose, workout, onPick, onTaken, onWorkout }) {
  const rows = [];
  if (protein && protein.left > 0 && !(dose?.needsLog && workout && !['done', 'rest'].includes(workout.state))) {
    rows.push(<View key="protein" style={styles.block}>
      <NextRow iconNode={<NutrientIcon name="protein" size={20} />} title={`${number(protein.left)} g protein to go`}
        detail={picks.length ? 'From your recent foods' : `${number(protein.eaten)} of ${number(protein.goal)} g so far`} />
      {picks.length ? <View style={styles.picks}>
        {picks.slice(0, 1).map((food) => <Press key={food.key} onPress={() => onPick(food)} label={`Log ${food.name}`} style={styles.pick}>
          <FoodIcon name={food.name} brand={food.brand} />
          <T numberOfLines={2} style={ui.grow}>{food.name}</T>
          <T variant="caption" style={styles.tabular}>{`${number(food.protein)} g · ${number(food.kcal)} kcal`}</T>
          <Ionicons name="add-circle" size={22} color={colors.accent} />
        </Press>)}
      </View> : null}
    </View>);
  }
  if (dose?.needsLog) {
    rows.push(<NextRow key="dose" icon="medical-outline" title={`${dose.schedule.medication} is due`}
      detail={dose.schedule.dose ? `Scheduled dose: ${dose.schedule.dose}` : 'Log it when you take it'}
      action={<Button compact kind="primary" icon="checkmark" onPress={onTaken}>Taken</Button>} />);
  }
  if (workout && workout.state !== 'done' && workout.state !== 'rest') {
    rows.push(<NextRow key="workout" icon="barbell-outline" title={workout.state === 'active' ? 'Finish your workout' : workout.name}
      detail={workout.detail}
      action={<Button compact kind={workout.state === 'active' ? 'primary' : 'secondary'} icon={workout.state === 'active' ? 'play' : 'barbell-outline'}
        onPress={onWorkout}>{workout.state === 'active' ? 'Continue' : 'Start'}</Button>} />);
  }
  if (!rows.length) return null;
  return <Card>
    <T variant="caption" weight="semibold">NEXT UP</T>
    {rows}
  </Card>;
}

const sizes = [250, 500];

// For water the LARQ bottle doesn't see: a glass, a coffee, a bottle from the store.
export function WaterQuick({ logged, fromHealth, goal, onAdd, onUndo }) {
  const total = (logged ?? 0) + (fromHealth ?? 0);
  return <Card>
    <Row>
      <NutrientIcon name="water" size={20} badge />
      <View style={ui.grow}>
        <T weight="semibold">{`${(total / 1000).toFixed(2)} L water${goal ? ` of ${(goal / 1000).toFixed(1)} L` : ''}`}</T>
        <T variant="caption">{[fromHealth ? `${(fromHealth / 1000).toFixed(2)} L from Apple Health` : null,
          logged ? `${(logged / 1000).toFixed(2)} L logged here` : null].filter(Boolean).join(' · ') || 'Add water your bottle doesn\'t track'}</T>
      </View>
    </Row>
    <Row>
      {sizes.map((size) => <View key={size} style={ui.grow}>
        <Button icon="add" onPress={() => onAdd(size)} label={`Add ${size} millilitres of water`}>{`${size} mL`}</Button>
      </View>)}
      {logged ? <Button kind="ghost" icon="arrow-undo-outline" onPress={onUndo} label="Remove the last water you logged" /> : null}
    </Row>
  </Card>;
}

export function DayNote({ note, onSave }) {
  const [text, setText] = useState(note?.text ?? '');
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) setText(note?.text ?? ''); }, [note?.text]);
  if (!editing) return <Press onPress={() => setEditing(true)} label={note?.text ? 'Edit today\'s note' : 'Add a note for today'} style={styles.note}>
    <Ionicons name="document-text-outline" size={20} color={colors.secondary} />
    <T variant={note?.text ? 'body' : 'caption'} style={ui.grow} numberOfLines={3}>{note?.text || 'Add a note: how you felt, appetite, a big dinner out…'}</T>
  </Press>;
  return <Card>
    <Field label="Note for the day" value={text} onChangeText={setText} multiline autoFocus placeholder="How you felt, appetite, sleep, anything" />
    <Row>
      <View style={ui.grow}><Button kind="ghost" onPress={() => { setText(note?.text ?? ''); setEditing(false); }}>Cancel</Button></View>
      <View style={ui.grow}><Button kind="primary" icon="checkmark" onPress={() => { onSave(text.trim()); setEditing(false); }}>Save note</Button></View>
    </Row>
  </Card>;
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ['tabular-nums'] },
  block: { gap: space.sm },
  next: { minHeight: 52 },
  nextIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.elevated, alignItems: 'center', justifyContent: 'center' },
  picks: { gap: 6, paddingLeft: 48 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, paddingHorizontal: space.sm + 4,
    borderRadius: radius.control, backgroundColor: colors.elevated },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, padding: space.md, borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderStyle: 'dashed' },
});
