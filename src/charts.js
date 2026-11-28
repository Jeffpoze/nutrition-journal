// Shared visuals: nutrient icons, animated rings, an interactive weight chart and tappable calorie bars.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Polygon, Polyline, Stop, Text as SvgText } from 'react-native-svg';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, space } from './theme';
import { IconButton, motionReduced, Row, T, styles as ui } from './ui';
import { number, shortDay, units, weekday } from './format';

// One color and icon per nutrient, used everywhere the nutrient appears.
export const nutrientStyle = {
  kcal: { icon: 'fire', color: colors.accent, label: 'Calories' },
  protein: { icon: 'arm-flex-outline', color: '#5FD3A8', label: 'Protein' },
  carbs: { icon: 'barley', color: '#E8C77A', label: 'Carbs' },
  fat: { icon: 'water-opacity', color: '#B9A3F0', label: 'Fat' },
  fiber: { icon: 'leaf', color: '#9FE0A8', label: 'Fiber' },
  water: { icon: 'cup-water', color: colors.water, label: 'Water' },
};

export function NutrientIcon({ name, size = 18, badge = false }) {
  const { icon, color } = nutrientStyle[name];
  const glyph = <MaterialCommunityIcons name={icon} size={size} color={color} accessibilityElementsHidden importantForAccessibility="no" />;
  if (!badge) return glyph;
  return <View style={[styles.badge, { width: size + 14, height: size + 14, borderRadius: (size + 14) / 2, backgroundColor: color + '22' }]}>{glyph}</View>;
}

