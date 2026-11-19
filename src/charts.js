// Shared visuals: nutrient icons, animated rings, an interactive weight chart and tappable calorie bars.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, space } from './theme';
import { motionReduced, Row, T, styles as ui } from './ui';
import { number, shortDay, weekday } from './format';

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

// Weight over time: dots for daily weigh-ins, a line for the trend. Drag to read any day.
export function WeightChart({ points, goal, height = 168, unit = 'lb', reading = 'weigh-in', what = 'Weight' }) {
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(null);
  const draw = useAnimated(1, 1000);
  const layout = useMemo(() => {
    if (points.length < 2 || !width) return null;
    const values = points.flatMap((point) => [point.value, point.trend]);
    // The scale follows the data so changes stay visible; a far-away goal is noted instead of squashing the chart.
    let min = Math.min(...values);
    let max = Math.max(...values);
    const pad = Math.max(0.8, (max - min) * 0.15);
    min = Math.floor(min - pad);
    max = Math.ceil(max + pad);
    const goalInside = goal != null && goal >= min && goal <= max;
    const first = new Date(points[0].day + 'T12:00:00Z').getTime();
    const span = Math.max(1, new Date(points[points.length - 1].day + 'T12:00:00Z').getTime() - first);
    const x = (day) => 12 + ((new Date(day + 'T12:00:00Z').getTime() - first) / span) * (width - 24);
    const y = (value) => 10 + (1 - (value - min) / (max - min)) * (height - 20);
    const trend = points.map((point) => [x(point.day), y(point.trend)]);
    return { min, max, goalInside, x, y, trend, total: length(trend) };
  }, [points, goal, width]);

  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    // Let the page take over for vertical scrolls.
    onPanResponderTerminationRequest: () => true,
    onPanResponderGrant: (event) => pick(event.nativeEvent.locationX),
    onPanResponderMove: (event) => pick(event.nativeEvent.locationX),
    onPanResponderRelease: () => setTimeout(() => setActive(null), 1800),
  }), [layout]);

  function pick(touchX) {
    if (!layout) return;
    let best = 0;
    points.forEach((point, index) => {
      if (Math.abs(layout.x(point.day) - touchX) < Math.abs(layout.x(points[best].day) - touchX)) best = index;
    });
    setActive((previous) => {
      if (previous !== best) Haptics.selectionAsync().catch(() => {});
      return best;
    });
  }

  if (points.length < 2) return <T variant="caption">The chart appears after two days of readings.</T>;
  const selected = active != null ? points[active] : null;
  return <View>
    <View style={styles.tooltip}>
      {selected ? <T variant="caption" style={styles.tabular}>
        <T variant="caption" weight="semibold" color={colors.text}>{shortDay(selected.day)}</T>
        {`  ${reading} ${selected.value.toFixed(1)} ${unit} · trend ${selected.trend.toFixed(1)} ${unit} · ${selected.source}`}
      </T> : <T variant="caption">Drag across the chart to read any day.</T>}
    </View>
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} {...responder.panHandlers} accessibilityRole="adjustable"
      accessibilityLabel={`${what} chart, ${points.length} days, latest trend ${points[points.length - 1].trend.toFixed(1)} ${unit}`}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => setActive((index) => Math.max(0, Math.min(points.length - 1,
        (index ?? points.length - 1) + (event.nativeEvent.actionName === 'increment' ? 1 : -1))))}>
      {layout ? <Svg width={width} height={height}>
        {[0.25, 0.5, 0.75].map((share) => <Line key={share} x1={0} x2={width} y1={10 + share * (height - 20)} y2={10 + share * (height - 20)}
          stroke={colors.border} strokeOpacity={0.5} strokeWidth={StyleSheet.hairlineWidth} />)}
        {layout.goalInside ? <Line x1={0} x2={width} y1={layout.y(goal)} y2={layout.y(goal)} stroke={colors.accent} strokeOpacity={0.6} strokeDasharray="5 5" /> : null}
        {points.map((point) => <Circle key={point.day} cx={layout.x(point.day)} cy={layout.y(point.value)} r={3.5} fill={colors.secondary} fillOpacity={0.55} />)}
        <AnimatedPolyline points={layout.trend.map((point) => point.join(',')).join(' ')} fill="none" stroke={colors.accent} strokeWidth={3}
          strokeLinejoin="round" strokeLinecap="round" strokeDasharray={`${layout.total} ${layout.total}`}
          strokeDashoffset={draw.interpolate({ inputRange: [0, 1], outputRange: [layout.total, 0] })} />
        {selected ? <>
          <Line x1={layout.x(selected.day)} x2={layout.x(selected.day)} y1={0} y2={height} stroke={colors.text} strokeOpacity={0.35} />
          <Circle cx={layout.x(selected.day)} cy={layout.y(selected.trend)} r={6} fill={colors.accent} stroke={colors.background} strokeWidth={2} />
          <Circle cx={layout.x(selected.day)} cy={layout.y(selected.value)} r={5} fill={colors.text} />
        </> : null}
      </Svg> : <View style={{ height }} />}
    </View>
    {layout ? <Row style={styles.axis}>
      <T variant="caption">{shortDay(points[0].day)}</T>
      <T variant="caption" style={[ui.grow, ui.center]}>{layout.min}–{layout.max} {unit}{goal != null && !layout.goalInside ? ` · goal ${goal} ${unit} ${goal < layout.min ? 'below' : 'above'}` : ''}</T>
      <T variant="caption">{shortDay(points[points.length - 1].day)}</T>
    </Row> : null}
  </View>;
}

