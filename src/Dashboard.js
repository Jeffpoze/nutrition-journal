// Today at a glance: rings for calories, protein, fiber and water, bars for carbs and fat.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, space } from './theme';
import { Notice, Press, Row, T, styles as ui } from './ui';
import { Bar, NutrientIcon, nutrientStyle, Ring } from './charts';
import { labels, number } from './format';

// "620 left", "Goal reached" or "120 over", in plain words.
function remainingText(value, goal, unit, format = number) {
  if (!goal) return 'No goal set';
  const left = goal - (value ?? 0);
  if (Math.abs(left) < (format === number ? 0.5 : 0.005)) return 'Goal reached';
  const amount = (count) => [format(count), unit].filter(Boolean).join(' ');
  return left > 0 ? `${amount(left)} left` : `${amount(-left)} over`;
}

function MiniRing({ kind, value, goal, unit, missing }) {
  const { color, label: name } = nutrientStyle[kind];
  const reached = goal && value != null && value >= goal;
  const water = kind === 'water';
  const litres = (n) => String(Math.round(n * 100) / 100);
  const displayValue = water ? (value ?? 0) / 1000 : value;
  const displayGoal = water && goal ? goal / 1000 : goal;
  const format = water ? litres : number;
  return <Row style={styles.mini}>
    <Ring size={34} stroke={4} value={value} goal={goal} color={color}
      label={`${name} ${displayValue == null ? 'not recorded' : format(displayValue) + ' ' + unit}${goal ? ' of ' + format(displayGoal) + ' ' + unit : ''}`}>
      {reached ? <Ionicons name="checkmark" size={16} color={color} /> : <NutrientIcon name={kind} size={16} />}
    </Ring>
    <View style={ui.grow}>
      <T variant="caption" weight="semibold">{name}{goal && value != null && !reached ? ` · ${Math.round((value / goal) * 100)}%` : ''}</T>
      <T weight="semibold" style={styles.tabular}>{displayValue == null ? '—' : format(displayValue)}
        <T variant="caption">{` ${unit}${goal ? ' / ' + format(displayGoal) + ' ' + unit : ''}`}</T></T>
      <T variant="caption" color={missing ? colors.review : colors.secondary}>{missing ? 'Partial' : remainingText(displayValue, displayGoal, unit, format)}</T>
    </View>
  </Row>;
}

export function TodayDashboard({ totals, goals, water, waterGoal, empty, onSetGoals }) {
  const kcal = totals.kcal;
  const consumed = empty ? 0 : kcal.value ?? 0;
  const over = goals.kcal && consumed > goals.kcal;
  const missing = Object.entries(totals).filter(([, total]) => total.missing > 0);
  const noGoals = !goals.kcal && !goals.protein && !goals.fiber;
  return <View style={styles.card}>
    <Row style={styles.top}>
      <Ring size={118} stroke={10} value={consumed} goal={goals.kcal} color={over ? colors.review : colors.accent}
        label={`${number(consumed)} calories${goals.kcal ? ' of ' + number(goals.kcal) : ''}`}>
        <NutrientIcon name="kcal" size={20} />
        <T variant="title" style={styles.tabular}>{number(consumed)}</T>
        <T variant="caption">{goals.kcal ? `of ${number(goals.kcal)} kcal` : 'kcal eaten'}</T>
        {goals.kcal ? <T variant="caption" weight="semibold" color={over ? colors.review : colors.accent}>
          {remainingText(consumed, goals.kcal, '')}</T> : null}
      </Ring>
      <View style={styles.minis}>
        <MiniRing kind="protein" value={empty ? 0 : totals.protein.value} goal={goals.protein} unit="g"
          missing={!empty && totals.protein.missing > 0} />
        <MiniRing kind="fiber" value={empty ? 0 : totals.fiber.value} goal={goals.fiber} unit="g"
          missing={!empty && totals.fiber.missing > 0} />
        <MiniRing kind="water" value={water ?? null} goal={waterGoal} unit="L" />
      </View>
    </Row>
    <View style={styles.bars}>
      {['carbs', 'fat'].map((key) => <View key={key} style={styles.bar}>
        <Row>
          <NutrientIcon name={key} size={16} />
          <T variant="caption" weight="semibold" style={ui.grow}>{labels[key]}</T>
          <T variant="caption" style={styles.tabular}>{empty ? '0' : totals[key].value == null ? '—' : number(totals[key].value)}
            {goals[key] ? ` / ${number(goals[key])}` : ''} g</T>
        </Row>
        <Bar value={empty ? 0 : totals[key].value} goal={goals[key] ?? null}
          color={nutrientStyle[key].color} label={`${labels[key]} ${number(totals[key].value ?? 0)} grams`} />
      </View>)}
    </View>
    {!empty && missing.length ? <Notice>
      {`Partial totals · missing ${missing.map(([key, total]) => `${labels[key].toLowerCase()} (${total.missing})`).join(', ')} of ${kcal.count} ${kcal.count === 1 ? 'food' : 'foods'}`}
    </Notice> : null}
    {noGoals || !waterGoal ? <Press onPress={onSetGoals} label="Set daily goals" hint="Opens Settings" style={styles.goalLink}>
      <Ionicons name="flag-outline" size={18} color={colors.accent} />
      <T variant="caption" color={colors.text} style={ui.grow}>{noGoals ? 'Set calorie, protein, fiber and water goals to fill the rings' : 'Set a water goal to fill the water ring'}</T>
      <Ionicons name="chevron-forward" size={16} color={colors.secondary} />
    </Press> : null}
  </View>;
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ['tabular-nums'] },
  center: { alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: space.md + 4, gap: space.md },
  top: { alignItems: 'center', gap: space.md },
  minis: { flex: 1, gap: space.sm },
  mini: { gap: space.sm },
  bars: { flexDirection: 'row', gap: space.md },
  bar: { flex: 1, gap: 6 },
  goalLink: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, paddingHorizontal: space.sm + 4,
    borderRadius: radius.control, backgroundColor: colors.elevated },
});
