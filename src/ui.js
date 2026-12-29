import React, { useEffect, useId, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, InputAccessoryView, Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts, radius, size, space, touch } from './theme';

let reduceMotion = false;
AccessibilityInfo.isReduceMotionEnabled?.().then((value) => { reduceMotion = value; }).catch(() => {});
AccessibilityInfo.addEventListener?.('reduceMotionChanged', (value) => { reduceMotion = value; });
export const motionReduced = () => reduceMotion;

// The same accessible, restrained entrance transition for the four main tabs.
export function MotionScreen({ cue, children, style }) {
  const value = useRef(new Animated.Value(1)).current;
  const [reduced, setReduced] = useState(motionReduced);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled?.().then((enabled) => { if (alive) setReduced(enabled); }).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduced);
    return () => { alive = false; subscription?.remove(); };
  }, []);
  useEffect(() => {
    value.stopAnimation();
    if (reduced) { value.setValue(1); return undefined; }
    value.setValue(0);
    const animation = Animated.timing(value, { toValue: 1, duration: 230, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [cue, reduced, value]);
  return <Animated.View style={[style, { opacity: value.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] }),
    transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [5, 0] }) }] }]}>{children}</Animated.View>;
}

// Text variants: hero numbers, titles, body and captions. Values outweigh labels.
export function T({ variant = 'body', color, weight, style, children, ...props }) {
  const base = variants[variant];
  return <Text {...props} maxFontSizeMultiplier={variant === 'hero' ? 1.3 : variant === 'title' ? 1.6 : 2}
    style={[base, color && { color }, weight && { fontFamily: fonts[weight] }, style]}>{children}</Text>;
}

const variants = StyleSheet.create({
  hero: { fontFamily: fonts.heavy, fontSize: size.hero, lineHeight: size.hero * 1.1, color: colors.text,
    letterSpacing: -1.2, fontVariant: ['tabular-nums'] },
  title: { fontFamily: fonts.heavy, fontSize: size.title, lineHeight: size.title * 1.25, color: colors.text, letterSpacing: -0.4 },
  body: { fontFamily: fonts.regular, fontSize: size.body, lineHeight: size.body * 1.4, color: colors.text },
  caption: { fontFamily: fonts.regular, fontSize: size.caption, lineHeight: size.caption * 1.4, color: colors.secondary },
  number: { fontFamily: fonts.semibold, fontSize: size.body, color: colors.text, fontVariant: ['tabular-nums'] },
});

// Pressable that scales to 0.96 while pressed (off with reduced motion).
export function Press({ onPress, disabled, style, children, label, hint, role = 'button', selected, haptic, ...props }) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (value) => {
    if (reduceMotion) return;
    Animated.timing(scale, { toValue: value, duration: 120, useNativeDriver: true }).start();
  };
  // Layout props go on the touch target so flex children fill their slot; visuals go on the animated view.
  const flat = StyleSheet.flatten(style) ?? {};
  const { flex, flexGrow, flexShrink, flexBasis, alignSelf, width, maxWidth, ...visual } = flat;
  const outer = { flex, flexGrow, flexShrink, flexBasis, alignSelf, width, maxWidth };
  const fills = flex != null || flexGrow != null;
  return <Pressable {...props} style={outer} onPress={onPress} disabled={disabled} accessibilityRole={role}
    accessibilityLabel={label} accessibilityHint={hint}
    accessibilityState={{ disabled: Boolean(disabled), selected: selected === undefined ? undefined : Boolean(selected) }}
    onPressIn={() => to(0.96)} onPressOut={() => to(1)} hitSlop={6}>
    <Animated.View style={[visual, fills && styles.grow, { transform: [{ scale }] }, disabled && styles.disabled]}>{children}</Animated.View>
  </Pressable>;
}

export function Button({ children, icon, kind = 'secondary', onPress, disabled, label, style, compact }) {
  const primary = kind === 'primary';
  const ghost = kind === 'ghost';
  const color = primary ? colors.background : kind === 'danger' ? colors.danger : colors.text;
  return <Press onPress={onPress} disabled={disabled} label={label}
    style={[styles.button, compact && styles.compact, primary && styles.primary, ghost && styles.ghost, style]}>
    {icon && <Ionicons name={icon} size={20} color={color} />}
    {children ? <T weight="semibold" color={color} numberOfLines={1}>{children}</T> : null}
  </Press>;
}

