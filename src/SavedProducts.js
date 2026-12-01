import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Sheet } from './components';
import { FoodIcon } from './ItemIcons';
import PackageLabelEditor from './PackageLabelEditor';
import { listSavedPackages } from './packageLabels';
import { colors, space } from './theme';
import { Card, Empty, Field, Press, T, styles as ui } from './ui';

export default function SavedProducts({ settings, onSave }) {
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null);
  const products = listSavedPackages(settings, query);

  return <>
    {products.length || query ? <Field label="Find a saved product" value={query} onChangeText={setQuery}
      placeholder="Name, brand, or barcode" autoCorrect={false} /> : null}
    {products.length ? <Card padded={false}>
      {products.map((product, index) => <Press key={product.barcode} style={[ui.row, styles.product, index > 0 && styles.divider]}
        label={`Edit ${product.name}`} onPress={() => setEditing(product)}>
        <FoodIcon name={product.name} brand={product.brand} />
        <View style={ui.grow}>
          <T weight="semibold">{product.name}</T>
          <T variant="caption">{[product.brand, product.barcode].filter(Boolean).join(' · ')}</T>
          {product.directions ? <T variant="caption">Cooking directions saved</T> : null}
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
      </Press>)}
    </Card> : <Empty icon="pricetags-outline" title={query ? 'No matches' : 'No saved products yet'}
      body={query ? 'Try another name, brand, or barcode.' : 'Confirm a package label with a barcode to save it here.'} />}
    {editing ? <Sheet visible title="Edit saved product" subtitle={editing.name} onClose={() => setEditing(null)}>
      <PackageLabelEditor lockBarcode product={editing} onCancel={() => setEditing(null)} onConfirm={async (product) => {
        await onSave(product);
        setEditing(null);
      }} />
    </Sheet> : null}
  </>;
}

const styles = StyleSheet.create({
  product: { minHeight: 56, paddingHorizontal: space.md, paddingVertical: space.sm },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
});
