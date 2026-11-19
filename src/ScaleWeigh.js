// "Weigh on scale": connects to your Arboleaf food scale, shows the grams live as they go up and down, and
// hands over the weight once it's steady. Tare on the scale itself (ON/TARE) before adding food to a bowl.
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, space } from './theme';
import { Button, Notice, Row, T, styles as ui } from './ui';
import { displayValue, readKitchen } from './kitchenScale';
import { connectScale } from './foodScale';

export function ScaleWeigh({ onUse, autoStart = false }) {
  const [state, setState] = useState('idle'); // idle · connecting · connected · error
  const [reading, setReading] = useState(null);
  const [error, setError] = useState('');
  const disconnect = useRef(null);
  const wasSteady = useRef(false);

  const stop = () => { disconnect.current?.(); disconnect.current = null; };
  useEffect(() => { if (autoStart) start(); return stop; }, []);

  async function start() {
    setError('');
    setState('connecting');
    try {
      disconnect.current = await connectScale({
        onFrame: (bytes) => {
          const next = readKitchen(bytes);
          if (!next) return;
          const ready = next.steady && next.grams > 0;
          if (ready && !wasSteady.current) {
            Haptics.selectionAsync().catch(() => {});
            // VoiceOver and TalkBack users hear the settled weight instead of every passing number.
            AccessibilityInfo.announceForAccessibility(`${next.grams.toFixed(1)} grams, steady`);
          }
          wasSteady.current = ready;
          setReading(next);
        },
        onDisconnect: () => { disconnect.current = null; setState('idle'); },
      });
      setState('connected');
    } catch (issue) {
      setState('error');
      setError(issue.message);
    }
  }

  if (state === 'idle') return <Button icon="scale-outline" onPress={start}>Weigh on scale</Button>;
  if (state === 'connecting') return <Notice icon="bluetooth-outline" tone={colors.accent}>Connecting to your food scale… press ON/TARE if it's asleep.</Notice>;
  if (state === 'error') return <View style={styles.box}>
    <Notice tone={colors.danger}>{error}</Notice>
    <Button icon="refresh" onPress={start}>Try again</Button>
  </View>;
  const ready = reading?.steady && reading.grams > 0;
  return <View style={styles.box} accessibilityLiveRegion="polite">
    <Row>
      <Ionicons name="scale-outline" size={20} color={ready ? colors.accent : colors.secondary} />
      <T variant="caption" style={ui.grow}>{!reading ? 'Connected. Put the food on the scale.' : ready ? 'Steady' : reading.grams > 0 ? 'Settling…' : 'Put the food on the scale (tare first for a bowl)'}</T>
      <Button compact kind="ghost" onPress={() => { stop(); setState('idle'); setReading(null); }}>Disconnect</Button>
    </Row>
    <T variant="hero" style={[styles.tabular, ui.center]} color={ready ? colors.text : colors.secondary}>{reading ? reading.grams.toFixed(1) : '—'}<T variant="caption"> g</T></T>
    {reading && reading.unit !== 0x01 ? <T variant="caption" style={ui.center}>
      {displayValue(reading.grams, reading.unit)
        ? `Scale shows ${displayValue(reading.grams, reading.unit).text} · logged as grams, which food values are based on`
        : 'Your scale is on another unit · logged as grams, which food values are based on'}
    </T> : null}
    <Button kind="primary" icon="checkmark" disabled={!ready} onPress={() => onUse(reading.grams)}>
      {ready ? `Use ${reading.grams.toFixed(1)} g` : 'Waiting for a steady weight'}</Button>
  </View>;
}

const styles = StyleSheet.create({
  box: { gap: space.sm, padding: space.sm + 4, borderRadius: radius.control, backgroundColor: colors.elevated },
  tabular: { fontVariant: ['tabular-nums'] },
});
