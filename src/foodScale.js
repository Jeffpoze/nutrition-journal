// The Arboleaf food scale on this phone: find it once, remember it, connect straight to it after that.
// Scans only for devices advertising the Qingniu service and named QN-KS, so other Bluetooth devices never show up.
// What's remembered (the scale's id on this phone) stays on this phone: ids differ between iPhone and Android.
// While connected, the last frames are kept in Documents/food-scale-frames.json for decoding new readings (units).
import { File, Paths } from 'expo-file-system';
import { ble, hexOf, permitBluetooth } from './ble';
import { NAME } from './kitchenScale';
import { fromHex, NOTIFY, SERVICE } from './qnScale';

const ADVERTISED = '0000ffe0-0000-1000-8000-00805f9b34fb';
const BATTERY_SERVICE = '0000180f-0000-1000-8000-00805f9b34fb';
const BATTERY = '00002a19-0000-1000-8000-00805f9b34fb';
const savedFile = () => new File(Paths.document, 'food-scale.json');
const framesFile = () => new File(Paths.document, 'food-scale-frames.json');

export function savedScale() {
  try {
    const file = savedFile();
    return file.exists ? JSON.parse(file.textSync()) : null;
  } catch {
    return null;
  }
}

// Writing needs the file to exist first, so create it (or replace it) before writing.
function save(file, text) {
  try {
    if (!file.exists) file.create();
    file.writeSync(text);
  } catch (problem) {
    console.warn('Could not save ' + file.name + ': ' + problem.message);
  }
}

function remember(scale) {
  save(savedFile(), JSON.stringify(scale));
}

export function forgetScale() {
  try { const file = savedFile(); if (file.exists) file.delete(); } catch { /* nothing saved */ }
}

// Looks for an Arboleaf food scale for up to `seconds`. Resolves with the first one found, or null.
export async function findScale(seconds = 15) {
  if (!(await permitBluetooth())) throw new Error('Bluetooth is off for NutriJournal. Allow it in the phone settings.');
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { ble().stopDeviceScan(); resolve(null); }, seconds * 1000);
    ble().startDeviceScan([ADVERTISED], null, (problem, device) => {
      if (problem) { clearTimeout(timer); ble().stopDeviceScan(); reject(problem); return; }
      if (!device || !NAME.test(device.name ?? device.localName ?? '')) return;
      clearTimeout(timer);
      ble().stopDeviceScan();
      const scale = { id: device.id, name: device.name ?? device.localName, addedAt: new Date().toISOString() };
      remember(scale);
      resolve(scale);
    });
  });
}

// Connects to the remembered scale (finding it first if needed) and streams decoded readings to `onFrame`.
// Returns a function that disconnects.
export async function connectScale({ onFrame, onDisconnect, onBattery }) {
  if (!(await permitBluetooth())) throw new Error('Bluetooth is off for NutriJournal. Allow it in the phone settings.');
  let scale = savedScale();
  let device = null;
  if (scale) {
    try { device = await ble().connectToDevice(scale.id, { timeout: 6000 }); } catch { device = null; }
  }
  if (!device) {
    scale = await findScale(12);
    if (!scale) throw new Error('Food scale not found. Press ON/TARE to wake it, and close the Arboleaf app.');
    device = await ble().connectToDevice(scale.id, { timeout: 8000 });
  }
  await device.discoverAllServicesAndCharacteristics();
  try {
    const battery = await device.readCharacteristicForService(BATTERY_SERVICE, BATTERY);
    const level = fromHex(hexOf(battery.value) ?? '')[0];
    if (level != null) { onBattery?.(level); remember({ ...scale, battery: level, seenAt: new Date().toISOString() }); }
  } catch { /* battery is optional */ }
  const frames = [];
  let saved = Date.now();
  const flush = () => save(framesFile(), JSON.stringify({ at: new Date().toISOString(), frames }));
  const subscription = device.monitorCharacteristicForService(SERVICE, NOTIFY, (issue, value) => {
    if (issue) return;
    const hex = hexOf(value?.value);
    if (!hex) return;
    const previous = frames[frames.length - 1];
    if (previous?.hex !== hex) frames.push({ t: Date.now(), hex });
    if (frames.length > 600) frames.shift();
    if (Date.now() - saved > 3000) { saved = Date.now(); flush(); }
    onFrame(fromHex(hex));
  });
  const watch = device.onDisconnected(() => { flush(); onDisconnect?.(); });
  return () => {
    flush();
    subscription.remove();
    watch.remove();
    device.cancelConnection().catch(() => {});
  };
}
