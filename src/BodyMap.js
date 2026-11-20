// Muscle and fat by body part, shown the way the Arboleaf app's In-depth Report shows them: a silhouette with
// each part called out around it (rating, pounds, % compared to normal, % of body weight) and lines to the body.
// Values are the report's own; when a report didn't print a rating it's left out, and % of body is worked out
// from the scan's weight only when the report didn't give it.
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Polyline, Stop, Text as SvgText } from 'react-native-svg';
import { colors, space } from './theme';
import { Row, T } from './ui';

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
  { key: 'leftArm', name: ['Left Upper', 'Extremity'], side: 'left', row: 'arms' },
  { key: 'rightArm', name: ['Right Upper', 'Extremity'], side: 'right', row: 'arms' },
  { key: 'trunk', name: ['Trunk'], side: 'left', row: 'trunk' },
  { key: 'leftLeg', name: ['Left Lower', 'Extremity'], side: 'left', row: 'legs' },
  { key: 'rightLeg', name: ['Right Lower', 'Extremity'], side: 'right', row: 'legs' },
];
const SHOULDER = 104; // where the arm lines meet the body
const SHIN = 392; // where the leg lines run across

const tones = {
  muscle: { amount: '#7C8CF8', share: '#C4A8F7', amountLabel: 'Muscle mass', shareLabel: 'Muscle %' },
  fat: { amount: '#F0B27A', share: '#EEDD5C', amountLabel: 'Fat mass', shareLabel: 'Body fat' },
};
const compared = '#4FD8C4';
const statusTone = { Normal: '#4CC764', High: '#E5B53C', Low: '#5DA4F2' };
const pct = (value) => `${Number(value).toFixed(1)}%`;

function Dot({ color, square }) {
  return <View style={[styles.dot, square && styles.square, { backgroundColor: color }]} />;
}

function Callout({ part, kind, pounds, info, weight, top, onSize }) {
  const tone = tones[kind];
  const share = info?.share ?? (pounds != null && weight ? Math.round((pounds / weight) * 1000) / 10 : null);
  const right = part.side === 'right';
  const amount = <Row key="amount" style={styles.item}><Dot color={tone.amount} /><T variant="caption" style={styles.value}>{`${pounds}lb`}</T></Row>;
  const normal = info?.normal != null
    ? <Row key="normal" style={styles.item}><Dot color={compared} square /><T variant="caption" style={styles.value}>{pct(info.normal)}</T></Row> : null;
  const said = [part.name.join(' '), info?.status, `${pounds} pounds of ${kind}`,
    info?.normal != null ? `${pct(info.normal)} of normal` : null, share != null ? `${pct(share)} of body weight` : null].filter(Boolean).join(', ');
  return <View accessible accessibilityLabel={said} onLayout={(event) => onSize(part.key, event.nativeEvent.layout)}
    style={[styles.callout, { top }, right ? styles.right : styles.left]}>
    {part.name.map((line) => <T key={line} style={[styles.name, right && styles.alignRight]}>{line}</T>)}
    {info?.status ? <T variant="caption" weight="semibold" color={statusTone[info.status]} style={right && styles.alignRight}>{info.status}</T> : null}
    <Row style={[styles.items, right && styles.itemsRight]}>{right ? [normal, amount] : [amount, normal]}</Row>
    {share != null ? <Row style={[styles.items, right && styles.itemsRight]}>
      <Row style={styles.item}><Dot color={tone.share} /><T variant="caption" style={styles.value}>{pct(share)}</T></Row>
    </Row> : null}
  </View>;
}

function Section({ title, kind, pounds, info, weight }) {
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
          <Polyline points={line.points} fill="none" stroke={colors.secondary} strokeOpacity={0.45} strokeWidth={1} />
          <Circle cx={line.ax} cy={line.ay} r={2.5} fill={colors.secondary} fillOpacity={0.6} />
        </React.Fragment>)}
      </Svg> : null}
      {parts.map((part) => <Callout key={part.key} part={part} kind={kind} pounds={pounds[part.key]} info={info?.[part.key]}
        weight={weight} top={tops[part.row]} onSize={onSize} />)}
    </View>
    <View style={styles.legend}>
      <Row style={styles.legendRow}>
        <Row style={styles.item}><Dot color={tone.amount} /><T variant="caption">{tone.amountLabel}</T></Row>
        <Row style={styles.item}><Dot color={compared} square /><T variant="caption">Compared to normal</T></Row>
      </Row>
      <Row style={styles.item}><Dot color={tone.share} /><T variant="caption">{tone.shareLabel}</T></Row>
    </View>
  </View>;
}

export function BodyMap({ latest }) {
  return <View style={styles.wrap}>
    {latest.segmentMuscle ? <Section title="Muscle balance" kind="muscle" pounds={latest.segmentMuscle}
      info={latest.segmentMuscleInfo} weight={latest.weight} /> : null}
    {latest.segmentFat ? <Section title="Segmental fat analysis" kind="fat" pounds={latest.segmentFat}
      info={latest.segmentFatInfo} weight={latest.weight} /> : null}
  </View>;
}

const styles = StyleSheet.create({
  wrap: { gap: space.lg },
  section: { gap: space.sm },
  header: { alignItems: 'center', gap: space.sm },
  bar: { width: 4, height: 20, borderRadius: 2, backgroundColor: '#4CC764' },
  callout: { position: 'absolute', maxWidth: '44%', gap: 2 },
  left: { left: 0, alignItems: 'flex-start' },
  right: { right: 0, alignItems: 'flex-end' },
  name: { fontSize: 15, lineHeight: 19 },
  alignRight: { textAlign: 'right' },
  items: { flexWrap: 'wrap', columnGap: space.sm, rowGap: 2 },
  itemsRight: { justifyContent: 'flex-end' },
  item: { alignItems: 'center', gap: 5 },
  value: { fontVariant: ['tabular-nums'], color: colors.secondary },
  dot: { width: 10, height: 10, borderRadius: 5 },
  square: { borderRadius: 1 },
  legend: { gap: 6 },
  legendRow: { gap: space.md, flexWrap: 'wrap' },
});
