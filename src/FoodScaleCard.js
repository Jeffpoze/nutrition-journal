// Settings: add the Arboleaf food scale once on this phone, see its battery, or forget it.
import React, { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from './theme';
import { Button, Card, Notice, Row, T, styles as ui } from './ui';
import { findScale, forgetScale, savedScale } from './foodScale';

export function FoodScaleCard() {
  const [scale, setScale] = useState(savedScale);
  const [state, setState] = useState('idle');
  const [error, setError] = useState('');

  async function add() {
    setError('');
    setState('finding');
    try {
      const found = await findScale(20);
      if (!found) setError('No food scale found. Press ON/TARE to wake it, close the Arboleaf app, and keep it near the phone.');
      setScale(found ?? savedScale());
    } catch (problem) {
      setError(problem.message);
    } finally {
      setState('idle');
    }
  }

  return <Card>
    <Row>
      <Ionicons name="scale-outline" size={22} color={scale ? colors.accent : colors.secondary} />
      <View style={ui.grow}>
        <T weight="semibold">Food scale</T>
        <T variant="caption">{scale ? `Arboleaf food scale added${scale.battery != null ? ` · battery ${scale.battery}%` : ''}`
          : 'Weigh food straight into your log. Only Arboleaf food scales are looked for.'}</T>
      </View>
    </Row>
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
    {state === 'finding' ? <Notice icon="bluetooth-outline" tone={colors.accent}>Looking for your food scale… press ON/TARE to wake it.</Notice> : null}
    {scale ? <Row>
      <View style={ui.grow}><Button icon="refresh" onPress={add} disabled={state === 'finding'}>Find it again</Button></View>
      <View style={ui.grow}><Button kind="ghost" icon="close-circle-outline" onPress={() => { forgetScale(); setScale(null); }}>Forget</Button></View>
    </Row> : <Button kind="primary" icon="add" onPress={add} disabled={state === 'finding'}>Add food scale</Button>}
    <T variant="caption">In Log food, tap the scale beside a food, or Weigh on scale on its serving. Close the Arboleaf app first: the scale talks to one app at a time.</T>
  </Card>;
}
