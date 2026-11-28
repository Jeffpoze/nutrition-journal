// Muscle and fat by body part. A callout selects the region and reveals its detailed measurements.
// Values are the report's own; when a report didn't print a rating it's left out, and % of body is worked out
// from the scan's weight only when the report didn't give it.
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Polyline, Stop, Text as SvgText } from 'react-native-svg';
import { colors, space } from './theme';
import { Press, Row, Segmented, T } from './ui';

const VB_W = 200;
const VB_H = 440;
const mirror = (d) => d.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_, x, y) => `${VB_W - Number(x)} ${y}`);
// Half a standing figure, arms slightly out; the other half is its mirror image.
const half = 'M100 8 C86 8 78 20 78 36 C78 50 83 59 90 64 L90 74 C84 78 72 80 63 83 C52 87 47 97 46 110 L41 160 '
  + 'C39 176 37 190 35 204 C33 214 31 222 31 230 C29 242 31 252 36 252 C41 252 42 242 42 234 L47 204 '
  + 'C50 190 53 172 55 156 L58 128 C59 150 57 172 59 192 C60 204 58 214 58 226 C57 262 61 302 65 342 '
  + 'C67 372 68 394 68 410 C63 420 61 428 69 431 L90 431 C93 421 92 410 91 400 C91 360 93 300 96 252 L100 244 Z';
const figure = [half, mirror(half)];

// Where each part's line meets the body, in the figure's own coordinates.
// Legs are met straight across, wherever along the shin the line runs.
const anchors = { leftArm: [60, 104], rightArm: [140, 104], trunk: [100, 150], leftLeg: [80, 330], rightLeg: [120, 330] };
const across = { leftLeg: [300, 410], rightLeg: [300, 410] };
// The person's left is on the viewer's left, as in the Arboleaf app.
const layout = [
  { key: 'leftArm', name: 'Left arm', side: 'left', row: 'arms' },
  { key: 'rightArm', name: 'Right arm', side: 'right', row: 'arms' },
  { key: 'trunk', name: 'Trunk', side: 'left', row: 'trunk' },
  { key: 'leftLeg', name: 'Left leg', side: 'left', row: 'legs' },
  { key: 'rightLeg', name: 'Right leg', side: 'right', row: 'legs' },
];
const SHOULDER = 104; // where the arm lines meet the body
const SHIN = 392; // where the leg lines run across

const tones = {
  muscle: '#7C8CF8',
  fat: '#F0B27A',
};
const statusTone = { Normal: '#4CC764', High: '#E5B53C', Low: '#5DA4F2' };
const pct = (value) => `${Number(value).toFixed(1)}%`;

function Callout({ part, kind, pounds, share, top, onSize, active, onSelect }) {
  const right = part.side === 'right';
  return <View onLayout={(event) => onSize(part.key, event.nativeEvent.layout)}
    style={[styles.callout, { top }, right ? styles.right : styles.left]}>
    <Press label={`${part.name}, ${pounds} pounds of ${kind}${share == null ? '' : `, ${pct(share)} of body weight`}`} selected={active} onPress={onSelect}
      style={[styles.region, active && styles.activeRegion]}>
      <T weight="semibold" style={right && styles.alignRight}>{part.name}</T>
      <T variant="caption" style={right && styles.alignRight}>{pounds} lb</T>
      {share == null ? null : <T variant="caption" weight="semibold" color={tones[kind]}
        style={right && styles.alignRight}>{pct(share)}</T>}
    </Press>
  </View>;
}

