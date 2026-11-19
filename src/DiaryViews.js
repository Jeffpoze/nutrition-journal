// Diary extras: whole-meal actions, filling in missing macros, the eating window, and the weekly summary.
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, space } from './theme';
import { Button, Card, Chip, Notice, Row, Segmented, T, styles as ui } from './ui';
import { Sheet } from './components';
import { estimateMacros, relaxedQueries } from './foods';
import { searchGeneric } from './foodSearch';
import { number, shortDay } from './format';

const mealNames = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];

export function MealActionsSheet({ target, today, onClose, onSave, onCopy, onMove, onRemove }) {
  if (!target) return null;
  const { group, day } = target;
  const tomorrow = new Date(today + 'T12:00:00Z');
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const next = tomorrow.toISOString().slice(0, 10);
  return <Sheet visible onClose={onClose} title={group.meal} subtitle={`${shortDay(day)} · ${group.entries.length} ${group.entries.length === 1 ? 'food' : 'foods'}`}>
    <Button icon="bookmark-outline" onPress={() => onSave(group)}>Save as a meal to log again</Button>
    {day !== today ? <Button icon="copy-outline" onPress={() => onCopy(group, today)}>Copy to today</Button> : null}
    <Button icon="copy-outline" onPress={() => onCopy(group, next)}>{day === today ? 'Copy to tomorrow' : `Copy to ${shortDay(next)}`}</Button>
    <T variant="caption" weight="semibold">Move to</T>
    <Row style={styles.wrap}>{mealNames.filter((meal) => meal !== group.meal).map((meal) =>
      <Chip key={meal} onPress={() => onMove(group, day, meal)}>{meal}</Chip>)}</Row>
    <Button kind="ghost" icon="trash-outline" onPress={() => onRemove(group, day)}>{`Remove all ${group.entries.length} from ${group.meal}`}</Button>
  </Sheet>;
}

// Finds a reference food for each name and shows the estimate before anything changes.
export function MacroFillSheet({ visible, groups, onClose, onApply }) {
  const [choices, setChoices] = useState({});
  const suggestions = useMemo(() => {
    if (!visible) return [];
    return groups.map((group) => {
      let match = null;
      for (const query of relaxedQueries(group.name)) {
        const [first] = searchGeneric(query, { limit: 1 });
        if (first?.per100g?.kcal > 0) { match = first; break; }
      }
      const sample = match ? estimateMacros(group.entries[0], match) : null;
      return { ...group, match, sample };
    });
  }, [visible, groups]);
  useEffect(() => {
    if (visible) setChoices(Object.fromEntries(suggestions.filter((item) => item.sample).map((item) => [item.name, true])));
  }, [suggestions]);
  if (!visible) return null;
  const chosen = suggestions.filter((item) => item.sample && choices[item.name]);
  const count = chosen.reduce((sum, item) => sum + item.entries.length, 0);
  return <Sheet visible onClose={onClose} title="Fill in missing macros" subtitle="Estimates from a similar food, matched to your calories"
    footer={<Button kind="primary" icon="checkmark" disabled={!count} onPress={() => onApply(chosen.flatMap((item) =>
      item.entries.map((entry) => estimateMacros(entry, item.match)).filter(Boolean)))}>{count ? `Fill in ${count} ${count === 1 ? 'entry' : 'entries'}` : 'Nothing selected'}</Button>}>
    <Notice icon="information-circle-outline" tone={colors.secondary}>
      Only blanks are filled. Calories stay as logged, and each entry notes which values are estimates. You can edit any entry afterwards.
    </Notice>
    {suggestions.map((item) => <View key={item.name} style={styles.fill}>
      <Row>
        <View style={ui.grow}>
          <T weight="semibold">{item.name}</T>
          <T variant="caption">{`${item.entries.length} ${item.entries.length === 1 ? 'entry' : 'entries'} · ${number(item.entries[0].kcal)} kcal`}</T>
        </View>
        {item.sample ? <Chip selected={Boolean(choices[item.name])} onPress={() => setChoices({ ...choices, [item.name]: !choices[item.name] })}>
          {choices[item.name] ? 'Fill' : 'Skip'}</Chip> : null}
      </Row>
      {item.sample ? <T variant="caption">{`Like “${item.match.name}”: ${['protein', 'carbs', 'fat'].map((key) =>
        `${number(item.sample[key] ?? 0)} g ${key}`).join(' · ')}`}</T>
        : <T variant="caption" color={colors.review}>No similar food found. Edit the entry to add its macros from the label.</T>}
    </View>)}
  </Sheet>;
}

export function EatingWindow({ window }) {
  if (!window || window.count < 2) return null;
  const clock = (time) => new Date(`2000-01-01T${time}:00`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return <Row style={styles.window}>
    <Ionicons name="time-outline" size={18} color={colors.secondary} />
    <T variant="caption" style={ui.grow}>{`First food ${clock(window.first)} · last ${clock(window.last)} · ${window.hours} h eating window`}</T>
  </Row>;
}

export function WeekSummaryCard({ thisWeek, lastWeek, goals }) {
  const [which, setWhich] = useState('this');
  const week = which === 'this' ? thisWeek : lastWeek;
  const stat = (label, value, detail) => <View style={styles.stat}>
    <T variant="caption">{label}</T>
    <T weight="semibold" style={styles.tabular}>{value}</T>
    {detail ? <T variant="caption">{detail}</T> : null}
  </View>;
  return <Card>
    <Row>
      <Ionicons name="calendar-outline" size={22} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Week summary</T>
        <T variant="caption">{`${shortDay(week.from)} – ${shortDay(week.to)} · ${week.loggedDays} ${week.loggedDays === 1 ? 'day' : 'days'} logged`}</T>
      </View>
    </Row>
    <Segmented label="Week" value={which} onChange={setWhich} options={[{ value: 'this', label: 'This week' }, { value: 'last', label: 'Last week' }]} />
    <View style={styles.stats}>
      {stat('Calories / day', week.kcal == null ? '—' : number(week.kcal), goals.kcal ? `goal ${number(goals.kcal)}` : null)}
      {stat('Protein / day', week.protein == null ? '—' : `${number(week.protein)} g`, goals.protein ? `goal ${number(goals.protein)} g` : null)}
      {stat('Weight trend', week.weight ? `${week.weight.change > 0 ? '+' : week.weight.change < 0 ? '−' : '±'}${Math.abs(week.weight.change).toFixed(1)} lb` : '—',
        week.weight ? `${week.weight.end.toFixed(1)} lb now` : 'no weigh-ins')}
      {stat('Workouts', `${week.workouts.done} of ${week.workouts.planned}`, week.walks.count ? `${week.walks.count} ${week.walks.count === 1 ? "walk" : "walks"} · ${week.walks.minutes} min` : 'no walks')}
      {stat('Doses logged', String(week.doses), null)}
    </View>
  </Card>;
}

const styles = StyleSheet.create({
  wrap: { flexWrap: 'wrap' },
  fill: { gap: 4, padding: space.sm + 4, borderRadius: radius.control, backgroundColor: colors.elevated },
  window: { paddingHorizontal: space.xs },
  stats: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md },
  stat: { width: '50%', gap: 2 },
  tabular: { fontVariant: ['tabular-nums'] },
});
