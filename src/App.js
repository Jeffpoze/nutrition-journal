import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { getDocumentAsync } from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { randomUUID } from 'expo-crypto';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import { useFonts, Inter_400Regular, Inter_600SemiBold, Inter_800ExtraBold } from '@expo-google-fonts/inter';
import { importPlan, localDay, overlaps, parseCronometer } from './diary';
import * as storage from './storage';
import { buildBackup, readBackup, restoreExtras, restorePlan } from './backup';
import { copyDay, foodKey, lastDays, makeMeal, rangeSummary, recentFoods, shiftDay, toFood, weekOf } from './foods';
import { colors, space, touch } from './theme';
import { Press, T, Toast } from './ui';
import { EntrySheet, MealBuilder, Sheet } from './components';
import { DiaryScreen, ProgressScreen, TodayScreen } from './screens';
import { ImportReview, SettingsScreen } from './SettingsScreen';
import LogFoodSheet from './LogFoodSheet';
import WorkoutSheet from './WorkoutSheet';
import { connectHealth, healthSupported } from './health';
import { readHealthIntoDb } from './healthSync';
import { registerBackgroundSync } from './background';
import { BodyCard, DoseSheet, DosesCard, HealthSettings, WeightCard } from './BodyViews';
import { TodayDashboard } from './Dashboard';
import { eraseServerCopy, joinPairing, leavePairing, loadPairing, pendingCount, startPairing, syncNow, syncUrl } from './syncClient';
import { readPairingCode } from './sync';
import { JoinSheet, PairingSheet, SyncCard } from './SyncViews';
import { dailyTotals } from './healthData';
import { dayTotals } from './foods';
import { defaultRoutine, progress as workoutProgress, startSession, weekCount } from './training';
import { shortDay } from './format';

const appVersion = require('../app.json').expo.version;
// The build number is stamped by app.config.js at build time.
const appBuild = Constants.expoConfig?.extra?.build;
const plural = (count, word) => count + ' ' + (count === 1 ? word : /[^aeiou]y$/.test(word) ? word.slice(0, -1) + 'ies' : word + 's');
const tabs = [
  { key: 'today', label: 'Today', icon: 'today' },
  { key: 'diary', label: 'Diary', icon: 'book' },
  { key: 'progress', label: 'Progress', icon: 'stats-chart' },
  { key: 'settings', label: 'Settings', icon: 'settings' },
];

function TabBar({ tab, onChange, onAdd }) {
  const insets = useSafeAreaInsets();
  const item = (entry) => {
    const active = tab === entry.key;
    return <Press key={entry.key} role="tab" selected={active} label={entry.label} onPress={() => onChange(entry.key)} style={styles.tab}>
      <Ionicons name={active ? entry.icon : entry.icon + '-outline'} size={24} color={active ? colors.accent : colors.secondary} />
      <T variant="caption" weight={active ? 'semibold' : undefined} color={active ? colors.text : colors.secondary}>{entry.label}</T>
    </Press>;
  };
  // The center button is the one lime element on every screen: it opens the quick actions.
  return <View style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, space.sm) }]} accessibilityRole="tablist">
    {tabs.slice(0, 2).map(item)}
    <Press onPress={onAdd} label="Add" hint="Log food, scan a barcode and more" style={styles.addSlot}>
      <View style={styles.add}><Ionicons name="add" size={30} color={colors.background} /></View>
    </Press>
    {tabs.slice(2).map(item)}
  </View>;
}

function QuickActions({ visible, onClose, actions }) {
  return <Sheet visible={visible} onClose={onClose} title="Add">
    <View style={styles.actions}>
      {actions.map((action) => <Press key={action.label} onPress={action.onPress} disabled={!action.onPress}
        label={action.label} hint={action.note} style={styles.action}>
        <View style={styles.actionIcon}><Ionicons name={action.icon} size={26} color={action.onPress ? colors.accent : colors.secondary} /></View>
        <T weight="semibold" style={styles.center}>{action.label}</T>
        {action.note ? <T variant="caption" style={styles.center}>{action.note}</T> : null}
      </Press>)}
    </View>
  </Sheet>;
}

