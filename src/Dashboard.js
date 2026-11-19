// Today at a glance: rings for calories, protein, fiber and water, bars for carbs and fat.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, space } from './theme';
import { Notice, Press, Progress, Row, T, styles as ui } from './ui';
import { labels, number } from './format';

function Ring({ size, stroke, value, goal, color, children, label }) {
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const ratio = goal ? Math.min(1, Math.max(0, (value ?? 0) / goal)) : 0;
  return <View style={{ width: size, height: size }} accessible accessibilityRole="progressbar" accessibilityLabel={label}
    accessibilityValue={goal ? { min: 0, max: Math.round(goal), now: Math.round(value ?? 0) } : undefined}>
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.elevated} strokeWidth={stroke} fill="none" />
      {ratio > 0 ? <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
        strokeDasharray={`${circumference * ratio} ${circumference}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} /> : null}
    </Svg>
    <View style={[StyleSheet.absoluteFill, styles.center]}>{children}</View>
  </View>;
}

// "620 left", "Goal reached" or "120 over", in plain words.
function remainingText(value, goal, unit) {
  if (!goal) return 'No goal set';
  const left = goal - (value ?? 0);
  if (Math.abs(left) < 0.5) return 'Goal reached';
  return left > 0 ? `${number(left)} ${unit} left` : `${number(-left)} ${unit} over`;
}

function MiniRing({ name, value, goal, unit, color, missing, display }) {
  const reached = goal && value != null && value >= goal;
  return <Row style={styles.mini}>
    <Ring size={52} stroke={6} value={value} goal={goal} color={color}
      label={`${name} ${value == null ? 'not recorded' : number(value) + ' ' + unit}${goal ? ' of ' + number(goal) : ''}`}>
      {reached ? <Ionicons name="checkmark" size={18} color={color} /> : <T variant="caption" weight="semibold" style={styles.tabular}>
        {goal && value != null ? `${Math.min(99, Math.round((value / goal) * 100))}%` : ''}</T>}
    </Ring>
    <View style={ui.grow}>
      <T variant="caption" weight="semibold">{name}</T>
      <T weight="semibold" style={styles.tabular}>{value == null ? '—' : display ?? number(value)}
        <T variant="caption">{` ${unit}${goal ? ' / ' + (display ? (goal / 1000).toFixed(1) : number(goal)) : ''}`}</T></T>
      <T variant="caption" color={missing ? colors.review : colors.secondary}>{missing ? 'Partial' : remainingText(value, goal, display ? 'mL' : unit)}</T>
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
      <Ring size={156} stroke={14} value={consumed} goal={goals.kcal} color={over ? colors.review : colors.accent}
        label={`${number(consumed)} calories${goals.kcal ? ' of ' + number(goals.kcal) : ''}`}>
        <T variant="title" style={styles.tabular}>{number(consumed)}</T>
        <T variant="caption">{goals.kcal ? `of ${number(goals.kcal)} kcal` : 'kcal eaten'}</T>
        {goals.kcal ? <T variant="caption" weight="semibold" color={over ? colors.review : colors.accent}>
          {remainingText(consumed, goals.kcal, '')}</T> : null}
      </Ring>
      <View style={styles.minis}>
        <MiniRing name="Protein" value={empty ? 0 : totals.protein.value} goal={goals.protein} unit="g" color={colors.accent}
          missing={!empty && totals.protein.missing > 0} />
        <MiniRing name="Fiber" value={empty ? 0 : totals.fiber.value} goal={goals.fiber} unit="g" color="#9FE0A8"
          missing={!empty && totals.fiber.missing > 0} />
        <MiniRing name="Water" value={water ?? null} goal={waterGoal} unit="L" color={colors.water}
          display={water != null ? (water / 1000).toFixed(1) : null} />
      </View>
    </Row>
    <View style={styles.bars}>
      {['carbs', 'fat'].map((key) => <View key={key} style={styles.bar}>
        <Row>
          <T variant="caption" weight="semibold" style={ui.grow}>{labels[key]}</T>
          <T variant="caption" style={styles.tabular}>{empty ? '0' : totals[key].value == null ? '—' : number(totals[key].value)}
            {goals[key] ? ` / ${number(goals[key])}` : ''} g</T>
        </Row>
        <Progress value={empty ? 0 : totals[key].value} goal={goals[key] ?? Math.max(1, totals[key].value ?? 1)}
          color={key === 'carbs' ? '#E8C77A' : '#E59F8F'} label={`${labels[key]} ${number(totals[key].value ?? 0)} grams`} />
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
  minis: { flex: 1, gap: space.sm + 4 },
  mini: { gap: space.sm + 2 },
  bars: { flexDirection: 'row', gap: space.md },
  bar: { flex: 1, gap: 6 },
  goalLink: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, paddingHorizontal: space.sm + 4,
    borderRadius: radius.control, backgroundColor: colors.elevated },
});
