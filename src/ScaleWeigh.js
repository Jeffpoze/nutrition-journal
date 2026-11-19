// "Weigh on scale": connects to the Arboleaf food scale, shows the grams live, and hands over the weight once
// it's steady. Tare on the scale itself (ON/TARE) before adding food to a bowl.
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, space } from './theme';
import { Button, Notice, Row, T, styles as ui } from './ui';
import { ble, hexOf, permitBluetooth } from './ble';
import { NAME, readKitchen } from './kitchenScale';
import { fromHex, NOTIFY, SERVICE } from './qnScale';

export function ScaleWeigh({ onUse }) {
  const [state, setState] = useState('idle'); // idle · finding · connected · error
  const [reading, setReading] = useState(null);
  const [error, setError] = useState('');
  const device = useRef(null);
  const wasSteady = useRef(false);

  const stop = () => {
    ble().stopDeviceScan();
    device.current?.cancelConnection().catch(() => {});
    device.current = null;
  };
  useEffect(() => stop, []);

  async function start() {
    setError('');
    if (!(await permitBluetooth())) { setState('error'); return setError('Bluetooth is off for NutriJournal. Allow it in the phone settings.'); }
    setState('finding');
    const timeout = setTimeout(() => {
      ble().stopDeviceScan();
      setState('error');
      setError('No food scale found. Turn it on (press ON/TARE), close the Arboleaf app, and try again.');
    }, 15_000);
    ble().startDeviceScan(null, null, async (problem, found) => {
      if (problem) { clearTimeout(timeout); setState('error'); setError(problem.message); return; }
      if (!found || !NAME.test(found.name ?? found.localName ?? '')) return;
      clearTimeout(timeout);
      ble().stopDeviceScan();
      try {
        const connected = await found.connect({ timeout: 10_000 });
        await connected.discoverAllServicesAndCharacteristics();
        device.current = connected;
        connected.onDisconnected(() => { device.current = null; setState('idle'); });
        connected.monitorCharacteristicForService(SERVICE, NOTIFY, (issue, value) => {
          if (issue) return;
          const next = readKitchen(fromHex(hexOf(value?.value) ?? ''));
          if (!next) return;
          if (next.steady && next.grams > 0 && !wasSteady.current) Haptics.selectionAsync().catch(() => {});
          wasSteady.current = next.steady && next.grams > 0;
          setReading(next);
        });
        setState('connected');
      } catch (issue) {
        setState('error');
        setError(`${issue.message}. Close the Arboleaf app: the scale talks to one app at a time.`);
      }
    });
  }

  if (state === 'idle') return <Button icon="scale-outline" onPress={start}>Weigh on scale</Button>;
  if (state === 'finding') return <Notice icon="bluetooth-outline" tone={colors.accent}>Looking for your food scale… press ON/TARE to wake it.</Notice>;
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
    <Button kind="primary" icon="checkmark" disabled={!ready} onPress={() => onUse(reading.grams)}>
      {ready ? `Use ${reading.grams.toFixed(1)} g` : 'Waiting for a steady weight'}</Button>
  </View>;
}

const styles = StyleSheet.create({
  box: { gap: space.sm, padding: space.sm + 4, borderRadius: radius.control, backgroundColor: colors.elevated },
  tabular: { fontVariant: ['tabular-nums'] },
});
