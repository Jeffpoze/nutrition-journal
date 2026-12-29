import React, { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { Sheet } from './components';
import Scanner from './Scanner';
import LabelPhoto from './LabelPhoto';
import { confirmedSupplementRows, readSupplementRows } from './packageLabels';
import { findSupplementLabel, lookupSupplementBarcode, lookupSupplementNpn, normalizeBarcode } from './supplementLookup';
import { dailySupplementIngredients, ingredientAmounts, supplementAmount, supplementEntry, supplementLogCount, supplementServing, supplementUnits } from './supplements';
import { longDay, shortDay } from './format';
import { colors, space } from './theme';
import { Button, Card, Chip, Field, Notice, Press, Row, T, styles as ui } from './ui';

export function SupplementCard({ entries, onAdd, onOpen, history = false }) {
  const [limit, setLimit] = useState(12);
  const days = new Set(entries.map((entry) => entry.day)).size;
  const totals = history ? [] : dailySupplementIngredients(entries);
  return <Card>
    <Row>
      <Ionicons name="medical-outline" size={20} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Supplements</T>
        {history ? <T variant="caption">{entries.length} logged · {days} {days === 1 ? 'day' : 'days'}</T> : null}
      </View>
      {onAdd ? <Button compact icon="add" onPress={onAdd}>Log</Button> : null}
    </Row>
    {totals.length ? <T variant="caption">From matched supplements{'\n'}{ingredientAmounts(totals)}</T> : null}
    {entries.length ? entries.slice(0, limit).map((entry) => <Press key={entry.id} style={styles.row}
      onPress={() => onOpen(entry)} label={`${entry.name}, ${supplementAmount(entry)}`}>
      <Ionicons name="medical-outline" size={18} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">{entry.name}</T>
        <T variant="caption">{[supplementAmount(entry), history ? shortDay(entry.day) : entry.time].filter(Boolean).join(' · ')}</T>
      </View>
      <Ionicons name="chevron-forward" color={colors.secondary} size={16} />
    </Press>) : <T variant="caption">{history ? 'No supplements logged in this range.' : 'No supplements logged for this day.'}</T>}
    {entries.length > limit ? <Button onPress={() => setLimit(limit + 12)}>Show more</Button> : null}
  </Card>;
}

export function SupplementSheet({ day, editing, recent, makeId, onSave, onRemove, onClose }) {
  const [name, setName] = useState(editing?.name ?? '');
  const [strength, setStrength] = useState(String(editing?.strength ?? ''));
  const [servings, setServings] = useState(String(editing ? editing.servings * (supplementServing(editing.labelServing)?.count ?? 1) : 1));
  const [unit, setUnit] = useState(editing?.unit ?? 'IU');
  const [barcode, setBarcode] = useState(editing?.barcode ?? '');
  const [npn, setNpn] = useState(editing?.npn ?? '');
  const [labelRows, setLabelRows] = useState(() => (editing?.ingredients ?? [])
    .map(({ name: ingredient, strength: quantity, unit: measure }) => `${ingredient} | ${quantity} ${measure}`).join('\n'));
  const [labelServing, setLabelServing] = useState(editing?.labelServing ?? '');
  const [showLabel, setShowLabel] = useState(Boolean(editing?.ingredients?.length));
  const [readingLabel, setReadingLabel] = useState(false);
  const [showNpn, setShowNpn] = useState(Boolean(editing?.npn));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const [permission, ask] = useCameraPermissions();
  const pending = useRef(false);
  const request = useRef(0);
  const basis = showLabel ? supplementServing(labelServing) : null;
  const ingredients = findSupplementLabel({ barcode, npn })?.ingredients;

  function applyLabel(entry) {
    request.current += 1;
    setBusy(false);
    setName(entry.name);
    setStrength(String(entry.strength ?? ''));
    setUnit(entry.unit ?? 'IU');
    setBarcode(entry.barcode ?? '');
    setNpn(entry.npn ?? '');
    setLabelRows((entry.ingredients ?? []).map((item) => `${item.name} | ${item.strength} ${item.unit}`).join('\n'));
    setLabelServing(entry.labelServing ?? '');
    if (!editing) setServings(String(supplementLogCount(entry)));
    setShowLabel(Boolean(entry.ingredients?.length));
    setNote('Check the saved strength against your bottle.');
  }

  async function lookup(input, licence = false) {
    const code = input.trim().replace(licence ? /^NPN\s*/i : /[\s-]+/g, '');
    setError('');
    setNote('');
    const normalized = licence ? null : normalizeBarcode(code);
    if (licence ? !/^\d{8}$/.test(code) : !normalized) {
      setError(licence ? 'Enter the eight-digit NPN from the label.' : 'Scan or enter an 8–14 digit barcode.');
      return;
    }
    const match = recent.find((entry) => licence ? entry.npn === code : normalizeBarcode(entry.barcode) === normalized);
    if (match) {
      applyLabel(licence && barcode ? { ...match, barcode } : match);
      return;
    }
    if (licence) setNpn(code);
    else { setBarcode(code); setNpn(''); }
    const attempt = ++request.current;
    setName('');
    setStrength('');
    setLabelRows('');
    setLabelServing('');
    if (!editing) setServings('1');
    setShowLabel(false);
    setBusy(true);
    try {
      const product = licence ? await lookupSupplementNpn(code) : await lookupSupplementBarcode(code);
      if (request.current !== attempt) return;
      setName(product.name);
      if (!editing) setServings(String(supplementLogCount({ ...product, ...(licence ? { npn: code } : { barcode: code }) })));
      if (product.strength != null) { setStrength(String(product.strength)); setUnit(product.unit); }
      setNote(`Found via ${product.source}. Verify the name and strength on your bottle.`);
    } catch {
      if (request.current === attempt) {
        if (!licence) setShowNpn(true);
        setNote(licence ? 'Could not verify this NPN. You can still enter the bottle label.'
          : 'Could not find this barcode. Try the NPN printed on the bottle or enter the label to remember the barcode.');
      }
    } finally {
      if (request.current === attempt) setBusy(false);
    }
  }

  async function scan() {
    const access = permission?.granted ? permission : await ask();
    if (access.granted) setCamera(true);
    else setError('Camera access is off. You can enter the barcode or the bottle label below.');
  }

  async function save() {
    if (pending.current || busy) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const amounts = confirmedSupplementRows(labelRows);
      const entry = supplementEntry({ name, strength: amounts.length ? '' : strength, unit, servings: amounts.length && basis ? Number(servings.trim().replace(',', '.')) / basis.count : servings, barcode: barcode.trim(), npn: npn.trim(),
        ingredients: amounts, labelServing },
        { id: editing?.id ?? makeId(), day, time: editing?.time });
      await onSave(entry, Boolean(editing));
    } catch (problem) {
      setError(problem.message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <Sheet visible title={editing ? 'Edit supplement' : 'Log supplement'} subtitle={longDay(day)} onClose={onClose}
    onCloseOverlay={() => setCamera(false)} overlay={camera ? <Scanner onClose={() => setCamera(false)} onType={() => setCamera(false)}
      onError={() => { setCamera(false); setError('Could not start the camera. You can type the code below.'); }}
      onScan={(code) => { setCamera(false); lookup(code); }} /> : null}
    footer={<Row>
      {editing ? <Button kind="danger" icon="trash-outline" label="Remove supplement" disabled={busy} onPress={() => onRemove(editing)} /> : null}
      <Button style={ui.grow} kind="primary" onPress={save} disabled={busy || readingLabel || !name.trim()}>Save supplement</Button>
    </Row>}>
    {!editing && recent.length ? <View style={styles.wrap}>
      {recent.slice(0, 4).map((entry) => <Chip key={entry.id} onPress={() => applyLabel(entry)}>{entry.name}</Chip>)}
    </View> : null}
    <Button icon="barcode-outline" onPress={scan} disabled={busy}>Scan supplement barcode</Button>
    <Row style={styles.fieldRow}>
      <View style={ui.grow}><Field label="Barcode (optional)" value={barcode} keyboardType="number-pad"
        onChangeText={(code) => setBarcode(code)} returnKeyType="search" onSubmitEditing={() => { if (!busy) lookup(barcode); }} /></View>
      <Button compact onPress={() => lookup(barcode)} disabled={busy || !barcode.trim()}>Look up</Button>
    </Row>
    {showNpn ? <Row style={styles.fieldRow}>
      <View style={ui.grow}><Field label="Health Canada NPN (optional)" value={npn} keyboardType="number-pad" onChangeText={setNpn} /></View>
      <Button compact onPress={() => lookup(npn, true)} disabled={busy || !npn.trim()}>Look up</Button>
    </Row> : <Button kind="ghost" onPress={() => setShowNpn(true)}>Look up an NPN</Button>}
    {note ? <T variant="caption">{note}</T> : null}
    <Field label="Supplement name" value={name} onChangeText={setName} />
    {showLabel ? <>
      <T variant="caption">Confirm each medicinal ingredient and the serving it applies to.</T>
      <LabelPhoto title="Photograph supplement label" disabled={busy} onBusy={setReadingLabel} onResult={(lines) => {
        const text = readSupplementRows(lines);
        setLabelRows(text);
        setNote(text ? 'Check every ingredient, amount and unit against the bottle.' : 'No amounts could be read. Enter them below.');
      }} />
      <Field label="Serving on the label" value={labelServing} placeholder="e.g. 2 capsules" maxLength={70} onChangeText={setLabelServing} />
      <Field label="Ingredients per serving" value={labelRows} onChangeText={setLabelRows} multiline
        placeholder="Zinc | 10 mg" maxLength={2200} helper="One ingredient and amount per line." />
      <Button kind="ghost" disabled={readingLabel} onPress={() => { setShowLabel(false); setLabelRows(''); setLabelServing(''); }}>Use single strength</Button>
    </> : <>
      <Button icon="document-text-outline" disabled={busy} onPress={() => setShowLabel(true)}>Scan supplement label</Button>
      {ingredients ? <T variant="caption">Per gummy · {ingredientAmounts(ingredients)}</T> : null}
      <Field label={ingredients ? `${ingredients[0].name} strength per gummy (optional)` : 'Strength per serving (optional)'}
        value={strength} onChangeText={setStrength} keyboardType="decimal-pad" />
      <View style={styles.wrap}>
        {supplementUnits.map((item) => <Chip key={item} selected={item === unit} onPress={() => setUnit(item)}>{item}</Chip>)}
      </View>
    </>}
    <Field label={basis ? basis.plural[0].toUpperCase() + basis.plural.slice(1) + ' taken' : !showLabel && ingredients ? 'Gummies taken' : 'Servings taken'} value={servings}
      helper={showLabel && labelServing.trim() ? `One serving = ${labelServing.trim()}. Confirm what you actually took.` : ingredients ? 'Confirm the number you actually took. This is a logging default, not dosing advice.' : undefined}
      onChangeText={setServings} keyboardType="decimal-pad" selectTextOnFocus />
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}

  </Sheet>;
}

const styles = StyleSheet.create({
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm },
  fieldRow: { alignItems: 'flex-end' },
});
