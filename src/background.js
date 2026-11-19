// Keeps both phones in step while the app is closed: reads new Apple Health data (iPhone) and syncs.
// The system decides when this runs (Android about every 15 minutes, iOS when it judges best).
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { openDatabaseAsync } from 'expo-sqlite';
import { initialize } from './storage';
import { readHealthIntoDb } from './healthSync';
import { loadPairing, syncNow } from './syncClient';

export const BACKGROUND_SYNC = 'nutrition-journal-background-sync';

TaskManager.defineTask(BACKGROUND_SYNC, async () => {
  try {
    const db = await openDatabaseAsync('nutrition-journal.db');
    await initialize(db);
    await readHealthIntoDb(db).catch(() => {});
    if (await loadPairing()) await syncNow(db);
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function registerBackgroundSync() {
  const status = await BackgroundTask.getStatusAsync();
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) return false;
  if (!(await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC))) {
    await BackgroundTask.registerTaskAsync(BACKGROUND_SYNC, { minimumInterval: 15 });
  }
  return true;
}
