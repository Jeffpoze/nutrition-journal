import React, { useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import Scanner from './Scanner';
import PackageLabelEditor from './PackageLabelEditor';
import { findPackage, packageKey, savedPackage } from './packageLabels';
import { foodBarcodeDigits, lookupBarcode, productPhotoUrl } from './barcode';
import { FoodIcon } from './ItemIcons';
import { Sheet } from './components';
import ShoppingList from './ShoppingList';
import StorageZones from './StorageZones';
import { sameProduct } from './shopping';
import { Button, Card, Field, Notice, Press, Row, Segmented, T, styles as ui } from './ui';
import { colors } from './theme';
import { locations, parseStockAmount, stockForBarcode } from './pantry';

const options = (choices) => choices.map((value) => ({ label: value, value }));
const photoFor = (item, settings) => productPhotoUrl(item?.photoUrl) ?? productPhotoUrl(item?.product?.photoUrl)
  ?? productPhotoUrl(savedPackage(settings, item?.barcode)?.photoUrl);
const formatQuantity = (quantity, unit) => {
  const inKilos = unit === 'g' && quantity >= 1000 && quantity % 100 === 0;
  const amount = inKilos ? quantity / 1000 : quantity;
  return `${amount.toLocaleString(undefined, { maximumFractionDigits: 1 })} ${inKilos ? 'kg' : unit === 'item' && quantity !== 1 ? 'items' : unit}`;
};
const baseUnit = (unit) => unit === 'kg' ? 'g' : unit;

export function PantryCard({ stocks, shoppingCount, onPress, onShopping }) {
  const low = stocks.filter((item) => item.low);
  return <Card>
    <Press label="Open saved pantry" style={ui.row} onPress={onPress}>
      <Ionicons name={low.length ? 'basket-outline' : 'albums-outline'} size={24} color={low.length ? colors.review : colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Pantry</T>
        <T variant="caption" color={low.length ? colors.review : colors.secondary}>
          {low.length ? `Restock ${low[0].name}${low.length > 1 ? ` and ${low.length - 1} more` : ''}` : 'Pantry, fridge & freezer'}
        </T>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
    </Press>
    <Button compact icon="cart-outline" onPress={onShopping}>
      {shoppingCount ? `Shopping list · ${shoppingCount}` : 'Shopping list'}
    </Button>
  </Card>;
}

export default function PantrySheet({ stocks, onClose, onAdd, onAdjust, onEdit, settings, onRememberPackage, shopping, startPage = 'inventory' }) {
  const [permission, askPermission] = useCameraPermissions();
  const [page, setPage] = useState(startPage);
  const [target, setTarget] = useState(null);
  const [associate, setAssociate] = useState(false);
  const [receipt, setReceipt] = useState('');
  const [labelOpen, setLabelOpen] = useState(false);
  const [camera, setCamera] = useState(false);
  const [typed, setTyped] = useState(null);
  const [product, setProduct] = useState(null);
  const [photoUrl, setPhotoUrl] = useState(null);
  const [barcode, setBarcode] = useState(null);
  const [scanMessage, setScanMessage] = useState('');
  const [location, setLocation] = useState('Pantry');
  const [form, setForm] = useState(null);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState('g');
  const [threshold, setThreshold] = useState('150');
  const [cooked, setCooked] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const selected = stocks.find((item) => item.id === form?.id);
  const metadata = form?.type === 'add' || form?.type === 'edit';
  const matchedStock = stockForBarcode(stocks, barcode, location);
  const restockingScan = form?.type === 'add' && Boolean(matchedStock);
  const shoppingView = page === 'shopping' && !form && !labelOpen;
  const actual = { name: restockingScan ? matchedStock.name : name, barcode, shoppingAliases: matchedStock?.shoppingAliases };
  const alreadyMatches = target && sameProduct(actual, target);
  const canAssociate = target && barcode && !target.barcode && !alreadyMatches;
  const inputUnit = restockingScan && baseUnit(unit) !== matchedStock.unit ? matchedStock.unit : unit;

  function start(type, item) {
    setForm({ type, id: item?.id });
    setBarcode(item?.barcode ?? null);
    setProduct(item?.product ?? null);
    setPhotoUrl(photoFor(item, settings));
    setScanMessage('');
    setName(item?.name ?? '');
    setAmount('');
    setUnit(item?.unit ?? 'g');
    setThreshold(String(item?.threshold ?? 150));
    setCooked(item?.cooked ?? false);
    setError('');
    setAssociate(false);
  }

  async function openCamera(item = null) {
    setTarget(item);
    setReceipt('');
    if (item?.location) setLocation(item.location);

    try {
      const access = permission?.granted ? permission : await askPermission();
      if (!access.granted) throw new Error('Camera access is off. You can type the barcode below.');
      setCamera(true);
      setScanMessage('');
    } catch (problem) {
      setTyped('');
      setScanMessage(problem.message);
    }
  }

  async function scan(code) {
    if (pending.current) return;
    setCamera(false);
    const key = packageKey(code);
    if (!key) {
      setTyped(code);
      setScanMessage('Enter an 8–14 digit product barcode.');
      return;
    }
    pending.current = true;
    setBusy(true);
    setTyped(null);
    const existing = stockForBarcode(stocks, code, location) ?? stockForBarcode(stocks, code);
    if (page === 'shopping' && existing && !target?.location) setLocation(existing.location);
    start('add', existing);
    setBarcode(code);
    if (!existing) {
      try {
        const found = await findPackage(code, settings);
        setProduct(found);
        setPhotoUrl(found.photoUrl);
        if (!found.photoUrl && found.origin === 'label') {
          const online = await lookupBarcode(foodBarcodeDigits(code)).catch(() => null);
          setPhotoUrl(online?.photoUrl);
        }
        setName([found.brand && !found.name.toLowerCase().includes(found.brand.toLowerCase()) ? found.brand : '', found.name]
          .filter(Boolean).join(' '));
        if (/\bfully cooked\b/i.test(found.name)) setCooked(true);
        if (found.basisUnit === 'mL' || found.basisUnit === 'serving') {
          setUnit(found.basisUnit === 'mL' ? 'mL' : 'item');
          setThreshold(found.basisUnit === 'mL' ? '150' : '1');
        }
      } catch {
        setScanMessage('Product details are unavailable. Enter the name to save this barcode in your pantry.');
      }
    }
    pending.current = false;
    setBusy(false);
  }

  async function findPhoto() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setScanMessage('');
    try {
      const found = await lookupBarcode(foodBarcodeDigits(barcode));
      setPhotoUrl(found.photoUrl);
      setScanMessage(found.photoUrl ? 'Photo found. Save to keep it with this item.' : 'No product photo is available for this barcode.');
    } catch (problem) {
      setScanMessage(problem.message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function confirmLabel(confirmed) {
    await onRememberPackage(confirmed);
    setProduct(confirmed);
    setName([confirmed.brand && !confirmed.name.toLowerCase().includes(confirmed.brand.toLowerCase()) ? confirmed.brand : '', confirmed.name]
      .filter(Boolean).join(' '));
    setScanMessage('');
    setLabelOpen(false);
  }

  async function submit() {
    if (pending.current) return;
    const quantity = parseStockAmount(amount, inputUnit);
    const limit = parseStockAmount(threshold, 'g', true);
    if (metadata && !restockingScan && (!name.trim() || limit == null)) {
      setError('Enter the item name and a restock level.');
      return;
    }
    if (form.type !== 'edit' && quantity == null) {
      setError('Enter an amount above zero.');
      return;
    }
    if (form.type !== 'add' && !selected) {
      setError('This item is unavailable.');
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const alias = canAssociate && associate ? target.name : undefined;
      const details = { name: name.trim(), location, cooked, threshold: limit, ...(photoUrl ? { photoUrl } : {}) };
      if (restockingScan) await onAdjust(matchedStock.id, quantity, matchedStock.unit, alias);
      else if (form.type === 'add') {
        await onAdd({ ...details, unit: baseUnit(inputUnit), barcode, product, ...(alias ? { shoppingAliases: [alias] } : {}) }, quantity);
      } else if (form.type === 'edit') await onEdit(selected.id, details);
      else await onAdjust(selected.id, form.type === 'used' ? -quantity : quantity, selected.unit);
      if (page === 'shopping') setReceipt(`Added ${formatQuantity(quantity, baseUnit(inputUnit))} of ${actual.name} to ${location.toLowerCase()}.`);
      setTarget(null);
      setForm(null);
    } catch (problem) {
      setError(problem.message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const visible = stocks.filter((item) => item.location === location);
  const low = stocks.filter((item) => item.low);
  const hasPhotos = visible.some((item) => photoFor(item, settings));
  return <Sheet visible title={labelOpen ? 'Package label' : shoppingView ? 'Shopping list' : page === 'shopping' ? 'Add purchase' : 'Pantry'} onClose={() => { if (!busy) { if (labelOpen) setLabelOpen(false); else onClose(); } }}
    overlay={camera ? <Scanner title={target ? `Scan ${target.name}` : 'Scan a product'} onScan={scan} onClose={() => { setCamera(false); setTarget(null); }}
      onType={() => { setCamera(false); setTyped(''); }}
      onError={() => { setCamera(false); setTyped(''); setScanMessage('Could not start the camera. Type the barcode below.'); }} /> : null}
    onCloseOverlay={() => { setCamera(false); setTarget(null); }}
    footer={labelOpen ? null : form ? <Row>
      <Button style={ui.grow} disabled={busy} onPress={() => { setLocation(selected?.location ?? location); setForm(null); setTarget(null); setScanMessage(''); }}>Cancel</Button>
      <Button style={ui.grow} kind="primary" disabled={busy} onPress={submit}>Save</Button>
    </Row> : shoppingView ? <Button disabled={busy} kind="primary" icon="barcode-outline" onPress={() => openCamera()}>Scan purchase</Button> : <Row>
      <Button style={ui.grow} disabled={busy} icon="add" onPress={() => start('add')}>Add item</Button>
      <Button style={ui.grow} disabled={busy} kind="primary" icon="barcode-outline" onPress={() => openCamera()}>Scan barcode</Button>
    </Row>}>
    {labelOpen ? <PackageLabelEditor barcode={barcode} product={product} lockBarcode onConfirm={confirmLabel}
      onCancel={() => setLabelOpen(false)} /> : <>
    {metadata || (shoppingView && typed != null) ? <Segmented compact options={options(locations)} value={location} onChange={setLocation} label="Storage location" /> : null}
    {scanMessage ? <Notice>{scanMessage}</Notice> : null}
    {form ? <>
      {metadata && (name || photoUrl) ? <FoodIcon name={name} brand={product?.brand} photoUrl={photoUrl} size={44} /> : null}
      {form.type === 'edit' && barcode && !photoUrl ? <Button compact icon="image-outline" disabled={busy} onPress={findPhoto}>
        {busy ? 'Looking for photo…' : 'Find product photo'}
      </Button> : null}
      {metadata && !restockingScan ? <>
        <Field label="Item name" value={name} onChangeText={setName} maxLength={100} editable={!busy} />
        <Segmented compact options={[{ label: 'Uncooked / as sold', value: false }, { label: 'Fully cooked', value: true }]}
          value={cooked} onChange={setCooked} label="Preparation" />
      </> : <T weight="semibold">{(restockingScan ? matchedStock : selected)?.name}</T>}
      {target?.quantity > 0 ? <T variant="caption">Shopping list needs {formatQuantity(target.quantity, target.unit)} of {target.name}.</T> : null}
      {form.type !== 'edit' && <>
        <Field label={form.type === 'used' ? 'Amount used' : form.type === 'restock' || restockingScan ? 'Amount added' : 'Starting amount'}
          value={amount} onChangeText={setAmount} keyboardType="decimal-pad" editable={!busy} />
        {(!restockingScan && form.type === 'add') || (restockingScan ? matchedStock.unit : selected?.unit) === 'g'
            ? <Segmented compact options={options(!restockingScan && form.type === 'add' ? ['g', 'kg', 'mL', 'item'] : ['g', 'kg'])} value={inputUnit}
              onChange={(value) => {
                if (!restockingScan && form.type === 'add' && baseUnit(value) !== baseUnit(unit)) setThreshold(value === 'item' ? '1' : '150');
                setUnit(value);
              }} label="Stock unit" /> : <T variant="caption">Enter the amount in {inputUnit}.</T>}
      </>}
      {metadata && !restockingScan && <Field label={`Restock at (${baseUnit(unit)})`} value={threshold} onChangeText={setThreshold} keyboardType="decimal-pad" editable={!busy} />}
      {form.type === 'add' && barcode && !restockingScan &&
        <Button kind="ghost" icon="document-text-outline" disabled={busy} onPress={() => setLabelOpen(true)}>Read package label</Button>}
      {canAssociate ? <Press selected={associate} label={`Use this product for ${target.name}`} onPress={() => setAssociate(!associate)}
        style={[ui.row, { minHeight: 48 }]}>
        <Ionicons name={associate ? 'checkbox-outline' : 'square-outline'} color={colors.accent} size={22} />
        <T style={ui.grow}>Use this product for {target.name}</T>
      </Press> : null}
      {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
    </> : <>
      {shoppingView ? <Button compact kind="ghost" icon="chevron-back" onPress={() => {
        setPage('inventory'); setTarget(null); setTyped(null); setScanMessage('');
      }}>Pantry, fridge & freezer</Button> : <>
        <StorageZones stocks={stocks} location={location} onChange={setLocation} />
        <Button icon="cart-outline" onPress={() => { setPage('shopping'); setTyped(null); setScanMessage(''); }}>
          {shopping.list.needed.length ? `Shopping list · ${shopping.list.needed.length}` : 'Shopping list'}
        </Button>
      </>}
      {receipt && shoppingView ? <Notice>{receipt}</Notice> : null}
      {typed == null ? <Button kind="ghost" compact disabled={busy} onPress={() => setTyped('')}>Type barcode</Button> : <Row>
        <Field style={ui.grow} label="Product barcode" value={typed} onChangeText={setTyped} keyboardType="number-pad"
          editable={!busy} onSubmitEditing={() => scan(typed)} />
        <Button compact disabled={busy || !typed.trim()} onPress={() => scan(typed)}>Look up</Button>
      </Row>}
      {shoppingView ? <ShoppingList {...shopping} onScan={openCamera} /> : <>
      {low.length > 0 && <Card>
        <Row><Ionicons name="basket-outline" size={21} color={colors.review} /><T weight="semibold" color={colors.review}>Restock list</T></Row>
        <T variant="caption">{low.map((item) => `${item.name} · ${item.quantity ? formatQuantity(item.quantity, item.unit) + ' left' : 'out of stock'}`).join('\n')}</T>
      </Card>}
      {!visible.length && <T variant="caption">No items in your {location.toLowerCase()} yet.</T>}
      {visible.map((item) => <Card key={item.id}>
        <Row>
          <FoodIcon name={item.name} brand={item.product?.brand} photoUrl={photoFor(item, settings)} size={44} />
          <View style={ui.grow}>
            <T weight="semibold">{item.name}</T>
            <T variant="caption" color={item.low ? colors.review : colors.secondary}>
              {item.balance < 0 ? `Check stock · ${formatQuantity(-item.balance, item.unit)} used beyond recorded stock`
                : item.quantity ? `${formatQuantity(item.quantity, item.unit)} left${item.low ? ' · Almost out' : ''}` : 'Out of stock'}
            </T>
          </View>
        </Row>
        <Row>
          <Button compact icon="remove" disabled={!item.quantity} onPress={() => start('used', item)}>Used</Button>
          <Button compact icon="add" onPress={() => start('restock', item)}>Restock</Button>
          <Button compact kind="ghost" onPress={() => start('edit', item)}>Edit</Button>
        </Row>
      </Card>)}
      {hasPhotos ? <Press role="link" label="Open Food Facts photo credits"
        onPress={() => Linking.openURL('https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/tutorials/license-be-on-the-legal-side/')
          .catch((problem) => setScanMessage(problem.message))}>
        <T variant="caption">Product photos by Open Food Facts contributors · CC BY-SA</T>
      </Press> : null}
      </>}
    </>}
    </>}
  </Sheet>;
}
