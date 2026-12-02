import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { motionReduced, Press, Row, T } from './ui';
import { colors, radius, space } from './theme';

const zones = {
  Pantry: { icon: 'file-tray-stacked-outline', tint: colors.review },
  Fridge: { icon: 'leaf-outline', tint: colors.accent },
  Freezer: { icon: 'snow-outline', tint: colors.water },
};

function Zone({ name, count, low, active, onPress, stacked }) {
  const { icon, tint } = zones[name];
  const revealed = useRef(new Animated.Value(active ? 1 : 0)).current;
  useEffect(() => {
    const toValue = active ? 1 : 0;
    if (motionReduced()) {
      revealed.setValue(toValue);
      return;
    }
    const animation = Animated.timing(revealed, { toValue, duration: 180, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [active, revealed]);
  return <Press role="tab" label={`${name}, ${count} ${count === 1 ? 'item' : 'items'}${low ? `, ${low} running low` : ''}`}
    selected={active} onPress={onPress} style={[styles.door, stacked && styles.stacked, active && { borderColor: tint }]}>
    <Animated.View pointerEvents="none" style={[styles.reveal, { opacity: revealed }]}>
      <View style={[styles.shelf, { backgroundColor: tint }]} />
      <View style={[styles.shelf, { backgroundColor: tint }]} />
    </Animated.View>
    <View style={styles.doorInside}>
      <Ionicons name={icon} size={22} color={tint} />
      <View style={[styles.handle, stacked && styles.horizontalHandle, { backgroundColor: tint }]} />
    </View>
    <T weight="semibold" variant="caption" color={colors.text}>{name}</T>
    <T variant="caption" color={low ? colors.review : colors.secondary}>{low ? `${low} low · ${count} items` : `${count} ${count === 1 ? 'item' : 'items'}`}</T>
  </Press>;
}

export default function StorageZones({ stocks, location, onChange }) {
  const zone = (name, stacked) => {
    const items = stocks.filter((item) => item.location === name);
    return <Zone name={name} count={items.length} low={items.filter((item) => item.low).length}
      active={location === name} onPress={() => onChange(name)} stacked={stacked} />;
  };
  return <View accessibilityRole="tablist" accessibilityLabel="Storage location"><Row style={styles.scene}>
    <View style={styles.pantry}>
      {zone('Pantry', false)}
    </View>
    <View style={styles.appliance}>
      {zone('Fridge', true)}
      {zone('Freezer', true)}
    </View>
  </Row></View>;
}

const styles = StyleSheet.create({
  scene: { alignItems: 'stretch', gap: space.sm + 4 },
  pantry: { flex: 1, padding: space.xs, borderRadius: radius.card, backgroundColor: colors.surface },
  appliance: { flex: 1.26, padding: space.xs, borderRadius: radius.card, backgroundColor: colors.surface, gap: space.xs },
  door: { flex: 1, justifyContent: 'space-between', minHeight: 104, borderRadius: radius.control,
    backgroundColor: colors.elevated, borderWidth: 1, borderColor: colors.border, padding: space.sm + 2, gap: space.xs },
  stacked: { minHeight: 74, paddingVertical: space.xs },
  doorInside: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reveal: { ...StyleSheet.absoluteFillObject, justifyContent: 'space-evenly', paddingHorizontal: space.sm, borderRadius: radius.control },
  shelf: { height: 1, opacity: 0.24 },
  handle: { width: 4, minHeight: 26, borderRadius: radius.pill },
  horizontalHandle: { width: 20, minHeight: 4 },
});
