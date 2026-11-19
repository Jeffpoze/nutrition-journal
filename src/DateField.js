// Date inputs that behave natively on each phone: a compact picker on iPhone, the system dialog on Android.
// Also the Progress range picker: preset ranges, everything, or any two dates.
import React, { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { colors, space } from './theme';
import { Button, Row, Segmented, T, styles as ui } from './ui';
import { shortDay } from './format';

const toDate = (day) => new Date(day + 'T12:00:00');
const toDay = (date) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
};

export function DateField({ label, value, onChange, min, max, mode = 'date' }) {
  const [picking, setPicking] = useState(false);
  const minimumDate = min ? toDate(min) : undefined;
  const maximumDate = max ? toDate(max) : undefined;
  return <Row>
    <T variant="caption" weight="semibold" style={ui.grow}>{label}</T>
    {Platform.OS === 'ios'
      ? <DateTimePicker value={toDate(value)} mode={mode} display="compact" themeVariant="dark" accentColor={colors.accent}
        minimumDate={minimumDate} maximumDate={maximumDate} onChange={(_, date) => date && onChange(toDay(date))} />
      : <Button compact icon="calendar-outline" onPress={() => setPicking(true)}>{shortDay(value)}</Button>}
    {picking ? <DateTimePicker value={toDate(value)} mode="date" minimumDate={minimumDate} maximumDate={maximumDate}
      onChange={(event, date) => { setPicking(false); if (event.type === 'set' && date) onChange(toDay(date)); }} /> : null}
  </Row>;
}

export const rangeOptions = [
  { value: '7', label: '7 d' }, { value: '30', label: '30 d' }, { value: '90', label: '90 d' },
  { value: 'all', label: 'All' }, { value: 'custom', label: 'Custom' },
];

export function RangePicker({ range, today, onPreset, onCustom }) {
  return <View style={styles.range}>
    <Segmented label="Date range" value={range.key} onChange={onPreset} options={rangeOptions} />
    {range.key === 'custom' ? <View style={styles.custom}>
      <DateField label="From" value={range.from} max={range.to} onChange={(from) => onCustom({ from, to: range.to })} />
      <DateField label="To" value={range.to} min={range.from} max={today} onChange={(to) => onCustom({ from: range.from, to })} />
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  range: { gap: space.sm },
  custom: { gap: space.sm, paddingHorizontal: space.xs },
});
