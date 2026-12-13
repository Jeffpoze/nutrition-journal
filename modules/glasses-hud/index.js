// Meta Ray-Ban Display glasses: one glanceable card, drawn by the phone over Bluetooth.
// Builds without the native module (Expo Go, older installs) see glassesSupported = false and nothing else changes.
import { PermissionsAndroid, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

const native = requireOptionalNativeModule('GlassesHud');

export const glassesSupported = Boolean(native);

export const offState = { registration: 'unavailable', display: 'off', needsGlassesAppUpdate: false, error: null };

const normalize = (state) => ({ ...offState, ...state, error: state?.error ?? null });

// Android 12+ asks for "Nearby devices" before the toolkit may talk to the glasses.
async function allowBluetooth() {
  if (Platform.OS !== 'android' || Platform.Version < 31) return;
  const permission = PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT;
  if (await PermissionsAndroid.check(permission)) return;
  const result = await PermissionsAndroid.request(permission);
  if (result !== PermissionsAndroid.RESULTS.GRANTED) {
    throw new Error('Allow Nearby devices for NutriJournal in Android Settings to use your glasses.');
  }
}

export async function prepareGlasses() {
  if (!native) return offState;
  await allowBluetooth();
  return normalize(await native.prepare());
}

export async function glassesState() {
  return native ? normalize(await native.getState()) : offState;
}

// Opens Meta AI to connect NutriJournal; the result arrives as a state change.
export const registerGlasses = () => native?.register();
export const unregisterGlasses = () => native?.unregister();

// Draws the card, connecting first if needed. Sending again replaces the whole card.
export const showOnGlasses = (card) => native?.show(card);
export const stopGlasses = () => native?.stop();
export const openGlassesAppUpdate = () => native?.openGlassesAppUpdate();

export function onGlassesState(listener) {
  const subscription = native?.addListener('onStateChange', (state) => listener(normalize(state)));
  return () => subscription?.remove();
}

export function onGlassesAction(listener) {
  const subscription = native?.addListener('onAction', ({ id }) => listener(id));
  return () => subscription?.remove();
}