function Section({ title, kind, pounds, info, weight, previous }) {
  const [region, setRegion] = useState('trunk');
  const [width, setWidth] = useState(0);
  const [sizes, setSizes] = useState({});
  const onSize = (key, size) => setSizes((current) => (current[key]?.y === size.y && current[key]?.height === size.height
    && current[key]?.x === size.x && current[key]?.width === size.width ? current : { ...current, [key]: size }));
  const figW = Math.min(width * 0.46, 180);
  const scale = figW / VB_W;
  // Laid out from the callouts' measured heights, like the app: shoulders just under the arm callouts, the trunk
  // callout below those, and the leg lines running across the shins.
  const tallest = (row) => Math.max(0, ...layout.filter((part) => part.row === row).map((part) => sizes[part.key]?.height ?? 0));
  const armsBottom = tallest('arms') || 96;
  const figTop = Math.max(0, armsBottom + 26 - SHOULDER * scale);
  const tops = { arms: 0, trunk: armsBottom + 48 };
  const trunkLine = tops.trunk + (tallest('trunk') || 96) + 22;
  tops.legs = Math.max(trunkLine + 16, figTop + SHIN * scale - 20 - (tallest('legs') || 110));
  const height = Math.max(figTop + VB_H * scale + 6, tops.legs + (tallest('legs') || 110) + 28);
  const figLeft = (width - figW) / 2;
  const at = ([x, y]) => [figLeft + x * scale, figTop + y * scale];
  const parts = layout.filter((part) => pounds?.[part.key] != null);
  const tone = tones[kind];
  const selected = parts.find((part) => part.key === region) ?? parts[0];
  const comparison = selected ? previous?.[selected.key] : null;
  const detail = selected ? info?.[selected.key] : null;
  const shareOf = (key) => info?.[key]?.share ?? (weight > 0 ? (pounds[key] / weight) * 100 : null);
  const share = selected ? shareOf(selected.key) : null;

  // Each line leaves just under its callout, steps in, runs across and ends on the body, like the app's.
  const lines = parts.map((part) => {
    const box = sizes[part.key];
    if (!box || !width) return null;
    const right = part.side === 'right';
    const startX = right ? box.x + box.width - 16 : box.x + 16;
    const y = box.y + box.height + 6;
    const run = y + 14;
    let [ax, ay] = at(anchors[part.key]);
    if (across[part.key]) {
      const [low, high] = across[part.key].map((value) => figTop + value * scale);
      ay = Math.min(Math.max(run, low), high);
    }
    const elbowX = right ? startX - 14 : startX + 14;
    const beforeBody = Math.abs(ay - run) < 2 ? ax : ax + (right ? 26 : -26);
    const points = [[startX, y], [elbowX, run], [beforeBody, run], [ax, ay]];
    return { key: part.key, points: points.map((point) => point.join(',')).join(' '), ax, ay };
  }).filter(Boolean);

  const marks = [['L', 84, 108], ['R', 116, 108], ['L', 80, 372], ['R', 120, 372]].map(([letter, x, y]) => [letter, ...at([x, y])]);

  return <View style={styles.section}>
    <Row style={styles.header}><View style={styles.bar} /><T weight="semibold">{title}</T></Row>
    {kind === 'fat' ? <T variant="caption">Each percentage is that region’s fat as a share of body weight.</T> : null}
    <View style={{ height }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {width ? <Svg width={width} height={height} style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Defs>
          <LinearGradient id={`body-${kind}`} x1="0" y1="0" x2="0" y2={height} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={colors.text} stopOpacity="0.16" />
            <Stop offset="1" stopColor={colors.text} stopOpacity="0.09" />
          </LinearGradient>
        </Defs>
        {figure.map((d) => <Path key={d} d={d} fill={`url(#body-${kind})`} transform={`translate(${figLeft} ${figTop}) scale(${scale})`} />)}
        {marks.map(([letter, x, y]) => <SvgText key={`${letter}${y}`} x={x} y={y} fill={colors.secondary} fontSize={20}
          fontWeight="500" textAnchor="middle">{letter}</SvgText>)}
        {lines.map((line) => <React.Fragment key={line.key}>
          <Polyline points={line.points} fill="none" stroke={line.key === selected?.key ? tone : colors.secondary} strokeOpacity={line.key === selected?.key ? 1 : 0.45} strokeWidth={1} />
          <Circle cx={line.ax} cy={line.ay} r={line.key === selected?.key ? 5 : 2.5} fill={line.key === selected?.key ? tone : colors.secondary} />
        </React.Fragment>)}
      </Svg> : null}
      {parts.map((part) => <Callout key={part.key} part={part} kind={kind} pounds={pounds[part.key]} share={kind === 'fat' ? shareOf(part.key) : null} top={tops[part.row]} onSize={onSize} active={part.key === selected?.key} onSelect={() => setRegion(part.key)} />)}
    </View>
    {selected ? <View style={styles.regionDetail} accessibilityLiveRegion="polite">
      <Row>
        <T variant="number" style={{ flex: 1 }}>{selected.name} · {pounds[selected.key]} lb</T>
        {detail?.status ? <T variant="caption" color={statusTone[detail.status]}>{detail.status}</T> : null}
      </Row>
      {comparison != null ? <T variant="caption">{`${pounds[selected.key] - comparison > 0 ? '+' : ''}${(pounds[selected.key] - comparison).toFixed(1)} lb vs previous scan`}</T> : null}
      {detail?.normal != null ? <T variant="caption">{pct(detail.normal)} of report reference</T> : null}
      {share != null ? <T variant="caption">{pct(share)} of body weight</T> : null}
    </View> : null}

  </View>;
}

export function BodyMap({ latest, previous }) {
  const [kind, setKind] = useState('fat');
  const hasBoth = latest.segmentMuscle && latest.segmentFat;
  const muscle = kind === 'muscle' ? Boolean(latest.segmentMuscle) : !latest.segmentFat;
  return <View style={styles.wrap}>
    {hasBoth ? <Segmented label="Body map measurement" value={kind} onChange={setKind}
      options={[{ value: 'muscle', label: 'Muscle' }, { value: 'fat', label: 'Fat' }]} /> : null}
    {muscle ? <Section title="Muscle balance" kind="muscle" pounds={latest.segmentMuscle}
      info={latest.segmentMuscleInfo} weight={latest.weight} previous={previous?.segmentMuscle} />
      : <Section title="Segmental fat analysis" kind="fat" pounds={latest.segmentFat}
        info={latest.segmentFatInfo} weight={latest.weight} previous={previous?.segmentFat} />}
  </View>;
}

const styles = StyleSheet.create({
  wrap: { gap: space.md },
  region: { minHeight: 44, padding: space.xs, borderRadius: 8 },
  activeRegion: { backgroundColor: colors.elevated },
  regionDetail: { padding: space.sm, borderRadius: 12, backgroundColor: colors.elevated, gap: space.xs },
  section: { gap: space.sm },
  header: { alignItems: 'center', gap: space.sm },
  bar: { width: 4, height: 20, borderRadius: 2, backgroundColor: '#4CC764' },
  callout: { position: 'absolute', maxWidth: '44%', gap: 2 },
  left: { left: 0, alignItems: 'flex-start' },
  right: { right: 0, alignItems: 'flex-end' },
  alignRight: { textAlign: 'right' },
});
