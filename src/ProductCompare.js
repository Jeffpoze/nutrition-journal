import React, { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { Sheet } from './components';
import Scanner from './Scanner';
import PackageLabelEditor from './PackageLabelEditor';
import { findPackage, labelKeys } from './packageLabels';
import { productUnit, productValues } from './barcode';
import { labels, units } from './format';
import { colors, space } from './theme';
import { Button, Card, Field, Notice, Row, T, styles as ui } from './ui';

const metric = (key) => key === 'sodium' ? 'Sodium' : labels[key];
const unit = (key) => key === 'sodium' ? 'mg' : units[key];
const display = (value) => String(Math.round(value * 10) / 10);

export default function ProductCompare({ settings, onRemember, totals, goals, onClose }) {
  const [products, setProducts] = useState([null, null]);
  const [codes, setCodes] = useState(['', '']);
  const [portion, setPortion] = useState(null);
  const [cameraSlot, setCameraSlot] = useState(null);
  const [labelSlot, setLabelSlot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [permission, askPermission] = useCameraPermissions();
  const pending = useRef(false);
  const basis = productUnit(products[0]);
  const sameBasis = basis === productUnit(products[1]);
  const portionInput = portion ?? (basis === 'serving' ? '1' : '100');
  const grams = Number(portionInput.replace(',', '.'));
  const validPortion = grams > 0 && grams <= 10_000;
  const updateCode = (slot, code) => setCodes((current) => current.map((value, index) => index === slot ? code : value));
  const updateProduct = (slot, product) => setProducts((current) => current.map((value, index) => index === slot ? product : value));

  async function scan(slot) {
    setError('');
    try {
      const access = permission?.granted ? permission : await askPermission();
      if (!access.granted) throw new Error('Camera access is off. Type the barcode or scan the label from Photos.');
      setCameraSlot(slot);
    } catch (problem) { setError(problem.message); }
  }

  async function lookup(slot, code) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setCameraSlot(null);
    setError('');
    updateCode(slot, code);
    updateProduct(slot, null);
    try {
      updateProduct(slot, await findPackage(code, settings));
    } catch (problem) {
      setError(problem.message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <Sheet visible title={labelSlot == null ? 'Compare products' : 'Package label'} onClose={() => { if (!busy) onClose(); }}
    onCloseOverlay={() => setCameraSlot(null)}
    overlay={cameraSlot == null ? null : <Scanner title={`Scan product ${cameraSlot + 1}`} onClose={() => setCameraSlot(null)}
      onType={() => setCameraSlot(null)} onScan={(code) => lookup(cameraSlot, code)}
      onError={() => { setCameraSlot(null); setError('Could not start the camera. Type the barcode below.'); }} />}>
    {labelSlot == null ? <>
      {products.map((product, slot) => <Card key={slot}>
        <T weight="semibold">{product ? [product.brand, product.name].filter(Boolean).join(' · ') : `Product ${slot + 1}`}</T>
        <Row>
          <Field style={ui.grow} label={`Barcode for product ${slot + 1}`} value={codes[slot]} keyboardType="number-pad"
            editable={!busy} onChangeText={(code) => { updateCode(slot, code); updateProduct(slot, null); }} />
          <Button compact disabled={busy || !codes[slot].trim()} onPress={() => lookup(slot, codes[slot])}>Look up</Button>
        </Row>
        <Row>
          <Button style={ui.grow} compact icon="barcode-outline" disabled={busy} onPress={() => scan(slot)}>Scan barcode</Button>
          <Button style={ui.grow} compact icon="document-text-outline" disabled={busy} onPress={() => setLabelSlot(slot)}>Scan label</Button>
        </Row>
      </Card>)}
      {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
      {busy ? <T variant="caption">Looking up product…</T> : null}
      {products.every(Boolean) && !sameBasis ? <Notice>These labels use different units. Enter comparable label units to compare the products.</Notice> : null}
      {products.every(Boolean) && sameBasis ? <>
        <Field label={`Same portion for both products (${basis})`} value={portionInput} onChangeText={setPortion} keyboardType="decimal-pad" />
        {validPortion ? <Card>
          <Row><T style={styles.metric} weight="semibold">Per {display(grams)} {basis}</T>
            <T style={styles.result} weight="semibold">Product 1</T><T style={styles.result} weight="semibold">Product 2</T></Row>
          {labelKeys.map((key) => <Row key={key} style={styles.row}>
            <T style={styles.metric} variant="caption">{metric(key)}</T>
            {products.map((product, slot) => {
              const raw = productValues(product)[key];
              const value = Number.isFinite(raw) ? raw * grams / 100 : null;
              const remaining = value != null && goals[key] > 0 && !totals[key]?.missing
                ? goals[key] - (totals[key]?.value ?? 0) - value : null;
              return <View key={slot} style={styles.result}>
                <T variant="number">{value == null ? '—' : `${display(value)} ${unit(key)}`}</T>
                {remaining != null ? <T variant="caption">{display(Math.abs(remaining))} {unit(key)} {remaining < 0 ? 'over' : 'left'}</T> : null}
              </View>;
            })}
          </Row>)}
        </Card> : <Notice>Enter a positive portion.</Notice>}
      </> : null}
    </> : <PackageLabelEditor barcode={codes[labelSlot]} product={products[labelSlot]} onCancel={() => setLabelSlot(null)}
      onConfirm={async (product) => {
        await onRemember(product);
        updateProduct(labelSlot, product);
        updateCode(labelSlot, product.barcode ?? '');
        setLabelSlot(null);
        setError('');
      }} />}
  </Sheet>;
}

const styles = StyleSheet.create({
  metric: { flex: 1 },
  result: { flex: 1.1, alignItems: 'flex-start' },
  row: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingVertical: space.xs },
});
