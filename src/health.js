// Apple Health exists only on iPhone. Android reads nothing until Health Connect is added.
export const healthSupported = false;
export const healthAvailable = () => false;
export async function connectHealth() {
  throw new Error('Apple Health is only on iPhone.');
}
export async function fetchHealthChanges() {
  return {};
}
export async function fetchMedicationDoses() {
  return [];
}
