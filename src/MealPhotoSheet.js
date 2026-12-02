import React, { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Sheet } from './components';
import LabelPhoto, { mealLabels } from './LabelPhoto';
import { ingredientMatches } from './recipes';
import { mealSuggestions } from './mealPhoto';
import { mealOrder, reuseFood } from './foods';
import { numberOrNull } from './diary';
import { colors, space } from './theme';
import { Button, Card, Chip, Field, Notice, Press, Row, T, styles as ui } from './ui';

export default function MealPhotoSheet({ day, recents, initialMeal, makeId, onLog, onClose }) {
  const [meal, setMeal] = useState(initialMeal);
  const [suggestions, setSuggestions] = useState([]);
  const [looked, setLooked] = useState(false);
  const [reading, setReading] = useState(false);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState([]);
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  function search(name) {
    setError('');
    setQuery(name);
    const options = ingredientMatches(name, recents);
    setMatches(options);
    if (!options.length) setError('No matching food. Try a more specific name.');
  }

  async function log() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const entries = items.map(({ food, weight }) => {
        const grams = numberOrNull(weight);
        if (!(grams > 0) || grams > 10_000) throw new Error(`Enter the portion in grams for ${food.name}.`);
        return reuseFood(food, { id: makeId(), day, meal, weightGrams: grams });
      });
      await onLog(entries);
    } catch (problem) {
      setError(problem.message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <Sheet visible title="Log a meal photo" onClose={() => { if (!reading && !busy) onClose(); }}
    footer={<Button kind="primary" icon="checkmark" disabled={busy || reading || !items.length} onPress={log}>Log confirmed foods</Button>}>
    <T variant="caption">Choose the foods that match your plate and enter their weights.</T>
    <LabelPhoto title="Photograph meal" analyze={mealLabels} disabled={busy} onBusy={setReading} onResult={(result) => {
      setSuggestions(mealSuggestions(result));
      setLooked(true);
    }} />
    {suggestions.length ? <>
      <T weight="semibold">Photo suggestions</T>
      <View style={styles.chips}>
        {suggestions.map((name) => <Chip key={name} onPress={() => search(name)}>{name}</Chip>)}
      </View>
    </> : looked ? <Notice>No specific foods were identified. Add them by name below.</Notice> : null}
    <Row>
      <Field style={ui.grow} label="Find a food" value={query} onChangeText={(value) => { setQuery(value); setMatches([]); }}
        returnKeyType="search" onSubmitEditing={() => search(query)} />
      <Button compact disabled={!query.trim() || busy} onPress={() => search(query)}>Find</Button>
    </Row>
    {matches.length ? <Card>
      {matches.map((food, index) => <Press key={index} style={styles.result} onPress={() => {
        setItems((current) => [...current, { id: makeId(), food, weight: '' }]);
        setMatches([]);
        setQuery('');
      }}>
        <T>{food.name}</T>{food.brand ? <T variant="caption">{food.brand}</T> : null}
      </Press>)}
    </Card> : null}
    {items.length ? <>
      <T weight="semibold">Portions to log</T>
      {items.map((item) => <Row key={item.id}>
        <Field style={ui.grow} label={`${item.food.name} (g)`} keyboardType="decimal-pad" value={item.weight} editable={!busy}
          onChangeText={(weight) => setItems((current) => current.map((row) => row.id === item.id ? { ...row, weight } : row))} />
        <Button compact kind="ghost" disabled={busy} icon="close" label={`Remove ${item.food.name}`}
          onPress={() => setItems((current) => current.filter((row) => row.id !== item.id))} />
      </Row>)}
      <T variant="caption">Log to</T>
      <View style={styles.chips}>{mealOrder.slice(0, 4).map((item) => <Chip key={item} selected={item === meal}
        onPress={() => setMeal(item)}>{item}</Chip>)}</View>
    </> : null}
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
  </Sheet>;
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  result: { justifyContent: 'center', minHeight: 48 },
});