function Journal() {
  const db = useSQLiteContext();
  const [tab, setTab] = useState('today');
  const [today, setToday] = useState(localDay);
  const [diaryDay, setDiaryDay] = useState(localDay);
  const [entries, setEntries] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [settings, setSettings] = useState({});
  const [range, setRange] = useState(7);
  const [log, setLog] = useState(null);
  const [open, setOpen] = useState(null);
  const [review, setReview] = useState(null);
  const [selected, setSelected] = useState({});
  const [toast, setToast] = useState(null);
  const [adding, setAdding] = useState(false);
  const [workouts, setWorkouts] = useState([]);
  const [workout, setWorkout] = useState(null);
  const [healthRecords, setHealthRecords] = useState([]);
  const [healthErrors, setHealthErrors] = useState({});
  const [doses, setDoses] = useState([]);
  const [dosing, setDosing] = useState(false);
  const [meals, setMeals] = useState([]);
  const [building, setBuilding] = useState(null);
  const settingsRef = useRef({});
  const [syncStatus, setSyncStatus] = useState({ configured: Boolean(syncUrl), paired: false, last: null, pending: 0 });
  const [pairCode, setPairCode] = useState(null);
  const [joining, setJoining] = useState(false);
  const syncTimer = useRef(null);
  const syncRunning = useRef(false);
  // Shown only when a sync takes a while (the first one after pairing), so routine syncs don't flicker.
  const [syncSlow, setSyncSlow] = useState(false);
  const reloadRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const reload = useCallback(async ({ fromSync = false } = {}) => {
    const [all, favs, prefs, sessions, health, doseList, mealList] = await Promise.all([storage.readEntries(db), storage.readFavorites(db),
      storage.readSettings(db), storage.readRecords(db, 'workouts'), storage.readHealthSamples(db), storage.readRecords(db, 'doses'),
      storage.readRecords(db, 'meals')]);
    setMeals(mealList);
    setEntries(all);
    setWorkouts(sessions);
    setHealthRecords(health);
    setDoses(doseList.sort((a, b) => (a.takenAt < b.takenAt ? 1 : -1)));
    settingsRef.current = prefs;
    if (!fromSync) scheduleSync();
    setFavorites(favs);
    setSettings(prefs);
  }, [db]);

  useEffect(() => {
    reload().catch((error) => Alert.alert('Could not read the journal', error.message));
  }, [reload]);
  reloadRef.current = reload;

  async function refreshSync() {
    const pairing = await loadPairing().catch(() => null);
    const row = await db.getFirstAsync("SELECT value FROM settings WHERE key = 'syncLast'");
    setSyncStatus({ configured: Boolean(syncUrl), paired: Boolean(pairing), last: row ? JSON.parse(row.value) : null, pending: await pendingCount(db) });
  }

  // Sync runs shortly after local changes, on open, and every minute while the app is open.
  // It never blocks saving: changes wait in the log and upload when the connection is back.
  function scheduleSync(delay = 2500) {
    clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(runSyncNow, delay);
  }

  async function runSyncNow({ loud = false } = {}) {
    if (syncRunning.current) return;
    syncRunning.current = true;
    const slow = setTimeout(() => setSyncSlow(true), loud ? 0 : 1200);
    try {
      const result = await syncNow(db);
      if (result?.pulled) await reloadRef.current({ fromSync: true });
      if (loud) setToast({ message: result ? `Synced · ${result.pushed} sent, ${result.pulled} received` : 'Sync is off on this phone' });
    } catch (error) {
      if (loud) Alert.alert('Sync', error.message);
    } finally {
      clearTimeout(slow);
      setSyncSlow(false);
      syncRunning.current = false;
      refreshSync().catch(() => {});
    }
  }

  useEffect(() => {
    scheduleSync(500);
    registerBackgroundSync().catch(() => {});
    const timer = setInterval(() => { if (AppState.currentState === 'active') runSyncNow(); }, 60_000);
    return () => { clearInterval(timer); clearTimeout(syncTimer.current); };
  }, []);

  function startSync() {
    run(async () => {
      const code = await startPairing(db);
      setPairCode(code);
      await refreshSync();
      runSyncNow();
    });
  }

  function joinSync(code) {
    readPairingCode(code);
    run(async () => {
      await joinPairing(db, code);
      setJoining(false);
      setToast({ message: 'Paired · bringing in data from your other phone' });
      await runSyncNow({ loud: false });
      await reload({ fromSync: true });
    });
  }

  function leaveSync() {
    Alert.alert('Stop syncing on this phone?', 'Data on this phone stays. The other phone keeps syncing with the server.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Stop', style: 'destructive', onPress: () => run(async () => { await leavePairing(db); await refreshSync(); }) },
    ]);
  }

  function eraseSync() {
    Alert.alert('Delete the synced copy?', 'The encrypted copy on the server is deleted and sync stops here. Data on each phone stays. The other phone will need to pair again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => run(async () => { await eraseServerCopy(db); await refreshSync(); }) },
    ]);
  }

  // Keep "Today" correct when the app comes back after midnight, and pick up new Health data.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      setToday(localDay());
      if (settingsRef.current.healthConnected) syncHealth({ quiet: true });
      scheduleSync(300);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { if (settingsRef.current.healthConnected) syncHealth({ quiet: true }); }, 800);
    return () => clearTimeout(timer);
  }, []);

  // Incremental, read-only sync. Each type keeps its own anchor so repeated syncs never duplicate samples.
  const syncing = useRef(false);
  async function syncHealth({ quiet = false, ask = false } = {}) {
    if (syncing.current) return;
    syncing.current = true;
    try {
      const { errors } = await readHealthIntoDb(db, { ask });
      setHealthErrors(errors);
      await reload();
      if (!quiet) setToast({ message: 'Apple Health synced' });
    } catch (error) {
      if (!quiet) Alert.alert('Apple Health', error.message);
    } finally {
      syncing.current = false;
    }
  }

  function connect() {
    run(async () => {
      await connectHealth();
      await storage.writeSetting(db, 'healthConnected', true);
      settingsRef.current = { ...settingsRef.current, healthConnected: true };
      await syncHealth({ ask: true });
    });
  }

  function disconnect() {
    Alert.alert('Disconnect Apple Health?', 'Health data stays in the Health app. Copies in this app are removed. To stop access completely, turn it off in the Health app too.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Disconnect', style: 'destructive', onPress: () => run(async () => {
        await db.withExclusiveTransactionAsync(async (transaction) => {
          await storage.clearHealthSamples(transaction);
          for (const dose of doses.filter((item) => item.origin === 'health')) await storage.hideRecord(transaction, 'doses', dose.id);
          await storage.writeSetting(transaction, 'healthConnected', false);
          await storage.writeSetting(transaction, 'healthAnchors', {});
        });
        await reload();
      }) },
    ]);
  }

  function saveDose(values) {
    run(async () => {
      const dose = { id: randomUUID(), day: localDay(new Date(values.takenAt)), origin: 'manual', ...values };
      await storage.putRecord(db, 'doses', dose);
      await reload();
      setDosing(false);
      setToast({ message: `Logged ${dose.medication}`, action: 'Undo', onAction: async () => {
        await storage.hideRecord(db, 'doses', dose.id);
        await reload();
      } });
    });
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab !== 'today') {
        setTab('today');
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [tab]);

  async function run(task) {
    if (lock.current) return undefined;
    lock.current = true;
    setBusy(true);
    try {
      return await task();
    } catch (error) {
      Alert.alert('Nutrition Journal', error.message);
      return undefined;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const visible = useMemo(() => entries.filter((entry) => !entry.hidden), [entries]);
  const onDay = (day) => visible.filter((entry) => entry.day === day);
  const goals = settings.goals ?? {};
  const recents = useMemo(() => recentFoods(entries), [entries]);
  const favoriteKeys = useMemo(() => new Set(favorites.map((food) => food.key)), [favorites]);
  const week = useMemo(() => new Set(weekOf(diaryDay)), [diaryDay]);
  const progress = useMemo(() => rangeSummary(visible, lastDays(today, range)), [visible, today, range]);

  // iOS drops a sheet presented while another is still closing, so wait for the detail sheet to go.
  function afterSheet(task) {
    if (!open && !adding) return task();
    setOpen(null);
    setAdding(false);
    setTimeout(task, 400);
  }

  const routine = settings.routine ?? defaultRoutine;
  const todaySession = workouts.find((session) => session.day === today && session.routineId === routine.id);
  const trainingWeek = weekCount(workouts, routine, today);

  // Opens today's session, creating it on first start. Every change is saved at once so closing the app keeps it.
  function openWorkout() {
    afterSheet(() => run(async () => {
      if (todaySession) return setWorkout(todaySession);
      const session = startSession(routine, { id: randomUUID(), day: today, startedAt: new Date().toISOString() });
      await storage.putRecord(db, 'workouts', session);
      setWorkouts((list) => [session, ...list]);
      setWorkout(session);
    }));
  }

  function changeWorkout(session) {
    setWorkout(session);
    setWorkouts((list) => list.map((item) => item.id === session.id ? session : item));
    storage.putRecord(db, 'workouts', session).catch((error) => Alert.alert('Could not save the workout', error.message));
  }

  function finishWorkout() {
    run(async () => {
      const finished = { ...workout, finishedAt: workout.finishedAt ?? new Date().toISOString() };
      await storage.putRecord(db, 'workouts', finished);
      await reload();
      setWorkout(null);
      const { done, total } = workoutProgress(finished);
      setToast({ message: `Workout saved · ${done} of ${total} exercises` });
    });
  }

  function discardWorkout() {
    run(async () => {
      await storage.hideRecord(db, 'workouts', workout.id);
      await reload();
      setWorkout(null);
    });
  }

  // Quick actions log to the date on screen: the Diary's date there, otherwise today.
  const targetDay = tab === 'diary' ? diaryDay : today;
  const yesterday = shiftDay(today, -1);
  const quickActions = [
    { label: 'Log food', icon: 'restaurant-outline', onPress: () => startLog(targetDay) },
    { label: 'Scan food', icon: 'barcode-outline', onPress: () => startLog(targetDay, undefined, { mode: 'scan' }) },
    { label: 'Manual entry', icon: 'create-outline', onPress: () => startLog(targetDay, undefined, { mode: 'manual' }) },
    { label: 'Copy yesterday', icon: 'copy-outline', onPress: onDay(yesterday).some((entry) => entry.source !== 'summary')
      ? () => afterSheet(() => copyToToday(yesterday)) : undefined, note: onDay(yesterday).length ? undefined : 'Nothing yesterday' },
    { label: todaySession && !todaySession.finishedAt ? 'Continue workout' : 'Workout', icon: 'barbell-outline', onPress: openWorkout },
    { label: 'Medication dose', icon: 'medical-outline', onPress: () => afterSheet(() => setDosing(true)) },
    healthSupported && settings.healthConnected
      ? { label: 'Sync Health', icon: 'heart-outline', onPress: () => afterSheet(() => syncHealth()) }
      : { label: 'Weigh-in', icon: 'scale-outline', note: healthSupported ? 'Connect Apple Health' : 'From your iPhone soon' },
  ];

  function startLog(day, meal, extra = {}) {
    if (onDay(day).some((entry) => entry.source === 'summary')) {
      Alert.alert('Daily total on this date', 'This date uses a Cronometer daily total. Remove it in the Diary before logging individual foods.');
      return;
    }
    afterSheet(() => setLog({ day, meal: meal ?? defaultMeal(), ...extra }));
  }

  // Asks before saving a food that looks like one already logged. Resolves true once saved.
  function confirmSimilar(name) {
    return new Promise((resolve) => Alert.alert('Similar food already logged', `${name} is already in this meal. Add another serving?`, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Add serving', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }));
  }

  async function saveEntry(entry, { editing }) {
    const current = (await storage.readEntries(db, entry.day)).filter((item) => !item.hidden && item.id !== entry.id);
    if (current.some((item) => item.source === 'summary')) {
      throw new Error('This date uses a Cronometer daily total. Remove it before logging foods.');
    }
    if (!editing && current.some((item) => overlaps(item, entry)) && !(await confirmSimilar(entry.name))) return false;
    await storage.putEntry(db, entry);
    await reload();
    setLog(null);
    setToast({ message: editing ? 'Changes saved' : `Saved ${entry.name} to ${entry.meal}${entry.day === today ? '' : ' · ' + shortDay(entry.day)}` });
    return true;
  }

  // Logs every food of a saved meal at once. Resolves true once saved.
  async function saveMany(items, name) {
    const day = items[0]?.day;
    const current = (await storage.readEntries(db, day)).filter((item) => !item.hidden);
    if (current.some((item) => item.source === 'summary')) throw new Error('This date uses a Cronometer daily total. Remove it before logging foods.');
    await db.withExclusiveTransactionAsync(async (transaction) => {
      for (const item of items) await storage.putEntry(transaction, item);
    });
    await reload();
    setLog(null);
    setToast({ message: `Logged ${name} · ${plural(items.length, 'food')}`, action: 'Undo', onAction: async () => {
      await db.withExclusiveTransactionAsync(async (transaction) => {
        for (const item of items) await storage.hideEntry(transaction, item.id);
      });
      await reload();
    } });
    return true;
  }

  function saveMeal(name, chosen) {
    const saved = makeMeal(name, chosen, { id: randomUUID(), day: today });
    run(async () => {
      await storage.putRecord(db, 'meals', saved);
      await reload();
      setBuilding(null);
      setToast({ message: `Saved ${saved.name} · find it under Meals in Log food` });
    });
  }

  function deleteMeal(saved) {
    Alert.alert(`Delete ${saved.name}?`, 'Foods you already logged from it stay in your diary.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => run(async () => {
        await storage.hideRecord(db, 'meals', saved.id);
        await reload();
        setLog(null);
      }) },
    ]);
  }

  function remove(entry) {
    run(async () => {
      await storage.hideEntry(db, entry.id);
      await reload();
      setOpen(null);
      setToast({ message: `Removed ${entry.name}`, action: 'Undo', onAction: async () => {
        await storage.unhideEntry(db, entry.id);
        await reload();
        setToast({ message: `Restored ${entry.name}` });
      } });
    });
  }

  function toggleFavorite(entry) {
    run(async () => {
      const key = foodKey(entry);
      if (favoriteKeys.has(key)) await storage.removeFavorite(db, key);
      else await storage.putFavorite(db, { ...toFood(entry), key });
      await reload();
    });
  }

  function copyToToday(from = diaryDay) {
    const source = onDay(from);
    const copies = copyDay(source, { day: today, makeId: randomUUID });
    if (!copies.length) return;
    Alert.alert(`Copy ${plural(copies.length, 'food')} to today?`, 'Each copy is a new entry in the same meal. The original day is unchanged.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Copy', onPress: () => run(async () => {
        if (onDay(today).some((entry) => entry.source === 'summary')) throw new Error('Today uses a Cronometer daily total.');
        await db.withExclusiveTransactionAsync(async (transaction) => {
          for (const entry of copies) await storage.putEntry(transaction, entry);
        });
        await reload();
        setToast({ message: `Copied ${plural(copies.length, 'food')} to today`, action: 'Undo', onAction: async () => {
          await db.withExclusiveTransactionAsync(async (transaction) => {
            for (const entry of copies) await storage.hideEntry(transaction, entry.id);
          });
          await reload();
        } });
      }) },
    ]);
  }

  // Reads a picked file, then deletes the app's cached copy. Returns null if canceled.
  async function pickText(kind, limit = 15_000_000) {
    const result = await getDocumentAsync({ copyToCacheDirectory: true });
    if (result.canceled) return null;
    const asset = result.assets[0];
    const file = new File(asset.uri);
    try {
      if ((asset.size ?? file.size) > limit) throw new Error(`Choose a ${kind} smaller than ${Math.round(limit / 1_000_000)} MB.`);
      return await file.text();
    } finally {
      if (file.exists) file.delete();
    }
  }

  function chooseImport() {
    run(async () => {
      const source = await pickText('CSV');
      if (source === null) return;
      const parsed = parseCronometer(source);
      setSelected({});
      setReview({ parsed, plan: importPlan(parsed.items, await storage.readEntries(db)) });
    });
  }

  function finishImport() {
    run(async () => {
      let saved = 0;
      await db.withExclusiveTransactionAsync(async (transaction) => {
        const latest = importPlan(review.parsed.items, await storage.readEntries(transaction));
        const items = [...latest.additions, ...latest.updates,
          ...latest.review.filter(({ item, canAdd }) => canAdd && selected[item.id]).map(({ item }) => item)];
        for (const item of items) await storage.putEntry(transaction, item);
        saved = items.length;
      });
      await reload();
      setReview(null);
      setToast({ message: `Import complete · ${plural(saved, 'entry')} saved or updated` });
    });
  }

  function exportBackup() {
    run(async () => {
      if (!(await isAvailableAsync())) throw new Error('Sharing is unavailable on this device.');
      const file = new File(Paths.cache, 'nutrition-journal-backup-' + localDay() + '.json');
      if (file.exists) file.delete();
      file.create();
      await file.write(buildBackup(await storage.readEntries(db), {
        appVersion, schemaVersion: storage.schemaVersion, favorites: await storage.readFavorites(db),
        settings: await storage.readSettings(db), workouts: await storage.readRecords(db, 'workouts'),
        doses: await storage.readRecords(db, 'doses'), health: await storage.readHealthSamples(db), meals: await storage.readRecords(db, 'meals') }));
      // The copy stays in the app's private cache until the next backup replaces it,
      // because some share targets read the file after the share sheet closes.
      await shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Save diary backup' });
    });
  }

  function chooseRestore() {
    run(async () => {
      // Backups carry Apple Health history, which grows over time.
      const source = await pickText('backup', 80_000_000);
      if (source === null) return;
      const backup = readBackup(source);
      const preview = restorePlan(backup, await storage.readEntries(db));
      const extras = restoreExtras(backup, { favorites: await storage.readFavorites(db), settings: await storage.readSettings(db),
        workouts: await storage.readRecords(db, 'workouts'), doses: await storage.readRecords(db, 'doses'), meals: await storage.readRecords(db, 'meals') });
      const lines = [
        plural(preview.add.filter((entry) => !entry.hidden).length, 'entry') + ' to add',
        plural(preview.hide.length, 'entry') + ' removed in the backup',
        plural(preview.unchanged, 'entry') + ' already on this phone (kept as is)',
        plural(extras.favorites.length, 'favorite') + ' to add',
        plural(extras.workouts.length, 'workout') + ', ' + plural(extras.doses.length, 'dose') + ' and ' + plural(extras.meals.length, 'saved meal') + ' to add',
        plural(extras.health.length, 'Apple Health sample') + ' to copy',
      ];
      if (preview.conflicts.length) lines.push(plural(preview.conflicts.length, 'entry') + ' skipped: daily total and foods on the same date');
      Alert.alert('Restore backup from ' + (backup.exportedAt ?? '').slice(0, 10) + '?', lines.join('\n') +
        '\n\nNothing on this phone is deleted except entries removed in the backup.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Restore', onPress: () => run(async () => {
          let result;
          await db.withExclusiveTransactionAsync(async (transaction) => {
            result = restorePlan(backup, await storage.readEntries(transaction));
            const more = restoreExtras(backup, { favorites: await storage.readFavorites(transaction),
              settings: await storage.readSettings(transaction), workouts: await storage.readRecords(transaction, 'workouts'),
              doses: await storage.readRecords(transaction, 'doses'), meals: await storage.readRecords(transaction, 'meals') });
            for (const item of more.meals) await storage.putRecord(transaction, 'meals', item);
            for (const item of more.workouts) await storage.putRecord(transaction, 'workouts', item);
            for (const item of more.doses) await storage.putRecord(transaction, 'doses', item);
            await storage.applyHealthChanges(transaction, { records: more.health });
            // A phone without Apple Health shows where its Health data came from and how fresh it is.
            if (!healthSupported && more.health.length) {
              await storage.writeSetting(transaction, 'healthCopiedFrom', { exportedAt: backup.exportedAt, samples: more.health.length });
            }
            for (const entry of result.add) await storage.putEntry(transaction, entry);
            for (const entry of result.hide) await storage.hideEntry(transaction, entry.id);
            for (const food of more.favorites) await storage.putFavorite(transaction, food, food.createdAt);
            for (const [key, value] of Object.entries(more.settings)) await storage.writeSetting(transaction, key, value);
          });
          await reload();
          setToast({ message: `Restore complete · ${plural(result.add.filter((entry) => !entry.hidden).length, 'entry')} added` });
        }) },
      ]);
    });
  }

  return <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
    <StatusBar barStyle="light-content" backgroundColor={colors.background} />
    <View style={styles.grow}>
      {tab === 'today' && <TodayScreen day={today} entries={onDay(today)} goals={goals} onOpen={setOpen}
        onLog={(meal) => startLog(today, meal)} onScan={() => startLog(today, undefined, { mode: 'scan' })}
        onSetGoals={() => setTab('settings')} onSaveMeal={setBuilding}
        workout={{ routine, session: todaySession, week: trainingWeek, onStart: openWorkout }}
        dashboard={<TodayDashboard totals={dayTotals(onDay(today))} goals={goals} empty={!onDay(today).length}
          water={dailyTotals(healthRecords, 'water').get(today)?.value} waterGoal={settings.bodyGoals?.water}
          onSetGoals={() => setTab('settings')} />}
        body={<BodyCard day={today} records={healthRecords} doses={doses} connected={Boolean(settings.healthConnected)}
          supported={healthSupported} copied={settings.healthCopiedFrom} onConnect={connect} onLogDose={() => setDosing(true)} />} />}
      {tab === 'diary' && <DiaryScreen day={diaryDay} today={today} entries={onDay(diaryDay)} goals={goals}
        weekEntries={visible.filter((entry) => week.has(entry.day))} onSelectDay={setDiaryDay} onOpen={setOpen}
        onLog={(meal, mode) => startLog(diaryDay, meal, mode ? { mode } : {})} onCopy={() => copyToToday()} onSaveMeal={setBuilding} />}
      {tab === 'progress' && <ProgressScreen summary={progress} goals={goals} range={range} onRange={setRange}
        training={{ routine, sessions: workouts, week: trainingWeek }}
        body={<>
          <WeightCard records={healthRecords} goal={settings.bodyGoals} range={range} today={today} />
          <DosesCard doses={doses} onLogDose={() => setDosing(true)} />
        </>} />}
      {tab === 'settings' && <SettingsScreen goals={goals} busy={busy} version={appBuild ? `${appVersion} (build ${appBuild})` : appVersion} bodyGoals={settings.bodyGoals}
        onSaveBodyGoals={(value) => run(async () => { await storage.writeSetting(db, 'bodyGoals', value); await reload(); })}
        sync={<SyncCard status={syncStatus} busy={busy} syncing={syncSlow} onStart={startSync} onJoin={() => setJoining(true)}
          onSyncNow={() => runSyncNow({ loud: true })} onShowCode={() => run(async () => setPairCode((await loadPairing())?.code ?? null))}
          onLeave={leaveSync} onErase={eraseSync} />}
        health={<HealthSettings supported={healthSupported} copied={settings.healthCopiedFrom} connected={Boolean(settings.healthConnected)} lastSync={settings.healthLastSync}
          records={healthRecords} errors={healthErrors} busy={busy} onConnect={connect} onSync={() => syncHealth()} onDisconnect={disconnect} />}
        onSaveGoals={(value) => run(async () => { await storage.writeSetting(db, 'goals', value); await reload(); })}
        onImport={chooseImport} onBackup={exportBackup} onRestore={chooseRestore} />}
      {syncSlow ? <View style={styles.syncPill} pointerEvents="none" accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={colors.accent} />
        <T variant="caption" color={colors.text}>Syncing with your other phone…</T>
      </View> : null}
      <Toast key={toast?.message} message={toast?.message} action={toast?.action}
        onAction={() => { const action = toast.onAction; setToast(null); run(action); }} onHide={() => setToast(null)} />
    </View>
    <TabBar tab={tab} onChange={setTab} onAdd={() => setAdding(true)} />
    <QuickActions visible={adding} onClose={() => setAdding(false)} actions={quickActions} />
    <LogFoodSheet visible={Boolean(log)} day={log?.day ?? today} initialMeal={log?.meal} initialMode={log?.mode}
      initialFood={log?.food} editing={log?.editing} recents={recents} favorites={favorites} savedMeals={meals} makeId={randomUUID}
      onClose={() => setLog(null)} onSave={saveEntry} onSaveMany={saveMany} onDeleteMeal={deleteMeal} />
    <PairingSheet code={pairCode} onClose={() => setPairCode(null)} />
    <JoinSheet visible={joining} onClose={() => setJoining(false)} onJoin={joinSync} />
    <MealBuilder group={building} onClose={() => setBuilding(null)} onSave={saveMeal} />
    <EntrySheet entry={open} favorite={open ? favoriteKeys.has(foodKey(open)) : false} onClose={() => setOpen(null)}
      onRemove={remove} onFavorite={toggleFavorite}
      onEdit={(entry) => afterSheet(() => setLog({ day: entry.day, meal: entry.meal, editing: entry }))}
      onAgain={(entry) => startLog(today, entry.meal, { food: { ...toFood(entry), key: foodKey(entry) } })} />
    <DoseSheet visible={dosing} last={doses.find((dose) => dose.origin === 'manual')} onClose={() => setDosing(false)} onSave={saveDose} />
    <WorkoutSheet session={workout} history={workouts} onChange={changeWorkout} onFinish={finishWorkout}
      onDiscard={discardWorkout} onClose={() => setWorkout(null)} />
    <ImportReview visible={Boolean(review)} parsed={review?.parsed} plan={review?.plan} selected={selected} busy={busy}
      onToggle={(id) => setSelected({ ...selected, [id]: !selected[id] })} onCancel={() => setReview(null)} onConfirm={finishImport} />
  </SafeAreaView>;
}

