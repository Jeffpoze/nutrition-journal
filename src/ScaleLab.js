// Scale lab (experimental): finds nearby Bluetooth scales and records exactly what they send, so the
// Arboleaf protocols can be decoded. Nothing is sent to the scale except the standard requests to listen.
// The capture is saved to Documents/scale-lab.json on this phone and stays here.
import React, { useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform, StyleSheet, View } from 'react-native';
import { BleManager } from 'react-native-ble-plx';
import { File, Paths } from 'expo-file-system';
import { colors, radius, space } from './theme';
import { Button, Notice, Row, T, styles as ui } from './ui';
import { Sheet } from './components';
import * as qn from './qnScale';

const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));

const hex = (base64) => {
  if (!base64) return null;
  const bytes = atob(base64);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes.charCodeAt(i).toString(16).padStart(2, '0');
  return out;
};

// Scales usually advertise a name or a vendor service. Anything with data counts so nothing is missed.
// Chipsea / Qingniu style scales advertise one of these short service ids.
const scaleService = (uuids) => (uuids ?? []).some((uuid) => /^0000(ffe0|fff0|ffb0|ffc0|181d|181b)-/i.test(uuid));

const likelyScale = (device) => /arbo|scale|qn|yolanda|chipsea|fit|kitchen|food|lefu|icomon/i.test(device.name ?? device.localName ?? '')
  || Boolean(device.manufacturerData) || Boolean(device.serviceData);

let manager = null;
const ble = () => (manager ??= new BleManager());

async function permit() {
  if (Platform.OS !== 'android') return true;
  const result = await PermissionsAndroid.requestMultiple([
    PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]);
  return Object.values(result).every((value) => value === PermissionsAndroid.RESULTS.GRANTED);
}

