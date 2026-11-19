// An interactive front-view body: arms, trunk and legs coloured by how muscle or fat changed since the previous
// scan. Tap a part (or its chip below, for VoiceOver) to see its muscle and fat with the change.
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { colors, radius, space } from './theme';
import { Chip, Row, Segmented, T, styles as ui } from './ui';
import { segments } from './scans';
import { shortDay } from './format';

// The person's left side is drawn on the viewer's left, as in the Arboleaf report.
const shapes = {
  leftArm: 'M62 92 C50 96 44 110 41 128 L32 196 C31 204 41 207 44 199 L60 140 L66 112 Z',
  rightArm: 'M158 92 C170 96 176 110 179 128 L188 196 C189 204 179 207 176 199 L160 140 L154 112 Z',
  trunk: 'M70 84 C80 78 140 78 150 84 C158 90 160 104 158 122 L152 176 C150 190 146 200 140 204 L80 204 C74 200 70 190 68 176 L62 122 C60 104 62 90 70 84 Z',
  leftLeg: 'M80 208 L108 208 L106 292 L102 352 C101 360 88 360 87 352 L80 292 Z',
  rightLeg: 'M112 208 L140 208 L140 292 L133 352 C132 360 119 360 118 352 L114 292 Z',
};
const labelAt = { leftArm: [22, 150], rightArm: [198, 150], trunk: [110, 150], leftLeg: [72, 300], rightLeg: [148, 300] };

const delta = (current, previous) => (current == null || previous == null ? null : Math.round((current - previous) * 10) / 10);
const signed = (value) => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${Math.abs(value).toFixed(1)} lb`;

// Muscle going up and fat going down are good; the colour says which way it moved, the text says how much.
function tone(kind, change) {
  if (change == null || Math.abs(change) < 0.1) return colors.elevated;
  const good = kind === 'muscle' ? change > 0 : change < 0;
  return good ? colors.accent : colors.review;
}

export function BodyMap({ latest, previous }) {
  const [kind, setKind] = useState(latest.segmentMuscle ? 'muscle' : 'fat');
  const [selected, setSelected] = useState('trunk');
  const field = kind === 'muscle' ? 'segmentMuscle' : 'segmentFat';
  const values = latest[field] ?? {};
  const before = previous?.[field] ?? {};
  const pick = (key) => { setSelected(key); Haptics.selectionAsync().catch(() => {}); };
  const part = segments.find((segment) => segment.key === selected);
  const muscle = latest.segmentMuscle?.[selected];
  const fat = latest.segmentFat?.[selected];
  const muscleChange = delta(muscle, previous?.segmentMuscle?.[selected]);
  const fatChange = delta(fat, previous?.segmentFat?.[selected]);

  return <View style={styles.wrap}>
    <Segmented label="Body map shows" value={kind} onChange={setKind}
      options={[{ value: 'muscle', label: 'Muscle' }, { value: 'fat', label: 'Fat' }]} />
    <View style={styles.figure}>
      <Svg width={220} height={370} viewBox="0 0 220 370" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Circle cx={110} cy={48} r={26} fill={colors.elevated} />
        {segments.map(({ key }) => {
          const change = delta(values[key], before[key]);
          const active = key === selected;
          return <G key={key} onPress={() => pick(key)}>
            <Path d={shapes[key]} fill={tone(kind, change)} fillOpacity={change == null ? 1 : 0.85}
              stroke={active ? colors.text : colors.border} strokeWidth={active ? 3 : 1} />
            {values[key] != null ? <SvgText x={labelAt[key][0]} y={labelAt[key][1]} fill={active ? colors.text : colors.secondary}
              fontSize={13} fontWeight="600" textAnchor="middle">{values[key]}</SvgText> : null}
          </G>;
        })}
        <SvgText x={34} y={60} fill={colors.secondary} fontSize={12} textAnchor="middle">L</SvgText>
        <SvgText x={186} y={60} fill={colors.secondary} fontSize={12} textAnchor="middle">R</SvgText>
      </Svg>
    </View>
    <Row style={styles.chips}>
      {segments.map((segment) => <Chip key={segment.key} selected={segment.key === selected} onPress={() => pick(segment.key)}
        label={`${segment.label}: ${values[segment.key] ?? 'no value'} pounds of ${kind}`}>{segment.label.replace('Left ', 'L ').replace('Right ', 'R ')}</Chip>)}
    </Row>
    <View style={styles.detail} accessibilityLiveRegion="polite">
      <T weight="semibold">{part.label}</T>
      <Row>
        <View style={ui.grow}>
          <T variant="caption">Muscle</T>
          <T weight="semibold" style={styles.tabular}>{muscle == null ? '—' : `${muscle} lb`}</T>
          {muscleChange != null ? <T variant="caption" color={tone('muscle', muscleChange) === colors.elevated ? colors.secondary : tone('muscle', muscleChange)}>
            {`${signed(muscleChange)} since ${shortDay(previous.day)}`}</T> : null}
        </View>
        <View style={ui.grow}>
          <T variant="caption">Fat</T>
          <T weight="semibold" style={styles.tabular}>{fat == null ? '—' : `${fat} lb`}</T>
          {fatChange != null ? <T variant="caption" color={tone('fat', fatChange) === colors.elevated ? colors.secondary : tone('fat', fatChange)}>
            {`${signed(fatChange)} since ${shortDay(previous.day)}`}</T> : null}
        </View>
      </Row>
      {!previous ? <T variant="caption">Colours show the change once you have a second scan: green is better, amber is worse.</T> : null}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  figure: { alignItems: 'center' },
  chips: { flexWrap: 'wrap', justifyContent: 'center' },
  detail: { gap: space.xs, padding: space.sm + 4, borderRadius: radius.control, backgroundColor: colors.elevated },
  tabular: { fontVariant: ['tabular-nums'] },
});