export function IconButton({ icon, label, onPress, disabled, tone = colors.text, filled }) {
  return <Press onPress={onPress} disabled={disabled} label={label}
    style={[styles.icon, filled && { backgroundColor: colors.elevated }]}>
    <Ionicons name={icon} size={22} color={tone} />
  </Press>;
}

export function Card({ children, style, padded = true }) {
  return <View style={[styles.card, padded && styles.padded, style]}>{children}</View>;
}

export function Chip({ children, selected, onPress, label }) {
  return <Press onPress={onPress} selected={selected} label={label ?? String(children)} role="button"
    style={[styles.chip, selected && styles.chipSelected]}>
    <T weight="semibold" color={selected ? colors.background : colors.text}>{children}</T>
  </Press>;
}

// Number pads have no return key on iPhone, so they get a Done bar.
const numeric = new Set(['number-pad', 'decimal-pad', 'numeric', 'phone-pad']);

export function Field({ label, helper, error, style, ...props }) {
  const [focused, setFocused] = useState(false);
  const accessory = 'field-' + useId().replace(/:/g, '');
  const done = Platform.OS === 'ios' && numeric.has(props.keyboardType);
  return <View style={[styles.field, style]}>
    <T variant="caption" weight="semibold">{label}</T>
    <TextInput accessibilityLabel={label} placeholderTextColor={colors.placeholder} maxFontSizeMultiplier={1.6}
      inputAccessoryViewID={done ? accessory : undefined}
      {...props}
      onFocus={(event) => { setFocused(true); props.onFocus?.(event); }}
      onBlur={(event) => { setFocused(false); props.onBlur?.(event); }}
      style={[styles.input, focused && styles.inputFocused, error && styles.inputError]} />
    {error ? <T variant="caption" color={colors.danger}>{error}</T> : helper ? <T variant="caption">{helper}</T> : null}
    {done ? <InputAccessoryView nativeID={accessory}>
      <View style={styles.accessory}>
        <Pressable onPress={Keyboard.dismiss} accessibilityRole="button" accessibilityLabel="Done" style={styles.accessoryButton}>
          <T weight="semibold" color={colors.accent}>Done</T>
        </Pressable>
      </View>
    </InputAccessoryView> : null}
  </View>;
}

export function Progress({ value, goal, color = colors.accent, label }) {
  const ratio = goal ? Math.max(0, Math.min(1, (value ?? 0) / goal)) : 0;
  const animated = useRef(new Animated.Value(ratio)).current;
  useEffect(() => {
    if (motionReduced()) { animated.setValue(ratio); return undefined; }
    const movement = Animated.timing(animated, { toValue: ratio, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    movement.start(); return () => movement.stop();
  }, [ratio, animated]);
  return <View style={styles.track} accessibilityRole="progressbar" accessibilityLabel={label}
    accessibilityValue={goal && value != null ? { min: 0, max: Math.round(goal), now: Math.round(value) } : undefined}>
    <Animated.View style={[styles.fill, { width: animated.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }), backgroundColor: color }]} />
  </View>;
}

// One line on what is empty, one on why, and one action.
export function Empty({ icon, title, body, action, onAction }) {
  return <View style={styles.empty}>
    <View style={styles.emptyIcon}><Ionicons name={icon} size={26} color={colors.accent} /></View>
    <T weight="semibold" style={styles.center}>{title}</T>
    {body ? <T variant="caption" style={styles.center}>{body}</T> : null}
    {action ? <Button kind="primary" icon="add" onPress={onAction}>{action}</Button> : null}
  </View>;
}

export function Notice({ icon = 'alert-circle-outline', tone = colors.review, children }) {
  return <View style={styles.notice} accessibilityRole="text">
    <Ionicons name={icon} size={18} color={tone} style={styles.noticeIcon} />
    <T variant="caption" color={tone} style={styles.grow}>{children}</T>
  </View>;
}