// Suggests the meal by time of day; the sheet always shows it before saving.
function defaultMeal() {
  const hour = new Date().getHours();
  if (hour < 11) return 'Breakfast';
  if (hour < 15) return 'Lunch';
  if (hour < 21) return 'Dinner';
  return 'Snacks';
}

export default function App() {
  const [loaded] = useFonts({ Inter_400Regular, Inter_600SemiBold, Inter_800ExtraBold });
  return <SafeAreaProvider>
    <View style={styles.safe}>
      {loaded ? <SQLiteProvider databaseName="nutrition-journal.db" onInit={storage.initialize}
        onError={(error) => Alert.alert('Could not open the journal', error.message)}>
        <Journal />
      </SQLiteProvider> : null}
    </View>
  </SafeAreaProvider>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  grow: { flex: 1 },
  tabBar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
    backgroundColor: colors.background, paddingTop: 6 },
  tab: { flex: 1, minHeight: touch + 8, alignItems: 'center', justifyContent: 'center', gap: 2 },
  addSlot: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  add: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md },
  action: { width: '33.33%', alignItems: 'center', gap: 6, paddingVertical: space.sm, minHeight: 104 },
  actionIcon: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.elevated, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
  syncPill: { position: 'absolute', top: space.sm, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 999, backgroundColor: colors.elevated,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
});