function AnimatedBar({ ratio, color, selected }) {
  const grow = useAnimated(ratio, 650);
  return <Animated.View style={[styles.calorieBar, { backgroundColor: color, opacity: selected === false ? 0.45 : 1,
    height: grow.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />;
}

// Calories per day; tap a bar to see that day's totals.
export function CalorieBars({ perDay, goal }) {
  const [active, setActive] = useState(null);
  const max = Math.max(goal ?? 0, ...perDay.map((item) => item.totals.kcal.value ?? 0), 1);
  const selected = active != null ? perDay[active] : null;
  return <View style={styles.bars}>
    <View style={styles.tooltip}>
      {selected ? <T variant="caption" style={styles.tabular}>
        <T variant="caption" weight="semibold" color={colors.text}>{shortDay(selected.day)}</T>
        {selected.count ? `  ${number(selected.totals.kcal.value)} kcal · ${number(selected.totals.protein.value)} g protein · ${number(selected.totals.fiber.value)} g fiber${selected.totals.kcal.missing ? ' · partial' : ''}`
          : '  nothing logged'}
      </T> : <T variant="caption">Tap a day for its totals.</T>}
    </View>
    <View style={styles.barRow}>
      {perDay.map((item, index) => {
        const partial = item.totals.kcal.missing > 0;
        return <Pressable key={item.day} style={styles.barColumn} onPress={() => setActive(active === index ? null : index)}
          accessibilityRole="button" accessibilityLabel={`${shortDay(item.day)}, ${item.count ? number(item.totals.kcal.value) + ' calories' : 'nothing logged'}`}>
          <View style={styles.barTrack}>
            {goal ? <View style={[styles.goalLine, { bottom: `${(goal / max) * 100}%` }]} /> : null}
            <AnimatedBar ratio={(item.totals.kcal.value ?? 0) / max} color={partial ? colors.review : colors.accent}
              selected={active == null ? undefined : active === index} />
          </View>
          <T variant="caption" color={active === index ? colors.text : item.count ? colors.secondary : colors.border}>{weekday(item.day)}</T>
        </Pressable>;
      })}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ['tabular-nums'] },
  center: { alignItems: 'center', justifyContent: 'center' },
  badge: { alignItems: 'center', justifyContent: 'center' },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.elevated, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.pill },
  tooltip: { minHeight: 20, justifyContent: 'center', marginBottom: space.xs },
  axis: { marginTop: 4 },
  bars: { gap: space.xs },
  barRow: { flexDirection: 'row', height: 140, gap: space.xs, alignItems: 'flex-end' },
  barColumn: { flex: 1, alignItems: 'center', gap: 4, height: '100%' },
  barTrack: { flex: 1, width: '70%', justifyContent: 'flex-end', borderRadius: 6, backgroundColor: 'rgba(240, 246, 238, 0.04)', overflow: 'hidden' },
  calorieBar: { width: '100%', borderRadius: 6 },
  goalLine: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: colors.text, opacity: 0.45, zIndex: 1 },
});
