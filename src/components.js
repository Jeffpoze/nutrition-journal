import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, gutter, radius, space } from './theme';
import { Button, Card, Field, IconButton, Notice, Press, Progress, Row, T, styles as ui } from './ui';
import { grams, labels, number, sourceLabel, units } from './format';
import { FoodIcon } from './ItemIcons';
import { Bar, NutrientIcon, nutrientStyle } from './charts';

const mealIcons = { Breakfast: 'sunny-outline', Lunch: 'restaurant-outline', Dinner: 'moon-outline',
  Snacks: 'nutrition-outline', 'Daily total': 'calendar-outline' };

// One short line: which nutrients are incomplete and for how many foods.
function missingText(totals) {
  const missing = Object.entries(totals).filter(([, total]) => total.missing > 0);
  if (!missing.length) return null;
  const count = Object.values(totals)[0].count;
  const foods = (n) => `${n} of ${count} ${count === 1 ? 'food' : 'foods'}`;
  if (missing.length === Object.keys(totals).length && missing.every(([, total]) => total.missing === count)) {
    return `Partial totals · ${foods(count)} ${count === 1 ? 'has' : 'have'} no nutrition data`;
  }
  return 'Partial totals · missing ' + missing.map(([key, total]) => `${labels[key].toLowerCase()} (${total.missing})`).join(', ')
    + ` across ${count} ${count === 1 ? 'food' : 'foods'}`;
}

// Unknown values read as words, never as a bare dash in a heavy font.
function Unknown({ large }) {
  return <T variant={large ? 'body' : 'caption'} color={colors.secondary} style={large ? styles.unknownLarge : undefined}>Not recorded</T>;
}

function Nutrient({ name, total, goal, large, empty }) {
  const reached = goal != null && total.value != null && total.value >= goal;
  return <View style={[styles.nutrient, large && styles.nutrientLarge]}>
    <Row>
      {!empty && total.value == null ? <Unknown /> : <T variant={large ? 'title' : 'body'} weight={large ? undefined : 'semibold'} style={styles.tabular}>
        {empty ? '0' : number(total.value)}
        <T variant="caption">{' ' + units[name]}{goal ? ' / ' + number(goal) : ''}</T>
      </T>}
      {reached ? <Ionicons name="checkmark-circle" size={18} color={colors.accent} accessibilityLabel="Goal reached" /> : null}
    </Row>
    {goal ? <Bar value={total.value} goal={goal} color={nutrientStyle[name].color} label={`${labels[name]} ${number(total.value ?? 0)} of ${number(goal)} ${units[name]}`} /> : null}
    <Row style={styles.nutrientLabel}><NutrientIcon name={name} size={14} /><T variant="caption">{labels[name]}</T></Row>
  </View>;
}

