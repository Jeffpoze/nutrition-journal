// Full-screen camera scanner: a clear frame over a dimmed preview, a flash toggle and a way to type the code.
import React, { useEffect, useRef, useState } from 'react';
import { Modal, StatusBar, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView } from 'expo-camera';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, space } from './theme';
import { Press, T, styles as ui } from './ui';

const BARCODES = ['ean13', 'ean8', 'upc_a', 'upc_e', 'itf14'];

export default function Scanner({ visible, title = 'Scan barcode', hint = 'Place the barcode in the frame', kind = 'barcode',
  accept = () => true, onScan, onClose, onType }) {
  const insets = useSafeAreaInsets();
  const [torch, setTorch] = useState(false);
  const [found, setFound] = useState(false);
  const done = useRef(false);
  useEffect(() => {
    if (!visible) return;
    done.current = false;
    setFound(false);
    setTorch(false);
  }, [visible]);
  const frame = kind === 'qr' ? { width: 240, height: 240 } : { width: 280, height: 190 };

  function scanned({ data }) {
    if (done.current || !accept(String(data))) return;
    done.current = true;
    setFound(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setTimeout(() => onScan(String(data)), 250);
  }

  return <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen">
    <StatusBar barStyle="light-content" />
    <View style={styles.root}>
      {visible ? <CameraView style={StyleSheet.absoluteFill} enableTorch={torch} onBarcodeScanned={scanned}
        barcodeScannerSettings={{ barcodeTypes: kind === 'qr' ? ['qr'] : BARCODES }} /> : null}
      {/* Dim everything except the frame. */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <View style={[styles.dim, ui.grow]} />
        <View style={{ flexDirection: 'row', height: frame.height }}>
          <View style={[styles.dim, ui.grow]} />
          <View style={[styles.frame, frame, found && styles.frameFound]}>
            {['tl', 'tr', 'bl', 'br'].map((corner) => <View key={corner} style={[styles.corner, styles[corner], found && styles.cornerFound]} />)}
          </View>
          <View style={[styles.dim, ui.grow]} />
        </View>
        <View style={[styles.dim, ui.grow, styles.hintArea]}>
          <T color="#FFFFFF" style={[ui.center, styles.hint]}>{found ? 'Got it' : hint}</T>
        </View>
      </View>
      <View style={[styles.top, { paddingTop: insets.top + space.sm }]}>
        <Press onPress={onClose} label="Close scanner" style={styles.topButton}><Ionicons name="close" size={28} color="#FFFFFF" /></Press>
        <T weight="semibold" color="#FFFFFF" style={[ui.grow, ui.center]}>{title}</T>
        <View style={styles.topButton} />
      </View>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + space.md }]}>
        <Press onPress={() => setTorch(!torch)} label={torch ? 'Turn flash off' : 'Turn flash on'} selected={torch} style={styles.action}>
          <Ionicons name={torch ? 'flash' : 'flash-outline'} size={24} color={torch ? colors.accent : '#FFFFFF'} />
          <T weight="semibold" color={torch ? colors.accent : '#FFFFFF'}>FLASH</T>
        </Press>
        {onType ? <Press onPress={onType} label={kind === 'qr' ? 'Type the code' : 'Type the barcode'} style={styles.action}>
          <MaterialCommunityIcons name="barcode" size={24} color="#FFFFFF" />
          <T weight="semibold" color="#FFFFFF">{kind === 'qr' ? 'TYPE CODE' : 'TYPE BARCODE'}</T>
        </Press> : null}
      </View>
    </View>
  </Modal>;
}

const CORNER = 28;
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  dim: { backgroundColor: 'rgba(8, 14, 11, 0.62)' },
  frame: { borderRadius: radius.card, borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.35)' },
  frameFound: { borderColor: colors.accent, backgroundColor: 'rgba(198, 247, 140, 0.12)' },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: '#FFFFFF' },
  cornerFound: { borderColor: colors.accent },
  tl: { top: -2, left: -2, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: radius.card },
  tr: { top: -2, right: -2, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: radius.card },
  bl: { bottom: -2, left: -2, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: radius.card },
  br: { bottom: -2, right: -2, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: radius.card },
  hintArea: { alignItems: 'center', paddingTop: space.lg },
  hint: { paddingHorizontal: space.lg },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm,
    paddingBottom: space.sm, backgroundColor: 'rgba(17, 27, 22, 0.85)' },
  topButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', justifyContent: 'space-around',
    paddingTop: space.md, backgroundColor: 'rgba(17, 27, 22, 0.92)' },
  action: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, paddingHorizontal: space.md },
});
