import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DateField } from './DateField';
import { longDay } from './format';
import { Button, Card, Field, IconButton, Notice, Press, Row, Segmented, T, styles as ui } from './ui';
import { colors } from './theme';
import { stores } from './shopping';

const storeOptions = stores.map((store) => ({ label: store, value: store }));

export default function ShoppingList({ list, meals, plans, today, onScan, onAdd, onStore, onCheck, onPlan, onPlanDone, onRemovePlan }) {
  const [page, setPage] = useState('list');
  const [draft, setDraft] = useState(null);
  const [name, setName] = useState('');
  const [selectedStore, setSelectedStore] = useState(stores[0]);
  const [mealId, setMealId] = useState(null);
  const [day, setDay] = useState(today);
  const [portions, setPortions] = useState('1');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const pending = useRef(false);

  async function run(task) {
    if (pending.current) return;
    pending.current = true;
    setWorking(true);
    setError('');
    try { await task(); } catch (problem) { setError(problem.message); }
    finally { pending.current = false; setWorking(false); }
  }

  function edit(item) {
    setDraft(item ?? {});
    setName(item?.name ?? '');
    setSelectedStore(item?.store ?? stores[0]);
    setPage('item');
    setError('');
  }

  const button = (view) => <Button icon="chevron-back" kind="ghost" disabled={working}
    onPress={() => { setPage(view); setError(''); }}>Shopping list</Button>;

  return <>
    {page === 'item' ? <>
      {button('list')}
      {draft.id ? <T weight="semibold">{draft.name}</T>
        : <Field label="Item name" value={name} onChangeText={setName} maxLength={100} />}
      <Segmented label="Store" options={storeOptions} value={selectedStore} onChange={setSelectedStore} />
      <Button kind="primary" disabled={working || !name.trim()} onPress={() => run(async () => {
        if (draft.id) await onStore(draft, selectedStore);
        else await onAdd(name, selectedStore);
        setPage('list');
      })}>{draft.id ? 'Save store' : 'Add to shopping list'}</Button>
      {draft.manualIds?.length ? <Button kind="danger" icon="trash-outline" disabled={working} onPress={() => run(async () => {
        await onCheck(draft.manualIds, null);
        setPage('list');
      })}>Remove added item</Button> : null}
    </> : page === 'plans' ? <>
      {button('list')}
      <T weight="semibold">Upcoming meals</T>
      {plans.filter((plan) => plan.day >= today).slice().sort((a, b) => a.day.localeCompare(b.day)).map((plan) =>
        <Card key={plan.id}>
          <Row><View style={ui.grow}>
            <T weight="semibold">{plan.name}</T>
            <T variant="caption">{longDay(plan.day)} · {plan.portions} {plan.portions === 1 ? 'portion' : 'portions'}</T>
          </View>
          <IconButton icon="close-outline" label={`Remove ${plan.name} from meal plan`} disabled={working}
            onPress={() => run(() => onRemovePlan(plan.id))} />
          </Row>
          <Button compact kind={plan.done ? 'ghost' : 'secondary'} icon={plan.done ? 'arrow-undo-outline' : 'checkmark'}
            disabled={working} onPress={() => run(() => onPlanDone(plan.id, !plan.done))}>{plan.done ? 'Done · Reopen' : 'Mark prepared'}</Button>
        </Card>)}
      {meals.length ? <>
        <DateField label="Meal date" value={day} min={today} onChange={setDay} />
        <Field label="Portions to plan" value={portions} onChangeText={setPortions} keyboardType="number-pad" maxLength={2} />
        <Card>
          <T weight="semibold">Choose a saved meal</T>
          {meals.map((meal) => <Press key={meal.id} selected={meal.id === mealId}
            onPress={() => setMealId(meal.id)} style={[ui.row, { minHeight: 48 }]} label={meal.name}>
            <Ionicons name={meal.id === mealId ? 'radio-button-on-outline' : 'radio-button-off-outline'} size={20}
              color={meal.id === mealId ? colors.accent : colors.secondary} />
            <T style={ui.grow}>{meal.name}</T>
          </Press>)}
        </Card>
        <Button kind="primary" icon="calendar-outline" disabled={working || !mealId} onPress={() => run(async () => {
          await onPlan(mealId, day, Number(portions));
          setMealId(null);
          setPage('list');
        })}>Plan meal</Button>
      </> : <Notice>Save a recipe or diary meal first. You can then plan it here to add any missing ingredients.</Notice>}
    </> : <>
      <Row>
        <Button compact style={ui.grow} icon="add" onPress={() => edit()}>Add item</Button>
        <Button compact style={ui.grow} icon="calendar-outline" onPress={() => setPage('plans')}>Plan meals</Button>
      </Row>
      {!list.needed.length ? <Notice>Your shopping list is clear.</Notice> : null}
      {stores.map((store) => {
        const rows = list.needed.filter((item) => item.store === store);
        const checked = list.checked.filter((item) => item.store === store);
        if (!rows.length && !checked.length) return null;
        return <Card key={store}>
          <Row><Ionicons name="cart-outline" size={18} color={colors.accent} /><T weight="semibold">{store}</T></Row>
          {rows.map((item) => <View key={item.id}>
            <Row>
              {item.manualIds.length ? <IconButton icon="square-outline" label={`Check off ${item.name}`} disabled={working}
                onPress={() => run(() => onCheck(item.manualIds, true))} /> : null}
              <View style={ui.grow}>
                <T weight="semibold">{item.name}</T>
                {item.quantity > 0 ? <T variant="caption">{item.quantity.toLocaleString()} {item.unit} to buy</T> : null}
                {item.planNames.length ? <T variant="caption" numberOfLines={2}>For {item.planNames.join(', ')}{item.unknown ? ' · Check amount' : ''}</T> : null}
                {item.restock > 0 ? <T variant="caption" color={colors.review}>Low stock{item.location ? ` · ${item.location}` : ''}</T> : null}
              </View>
              <IconButton icon="swap-horizontal-outline" label={`Change store for ${item.name}`} onPress={() => edit(item)} />
              <IconButton icon="barcode-outline" label={`Scan ${item.name}`} onPress={() => onScan(item)} />
            </Row>
          </View>)}
          {checked.map((item) => <Row key={item.id}>
            {item.manualIds.length ? <IconButton icon="checkmark-circle" tone={colors.accent}
              label={`Put ${item.name} back on the list`} disabled={working}
              onPress={() => run(() => onCheck(item.manualIds, false))} />
              : <Ionicons name="checkmark-circle" color={colors.accent} size={22} />}
            <View style={ui.grow}><T variant="caption">{item.name} · Picked up</T></View>
          </Row>)}
        </Card>;
      })}
    </>}
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
  </>;
}
