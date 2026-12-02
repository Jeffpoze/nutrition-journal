import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Svg, { Ellipse, Path, Rect } from 'react-native-svg';
import { colors } from './theme';

const monsterVarietyPackPhoto = require('../assets/monster-ultra-variety-pack.png');

const foods = [
  [/\b(broccoli|brocoli)\b/, '🥦'],
  [/\b(rice|riz|basmati)\b/, '🍚'],
  [/\b(chicken|poulet|turkey|dinde)\b/, '🍗'],
  [/\b(egg|eggs|oeuf|oeufs|œuf|œufs)\b/, '🥚'],
  [/\b(tilapia|salmon|tuna|fish|poisson|saumon|thon)\b/, '🐟'],
  [/\b(beef|steak|pork|boeuf|bœuf|porc)\b/, '🥩'],
  [/\b(spinach|epinards?|lettuce|salad|salade)\b/, '🥬'],
  [/\b(potato|potatoes|fries|patate|frites)\b/, '🥔'],
  [/\b(banana|banane)\b/, '🍌'],
  [/\b(apple|pomme)\b/, '🍎'],
  [/\b(yogurt|yoghurt|yogourt|yaourt|milk|lait)\b/, '🥛'],
  [/\b(bread|toast|pain)\b/, '🍞'],
  [/\b(coffee|cafe)\b/, '☕'],
  [/\b(soda|energy drink)\b/, '🥤'],
  [/\b(beans?|lentils?|chickpeas?|haricots?|lentilles?)\b/, '🫘'],
  [/\b(carrot|carrots|carottes?)\b/, '🥕'],
  [/\b(tomato|tomatoes|tomates?)\b/, '🍅'],
  [/\b(berries|blueberr(?:y|ies)|bleuets?)\b/, '🫐'],
  [/\b(cheese|fromage)\b/, '🧀'],
  [/\b(pasta|spaghetti|noodles|pates)\b/, '🍝'],
  [/\b(spices?|pepper|paprika|poivre|piment)\b/, '🌶️'],
];

const exercises = [
  [/push.?up|pompe/, 'human-handsdown'],
  [/pull.?down|pull.?up|chin.?up/, 'human-handsup'],
  [/row|rameur/, 'rowing'],
  [/leg extension/, 'seat'],
  [/chest press|bench|overhead press|squat|deadlift/, 'weight-lifter'],
  [/curl|tricep/, 'arm-flex'],
  [/walk|run|march/, 'shoe-print'],
  [/plank|stretch|yoga/, 'yoga'],
];

function MonsterCan({ light }) {
  return <Svg width={24} height={24} viewBox="0 0 24 24">
    <Rect x={6} y={3} width={12} height={19} rx={2.5} fill={light ? '#F4F7EB' : '#17251A'} stroke="#809080" />
    <Ellipse cx={12} cy={4} rx={5.6} ry={1.4} fill="#BEC8BE" />
    <Path d="M9 8.5l1.2 2-.2 2.7 1.3 2.7m.1-8.3 1 2.7-.1 2.7 1 3.2m.7-8.7.7 2.9-.1 2.7.8 2.8"
      fill="none" stroke={light ? '#406737' : '#ABF266'} strokeWidth={1.5} strokeLinecap="round" />
  </Svg>;
}

function ProteinBar({ barebells }) {
  return <Svg width={24} height={24} viewBox="0 0 24 24">
    <Path d="M3 7l2 1 1-1h12l1 1 2-1v10l-2-1-1 1H6l-1-1-2 1z" fill={barebells ? '#6A88D6' : '#AC693D'} />
    <Rect x={6} y={8} width={12} height={8} rx={2} fill={barebells ? '#E3E9FF' : '#F6D5AD'} />
    <Path d="M10 10v4m0-4h2.2c1.2 0 1.2 2 0 2H10m2.2 0c1.2 0 1.2 2 0 2H10"
      fill="none" stroke={barebells ? '#263971' : '#6D3720'} strokeWidth={1.15} strokeLinecap="round" />
  </Svg>;
}

function FoodBadge({ photo, size, children }) {
  const [status, setStatus] = useState('loading');
  return <View style={[styles.badge, { width: size, height: size }]} accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants">
    {status !== 'ready' ? children : null}
    {photo && status !== 'failed' ? <Image source={photo} resizeMode="contain" fadeDuration={0}
      style={[styles.photo, status !== 'ready' && styles.hidden]} onLoad={() => setStatus('ready')} onError={() => setStatus('failed')} /> : null}
  </View>;
}

export function FoodIcon({ name, brand, photoUrl, size = 32 }) {
  const words = [name, brand].filter(Boolean).join(' ').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const monster = /\bmonster\b/.test(words);
  const barebells = /\bbarebells\b/.test(words);
  const proteinBar = barebells || /\b(protein bars?|barres? proteinees?)\b/.test(words);
  const symbol = foods.find(([pattern]) => pattern.test(words))?.[1];
  const bundledPhoto = /^monster energy ultra variety pack$/i.test(name?.trim()) ? monsterVarietyPackPhoto : null;
  const photo = photoUrl ? { uri: photoUrl } : bundledPhoto;
  return <FoodBadge key={photoUrl ?? bundledPhoto} photo={photo} size={size}>
    {monster ? <MonsterCan light={/\b(ultra|white|blanc)\b/.test(words)} />
      : proteinBar ? <ProteinBar barebells={barebells} />
      : symbol ? <Text style={styles.emoji} allowFontScaling={false}>{symbol}</Text>
      : <MaterialCommunityIcons name="food-apple-outline" color={colors.secondary} size={18} />}
  </FoodBadge>;
}

export function ExerciseIcon({ name }) {
  const icon = exercises.find(([pattern]) => pattern.test(String(name ?? '').toLowerCase()))?.[1] ?? 'dumbbell';
  return <View style={styles.badge} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <MaterialCommunityIcons name={icon} color={colors.accent} size={19} />
  </View>;
}

const styles = StyleSheet.create({
  badge: { width: 32, height: 32, borderRadius: 10, backgroundColor: colors.elevated, alignItems: 'center', justifyContent: 'center' },
  photo: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%', borderRadius: 10 },
  hidden: { opacity: 0 },
  emoji: { fontSize: 19, lineHeight: 24 },
});
