// Settings for syncing between phones: pair with a QR code, see the last sync, sync now, or stop.
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import Scanner from './Scanner';
import Svg, { Path, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { colors, space } from './theme';
import { Button, Card, Field, Notice, Row, T, styles as ui } from './ui';
import { Sheet } from './components';
import { formatDate } from './format';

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

const when = formatDate({ weekday: 'short', hour: 'numeric', minute: '2-digit' });

export function SyncCard({ status, busy, syncing, onStart, onJoin, onSyncNow, onShowCode, onLeave, onErase }) {
  if (!status.configured) return <Card><T variant="caption">Sync isn't configured in this build.</T></Card>;
  if (!status.paired) return <Card>
    <Row>
      <Ionicons name="sync-outline" size={22} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Sync devices & TiKwit</T>
        <T variant="caption">Keep NutriJournal devices in step. TiKwit can join this same encrypted vault for food, pantry and shopping records.</T>
      </View>
    </Row>
    <T variant="caption">Data is encrypted on the phone before it leaves. The sync service only stores scrambled data it can't read. The key stays on your phones.</T>
    <Row>
      <View style={ui.grow}><Button kind="primary" icon="qr-code-outline" onPress={onStart} disabled={busy}>Start here</Button></View>
      <View style={ui.grow}><Button icon="scan-outline" onPress={onJoin} disabled={busy}>Join</Button></View>
    </Row>
    <T variant="caption">Start only if you do not already have a vault. If you are already paired, use the existing pairing code in TiKwit; do not create a new vault.</T>
  </Card>;
  const last = status.last;
  return <Card>
    <Row>
      <Ionicons name="sync" size={22} color={last?.error ? colors.review : colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Shared journal sync · on</T>
        <T variant="caption">{syncing ? 'Syncing now…' : last?.ok ? `Last synced ${when(last.ok)}` : 'Not synced yet'}
          {status.pending ? ` · ${status.pending} ${status.pending === 1 ? 'change' : 'changes'} waiting` : ''}</T>
      </View>
      <Button compact icon="refresh" onPress={onSyncNow} disabled={busy || syncing}>{syncing ? 'Syncing' : 'Sync'}</Button>
    </Row>
    {last?.error ? <Notice>{last.error}</Notice> : null}
    <T variant="caption">Syncs on open, after you save, and every minute while open. TiKwit uses the same pantry and food records after one-time pairing.</T>
    <Row>
      <View style={ui.grow}><Button icon="qr-code-outline" onPress={onShowCode}>Pairing code</Button></View>
      <View style={ui.grow}><Button kind="ghost" icon="unlink-outline" onPress={onLeave}>Stop on this phone</Button></View>
    </Row>
    <Button kind="ghost" icon="trash-outline" onPress={onErase}>Delete the synced copy from the server</Button>
  </Card>;
}

export function PairingSheet({ code, onClose }) {
  if (!code) return null;
  return <Sheet visible onClose={onClose} title="Pair a phone or TiKwit" subtitle="Keep this code private: it unlocks your entire synced vault"
    footer={<Button kind="primary" onPress={onClose}>Done</Button>}>
    <View style={ui.center}><QRCode value={code} /></View>
    <T variant="caption">For NutriJournal on another phone, open Settings → Connections → Join. For TiKwit, open its Connections & preferences screen and enter this existing code once. Never send this code in chat or email.</T>
    <Card style={styles.code}><T selectable style={styles.mono}>{code}</T></Card>
  </Sheet>;
}

export function JoinSheet({ visible, onClose, onJoin }) {
  const [code, setCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [permission, askPermission] = useCameraPermissions();
  useEffect(() => { if (visible) { setCode(''); setError(''); } }, [visible]);
  async function scan() {
    const access = permission?.granted ? permission : await askPermission();
    if (!access.granted) return setError('Camera access is off. Type the code instead, or allow the camera in Settings.');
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
    onCloseOverlay={() => setScanning(false)} overlay={scanning ? <Scanner kind="qr" title="Scan pairing code" hint="Point at the pairing code on your other phone"
      accept={(data) => data.startsWith('NJ1-')} onClose={() => setScanning(false)} onType={() => setScanning(false)}
      onError={() => { setScanning(false); setError('Could not start the camera. You can type the code below.'); }}
      onScan={(data) => { setScanning(false); setCode(data); submit(data); }} /> : null}
    footer={<Button kind="primary" icon="checkmark" onPress={() => submit(code)} disabled={!code.trim()}>Join with this code</Button>}>
    <Button icon="scan-outline" onPress={scan}>Scan the QR code</Button>
    <Field label="Or type the code" value={code} onChangeText={setCode} placeholder="NJ1-…" autoCapitalize="none" autoCorrect={false} />
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
    <T variant="caption">Data on this phone stays and is added to the sync. Your other phone's data arrives in a minute or two.</T>

  </Sheet>;
}

const styles = StyleSheet.create({
  qr: { padding: space.sm, borderRadius: 16, backgroundColor: '#FFFFFF', alignSelf: 'center' },
  code: { backgroundColor: colors.elevated },
  mono: { fontFamily: 'Courier', fontSize: 13 },
  camera: { flex: 1, backgroundColor: colors.background },
  cameraBar: { padding: space.md, backgroundColor: colors.surface },
});