// A short-lived message with an optional action such as Undo.
export function Toast({ message, action, onAction, onHide }) {
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!message) return undefined;
    AccessibilityInfo.announceForAccessibility?.(message);
    Animated.timing(opacity, { toValue: 1, duration: reduceMotion ? 0 : 160, useNativeDriver: true }).start();
    const timer = setTimeout(onHide, action ? 7000 : 3000);
    return () => clearTimeout(timer);
  }, [message]);
  if (!message) return null;
  return <Animated.View style={[styles.toast, { opacity }]} accessibilityLiveRegion="polite">
    <T style={styles.grow} numberOfLines={2}>{message}</T>
    {action ? <Press onPress={onAction} label={action} style={styles.toastAction}>
      <T weight="semibold" color={colors.accent}>{action}</T>
    </Press> : null}
  </Animated.View>;
}

// Two to four mutually exclusive options in one rounded track.
export function Segmented({ options, value, onChange, label, compact }) {
  return <View style={styles.segmented} accessibilityRole="tablist" accessibilityLabel={label}>
    {options.map((option) => {
      const active = option.value === value;
      return <Press key={String(option.value)} role="tab" selected={active} label={option.label} onPress={() => onChange(option.value)}
        style={[styles.segment, compact && styles.compactSegment, active && styles.segmentActive]}>
        <T variant={compact ? 'caption' : 'body'} weight="semibold" color={active ? colors.text : colors.secondary}
          numberOfLines={compact ? 2 : 1} style={compact && styles.center}>{option.label}</T>
      </Press>;
    })}
  </View>;
}

export function Row({ children, style }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

export const styles = StyleSheet.create({
  grow: { flex: 1 },
  center: { textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  disabled: { opacity: 0.55 },
  button: { minHeight: touch, minWidth: touch, paddingHorizontal: space.md, borderRadius: radius.control,
    backgroundColor: colors.elevated, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  compact: { paddingHorizontal: space.sm + 4 },
  primary: { backgroundColor: colors.accent },
  ghost: { backgroundColor: 'transparent' },
  icon: { width: touch, height: touch, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: colors.surface, borderRadius: radius.card },
  padded: { padding: space.md + 4, gap: space.md },
  chip: { minHeight: 44, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: colors.elevated,
    justifyContent: 'center', marginVertical: 4 },
  chipSelected: { backgroundColor: colors.accent },
  segmented: { flexDirection: 'row', padding: 4, borderRadius: radius.control + 4, backgroundColor: 'rgba(240, 246, 238, 0.05)', gap: 4 },
  segment: { flex: 1, minHeight: 44, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: space.sm },
  compactSegment: { paddingHorizontal: 2 },
  segmentActive: { backgroundColor: colors.elevated, borderWidth: 1, borderColor: colors.border },
  field: { gap: 6 },
  input: { minHeight: touch, paddingHorizontal: 14, paddingVertical: 12, borderRadius: radius.control, borderWidth: 1,
    borderColor: colors.border, backgroundColor: colors.background, color: colors.text, fontFamily: fonts.regular,
    fontSize: size.body },
  inputFocused: { borderColor: colors.accent },
  accessory: { flexDirection: 'row', justifyContent: 'flex-end', backgroundColor: colors.elevated, borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border },
  accessoryButton: { minHeight: 44, paddingHorizontal: space.md + 4, justifyContent: 'center' },
  inputError: { borderColor: colors.danger },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.elevated, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.pill },
  empty: { alignItems: 'center', gap: space.sm + 4, paddingVertical: space.lg, paddingHorizontal: space.md },
  emptyIcon: { width: 56, height: 56, borderRadius: radius.pill, backgroundColor: colors.elevated,
    alignItems: 'center', justifyContent: 'center' },
  notice: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  noticeIcon: { marginTop: 1 },
  toast: { position: 'absolute', left: space.md, right: space.md, bottom: 88, minHeight: 56, borderRadius: radius.card,
    backgroundColor: colors.elevated, paddingLeft: space.md, paddingRight: space.sm, flexDirection: 'row', alignItems: 'center',
    gap: space.sm },
  toastAction: { minHeight: touch, paddingHorizontal: space.md, justifyContent: 'center' },
});