export function ScaleLab({ visible, onClose }) {
  const [devices, setDevices] = useState({});
  const [state, setState] = useState('idle');
  const [listening, setListening] = useState(null);
  const [error, setError] = useState('');
  const log = useRef([]);
  const [count, setCount] = useState(0);
  const [live, setLive] = useState(null);
  const lastReply = useRef({});
  const started = useRef(0);

  const record = (event) => {
    log.current.push({ t: Date.now() - started.current, ...event });
    if (log.current.length % 5 === 0) save();
    setCount(log.current.length);
  };
  const save = () => {
    try {
      const file = new File(Paths.document, 'scale-lab.json');
      file.write(JSON.stringify({ platform: Platform.OS, started: new Date(started.current).toISOString(), events: log.current }));
    } catch {
      // Saving is best effort; the capture stays in memory.
    }
  };

  useEffect(() => () => { ble().stopDeviceScan(); save(); }, []);
  useEffect(() => { if (!visible) { ble().stopDeviceScan(); setState('idle'); save(); } }, [visible]);

  async function scan() {
    setError('');
    if (!(await permit())) return setError('Bluetooth permission is off. Allow it in the phone settings.');
    started.current = started.current || Date.now();
    setState('scanning');
    const seen = new Map();
    ble().startDeviceScan(null, { allowDuplicates: true }, (problem, device) => {
      if (problem) { setError(problem.message); setState('idle'); return; }
      if (!device || !likelyScale(device)) return;
      const ad = { manufacturer: hex(device.manufacturerData),
        service: device.serviceData ? Object.fromEntries(Object.entries(device.serviceData).map(([key, value]) => [key, hex(value)])) : null,
        uuids: device.serviceUUIDs ?? null };
      const key = JSON.stringify(ad);
      // Record each new advertisement once; a scale changes its advertisement as the weight settles.
      if (seen.get(device.id) !== key) {
        seen.set(device.id, key);
        record({ kind: 'ad', id: device.id, name: device.name ?? device.localName ?? null, rssi: device.rssi, ...ad });
      }
      setDevices((current) => {
        const previous = current[device.id];
        const changes = (previous?.changes ?? 0) + (previous && previous.key !== key ? 1 : 0);
        return { ...current, [device.id]: { id: device.id, name: device.name ?? device.localName ?? 'Unnamed', rssi: device.rssi, ad, key, changes,
          scale: scaleService(ad.uuids) || /scale|fit|arbo|qn|food|kitchen/i.test(device.name ?? '') } };
      });
    });
  }

  // Qingniu handshake: answer the scale's hello and settings frames so it starts sending the weight.
  // The scale repeats a frame until it is answered, so each answer is sent at most once a second.
  async function answer(device, data) {
    const result = qn.respond(qn.fromHex(data));
    if (result.kind === 'measurement') setLive(result.reading);
    if (!result.replies.length) return;
    const now = Date.now();
    if (now - (lastReply.current[result.kind] ?? 0) < 1000) return;
    lastReply.current[result.kind] = now;
    for (const reply of result.replies) {
      try {
        await device.writeCharacteristicWithResponseForService(qn.SERVICE, qn.WRITE, toBase64(reply));
        record({ kind: 'write', uuid: qn.WRITE, value: hex(toBase64(reply)), after: result.kind });
      } catch (problem) {
        record({ kind: 'error', uuid: qn.WRITE, message: problem.message, after: result.kind });
      }
    }
  }

  async function listen(id) {
    ble().stopDeviceScan();
    setState('connecting');
    try {
      const device = await ble().connectToDevice(id, { timeout: 10_000 });
      await device.discoverAllServicesAndCharacteristics();
      const services = await device.services();
      for (const service of services) {
        for (const characteristic of await service.characteristics()) {
          record({ kind: 'char', id, service: service.uuid, uuid: characteristic.uuid, notify: characteristic.isNotifiable,
            indicate: characteristic.isIndicatable, read: characteristic.isReadable, write: characteristic.isWritableWithResponse || characteristic.isWritableWithoutResponse });
          if (characteristic.isReadable) {
            try { record({ kind: 'read', uuid: characteristic.uuid, value: hex((await characteristic.read()).value) }); } catch { /* not readable now */ }
          }
          if (characteristic.isNotifiable || characteristic.isIndicatable) {
            characteristic.monitor((problem, value) => {
              if (problem) return record({ kind: 'error', uuid: characteristic.uuid, message: problem.message });
              const data = hex(value?.value);
              record({ kind: 'notify', uuid: characteristic.uuid, value: data });
              if (characteristic.uuid.toLowerCase() === qn.NOTIFY && data) answer(device, data);
            });
          }
        }
      }
      device.onDisconnected(() => { record({ kind: 'disconnected', id }); setListening(null); setState('idle'); save(); });
      setListening(id);
      setState('listening');
    } catch (problem) {
      record({ kind: 'error', id, message: problem.message });
      setError(problem.message + '. Close the Arboleaf app (swipe it away) and try again: a scale talks to one app at a time.');
      setState('idle');
    }
  }

  // Likely scales first, then whatever is near (a scale on your floor is close to your phone).
  const list = Object.values(devices).filter((device) => device.scale || (device.rssi ?? -999) > -80)
    .sort((a, b) => (b.scale - a.scale) || ((b.rssi ?? -999) - (a.rssi ?? -999))).slice(0, 15);
  return <Sheet visible={visible} onClose={onClose} title="Scale lab" subtitle={`Experimental · ${count} readings captured`}
    footer={<Button kind="primary" onPress={() => { save(); onClose(); }}>Save and close</Button>}>
    <Notice icon="flask-outline" tone={colors.secondary}>
      Swipe away the Arboleaf app first. Tap Scan, then wake the scale: step on it, or put something on the food scale. If a scale shows up, tap Listen and weigh again.
    </Notice>
    <Row>
      <View style={ui.grow}><Button icon="bluetooth-outline" onPress={scan} disabled={state === 'scanning' || state === 'connecting'}>
        {state === 'scanning' ? 'Scanning…' : 'Scan'}</Button></View>
      {state === 'scanning' ? <Button kind="ghost" onPress={() => { ble().stopDeviceScan(); setState('idle'); save(); }}>Stop</Button> : null}
    </Row>
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
    {state === 'listening' ? <Notice icon="radio-outline" tone={colors.accent}>Listening. Weigh something now, then again with a different weight.</Notice> : null}
    {live ? <View style={styles.live}>
      <T variant="hero" style={styles.tabular}>{live.lb.toFixed(1)}</T>
      <T variant="caption">{`lb · ${live.kg.toFixed(2)} kg · ${live.steady ? 'steady' : 'settling…'} · impedance ${live.impedance.join(' / ')} Ω`}</T>
    </View> : null}
    {list.map((device) => <View key={device.id} style={styles.device}>
      <Row>
        <View style={ui.grow}>
          <T weight="semibold" color={device.scale ? colors.accent : colors.text}>{device.name}{device.scale ? ' · likely a scale' : ''}</T>
          <T variant="caption">{`${(device.rssi ?? -999) > -70 ? 'Very near' : (device.rssi ?? -999) > -80 ? 'Near' : 'Far'} (${device.rssi ?? '?'}) · ${device.changes} changes · ${(device.ad.uuids ?? []).map((uuid) => uuid.slice(4, 8)).join(' ') || 'no services'}`}</T>
        </View>
        <Button compact onPress={() => listen(device.id)} disabled={state === 'connecting' || listening === device.id}>
          {listening === device.id ? 'Listening' : 'Listen'}</Button>
      </Row>
    </View>)}
    {state === 'scanning' && !list.length ? <T variant="caption">Looking… wake a scale now.</T> : null}
  </Sheet>;
}

const styles = StyleSheet.create({
  live: { alignItems: 'center', gap: 2, padding: space.md, borderRadius: radius.control, backgroundColor: colors.elevated },
  tabular: { fontVariant: ['tabular-nums'] },
  device: { padding: space.sm + 4, borderRadius: radius.control, backgroundColor: colors.elevated },
});
