// Settings for syncing between phones: pair with a QR code, see the last sync, sync now, or stop.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Svg, { Path, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { colors, space } from './theme';
import { Button, Card, Field, Notice, Row, T, styles as ui } from './ui';
import { Sheet } from './components';

const QR = require('qrcode/lib/core/qrcode');

function QRCode({ value, size = 220 }) {
  const { path, count } = useMemo(() => {
    const { modules } = QR.create(value, { errorCorrectionLevel: 'M' });
    let d = '';
    for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++) if (modules.get(x, y)) d += `M${x} ${y}h1v1h-1z`;
    return { path: d, count: modules.size };
  }, [value]);
  const quiet = 4;
  const total = count + quiet * 2;
  return <View style={styles.qr} accessible accessibilityRole="image" accessibilityLabel="Pairing QR code">
    <Svg width={size} height={size} viewBox={`${-quiet} ${-quiet} ${total} ${total}`}>
      <Rect x={-quiet} y={-quiet} width={total} height={total} fill="#FFFFFF" />
      <Path d={path} fill="#111B16" />
    </Svg>
  </View>;
}

const when = (iso) => new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

export function SyncCard({ status, busy, onStart, onJoin, onSyncNow, onShowCode, onLeave, onErase }) {
  if (!status.configured) return <Card><T variant="caption">Sync isn't configured in this build.</T></Card>;
  if (!status.paired) return <Card>
    <Row>
      <Ionicons name="sync-outline" size={22} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Sync between phones</T>
        <T variant="caption">Keep your iPhone and Pixel in step automatically: diary, Apple Health data, workouts, doses, meals and goals.</T>
      </View>
    </Row>
    <T variant="caption">Data is encrypted on the phone before it leaves. The sync service only stores scrambled data it can't read. The key stays on your phones.</T>
    <Row>
      <View style={ui.grow}><Button kind="primary" icon="qr-code-outline" onPress={onStart} disabled={busy}>Start here</Button></View>
      <View style={ui.grow}><Button icon="scan-outline" onPress={onJoin} disabled={busy}>Join</Button></View>
    </Row>
    <T variant="caption">Start on the phone that has your data (your iPhone), then tap Join on the other phone and scan the code.</T>
  </Card>;
  const last = status.last;
  return <Card>
    <Row>
      <Ionicons name="sync" size={22} color={last?.error ? colors.review : colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Sync between phones · on</T>
        <T variant="caption">{last?.ok ? `Last synced ${when(last.ok)}` : 'Not synced yet'}
          {status.pending ? ` · ${status.pending} ${status.pending === 1 ? 'change' : 'changes'} waiting` : ''}</T>
      </View>
      <Button compact icon="refresh" onPress={onSyncNow} disabled={busy}>Sync</Button>
    </Row>
    {last?.error ? <Notice>{last.error}</Notice> : null}
    <T variant="caption">Syncs when you open the app, after you save something, and every minute while it's open.</T>
    <Row>
      <View style={ui.grow}><Button icon="qr-code-outline" onPress={onShowCode}>Pairing code</Button></View>
      <View style={ui.grow}><Button kind="ghost" icon="unlink-outline" onPress={onLeave}>Stop on this phone</Button></View>
    </Row>
    <Button kind="ghost" icon="trash-outline" onPress={onErase}>Delete the synced copy from the server</Button>
  </Card>;
}

export function PairingSheet({ code, onClose }) {
  if (!code) return null;
  return <Sheet visible onClose={onClose} title="Pair your other phone" subtitle="Keep this code private: it unlocks your synced data"
    footer={<Button kind="primary" onPress={onClose}>Done</Button>}>
    <View style={ui.center}><QRCode value={code} /></View>
    <T variant="caption">On the other phone, open Settings › Sync between phones › Join, then scan this code. Or type it in:</T>
    <Card style={styles.code}><T selectable style={styles.mono}>{code}</T></Card>
  </Sheet>;
}

export function JoinSheet({ visible, onClose, onJoin }) {
  const [code, setCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [permission, askPermission] = useCameraPermissions();
  const scanned = useRef(false);
  useEffect(() => { if (visible) { setCode(''); setError(''); } }, [visible]);
  async function scan() {
    const access = permission?.granted ? permission : await askPermission();
    if (!access.granted) return setError('Camera access is off. Type the code instead, or allow the camera in Settings.');
    scanned.current = false;
    setScanning(true);
  }
  function submit(value) {
    try {
      onJoin(value);
    } catch (problem) {
      setError(problem.message);
    }
  }
  return <Sheet visible={visible} onClose={onClose} title="Join sync" subtitle="Scan the code shown on your other phone"
    footer={<Button kind="primary" icon="checkmark" onPress={() => submit(code)} disabled={!code.trim()}>Join with this code</Button>}>
    <Button icon="scan-outline" onPress={scan}>Scan the QR code</Button>
    <Field label="Or type the code" value={code} onChangeText={setCode} placeholder="NJ1-…" autoCapitalize="none" autoCorrect={false} />
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
    <T variant="caption">Data on this phone stays and is added to the sync. Your other phone's data arrives in a minute or two.</T>
    <Modal visible={scanning} onRequestClose={() => setScanning(false)} animationType="slide">
      <SafeAreaView style={styles.camera}>
        <CameraView style={ui.grow} barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => {
            if (scanned.current || !String(data).startsWith('NJ1-')) return;
            scanned.current = true;
            setScanning(false);
            setCode(data);
            submit(data);
          }} />
        <Row style={styles.cameraBar}>
          <T style={ui.grow}>Point at the pairing code on your other phone.</T>
          <Button icon="close" onPress={() => setScanning(false)}>Close</Button>
        </Row>
      </SafeAreaView>
    </Modal>
  </Sheet>;
}

const styles = StyleSheet.create({
  qr: { padding: space.sm, borderRadius: 16, backgroundColor: '#FFFFFF', alignSelf: 'center' },
  code: { backgroundColor: colors.elevated },
  mono: { fontFamily: 'Courier', fontSize: 13 },
  camera: { flex: 1, backgroundColor: colors.background },
  cameraBar: { padding: space.md, backgroundColor: colors.surface },
});