// Calories first, protein and fiber side by side, carbs and fat below.
export function NutritionSummary({ totals, goals = {}, empty, onSetGoals }) {
  const kcal = totals.kcal;
  const left = goals.kcal != null && kcal.value != null ? goals.kcal - kcal.value : null;
  const missing = missingText(totals);
  return <Card>
    <View style={styles.heroBlock}>
      <Row><NutrientIcon name="kcal" /><T variant="caption" weight="semibold">Calories logged</T></Row>
      {!empty && kcal.value == null ? <T variant="title" color={colors.secondary}>No calorie data yet</T>
        : <Row style={styles.baseline}>
          <T variant="hero" accessibilityLabel={empty ? 'No calories logged' : `${number(kcal.value)} calories`}>
            {empty ? '0' : number(kcal.value)}
          </T>
          <T variant="caption">{goals.kcal ? `of ${number(goals.kcal)} kcal` : 'kcal'}</T>
        </Row>}
      {goals.kcal ? <Progress value={kcal.value} goal={goals.kcal} label="Calories toward goal" /> : null}
      {left != null ? <T variant="caption">{left >= 0 ? `${number(left)} kcal left` : `${number(-left)} kcal over goal`}</T> : null}
    </View>
    <View style={styles.pair}>
      <Nutrient name="protein" total={totals.protein} goal={goals.protein} large empty={empty} />
      <Nutrient name="fiber" total={totals.fiber} goal={goals.fiber} large empty={empty} />
    </View>
    <View style={styles.pair}>
      <Nutrient name="carbs" total={totals.carbs} goal={goals.carbs} empty={empty} />
      <Nutrient name="fat" total={totals.fat} goal={goals.fat} empty={empty} />
    </View>
    {missing ? <Notice>{missing}</Notice> : null}
    {onSetGoals && !goals.kcal && !goals.protein && !goals.fiber ? <Press onPress={onSetGoals} label="Set daily goals"
      hint="Opens Settings" style={styles.goalLink}>
      <Ionicons name="flag-outline" size={18} color={colors.accent} />
      <T variant="caption" color={colors.text} style={ui.grow}>Set calorie, protein and fiber goals to see progress</T>
      <Ionicons name="chevron-forward" size={16} color={colors.secondary} />
    </Press> : null}
  </Card>;
}

function EntryRow({ entry, onOpen }) {
  const incomplete = Object.keys(labels).some((key) => entry[key] == null);
  const detail = [entry.brand, entry.amount, entry.source !== 'manual' ? 'Cronometer' : null].filter(Boolean).join(' · ');
  return <Press onPress={() => onOpen(entry)} label={`${entry.name}, ${entry.kcal == null ? 'calories unknown' : number(entry.kcal) + ' calories'}`}
    hint="Opens details" style={styles.entry}>
    <FoodIcon name={entry.name} brand={entry.brand} />
    <View style={ui.grow}>
      <T weight="semibold" numberOfLines={2}>{entry.name}</T>
      {detail ? <T variant="caption" numberOfLines={1}>{detail}</T> : null}
    </View>
    {incomplete ? <Ionicons name="alert-circle-outline" size={16} color={colors.review} accessibilityLabel="Missing nutrition data" /> : null}
    {entry.kcal == null ? <T variant="caption">— kcal</T>
      : <T weight="semibold" style={styles.tabular}>{number(entry.kcal)}<T variant="caption"> kcal</T></T>}
  </Press>;
}

// Meal groups. `showEmpty` lists the usual meals with an add button even when nothing is logged.
export function MealList({ groups, onOpen, onAdd, showEmpty, onSaveMeal, onMealMenu }) {
  const meals = showEmpty
    ? ['Breakfast', 'Lunch', 'Dinner', 'Snacks'].map((meal) => groups.find((group) => group.meal === meal) ?? { meal, entries: [] })
      .concat(groups.filter((group) => !['Breakfast', 'Lunch', 'Dinner', 'Snacks'].includes(group.meal)))
    : groups;
  return <View style={styles.meals}>
    {meals.map((group) => {
      const kcal = group.totals?.kcal;
      return <Card key={group.meal} padded={false} style={styles.meal}>
        <Row style={styles.mealHeader}>
          <Ionicons name={mealIcons[group.meal] ?? 'ellipse-outline'} size={20} color={colors.secondary} />
          <View style={ui.grow}>
            <T weight="semibold">{group.meal}</T>
            <T variant="caption">{group.entries.length
              ? `${group.entries.length} ${group.entries.length === 1 ? 'food' : 'foods'} · `
                + (kcal?.value == null ? 'calories not recorded' : `${number(kcal.value)} kcal${kcal.missing ? ' so far' : ''}`)
              : 'Nothing logged'}</T>
          </View>
          {onMealMenu && group.entries.length && group.meal !== 'Daily total'
            ? <IconButton icon="ellipsis-horizontal" label={`${group.meal} options: save, copy, move or remove`} onPress={() => onMealMenu(group)} />
            : onSaveMeal && group.entries.length && group.meal !== 'Daily total'
              ? <IconButton icon="bookmark-outline" label={`Save ${group.meal} as a meal`} onPress={() => onSaveMeal(group)} /> : null}
          {onAdd && group.meal !== 'Daily total'
            ? <IconButton icon="add" label={`Log food to ${group.meal}`} onPress={() => onAdd(group.meal)} filled tone={colors.accent} />
            : null}
        </Row>
        {group.entries.map((entry, index) => <View key={entry.id}>
          {index === 0 ? <View style={styles.divider} /> : <View style={[styles.divider, styles.inset]} />}
          <EntryRow entry={entry} onOpen={onOpen} />
        </View>)}
      </Card>;
    })}
  </View>;
}

