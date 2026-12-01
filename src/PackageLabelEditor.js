import React, { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import LabelPhoto from './LabelPhoto';
import { labelKeys, makeLabelProduct, productForm, readNutritionLabel } from './packageLabels';
import { labels, units } from './format';
import { space } from './theme';
import { Button, Card, Field, Notice, Segmented, T } from './ui';

export default function PackageLabelEditor({ product, barcode, onConfirm, onCancel, lockBarcode = false }) {
  const [form, setForm] = useState(() => productForm(product, barcode));
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const saving = useRef(false);
  const [directions, setDirections] = useState(Boolean(product?.directions));
  const update = (key, value) => setForm((previous) => ({ ...previous, [key]: value }));

  async function confirm() {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await onConfirm(makeLabelProduct(form, form.barcode));
    } catch (problem) {
      setError(problem.message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <>
    <T weight="semibold">{lockBarcode ? `Barcode ${form.barcode}` : 'Scan the package label'}</T>
    <T variant="caption">{lockBarcode ? 'Edit the saved values or capture an updated label.'
      : 'Frame the Nutrition Facts panel. Check the serving size and every number against the package before confirming.'}</T>
    <LabelPhoto title="Photograph nutrition" disabled={busy || reading} onBusy={setReading} onResult={(lines) => {
      const values = readNutritionLabel(lines);
      setForm((previous) => ({ ...previous, ...Object.fromEntries(labelKeys.map((key) => [key, values[key] ?? ''])),
        grams: values.grams ?? '', basisUnit: values.basisUnit ?? 'g' }));
      setNote(Object.keys(values).length ? 'Review the values against the photo. Unreadable fields are blank.' : 'No values could be read. Retake the photo or enter them below.');
    }} />
    {note ? <Notice>{note}</Notice> : null}
    <Field label="Product name" value={form.name} onChangeText={(value) => update('name', value)} maxLength={130} />
    <Field label="Brand (optional)" value={form.brand} onChangeText={(value) => update('brand', value)} maxLength={80} />
    {!lockBarcode ? <Field label="Barcode (optional)" keyboardType="number-pad" value={form.barcode}
      onChangeText={(value) => update('barcode', value)} /> : null}
    <Segmented label="Nutrition label serving unit" compact options={[
      { label: 'Grams', value: 'g' }, { label: 'Millilitres', value: 'mL' }, { label: 'Per serving', value: 'serving' },
    ]} value={form.basisUnit} onChange={(value) => update('basisUnit', value)} />
    {form.basisUnit === 'serving' ? null : <Field label={`Serving amount (${form.basisUnit})`} value={form.grams}
      keyboardType="decimal-pad" onChangeText={(value) => update('grams', value)} />}
    <Field label="Serving description (optional)" placeholder="1 bar or 1 can"
      value={form.servingLabel} maxLength={60} onChangeText={(value) => update('servingLabel', value)} />
    <View style={styles.grid}>
      {labelKeys.map((key) => <Field key={key} style={styles.field} label={key === 'sodium' ? 'Sodium (mg)' : `${labels[key]} (${units[key]})`}
        value={form[key]} keyboardType="decimal-pad" onChangeText={(value) => update(key, value)} />)}
    </View>
    {directions ? <Card>
      <T weight="semibold">Cooking directions</T>
      <LabelPhoto title="Photograph directions" disabled={busy || reading} onBusy={setReading} onResult={(lines) => update('directions', lines.join('\n').slice(0, 2400))} />
      <Field label="Check the directions against the package" value={form.directions} multiline maxLength={2400}
        onChangeText={(value) => update('directions', value)} />
    </Card> : <Button icon="book-outline" onPress={() => setDirections(true)}>Add cooking directions</Button>}
    {error ? <Notice>{error}</Notice> : null}
    <Button kind="primary" icon="checkmark" disabled={busy || reading} onPress={confirm}>{lockBarcode ? 'Save changes' : 'Confirm package label'}</Button>
    <Button kind="ghost" disabled={busy || reading} onPress={onCancel}>Cancel</Button>
  </>;
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm, rowGap: space.sm },
  field: { width: '47%' },
});