// Animates from the previous value to the new one; jumps straight there with reduced motion.
function useAnimated(target, duration = 700) {
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (motionReduced()) { value.setValue(target); return; }
    Animated.timing(value, { toValue: target, duration, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [target]);
  return value;
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPolyline = Animated.createAnimatedComponent(Polyline);

export function Ring({ size, stroke, value, goal, color, children, label, onPress }) {
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const ratio = goal ? Math.min(1, Math.max(0, (value ?? 0) / goal)) : 0;
  const progress = useAnimated(ratio, 900);
  const offset = progress.interpolate({ inputRange: [0, 1], outputRange: [circumference, 0] });
  const body = <View style={{ width: size, height: size }} accessible accessibilityRole="progressbar" accessibilityLabel={label}
    accessibilityValue={goal ? { min: 0, max: Math.round(goal), now: Math.round(value ?? 0) } : undefined}>
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.elevated} strokeWidth={stroke} fill="none" />
      <AnimatedCircle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
        strokeDasharray={`${circumference} ${circumference}`} strokeDashoffset={offset} opacity={ratio > 0 ? 1 : 0}
        transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    </Svg>
    <View style={[StyleSheet.absoluteFill, styles.center]}>{children}</View>
  </View>;
  return onPress ? <Pressable onPress={onPress} hitSlop={4}>{body}</Pressable> : body;
}

// Horizontal bar that grows to its share of the goal.
export function Bar({ value, goal, color, label }) {
  const ratio = goal ? Math.max(0, Math.min(1, (value ?? 0) / goal)) : 0;
  const grow = useAnimated(ratio);
  return <View style={styles.track} accessibilityRole="progressbar" accessibilityLabel={label}
    accessibilityValue={goal ? { min: 0, max: Math.round(goal), now: Math.round(value ?? 0) } : undefined}>
    <Animated.View style={[styles.fill, { backgroundColor: color, width: grow.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
  </View>;
}

const length = (points) => points.slice(1).reduce((sum, [x, y], index) => sum + Math.hypot(x - points[index][0], y - points[index][1]), 0);

// A single trend line. Tap or drag to read a daily value.
export function WeightChart({ points, goal, height = 168, unit = 'lb', reading = 'weigh-in', what = 'Weight', onSelect, raw = false }) {
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(null);
  const lastSelection = useRef(null);
  const draw = useAnimated(1, 800);
  const layout = useMemo(() => {
    if (points.length < 2 || width < 90) return null;
    const values = points.map((point) => point.trend);
    const low = Math.min(...values);
    const high = Math.max(...values);
    const pad = Math.max(0.8, (high - low) * 0.15);
    const min = Math.floor(low - pad);
    const max = Math.ceil(high + pad);
    const start = Date.parse(points[0].day);
    const span = Math.max(1, Date.parse(points.at(-1).day) - start);
    const edge = width - 42;
    const x = (day) => 6 + ((Date.parse(day) - start) / span) * (edge - 6);
    const y = (value) => 12 + (1 - (value - min) / (max - min)) * (height - 24);
    const trend = points.map((point) => [x(point.day), y(point.trend)]);
    return { min, max, edge, x, y, trend, total: length(trend) };
  }, [points, width, height]);
  const pick = (index) => {
    const point = points[index];
    const key = point?.start ?? point?.day;
    if (!point || lastSelection.current === key) return;
    lastSelection.current = key;
    setActive(point);
    onSelect?.(point);
    Haptics.selectionAsync().catch(() => {});
  };
  const pickAt = (x) => {
    if (!layout) return;
    const index = points.reduce((best, point, candidate) =>
      Math.abs(layout.x(point.day) - x) < Math.abs(layout.x(points[best].day) - x) ? candidate : best, 0);
    pick(index);
  };
  const responder = PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 5 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
    onPanResponderGrant: (event) => pickAt(event.nativeEvent.locationX),
    onPanResponderMove: (event) => pickAt(event.nativeEvent.locationX),
    onPanResponderTerminationRequest: () => true,
  });
  if (points.length < 2) return <T variant="caption">{points.length ? 'A chart appears after two days of readings.' : 'No readings in this date range.'}</T>;
  const selected = points.find((point) => point.start === active?.start) ?? points.at(-1);
  const coordinates = layout?.trend.map((point) => point.join(',')).join(' ');
  const goalInside = layout && goal != null && goal >= layout.min && goal <= layout.max;
  return <View>
    <Row style={styles.chartReadout}>
      <T variant="number">{selected.trend.toFixed(1)} {unit}</T>
      <T variant="caption" style={ui.grow}>{shortDay(selected.day)} · {raw ? selected.source : `${selected.value.toFixed(1)} ${unit} ${reading}`}</T>
    </Row>
    <Pressable onLayout={(event) => setWidth(event.nativeEvent.layout.width)} {...responder.panHandlers}
      onPress={(event) => pickAt(event.nativeEvent.locationX)} accessible accessibilityRole="adjustable"
      accessibilityLabel={`${what} chart`} accessibilityHint="Swipe up or down to move between readings"
      accessibilityValue={{ text: `${shortDay(selected.day)}, ${selected.trend.toFixed(1)} ${unit}` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => pick(Math.max(0, Math.min(points.length - 1,
        points.indexOf(selected) + (event.nativeEvent.actionName === 'increment' ? 1 : -1))))}>
      {layout ? <Svg width={width} height={height} pointerEvents="none" accessible={false}>
        <Defs><LinearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colors.accent} stopOpacity="0.2" />
          <Stop offset="1" stopColor={colors.accent} stopOpacity="0.02" />
        </LinearGradient></Defs>
        {[layout.max, (layout.min + layout.max) / 2, layout.min].map((tick) => <React.Fragment key={tick}>
          <Line x1={0} x2={layout.edge} y1={layout.y(tick)} y2={layout.y(tick)} stroke={colors.border} strokeWidth={1} />
          <SvgText x={width - 2} y={layout.y(tick) + 3} textAnchor="end" fontSize={11} fill={colors.secondary}>{tick}</SvgText>
        </React.Fragment>)}
        {goalInside ? <Line x1={0} x2={layout.edge} y1={layout.y(goal)} y2={layout.y(goal)} stroke={colors.accent} strokeOpacity={0.65} strokeDasharray="4 4" /> : null}
        <Polygon points={`${layout.trend[0][0]},${height - 12} ${coordinates} ${layout.trend.at(-1)[0]},${height - 12}`} fill="url(#trendFill)" />
        <AnimatedPolyline points={coordinates} fill="none" stroke={colors.accent} strokeWidth={2.5}
          strokeLinejoin="round" strokeLinecap="round" strokeDasharray={layout.total ? `${layout.total} ${layout.total}` : undefined}
          strokeDashoffset={draw.interpolate({ inputRange: [0, 1], outputRange: [layout.total, 0] })} />
        <Line x1={layout.x(selected.day)} x2={layout.x(selected.day)} y1={8} y2={height - 10} stroke={colors.text} strokeOpacity={0.4} />
        <Circle cx={layout.x(selected.day)} cy={layout.y(selected.trend)} r={5} fill={colors.accent} stroke={colors.background} strokeWidth={2} />
      </Svg> : <View style={{ height }} />}
    </Pressable>
    <Row style={styles.axis}>
      <T variant="caption" style={ui.grow}>{shortDay(points[0].day)}</T>
      <T variant="caption">{shortDay(points.at(-1).day)}</T>
    </Row>
  </View>;
}

function AnimatedBar({ ratio, color, selected }) {
  const grow = useAnimated(ratio, 650);
  return <Animated.View style={[styles.calorieBar, { backgroundColor: color, opacity: selected === false ? 0.45 : 1,
    height: grow.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />;
}

// One week at a time keeps individual bars readable across long ranges.
export function NutritionBars({ perDay, goal, nutrient = 'kcal' }) {
  const [page, setPage] = useState(0);
  const [active, setActive] = useState(null);
  const end = perDay.length - page * 7;
  const days = perDay.slice(Math.max(0, end - 7), end);
  const selected = days.find((item) => item.day === active) ?? days.at(-1);
  const max = perDay.reduce((highest, item) => Math.max(highest, item.totals[nutrient].value ?? 0), Math.max(goal ?? 0, 1));
  const summary = (item) => {
    const total = item?.totals[nutrient];
    if (!item?.count) return 'Nothing logged';
    if (total.value == null) return 'No value logged';
    return `${number(total.value)} ${units[nutrient]}${total.missing ? ' · Partial' : ''}`;
  };
  if (!days.length) return null;
  return <View style={styles.bars}>
    <Row>
      <IconButton icon="chevron-back" label="Earlier days" onPress={() => setPage(page + 1)} disabled={end <= 7} />
      <T variant="caption" style={[ui.grow, ui.center]}>{shortDay(days[0].day)} – {shortDay(days.at(-1).day)}</T>
      <IconButton icon="chevron-forward" label="Later days" onPress={() => setPage(page - 1)} disabled={!page} />
    </Row>
    <T variant="caption" accessibilityLiveRegion="polite">{shortDay(selected.day)} · {summary(selected)}</T>
    <View style={styles.barRow}>
      {days.map((item) => <Pressable key={item.day} style={styles.barColumn} onPress={() => {
        setActive(item.day);
        Haptics.selectionAsync().catch(() => {});
      }} accessibilityRole="button" accessibilityState={{ selected: selected.day === item.day }}
        accessibilityLabel={`${shortDay(item.day)}, ${summary(item)}`}>
        <View style={styles.barTrack} pointerEvents="none">
          {goal ? <View style={[styles.goalLine, { bottom: `${(goal / max) * 100}%` }]} /> : null}
          <AnimatedBar ratio={(item.totals[nutrient].value ?? 0) / max}
            color={item.totals[nutrient].missing ? colors.review : colors.accent}
            selected={selected.day === item.day} />
        </View>
        <T variant="caption" color={selected.day === item.day ? colors.text : colors.secondary}>{weekday(item.day)}</T>
      </Pressable>)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ['tabular-nums'] },
  center: { alignItems: 'center', justifyContent: 'center' },
  badge: { alignItems: 'center', justifyContent: 'center' },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.elevated, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.pill },
  chartReadout: { minHeight: 36, flexWrap: 'wrap' },
  axis: { marginTop: 4 },
  bars: { gap: space.xs },
  barRow: { flexDirection: 'row', height: 140, gap: space.xs, alignItems: 'flex-end' },
  barColumn: { flex: 1, alignItems: 'center', gap: 4, height: '100%' },
  barTrack: { flex: 1, width: '70%', justifyContent: 'flex-end', borderRadius: 6, backgroundColor: 'rgba(240, 246, 238, 0.04)', overflow: 'hidden' },
  calorieBar: { width: '100%', borderRadius: 6 },
  goalLine: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: colors.text, opacity: 0.45, zIndex: 1 },
});