export function Sheet({ visible, onClose, title, subtitle, children, footer, overlay, onCloseOverlay, onShow }) {
  const insets = useSafeAreaInsets();
  return <Modal visible={visible} onShow={onShow} onRequestClose={overlay ? onCloseOverlay : onClose} animationType="slide" transparent statusBarTranslucent>
    <View style={ui.grow}>
      <KeyboardAvoidingView accessibilityElementsHidden={Boolean(overlay)} importantForAccessibility={overlay ? 'no-hide-descendants' : 'auto'}
        style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={ui.grow} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
          <View style={styles.handle} />
          <Row style={styles.sheetHeader}>
            <View style={ui.grow}>
              <T variant="title" numberOfLines={2}>{title}</T>
              {subtitle ? <T variant="caption">{subtitle}</T> : null}
            </View>
            <IconButton icon="close" label="Close" onPress={onClose} filled />
          </Row>
          <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
            contentContainerStyle={styles.sheetBody}>{children}</ScrollView>
          {footer ? <View style={styles.sheetFooter}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
      {overlay ? <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>{overlay}</View> : null}
    </View>
  </Modal>;
}

// Name a meal and choose which of its foods to keep together.
export function MealBuilder({ group, onClose, onSave }) {
  const [name, setName] = useState('');
  const [picked, setPicked] = useState({});
  const [error, setError] = useState('');
  useEffect(() => {
    if (!group) return;
    setName(group.meal);
    setPicked(Object.fromEntries(group.entries.map((entry) => [entry.id, true])));
    setError('');
  }, [group]);
  if (!group) return null;
  const chosen = group.entries.filter((entry) => picked[entry.id]);
  const kcal = chosen.reduce((sum, entry) => sum + (entry.kcal ?? 0), 0);
  return <Sheet visible onClose={onClose} title="Save as meal" subtitle={`${chosen.length} of ${group.entries.length} foods · ${number(kcal)} kcal`}
    footer={<Button kind="primary" icon="bookmark" onPress={() => {
      try { onSave(name, chosen); } catch (problem) { setError(problem.message); }
    }} disabled={!chosen.length}>Save meal</Button>}>
    <Field label="Meal name" value={name} onChangeText={setName} placeholder="Rice, chicken and eggs" autoCapitalize="sentences" />
    <T variant="caption" weight="semibold">Foods in this meal</T>
    <Card padded={false} style={styles.meal}>
      {group.entries.map((entry, index) => <View key={entry.id}>
        {index > 0 ? <View style={[styles.divider, styles.inset]} /> : null}
        <Press role="checkbox" selected={Boolean(picked[entry.id])} label={entry.name}
          onPress={() => setPicked((previous) => ({ ...previous, [entry.id]: !previous[entry.id] }))} style={styles.entry}>
          <Ionicons name={picked[entry.id] ? 'checkbox' : 'square-outline'} size={22} color={picked[entry.id] ? colors.accent : colors.secondary} />
          <FoodIcon name={entry.name} brand={entry.brand} />
          <View style={ui.grow}>
            <T weight="semibold" numberOfLines={2}>{entry.name}</T>
            <T variant="caption">{[entry.amount, entry.kcal == null ? null : number(entry.kcal) + ' kcal'].filter(Boolean).join(' · ')}</T>
          </View>
        </Press>
      </View>)}
    </Card>
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
    <T variant="caption">The meal keeps today's portions and values. Logging it later adds each food as its own entry.</T>
  </Sheet>;
}

export function EntrySheet({ entry, favorite, onClose, onEdit, onRemove, onFavorite, onAgain }) {
  if (!entry) return null;
  return <Sheet visible onClose={onClose} title={entry.name}
    subtitle={[entry.brand, entry.meal, entry.amount].filter(Boolean).join(' · ')}
    footer={<Row>
      <Button kind="danger" icon="trash-outline" onPress={() => onRemove(entry)} label={`Remove ${entry.name}`} />
      {entry.source === 'manual' ? <Button icon="create-outline" onPress={() => onEdit(entry)}>Edit</Button> : null}
      {entry.source !== 'summary' ? <View style={ui.grow}>
        <Button kind="primary" icon="repeat" onPress={() => onAgain(entry)}>Log again</Button>
      </View> : null}
    </Row>}>
    <Card style={styles.facts}>
      {Object.keys(labels).map((key) => <Row key={key} style={styles.fact}>
        <T style={ui.grow}>{labels[key]}</T>
        <T weight="semibold" style={styles.tabular} color={entry[key] == null ? colors.review : colors.text}>
          {entry[key] == null ? 'Not recorded' : key === 'kcal' ? number(entry[key]) + ' kcal' : grams(entry[key])}
        </T>
      </Row>)}
    </Card>
    <Row style={styles.fact}>
      <Ionicons name="information-circle-outline" size={18} color={colors.secondary} />
      <T variant="caption" style={ui.grow}>
        {sourceLabel(entry)}{entry.time ? ' · ' + entry.time : ''}{entry.barcode ? ' · ' + entry.barcode : ''}
      </T>
    </Row>
    {entry.source !== 'summary' ? <Button icon={favorite ? 'star' : 'star-outline'} onPress={() => onFavorite(entry)}>
      {favorite ? 'Saved to favorites' : 'Add to favorites'}
    </Button> : null}
  </Sheet>;
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ['tabular-nums'] },
  unknownLarge: { paddingVertical: 4 },
  goalLink: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, paddingHorizontal: space.sm + 4,
    borderRadius: radius.control, backgroundColor: colors.elevated },
  heroBlock: { gap: space.sm },
  baseline: { alignItems: 'baseline' },
  pair: { flexDirection: 'row', gap: space.md },
  nutrient: { flex: 1, gap: 6 },
  nutrientLabel: { gap: 4 },
  nutrientLarge: { gap: space.sm },
  meals: { gap: space.sm + 4 },
  meal: { overflow: 'hidden' },
  mealHeader: { paddingHorizontal: space.md, paddingVertical: space.sm + 2, gap: space.sm + 4 },
  entry: { minHeight: 56, paddingHorizontal: space.md, paddingVertical: space.sm + 2, flexDirection: 'row', alignItems: 'center',
    gap: space.sm + 4 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  inset: { marginLeft: space.md },
  backdrop: { flex: 1, backgroundColor: 'rgba(5, 10, 8, 0.6)' },
  sheet: { maxHeight: '92%', backgroundColor: colors.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: radius.pill, backgroundColor: colors.border, marginTop: space.sm },
  sheetHeader: { paddingHorizontal: gutter, paddingTop: space.sm, paddingBottom: space.sm, alignItems: 'flex-start' },
  sheetBody: { paddingHorizontal: gutter, paddingBottom: space.md, gap: space.md },
  sheetFooter: { paddingHorizontal: gutter, paddingTop: space.sm },
  facts: { backgroundColor: colors.elevated, gap: space.sm },
  fact: { minHeight: 32 },
});
