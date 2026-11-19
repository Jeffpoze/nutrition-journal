import React, { useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { colors, gutter, radius, space } from './theme';
import { Button, Card, Empty, IconButton, Notice, Press, Row, Segmented, T, styles as ui } from './ui';
import { MealList, NutritionSummary, Sheet } from './components';
import { dayTotals, groupByMeal, shiftDay, weekOf } from './foods';
import { dayNumber, labels, longDay, number, shortDay, units, weekday } from './format';

export function Screen({ title, subtitle, right, children, footer }) {
  return <View style={ui.grow}>
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Row style={styles.header}>
        <View style={ui.grow}>
          <T variant="title" accessibilityRole="header">{title}</T>
          {subtitle ? <T variant="caption">{subtitle}</T> : null}
        </View>
        {right}
      </Row>
      {children}
    </ScrollView>
    {footer ? <View style={styles.footer}>{footer}</View> : null}
  </View>;
}

export function TodayScreen({ day, entries, goals, onLog, onScan, onOpen, onSetGoals }) {
  const visible = entries.filter((entry) => !entry.hidden);
  const totals = dayTotals(visible);
  const summary = visible.find((entry) => entry.source === 'summary');
  return <Screen title="Today" subtitle={longDay(day)}
    right={<IconButton icon="barcode-outline" label="Scan a barcode" onPress={onScan} filled tone={colors.accent} />}>
    <NutritionSummary totals={totals} goals={goals} empty={!visible.length} onSetGoals={onSetGoals} />
    {summary ? <Notice>This date uses a Cronometer daily total, so individual foods can't be added.</Notice> : null}
    <MealList groups={groupByMeal(visible)} onOpen={onOpen} onAdd={summary ? null : (meal) => onLog(meal)} showEmpty={!summary} />
  </Screen>;
}

function WeekStrip({ day, today, onSelect, logged }) {
  const week = weekOf(day);
  return <Row style={styles.week}>
    {week.map((item) => {
      const selected = item === day;
      return <Press key={item} onPress={() => onSelect(item)} selected={selected}
        label={`${longDay(item)}${item === today ? ', today' : ''}${logged.has(item) ? ', has entries' : ''}`}
        style={[styles.dayPill, selected && styles.dayPillSelected]}>
        <T variant="caption" color={selected ? colors.background : colors.secondary}>{weekday(item)}</T>
        <T weight="semibold" color={selected ? colors.background : item === today ? colors.accent : colors.text}>{dayNumber(item)}</T>
        <View style={[styles.dot, logged.has(item) && { backgroundColor: selected ? colors.background : colors.accent }]} />
      </Press>;
    })}
  </Row>;
}

export function DiaryScreen({ day, today, entries, weekEntries, goals, onSelectDay, onLog, onOpen, onCopy }) {
  const [picking, setPicking] = useState(false);
  const visible = entries.filter((entry) => !entry.hidden);
  const logged = new Set(weekEntries.filter((entry) => !entry.hidden).map((entry) => entry.day));
  const summary = visible.some((entry) => entry.source === 'summary');
  const picker = (value, onChange) => <DateTimePicker value={new Date(value + 'T12:00:00')} mode="date"
    display={Platform.OS === 'ios' ? 'inline' : 'default'} themeVariant="dark" accentColor={colors.accent}
    onChange={(event, date) => {
      if (Platform.OS !== 'ios') setPicking(false);
      if (event.type === 'set' && date) {
        const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
        onChange(local);
        if (Platform.OS === 'ios') setPicking(false);
      }
    }} />;
  return <Screen title="Diary" subtitle={(day === today ? 'Today · ' : '') + shortDay(day)}
    right={<Row style={styles.tools}>
      {day !== today ? <Button compact onPress={() => onSelectDay(today)}>Today</Button> : null}
      <IconButton icon="chevron-back" label="Previous week" onPress={() => onSelectDay(shiftDay(day, -7))} />
      <IconButton icon="chevron-forward" label="Next week" onPress={() => onSelectDay(shiftDay(day, 7))} />
      <IconButton icon="calendar-outline" label="Choose a date" onPress={() => setPicking(true)} filled />
    </Row>}
>
    <WeekStrip day={day} today={today} onSelect={onSelectDay} logged={logged} />
    {visible.length ? <>
      <NutritionSummary totals={dayTotals(visible)} goals={goals} />
      <MealList groups={groupByMeal(visible)} onOpen={onOpen} onAdd={summary ? null : (meal) => onLog(meal)} />
      {!summary && day !== today ? <Button icon="copy-outline" onPress={onCopy}>Copy these foods to today</Button> : null}
    </> : <Card><Empty icon="calendar-clear-outline" title={`Nothing logged for ${shortDay(day)}`}
      body="Backdated entries are saved to the date shown above." action="Log food" onAction={() => onLog()} /></Card>}
    {picking && Platform.OS !== 'ios' ? picker(day, onSelectDay) : null}
    {Platform.OS === 'ios' ? <Sheet visible={picking} onClose={() => setPicking(false)} title="Choose a date">
      {picker(day, onSelectDay)}
    </Sheet> : null}
  </Screen>;
}

function Bars({ perDay, goal }) {
  const max = Math.max(goal ?? 0, ...perDay.map((item) => item.totals.kcal.value ?? 0), 1);
  return <View style={styles.bars} accessibilityRole="image"
    accessibilityLabel={'Calories per day: ' + perDay.map((item) => `${shortDay(item.day)} ${item.count ? number(item.totals.kcal.value) : 'nothing logged'}`).join(', ')}>
    {perDay.map((item) => {
      const value = item.totals.kcal.value ?? 0;
      const partial = item.totals.kcal.missing > 0;
      return <View key={item.day} style={styles.barColumn}>
        <View style={styles.barTrack}>
          {goal ? <View style={[styles.goalLine, { bottom: `${(goal / max) * 100}%` }]} /> : null}
          <View style={[styles.bar, { height: `${Math.max(value ? 4 : 0, (value / max) * 100)}%`,
            backgroundColor: partial ? colors.review : colors.accent }]} />
        </View>
        <T variant="caption" color={item.count ? colors.text : colors.secondary}>{weekday(item.day)}</T>
        <View style={[styles.dot, item.count && { backgroundColor: partial ? colors.review : colors.accent }]} />
      </View>;
    })}
  </View>;
}

export function ProgressScreen({ summary, goals, range, onRange }) {
  return <Screen title="Progress" subtitle={`Last ${range} days`}>
    <Segmented label="Date range" value={range} onChange={onRange}
      options={[{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }]} />
    <Card>
      <T variant="caption" weight="semibold">Average calories per day</T>
      {summary.averages.kcal.value == null
        ? <T variant="title" color={colors.secondary}>{summary.logged ? 'No complete days yet' : 'Nothing logged yet'}</T>
        : <Row style={styles.baseline}>
          <T variant="hero">{number(summary.averages.kcal.value)}</T>
          <T variant="caption">kcal</T>
        </Row>}
      <T variant="caption">
        {summary.logged ? `Logged on ${summary.logged} of ${range} days · averaged over ${summary.averages.kcal.days} complete ${summary.averages.kcal.days === 1 ? 'day' : 'days'}`
          : 'Log a few days to see your averages here.'}
      </T>
      {range === 7 ? <Bars perDay={summary.perDay} goal={goals.kcal} /> : null}
      {range === 7 ? <Row style={styles.legend}>
        <View style={[styles.swatch, { backgroundColor: colors.accent }]} /><T variant="caption">Complete</T>
        <View style={[styles.swatch, { backgroundColor: colors.review }]} /><T variant="caption">Partial</T>
        {goals.kcal ? <><View style={styles.goalSwatch} /><T variant="caption">Goal</T></> : null}
      </Row> : null}
    </Card>
    <Card>
      {['protein', 'fiber', 'carbs', 'fat'].map((key) => <Row key={key} style={styles.averageRow}>
        <T style={ui.grow}>{labels[key]}</T>
        {summary.averages[key].value == null ? <T variant="caption">No complete days</T>
          : <T weight="semibold" style={styles.tabular}>{number(summary.averages[key].value) + ' ' + units[key]}</T>}
        {goals[key] ? <T variant="caption">{' / ' + number(goals[key])}</T> : null}
      </Row>)}
    </Card>
    <Card>
      <Row>
        <Ionicons name="scale-outline" size={22} color={colors.accent} />
        <T weight="semibold" style={ui.grow}>Weight trends are next</T>
      </Row>
      <T variant="caption">Weigh-ins, a 7-day trend line and your goal date arrive in the next update, followed by water and training.</T>
    </Card>
  </Screen>;
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ['tabular-nums'] },
  screen: { paddingHorizontal: gutter, paddingTop: space.md, paddingBottom: 96, gap: space.md, width: '100%', maxWidth: 640,
    alignSelf: 'center' },
  header: { minHeight: 56 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: gutter, paddingBottom: space.sm + 4,
    paddingTop: space.sm, backgroundColor: 'rgba(17, 27, 22, 0.94)' },
  logBar: { gap: space.sm + 4, width: '100%', maxWidth: 600, alignSelf: 'center' },
  week: { gap: 4 },
  tools: { gap: 0 },
  dayPill: { flex: 1, minHeight: 64, paddingVertical: 6, borderRadius: radius.control, alignItems: 'center',
    justifyContent: 'center', gap: 2 },
  dayPillSelected: { backgroundColor: colors.accent },
  dot: { width: 5, height: 5, borderRadius: radius.pill, backgroundColor: 'transparent' },
  baseline: { alignItems: 'baseline' },
  bars: { flexDirection: 'row', height: 132, gap: space.sm + 2, alignItems: 'flex-end' },
  barColumn: { flex: 1, alignItems: 'center', gap: 4, height: '100%' },
  barTrack: { flex: 1, width: '72%', justifyContent: 'flex-end', borderRadius: 6, backgroundColor: 'rgba(240, 246, 238, 0.04)',
    overflow: 'hidden' },
  bar: { width: '100%', borderRadius: 6 },
  goalLine: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: colors.text, opacity: 0.5, zIndex: 1 },
  legend: { flexWrap: 'wrap' },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  goalSwatch: { width: 14, height: 2, backgroundColor: colors.text, opacity: 0.5 },
  averageRow: { minHeight: 36 },
});
