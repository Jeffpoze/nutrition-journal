import React, { useMemo, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { colors, gutter, radius, space } from './theme';
import { RangePicker } from './DateField';
import { Button, Card, Empty, Field, IconButton, Notice, Press, Progress, Row, Segmented, T, styles as ui } from './ui';
import { MealList, NutritionSummary, Sheet } from './components';
import { ExerciseIcon } from './ItemIcons';
import { NutritionBars, NutrientIcon } from './charts';
import { dayTotals, groupByMeal, shiftDay, weekOf } from './foods';
import { repulseEnergy } from './repulse';
import { dayNames, isScheduled, lastPerformance, nextScheduled, progress, scheduleText, setsText, walkText } from './training';
import { dayNumber, formatDate, labels, longDay, number, shortDay, units, weekday } from './format';

export function Screen({ brand, title, subtitle, right, children, footer, sticky }) {
  return <KeyboardAvoidingView style={ui.grow} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      stickyHeaderIndices={sticky ? [1] : undefined}>
      <View>
      {brand ? <View style={styles.brandRow}>{brand}</View> : null}
      <Row style={styles.header}>
        <View style={ui.grow}>
          <T variant="title" accessibilityRole="header">{title}</T>
          {subtitle ? <T variant="caption">{subtitle}</T> : null}
        </View>
        {right}
      </Row>
      </View>
      {sticky ? <View style={styles.sticky}>{sticky}</View> : null}
      {children}
    </ScrollView>
    {footer ? <View style={styles.footer}>{footer}</View> : null}
  </KeyboardAvoidingView>;
}

// Where today's workout stands: done, in progress, scheduled today, or a rest day.
export function workoutState(routine, day, session) {
  const scheduled = isScheduled(routine, day);
  const next = nextScheduled(routine, day);
  const state = session?.finishedAt ? 'done' : session ? 'active' : scheduled ? 'today' : 'rest';
  const { done, total } = session ? progress(session) : { done: 0, total: routine.exercises.length };
  const [hours, minutes] = routine.time.split(':').map(Number);
  const time = `${((hours + 11) % 12) + 1}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
  const detail = {
    done: `Done · ${done} of ${total} exercises`,
    active: `In progress · ${done} of ${total} complete`,
    today: `Today at ${time} · ${routine.minutes} min · ${total} exercises`,
    rest: `Rest day · next ${next ? dayNames[new Date(next + 'T12:00:00Z').getUTCDay()] : ''} at ${time}`,
  }[state];
  return { state, detail, done, total, name: routine.name };
}

// Today's workout: start, continue or done, with this week's count.
export function WorkoutCard({ routine, day, session, week, onStart }) {
  const { state, detail: subtitle, done, total } = workoutState(routine, day, session);
  return <Card>
    <Row>
      <View style={[styles.workoutIcon, state === 'done' && { backgroundColor: colors.accent }]}>
        <Ionicons name={state === 'done' ? 'checkmark' : 'barbell-outline'} size={22} color={state === 'done' ? colors.background : colors.accent} />
      </View>
      <View style={ui.grow}>
        <T weight="semibold">{routine.name}</T>
        <T variant="caption">{subtitle}</T>
      </View>
    </Row>
    {state === 'active' ? <Progress value={done} goal={total} label={`${done} of ${total} exercises complete`} /> : null}
    <Row>
      <T variant="caption" style={ui.grow}>{week.done} of {week.planned} workouts this week</T>
      {state !== 'done' ? <Button kind={state === 'rest' ? 'secondary' : 'primary'} compact icon={state === 'active' ? 'play' : 'barbell-outline'}
        onPress={onStart}>{state === 'active' ? 'Continue' : state === 'rest' ? 'Start anyway' : 'Start workout'}</Button>
        : <Button compact icon="eye-outline" onPress={onStart}>Review</Button>}
    </Row>
  </Card>;
}

const workoutImportTime = formatDate({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function RepulseWorkouts({ workouts = [], day, totals, onRemove }) {
  const entries = day ? workouts.filter((w) => w.day === day) : workouts;
  if (!entries.length) return null;
  const energy = day ? repulseEnergy(entries, day, totals?.kcal.missing ? null : totals?.kcal.value) : null;
  return <Card>
    <T weight="semibold">REPULSE workouts</T>
    {energy ? <T variant="caption">{`Burned ${Math.round(energy.burned)} kcal${energy.net == null ? '' : ` · Net ${Math.round(energy.net)} kcal`}`}</T> : null}
    {entries.map((w) => <Row key={w.id} style={styles.averageRow}>
      <View style={ui.grow}>
        <T weight="semibold">{w.name}</T>
        <T variant="caption">{[!day && shortDay(w.day), w.minutes != null && w.minutes + ' min',
          w.activeCalories != null && w.activeCalories + ' estimated kcal', w.avgHeartRate != null && w.avgHeartRate + ' bpm avg',
          w.distance != null && w.distance + ' ' + w.unit, w.steps != null && w.steps + ' steps', 'from REPULSE'].filter(Boolean).join(' · ')}</T>
        {w.importedAt ? <T variant="caption">Synced {workoutImportTime(w.importedAt)}</T> : null}
      </View>
      {onRemove ? <IconButton icon="trash-outline" label="Remove REPULSE workout" onPress={() => onRemove(w)} /> : null}
    </Row>)}
  </Card>;
}

export function TodayScreen({ repulse, onRemoveRepulse, day, entries, goals, onLog, onScan, onRecipe, pantry, onOpen, onSetGoals, workout, body, dashboard, onSaveMeal, onMealMenu, next, water, note, supplements }) {
  const visible = entries.filter((entry) => !entry.hidden);
  const totals = dayTotals(visible);
  const summary = visible.find((entry) => entry.source === 'summary');
  return <Screen
    brand={<Image source={require('../assets/wordmark.png')} style={styles.brandWordmark} resizeMode="contain" accessibilityLabel="NutriJournal" />}
    title="Today" subtitle={longDay(day)}>
    {dashboard ?? <NutritionSummary totals={totals} goals={goals} empty={!visible.length} onSetGoals={onSetGoals} />}
    {!summary ? <Row style={styles.todayActions}>
      <Button style={ui.grow} kind="primary" icon="add" onPress={() => onLog()}>Log food</Button>
      <Button style={ui.grow} icon="barcode-outline" onPress={onScan}>Scan</Button>
    </Row> : null}
    {onRecipe ? <Button icon="restaurant-outline" onPress={onRecipe}>What can I cook?</Button> : null}
    {pantry}
    {next}
    <RepulseWorkouts workouts={repulse} day={day} totals={totals} onRemove={onRemoveRepulse} />
    {!next && workout ? <WorkoutCard {...workout} day={day} /> : null}
    {summary ? <Notice>This date uses a Cronometer daily total, so individual foods can't be added.</Notice> : null}
    <MealList groups={groupByMeal(visible)} onOpen={onOpen} onAdd={summary ? null : (meal) => onLog(meal)} showEmpty={!summary}
      onSaveMeal={onSaveMeal} onMealMenu={onMealMenu} />
    {supplements}
    {water}
    {note}
    {body}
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

export function DiaryScreen({ repulse, onRemoveRepulse, day, today, entries, weekEntries, goals, onSelectDay, onLog, onOpen, onCopy, onSaveMeal, onMealMenu, extras, history, onRepeat, supplements }) {
  const [picking, setPicking] = useState(false);
  const [searching, setSearching] = useState(false);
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
    sticky={<WeekStrip day={day} today={today} onSelect={onSelectDay} logged={logged} />}
    right={<Row style={styles.tools}>
      {day !== today ? <Button compact onPress={() => onSelectDay(today)}>Today</Button> : null}
      <IconButton icon="chevron-back" label="Previous week" onPress={() => onSelectDay(shiftDay(day, -7))} />
      <IconButton icon="chevron-forward" label="Next week" onPress={() => onSelectDay(shiftDay(day, 7))} />
      <IconButton icon="calendar-outline" label="Choose a date" onPress={() => setPicking(true)} filled />
    </Row>}
>
    <Row>
      <Button style={ui.grow} icon="search-outline" onPress={() => setSearching(true)}>Find past meals</Button>
    </Row>
    {visible.length ? <>
      <NutritionSummary totals={dayTotals(visible)} goals={goals} />
      {extras?.window}
      <MealList groups={groupByMeal(visible)} onOpen={onOpen} onAdd={summary ? null : (meal) => onLog(meal)} onSaveMeal={onSaveMeal}
        onMealMenu={onMealMenu} />
      {!summary && day !== today ? <Button icon="copy-outline" onPress={onCopy}>Copy these foods to today</Button> : null}
    </> : <Card><Empty icon="calendar-clear-outline" title={`Nothing logged for ${shortDay(day)}`}
      body="Backdated entries are saved to the date shown above." action="Log food" onAction={() => onLog()} /></Card>}
    {supplements}
    <RepulseWorkouts workouts={repulse} day={day} totals={dayTotals(visible)} onRemove={onRemoveRepulse} />
    {extras?.note}
    {extras?.fill}
    {searching ? <PastMeals history={history} today={today} onClose={() => setSearching(false)} onOpen={(group) => {
      setSearching(false);
      onSelectDay(group.day);
    }} onRepeat={(group) => {
      setSearching(false);
      onRepeat(group);
    }} /> : null}
    {picking && Platform.OS !== 'ios' ? picker(day, onSelectDay) : null}
    {Platform.OS === 'ios' ? <Sheet visible={picking} onClose={() => setPicking(false)} title="Choose a date">
      {picker(day, onSelectDay)}
    </Sheet> : null}
  </Screen>;
}

function PastMeals({ history, today, onClose, onOpen, onRepeat }) {
  const [query, setQuery] = useState('');
  const meals = useMemo(() => {
    const days = new Map();
    for (const entry of history) {
      if (entry.day >= today || entry.source === 'summary') continue;
      if (!days.has(entry.day)) days.set(entry.day, []);
      days.get(entry.day).push(entry);
    }
    return [...days].sort(([a], [b]) => b.localeCompare(a)).flatMap(([day, items]) =>
      groupByMeal(items).map((group) => ({ ...group, day })));
  }, [history, today]);
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = meals.filter((group) => {
    const text = [group.meal, group.day, ...group.entries.map((entry) => entry.name + ' ' + (entry.brand ?? ''))].join(' ').toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
  const [limit, setLimit] = useState(20);
  return <Sheet visible title="Past meals" onClose={onClose}>
    <Field label="Search meals or foods" value={query} onChangeText={(text) => { setQuery(text); setLimit(20); }} />
    {matches.slice(0, limit).map((group) => <Card key={group.day + group.meal}>
      <Press onPress={() => onOpen(group)} label={`${group.meal}, ${longDay(group.day)}, open diary`}>
        <T weight="semibold">{group.meal} · {shortDay(group.day)}</T>
        <T variant="caption" numberOfLines={2}>{group.entries.map((entry) => entry.name).join(', ')}</T>
      </Press>
      <Button compact icon="repeat-outline" onPress={() => onRepeat(group)}>Repeat today</Button>
    </Card>)}
    {!matches.length ? <T variant="caption">{query ? 'No meals match that search.' : 'Your past meals will appear here.'}</T> : null}
    {matches.length > limit ? <Button onPress={() => setLimit(limit + 20)}>Show more</Button> : null}
  </Sheet>;
}

function TrainingCard({ routine, sessions, walks = [], week, onEditRoutine, onLogWalk, onExercise }) {
  const finished = sessions.filter((session) => session.finishedAt);
  const recentWalks = walks.slice(0, 3);
  const weekWalks = walks.filter((walk) => week.days?.includes(walk.day));
  return <Card>
    <Row>
      <Ionicons name="barbell-outline" size={22} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Training</T>
        <T variant="caption">{routine.name} · {scheduleText(routine)}</T>
      </View>
      {onEditRoutine ? <IconButton icon="create-outline" label="Edit routine" onPress={onEditRoutine} /> : null}
    </Row>
    <Row style={styles.baseline}>
      <T variant="title">{week.done}</T>
      <T variant="caption">of {week.planned} workouts this week · {finished.length} total</T>
    </Row>
    {routine.exercises.map((exercise) => {
      const last = lastPerformance(finished, exercise.id);
      return <Press key={exercise.id} onPress={() => onExercise?.(exercise)} label={`${exercise.name} history`} style={[ui.row, styles.averageRow]}>
        <ExerciseIcon name={exercise.name} />
        <T style={ui.grow}>{exercise.name}</T>
        <T variant="caption" numberOfLines={1} style={styles.lastSets}>{last ? setsText(last.sets) : 'Not done yet'}</T>
        <Ionicons name="chevron-forward" size={16} color={colors.secondary} />
      </Press>;
    })}
    <Row style={styles.walkHeader}>
      <Ionicons name="walk-outline" size={20} color={colors.accent} />
      <T weight="semibold" style={ui.grow}>Walks{weekWalks.length ? ` · ${weekWalks.length} this week` : ''}</T>
      {onLogWalk ? <Button compact icon="add" onPress={onLogWalk}>Log walk</Button> : null}
    </Row>
    {recentWalks.length ? recentWalks.map((walk) => <Row key={walk.id} style={styles.averageRow}>
      <T style={ui.grow}>{shortDay(walk.day)}</T>
      <T variant="caption">{walkText(walk)}</T>
    </Row>) : <T variant="caption">Log a walk's time and distance. Steps keep coming from Apple Health.</T>}
  </Card>;
}

const progressSections = [
  { value: 'overview', label: 'Overview' }, { value: 'body', label: 'Body' },
  { value: 'nutrition', label: 'Nutrition' }, { value: 'training', label: 'Training' },
];

export function ProgressScreen({ summary, goals, range, today, onPreset, onCustom, training, weight, body, weekly, medication, supplements, onCoach }) {
  const [section, setSection] = useState('overview');
  const [nutrient, setNutrient] = useState('kcal');
  const average = summary.averages[nutrient];
  const subtitle = range.key === 'custom' || range.key === 'all' ? `${shortDay(range.from)} – ${shortDay(range.to)} · ${range.days} days` : `Last ${range.days} days`;
  const nutritionOptions = ['kcal', 'protein', 'fiber', 'carbs', 'fat'];
  const averageLabel = (key) => {
    const value = summary.averages[key].value;
    return value == null ? '—' : `${number(value)} ${units[key]}`;
  };

  return <Screen title="Progress" subtitle={section === 'training' ? 'Workout history' : subtitle}
    right={onCoach ? <Button compact icon="sparkles-outline" onPress={onCoach}>Coach</Button> : null}>
    <Segmented compact label="Progress section" value={section} onChange={setSection} options={progressSections} />
    {section !== 'training' ? <RangePicker range={range} today={today} onPreset={onPreset} onCustom={onCustom} /> : null}
    {section === 'overview' ? <>
      {weight}
      <View style={styles.statGrid}>
        {['kcal', 'protein', 'fiber'].map((key) => <Press key={key} label={`${labels[key]}, ${averageLabel(key)}, view chart`}
          style={styles.statTile} onPress={() => { setNutrient(key); setSection('nutrition'); }}>
          <NutrientIcon name={key} />
          <T variant="caption">{labels[key]} / day</T>
          <T variant="number">{averageLabel(key)}</T>
        </Press>)}
        {training ? <Press label={`${training.week.done} of ${training.week.planned} workouts this week, view training`}
          style={styles.statTile} onPress={() => setSection('training')}>
          <Ionicons name="barbell-outline" size={18} color={colors.accent} />
          <T variant="caption">Workouts this week</T>
          <T variant="number">{training.week.done} of {training.week.planned}</T>
        </Press> : null}
      </View>
      <WeeklyReview>{weekly}</WeeklyReview>
    </> : null}
    {section === 'body' ? <>{body}{medication}</> : null}
    {section === 'nutrition' ? <><Card>
      <Segmented compact label="Nutrient" value={nutrient} onChange={setNutrient}
        options={nutritionOptions.map((key) => ({ value: key, label: labels[key] }))} />
      <T variant="caption" weight="semibold">Average {labels[nutrient].toLowerCase()} per day</T>
      {average.value == null ? <T variant="title">{summary.logged ? 'No complete days yet' : 'Nothing logged yet'}</T>
        : <Row style={styles.baseline}>
          <T variant="hero">{number(average.value)}</T>
          <T variant="caption">{units[nutrient]}{goals[nutrient] ? ` · goal ${number(goals[nutrient])} ${units[nutrient]}` : ''}</T>
        </Row>}
      <T variant="caption">{summary.logged} of {range.days} days logged · {average.days} complete for this nutrient</T>
      <NutritionBars key={nutrient + range.from + range.to} perDay={summary.perDay} goal={goals[nutrient]} nutrient={nutrient} />
      <Row style={styles.legend}>
        <View style={[styles.swatch, { backgroundColor: colors.accent }]} /><T variant="caption">Complete</T>
        <View style={[styles.swatch, { backgroundColor: colors.review }]} /><T variant="caption">Partial</T>
        {goals[nutrient] ? <><View style={styles.goalSwatch} /><T variant="caption">Goal</T></> : null}
      </Row>
    </Card>{supplements}</> : null}
    {section === 'training' && training ? <>
      <TrainingCard {...training} />
      <RepulseWorkouts workouts={training.repulse} onRemove={training.onRemoveRepulse} />
    </> : null}
  </Screen>;
}

function WeeklyReview({ children }) {
  const [visible, setVisible] = useState(false);
  return <>
    <Button icon="calendar-outline" onPress={() => setVisible(true)}>Weekly review</Button>
    <Sheet visible={visible} title="Weekly review" onClose={() => setVisible(false)}>{children}</Sheet>
  </>;
}

const styles = StyleSheet.create({
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space.sm },
  statTile: { width: '48%', backgroundColor: colors.surface, borderRadius: radius.card, padding: space.md, gap: space.xs },
  screen: { paddingHorizontal: gutter, paddingTop: space.md, paddingBottom: 96, gap: space.md, width: '100%', maxWidth: 640,
    alignSelf: 'center' },
  sticky: { backgroundColor: colors.background, paddingBottom: space.sm },
  todayActions: { alignItems: 'stretch' },
  brandRow: { marginBottom: -space.sm },
  brandWordmark: { width: 175, height: 46 },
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
  lastSets: { maxWidth: '55%', textAlign: 'right' },
  walkHeader: { marginTop: space.sm, paddingTop: space.sm + 4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  workoutIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.elevated, alignItems: 'center', justifyContent: 'center' },
});
