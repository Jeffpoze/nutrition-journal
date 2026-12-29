import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, Linking, Platform, Share, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { getDocumentAsync } from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { randomUUID } from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import { useFonts, Inter_400Regular, Inter_600SemiBold, Inter_800ExtraBold } from '@expo-google-fonts/inter';
import { importPlan, localDay, overlaps, parseCronometer } from './diary';
import * as storage from './storage';
import { buildBackup, readBackup, restoreExtras, restorePlan } from './backup';
import { copyDay, daysBetween, eatingWindow, foodKey, makeMeal, missingMacros, proteinPicks, rangeSummary, recentFoods, shiftDay, toFood, weekOf } from './foods';
import { colors, space, touch } from './theme';
import { MotionScreen, Notice, Press, T, Toast } from './ui';
import { EntrySheet, MealBuilder, Sheet } from './components';
import { DiaryScreen, ProgressScreen, TodayScreen, workoutState } from './screens';
import { ImportReview, RemindersCard, SettingsScreen } from './SettingsScreen';
import LogFoodSheet from './LogFoodSheet';
import RecipeSheet from './RecipeSheet';
import PantrySheet, { PantryCard } from './PantrySheet';
import { diaryPantryUsage, pantryStocks, stockForBarcode, validateMovements } from './pantry';
import { makePlan, shoppingKey, shoppingList, stores } from './shopping';
import ProductCompare from './ProductCompare';
import SavedProducts from './SavedProducts';
import MealPhotoSheet from './MealPhotoSheet';
import { packageKey } from './packageLabels';
import WorkoutSheet from './WorkoutSheet';
import { connectHealth, healthSupported } from './health';
import { readHealthIntoDb } from './healthSync';
import { registerBackgroundSync } from './background';
import { BodyCard, BodyCompositionCard, DoseScheduleSheet, DoseSheet, DosesCard, HealthSettings, WeightCard } from './BodyViews';
import { TodayDashboard } from './Dashboard';
import { eraseServerCopy, joinPairing, leavePairing, loadPairing, pendingCount, startPairing, syncNow, syncUrl } from './syncClient';
import { readPairingCode } from './sync';
import { JoinSheet, PairingSheet, SyncCard } from './SyncViews';
import { dailyTotals } from './healthData';
import { dayTotals } from './foods';
import { isRepulse } from './repulse';
import { defaultRoutine, isWalk, progress as workoutProgress, startSession, walkText, weekCount } from './training';
import { doseStatus } from './doses';
import { allowReminders, onReminderTap, scheduleReminders } from './reminders';
import { ExerciseHistorySheet, RoutineEditor, WalkSheet } from './TrainingViews';
import { DayNote, NextUp, WaterQuick } from './TodayViews';
import { EatingWindow, MacroFillSheet, MealActionsSheet, WeekSummaryCard } from './DiaryViews';
import { weekSummary } from './summary';
import { BodyScansCard, ScanSheet } from './ScanViews';
import { AiCoachCard, AiCoachSheet } from './AiCoachViews';
import { IncomingScan } from './IncomingScan';
import { GlassesCard, useGlasses } from './GlassesViews';
import { hudCard } from './glassesHud';
import { SupplementCard, SupplementSheet } from './SupplementViews';
import { isSupplement } from './supplements';
import { sameScan } from './scans';
import { buildAiBrief, chatGptUrl } from './aiCoach';

import { clockTime, shortDay } from './format';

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
      <View style={[styles.tabIcon, active && styles.tabIconActive]}><Ionicons name={active ? entry.icon : entry.icon + '-outline'} size={23} color={active ? colors.accent : colors.secondary} /></View>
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
    {[actions.filter((action) => action.primary), actions.filter((action) => !action.primary)].map((group, index) =>
      <View key={index} style={styles.actionGroup}>
        {index ? <T variant="caption" weight="semibold">More actions</T> : null}
        <View style={styles.actions}>
          {group.map((action) => <Press key={action.label} onPress={action.onPress} disabled={!action.onPress}
            label={action.label} hint={action.note} style={[styles.action, !index && styles.primaryAction]}>
            <View style={styles.actionIcon}><Ionicons name={action.icon} size={22} color={action.onPress ? colors.accent : colors.secondary} /></View>
            <T variant={index ? 'caption' : 'body'} weight="semibold" style={styles.center}>{action.label}</T>
            {action.note ? <T variant="caption" style={styles.center}>{action.note}</T> : null}
          </Press>)}
        </View>
      </View>)}

  </Sheet>;
}

function Journal() {
  const db = useSQLiteContext();
  const [tab, setTab] = useState('today');
  const [settingsPage, setSettingsPage] = useState(null);
  const openGoals = () => { setSettingsPage('goals'); setTab('settings'); };
  const changeTab = (next) => { setSettingsPage(null); setTab(next); };
  const [today, setToday] = useState(localDay);
  const [diaryDay, setDiaryDay] = useState(localDay);
  const [entries, setEntries] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [settings, setSettings] = useState({});
  const [rangeKey, setRangeKey] = useState('7');
  const [customRange, setCustomRange] = useState(null);
  const [log, setLog] = useState(null);
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [pantryOpen, setPantryOpen] = useState(null);
  const [stocks, setStocks] = useState([]);
  const [pantryMoves, setPantryMoves] = useState([]);
  const [shopping, setShopping] = useState([]);
  const [mealPlans, setMealPlans] = useState([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [photoDay, setPhotoDay] = useState(null);
  const [open, setOpen] = useState(null);
  const [review, setReview] = useState(null);
  const [selected, setSelected] = useState({});
  const [toast, setToast] = useState(null);
  const [supplement, setSupplement] = useState(null);
  const [adding, setAdding] = useState(false);
  const [workouts, setWorkouts] = useState([]);
  const [workout, setWorkout] = useState(null);
  const [healthRecords, setHealthRecords] = useState([]);
  const [healthErrors, setHealthErrors] = useState({});
  const [doses, setDoses] = useState([]);
  const [dosing, setDosing] = useState(false);
  const [meals, setMeals] = useState([]);
  const [drinks, setDrinks] = useState([]);
  const [notes, setNotes] = useState([]);
  const [scans, setScans] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [incomingScan, setIncomingScan] = useState(null);
  const [editingScan, setEditingScan] = useState(null);
  const showIncomingScan = useCallback((report) => {
    setIncomingScan(report);
    setScanning(true);
  }, []);
  const incomingScanError = useCallback((message) => Alert.alert('Could not open the report', message), []);
  const closeScan = () => { setScanning(false); setIncomingScan(null); setEditingScan(null); };
  const [editingRoutine, setEditingRoutine] = useState(false);
  const [exerciseView, setExerciseView] = useState(null);
  const [walking, setWalking] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [mealTarget, setMealTarget] = useState(null);
  const [filling, setFilling] = useState(false);
  const [building, setBuilding] = useState(null);
  const [aiOpen, setAiOpen] = useState(false);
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
    const [all, favs, prefs, sessions, health, doseList, mealList, drinkList, noteList, scanList, pantry, movements, shoppingRows, plannedMeals] = await Promise.all([storage.readEntries(db),
      storage.readFavorites(db), storage.readSettings(db), storage.readRecords(db, 'workouts'), storage.readHealthSamples(db),
      storage.readRecords(db, 'doses'), storage.readRecords(db, 'meals'), storage.readRecords(db, 'drinks'), storage.readRecords(db, 'notes'),
      storage.readRecords(db, 'scans'), storage.readRecords(db, 'pantry'), storage.readRecords(db, 'pantryMoves'),
      storage.readRecords(db, 'shopping'), storage.readRecords(db, 'mealPlans')]);
    setStocks(pantryStocks(pantry, movements, all));
    setPantryMoves(movements);
    setShopping(shoppingRows);
    setMealPlans(plannedMeals);
    setScans(scanList);
    setMeals(mealList);
    setDrinks(drinkList);
    setNotes(noteList);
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

  function saveDose(values, original = null) {
    run(async () => {
      const dose = { ...original, ...values, id: original?.id ?? randomUUID(),
        day: localDay(new Date(values.takenAt)), origin: 'manual' };
      await storage.putRecord(db, 'doses', dose);
      await reload();
      setDosing(false);
      setToast({ message: original ? 'Dose updated' : `Logged ${dose.medication}`, action: 'Undo', onAction: async () => {
        if (original) await storage.putRecord(db, 'doses', original);
        else await storage.hideRecord(db, 'doses', dose.id);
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

  const visible = useMemo(() => entries.filter((entry) => !entry.hidden && !isSupplement(entry)), [entries]);
  const supplementLogs = useMemo(() => entries.filter((entry) => !entry.hidden && isSupplement(entry)), [entries]);
  const recentSupplements = useMemo(() => {
    const seen = new Set();
    return supplementLogs.filter((entry) => {
      const key = entry.barcode || entry.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [supplementLogs]);
  const onDay = (day) => visible.filter((entry) => entry.day === day);
  const goals = settings.goals ?? {};
  const recents = useMemo(() => recentFoods(entries), [entries]);
  const favoriteKeys = useMemo(() => new Set(favorites.map((food) => food.key)), [favorites]);
  const week = useMemo(() => new Set(weekOf(diaryDay)), [diaryDay]);
  // Progress range: a preset, everything since the first entry or weigh-in, or any two dates.
  const range = useMemo(() => {
    if (rangeKey === 'custom' && customRange) return { key: 'custom', ...customRange };
    if (rangeKey === 'all' || rangeKey === 'custom') {
      const first = [...visible.map((entry) => entry.day), ...supplementLogs.map((entry) => entry.day), ...scans.map((scan) => scan.day), ...healthRecords.filter((record) => record.type === 'weight').map((record) => record.day)]
        .reduce((min, day) => (day < min ? day : min), today);
      return { key: rangeKey, from: rangeKey === 'custom' ? shiftDay(today, -29) : first, to: today };
    }
    return { key: rangeKey, from: shiftDay(today, -(Number(rangeKey) - 1)), to: today };
  }, [rangeKey, customRange, visible, supplementLogs, healthRecords, scans, today]);
  const rangeDays = useMemo(() => daysBetween(range.from, range.to), [range]);
  const progress = useMemo(() => rangeSummary(visible, rangeDays), [visible, rangeDays]);
  const todayTotals = dayTotals(onDay(today));

  // iOS drops a sheet presented while another is still closing, so wait for the detail sheet to go.
  function afterSheet(task) {
    if (!open && !adding) return task();
    setOpen(null);
    setAdding(false);
    setTimeout(task, 400);
  }

  const routine = settings.routine ?? defaultRoutine;
  const repulseWorkouts = useMemo(() => workouts.filter(isRepulse), [workouts]);
  function removeRepulseWorkout(importedWorkout) {
    Alert.alert('Remove workout from the journal?', 'The workout stays in REPULSE.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => run(async () => {
        await storage.hideRecord(db, 'workouts', importedWorkout.id);
        await reload();
      }) },
    ]);
  }
  const strength = useMemo(() => workouts.filter((session) => !isRepulse(session) && !isWalk(session)), [workouts]);
  const walks = useMemo(() => workouts.filter((session) => !isRepulse(session) && isWalk(session)), [workouts]);
  const todaySession = strength.find((session) => session.day === today && session.routineId === routine.id);
  const trainingWeek = weekCount(strength, routine, today);
  const doseSchedule = settings.doseSchedule ?? null;
  const doseNow = doseSchedule ? { ...doseStatus(doseSchedule, doses), schedule: doseSchedule } : null;
  const reminderChoices = settings.reminders ?? {};

  // Reminders are rescheduled whenever the routine, dose schedule or this phone's choices change.
  useEffect(() => {
    scheduleReminders({ routine, doseSchedule, choices: reminderChoices }).catch(() => {});
  }, [JSON.stringify([routine, doseSchedule, reminderChoices])]);
  const reminderTap = useRef(null);
  reminderTap.current = (target) => {
    if (target === 'workout') openWorkout();
    if (target === 'dose') { setTab('today'); if (!doseNow?.needsLog) setDosing(true); }
  };
  useEffect(() => onReminderTap((target) => reminderTap.current?.(target)), []);

  function setReminder(kind, on) {
    run(async () => {
      if (on && !(await allowReminders())) {
        Alert.alert('Notifications are off', 'Allow notifications for NutriJournal in your phone\'s Settings to get reminders.');
        return;
      }
      await storage.writeSetting(db, 'reminders', { ...reminderChoices, [kind]: on });
      await reload();
    });
  }

  function saveRoutine(next) {
    run(async () => {
      await storage.writeSetting(db, 'routine', next);
      await reload();
      setEditingRoutine(false);
      setToast({ message: 'Routine saved' });
    });
  }

  function resetRoutine() {
    run(async () => {
      await db.runAsync("DELETE FROM settings WHERE key = 'routine'");
      await storage.writeSetting(db, 'routine', defaultRoutine);
      await reload();
      setEditingRoutine(false);
    });
  }

  function saveWalk(walk) {
    run(async () => {
      await storage.putRecord(db, 'workouts', walk);
      await reload();
      setWalking(false);
      setToast({ message: `Walk saved · ${walkText(walk)}`, action: 'Undo', onAction: async () => {
        await storage.hideRecord(db, 'workouts', walk.id);
        await reload();
      } });
    });
  }

  function saveDoseSchedule(value) {
    run(async () => {
      await storage.writeSetting(db, 'doseSchedule', value);
      await reload();
      setScheduling(false);
    });
  }

  function removeDoseSchedule() {
    run(async () => {
      await db.runAsync("DELETE FROM settings WHERE key = 'doseSchedule'");
      await storage.writeSetting(db, 'doseSchedule', null);
      await reload();
      setScheduling(false);
    });
  }

  // One tap when the scheduled dose is taken: the schedule's medication and dose, now.
  function takenNow() {
    if (!doseSchedule) return;
    saveDose({ medication: doseSchedule.medication, dose: doseSchedule.dose, site: '', notes: '', takenAt: new Date().toISOString() });
  }

  const drinksToday = drinks.filter((drink) => drink.day === today);
  // Work over every Health sample is done once per data change, not on every tap.
  const healthWaterToday = useMemo(() => dailyTotals(healthRecords, 'water').get(today)?.value ?? null, [healthRecords, today]);
  const waterToday = (healthWaterToday ?? 0) + drinksToday.reduce((sum, drink) => sum + drink.ml, 0) || null;
  function addWater(ml) {
    run(async () => {
      const drink = { id: randomUUID(), day: today, ml, at: new Date().toISOString() };
      await storage.putRecord(db, 'drinks', drink);
      await reload();
      Haptics.selectionAsync().catch(() => {});
    });
  }
  function undoWater() {
    const last = [...drinksToday].sort((a, b) => (a.at < b.at ? 1 : -1))[0];
    if (!last) return;
    run(async () => { await storage.hideRecord(db, 'drinks', last.id); await reload(); });
  }

  // Meta Ray-Ban Display glasses: today's card, redrawn whenever a number on it changes or Refresh is pinched.
  const [glassesRefresh, setGlassesRefresh] = useState(0);
  const glassesInput = { totals: todayTotals, goals, water: waterToday, waterGoal: settings.bodyGoals?.water, empty: !onDay(today).length };
  const glassesKey = JSON.stringify([glassesInput, glassesRefresh]);
  const glassesCard = useMemo(() => hudCard({ ...glassesInput, time: clockTime(new Date()) }), [glassesKey]);
  const glasses = useGlasses({
    card: glassesCard,
    onAction: (id) => {
      if (id === 'water') addWater(250);
      if (id === 'refresh') reload().then(() => setGlassesRefresh((count) => count + 1)).catch(() => {});
    },
  });

  function saveScan(scan) {
    run(async () => {
      const original = scans.find((saved) => saved.id === scan.id);
      if (!original && scans.some((saved) => sameScan(saved, scan))) {
        closeScan();
        setToast({ message: 'This body scan is already saved' });
        return;
      }
      await storage.putRecord(db, 'scans', scan);
      await reload();
      closeScan();
      setToast({ message: original ? 'Body scan updated' : 'Body scan saved', action: 'Undo', onAction: async () => {
        if (original) await storage.putRecord(db, 'scans', original);
        else await storage.hideRecord(db, 'scans', scan.id);
        await reload();
      } });
    });
  }

  const noteFor = (day) => notes.find((note) => note.day === day) ?? null;
  function saveNote(day, text) {
    run(async () => {
      if (text) await storage.putRecord(db, 'notes', { id: 'note-' + day, day, text, updatedAt: new Date().toISOString() });
      else if (noteFor(day)) await storage.hideRecord(db, 'notes', 'note-' + day);
      await reload();
    });
  }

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
    { primary: true, label: 'Log food', icon: 'restaurant-outline', onPress: () => startLog(targetDay) },
    { primary: true, label: 'Barcode', icon: 'barcode-outline', onPress: () => startLog(targetDay, undefined, { mode: 'scan' }) },
    { label: 'Meal photo', icon: 'camera-outline', onPress: () => afterSheet(() => setPhotoDay(targetDay)) },
    { label: 'Compare products', icon: 'swap-horizontal-outline', onPress: () => afterSheet(() => setCompareOpen(true)) },
    { label: 'Manual entry', icon: 'create-outline', onPress: () => startLog(targetDay, undefined, { mode: 'manual' }) },
    { label: 'Copy yesterday', icon: 'copy-outline', onPress: onDay(yesterday).some((entry) => entry.source !== 'summary')
      ? () => afterSheet(() => copyToToday(yesterday)) : undefined, note: onDay(yesterday).length ? undefined : 'Nothing yesterday' },
    { primary: true, label: todaySession && !todaySession.finishedAt ? 'Continue workout' : 'Workout', icon: 'barbell-outline', onPress: openWorkout },
    { label: 'Supplement', icon: 'medical-outline', onPress: () => afterSheet(() => setSupplement({ day: targetDay })) },
    { label: 'Medication dose', icon: 'medical-outline', onPress: () => afterSheet(() => (doseNow?.needsLog ? takenNow() : setDosing(true))),
      note: doseNow?.needsLog ? 'Due now' : undefined },
    { primary: true, label: 'Water 250 mL', icon: 'water-outline', onPress: () => afterSheet(() => addWater(250)) },
    { label: 'Log a walk', icon: 'walk-outline', onPress: () => afterSheet(() => setWalking(true)) },
    ...(glasses.ready && glasses.state.registration === 'registered' ? [{ label: glasses.state.display === 'on' ? 'Stop glasses HUD' : 'Show on glasses',
      icon: 'glasses-outline', onPress: () => afterSheet(glasses.state.display === 'on' ? glasses.stop : glasses.show),
      note: glasses.state.display === 'on' ? 'Showing now' : 'Meta Ray-Ban Display' }] : []),
    { label: 'Import body scan', icon: 'body-outline', onPress: () => afterSheet(() => setScanning(true)) },
    { label: 'AI Coach', icon: 'sparkles-outline', onPress: () => afterSheet(() => setAiOpen(true)), note: 'ChatGPT & Gemini' },
    healthSupported && settings.healthConnected
      ? { label: 'Sync Health', icon: 'heart-outline', onPress: () => afterSheet(() => syncHealth()) }
      : { label: 'Weigh-in', icon: 'scale-outline', note: healthSupported ? 'Connect Apple Health' : 'From your iPhone soon' },
  ];

  const aiData = useMemo(() => ({
    today, entries: visible, goals, bodyGoals: settings.bodyGoals, workouts, records: healthRecords, drinks, doses, scans, notes,
  }), [today, visible, goals, settings.bodyGoals, workouts, healthRecords, drinks, doses, scans, notes]);

  function openQuickChatGpt() {
    run(async () => {
      const brief = buildAiBrief({ ...aiData, goal: settings.aiCoach?.goal, preset: 'week' });
      await Linking.openURL(chatGptUrl(brief));
      setToast({ message: 'Opened ChatGPT with your weekly brief' });
    });
  }

  function openQuickGemini() {
    run(async () => {
      const brief = buildAiBrief({ ...aiData, goal: settings.aiCoach?.goal, preset: 'week' });
      await Share.share({ title: 'NutriJournal AI Brief (for Gemini)', message: brief });
      setToast({ message: 'Shared/copied your weekly brief for Gemini' });
    });
  }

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

  function similarDiaryEntry(current, entry) {
    const barcode = packageKey(entry.barcode);
    return current.some((item) => !item.hidden && item.id !== entry.id &&
      (overlaps(item, entry) || (barcode && packageKey(item.barcode) === barcode && overlaps(item, { ...entry, name: item.name }))));
  }

  // Foods logged for today get the time they were logged, for the eating window. Imported and edited times stay.
  const stampTime = (entry) => (entry.day === localDay(new Date()) && !entry.time
    ? { ...entry, time: new Date().toTimeString().slice(0, 5) } : entry);

  async function attachPantryUsage(transaction, items, enabled) {
    if (!enabled) return items.map((item) => ({ ...item, pantryUsage: null }));
    const [pantry, movements, diary] = await Promise.all([
      storage.readRecords(transaction, 'pantry'), storage.readRecords(transaction, 'pantryMoves'), storage.readEntries(transaction),
    ]);
    const replacing = new Set(items.map((item) => item.id));
    const unchanged = diary.filter((entry) => !replacing.has(entry.id));
    const previousById = new Map(diary.map((entry) => [entry.id, entry.pantryUsage]));
    const updated = [];
    for (const item of items) {
      const previous = previousById.get(item.id);
      const stock = pantryStocks(pantry, movements, [...unchanged, ...updated]);
      const usage = diaryPantryUsage(item, stock, previous);
      if (!usage && previous) {
        throw new Error('Enter an amount that matches the pantry item, or turn off Use pantry stock to unlink this entry.');
      }
      const previousQuantity = previous?.pantryId === usage?.pantryId ? previous?.quantity ?? 0 : 0;
      if (usage && usage.quantity > previousQuantity) {
        validateMovements(stock, [{ pantryId: usage.pantryId, delta: -usage.quantity }]);
      }
      updated.push({ ...item, pantryUsage: usage });
    }
    return updated;
  }

  async function saveEntry(original, { editing, usePantry }) {
    const entry = editing ? original : stampTime(original);
    const current = (await storage.readEntries(db, entry.day)).filter((item) => !item.hidden && item.id !== entry.id);
    if (current.some((item) => item.source === 'summary')) {
      throw new Error('This date uses a Cronometer daily total. Remove it before logging foods.');
    }
    if (!editing && similarDiaryEntry(current, entry) && !(await confirmSimilar(entry.name))) return false;
    let saved;
    await db.withExclusiveTransactionAsync(async (transaction) => {
      [saved] = await attachPantryUsage(transaction, [entry], usePantry);
      await storage.putEntry(transaction, saved);
    });
    setLog(null);
    setOpen(null);
    await reload();
    const pantryNote = saved.pantryUsage ? ' · pantry updated' : usePantry && editing ? ' · no matching pantry amount' : '';
    setToast({ message: (editing ? 'Changes saved' : `Saved ${entry.name} to ${entry.meal}${entry.day === today ? '' : ' · ' + shortDay(entry.day)}`) + pantryNote });
    return true;
  }

  async function saveSupplement(entry, editing) {
    await storage.putEntry(db, editing ? entry : stampTime(entry));
    setSupplement(null);
    setToast({ message: editing ? 'Supplement updated' : `Logged ${entry.name}` });
    await reload();
  }

  const openSupplement = (entry) => setSupplement({ day: entry.day, editing: entry });
  const supplementsFor = (day) => <SupplementCard entries={supplementLogs.filter((entry) => entry.day === day)}
    onAdd={() => setSupplement({ day })} onOpen={openSupplement} />;

  const groceries = useMemo(() => shoppingList({ stocks, plans: mealPlans, records: shopping, movements: pantryMoves, today }),
    [stocks, mealPlans, shopping, pantryMoves, today]);

  function purchaseDetails(item) {
    return { name: item.name, barcode: item.barcode, location: item.location, shoppingAliases: item.shoppingAliases };
  }

  async function addShoppingItem(name, store) {
    const record = { id: randomUUID(), day: today, name: name.trim(), type: 'manual', store, since: Date.now() };
    if (!shoppingKey(record) || !stores.includes(store)) throw new Error('Enter an item name and choose a store.');
    await storage.putRecord(db, 'shopping', record);
    await reload();
  }

  async function setShoppingStore(item, store) {
    const key = shoppingKey(item);
    if (!key || !stores.includes(store)) throw new Error('Choose a store.');
    await storage.putRecord(db, 'shopping', { ...purchaseDetails(item), id: `store:${key}`, day: today, type: 'store', store });
    await reload();
  }

  async function checkShoppingItems(ids, checked) {
    await db.withExclusiveTransactionAsync(async (transaction) => {
      const records = await storage.readRecords(transaction, 'shopping');
      for (const item of records.filter((record) => record.type === 'manual' && ids.includes(record.id))) {
        if (checked == null) await storage.hideRecord(transaction, 'shopping', item.id);
        else await storage.putRecord(transaction, 'shopping', { ...item, checked, since: checked ? item.since : Date.now() });
      }
    });
    await reload();
  }

  async function planMeal(id, day, portions) {
    const plan = makePlan(meals.find((meal) => meal.id === id), day, portions, randomUUID());
    if (day < today) throw new Error('Choose today or a future date.');
    await storage.putRecord(db, 'mealPlans', plan);
    await reload();
  }

  async function updatePlan(id, done) {
    await db.withExclusiveTransactionAsync(async (transaction) => {
      const plan = (await storage.readRecords(transaction, 'mealPlans')).find((item) => item.id === id);
      if (!plan) return;
      if (done == null) await storage.hideRecord(transaction, 'mealPlans', id);
      else await storage.putRecord(transaction, 'mealPlans', { ...plan, done });
    });
    await reload();
  }

  async function addPantryItem(details, quantity) {
    await db.withExclusiveTransactionAsync(async (transaction) => {
      const key = packageKey(details.barcode);
      const items = key ? await storage.readRecords(transaction, 'pantry') : [];
      const existing = stockForBarcode(items, details.barcode, details.location);
      if (existing && existing.unit !== details.unit) {
        throw new Error(`This item is tracked in ${existing.unit}. Use the same unit to restock it.`);
      }
      const id = existing?.id ?? randomUUID();
      const item = existing ? { ...existing, shoppingAliases: [...new Set([...(existing.shoppingAliases ?? []), ...(details.shoppingAliases ?? [])])] }
        : { ...details, id, day: today };
      if (!existing || details.shoppingAliases?.length) await storage.putRecord(transaction, 'pantry', item);
      await storage.putRecord(transaction, 'pantryMoves', { id: randomUUID(), day: today, pantryId: id, delta: quantity,
        at: Date.now(), purchase: purchaseDetails(item) });
    });
    await reload();
  }

  async function editPantryItem(id, details) {
    await db.withExclusiveTransactionAsync(async (transaction) => {
      const items = await storage.readRecords(transaction, 'pantry');
      const item = items.find((record) => record.id === id);
      if (!item) throw new Error('This pantry item is unavailable.');
      if (details.location !== item.location && stockForBarcode(items, item.barcode, details.location)) {
        throw new Error('This product is already tracked in that location. Edit its stock from that section.');
      }
      await storage.putRecord(transaction, 'pantry', { ...item, ...details });
    });
    await reload();
  }

  async function adjustPantry(pantryId, delta, unit, shoppingAlias) {
    await saveMany([], '', [{ pantryId, delta, unit, shoppingAlias }]);
  }

  async function saveMany(logged, name, withdrawals = [], usePantry = false) {
    const items = logged.map(stampTime).map((item) => withdrawals.length ? { ...item, pantryHandledByRecipe: true } : item);
    if (items.length) {
      const current = await storage.readEntries(db, items[0].day);
      const similar = items.find((item) => similarDiaryEntry(current, item));
      if (similar && !(await confirmSimilar(similar.name))) return false;
    }
    let pantryUpdated = withdrawals.length > 0;
    const moves = withdrawals.map((move) => ({ ...move, id: randomUUID(), day: today }));
    await db.withExclusiveTransactionAsync(async (transaction) => {
      if (items.length) {
        const current = await storage.readEntries(transaction, items[0].day);
        if (current.some((item) => !item.hidden && item.source === 'summary')) {
          throw new Error('This date uses a Cronometer daily total. Remove it before logging foods.');
        }
      }
      if (moves.length) {
        const [pantry, history, diary] = await Promise.all([
          storage.readRecords(transaction, 'pantry'), storage.readRecords(transaction, 'pantryMoves'), storage.readEntries(transaction),
        ]);
        validateMovements(pantryStocks(pantry, history, diary), moves);
        for (const { shoppingAlias, ...move } of moves) {
          if (move.delta <= 0) {
            await storage.putRecord(transaction, 'pantryMoves', move);
            continue;
          }
          const current = pantry.find((item) => item.id === move.pantryId);
          const item = shoppingAlias ? { ...current, shoppingAliases: [...new Set([...(current.shoppingAliases ?? []), shoppingAlias])] } : current;
          if (shoppingAlias) await storage.putRecord(transaction, 'pantry', item);
          await storage.putRecord(transaction, 'pantryMoves', { ...move, at: Date.now(), purchase: purchaseDetails(item) });
        }
      }
      const savedItems = usePantry && !moves.length ? await attachPantryUsage(transaction, items, true) : items;
      pantryUpdated ||= savedItems.some((item) => item.pantryUsage);
      for (const item of savedItems) await storage.putEntry(transaction, item);
    });
    await reload();
    if (items.length) setLog(null);
    const message = items.length
      ? pantryUpdated ? `Logged ${name} · pantry updated` : `Logged ${name} · ${plural(items.length, 'food')}`
      : 'Pantry updated';
    setToast({ message, action: 'Undo', onAction: async () => {
      await db.withExclusiveTransactionAsync(async (transaction) => {
        for (const item of items) await storage.hideEntry(transaction, item.id);
        for (const move of moves) {
          await storage.putRecord(transaction, 'pantryMoves', { id: randomUUID(), day: move.day, pantryId: move.pantryId, unit: move.unit, delta: -move.delta, undoOf: move.id });
        }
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

  async function rememberPackage(product) {
    const key = packageKey(product.barcode);
    if (!key) return;
    await storage.writeSetting(db, key, product);
    setSettings((current) => ({ ...current, [key]: product }));
    scheduleSync();
  }

  async function saveRecipe(name, items, recipe) {
    const meal = makeMeal(name, items, { id: randomUUID(), day: today });
    await storage.putRecord(db, 'meals', { ...meal, recipe });
    await reload();
    setToast({ message: 'Recipe saved under Meals' });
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
      if (isSupplement(entry)) setSupplement(null);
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

  function copyMeal(group, toDay) {
    const copies = copyDay(group.entries, { day: toDay, makeId: randomUUID });
    setMealTarget(null);
    run(async () => {
      if (onDay(toDay).some((entry) => entry.source === 'summary')) throw new Error('That date uses a Cronometer daily total.');
      await db.withExclusiveTransactionAsync(async (transaction) => {
        for (const entry of copies) await storage.putEntry(transaction, entry);
      });
      await reload();
      setToast({ message: `Copied ${group.meal} to ${toDay === today ? 'today' : shortDay(toDay)}`, action: 'Undo', onAction: async () => {
        await db.withExclusiveTransactionAsync(async (transaction) => {
          for (const entry of copies) await storage.hideEntry(transaction, entry.id);
        });
        await reload();
      } });
    });
  }

  function moveMeal(group, day, meal) {
    setMealTarget(null);
    run(async () => {
      await db.withExclusiveTransactionAsync(async (transaction) => {
        for (const entry of group.entries) await storage.putEntry(transaction, { ...entry, meal });
      });
      await reload();
      setToast({ message: `Moved ${plural(group.entries.length, 'food')} to ${meal}`, action: 'Undo', onAction: async () => {
        await db.withExclusiveTransactionAsync(async (transaction) => {
          for (const entry of group.entries) await storage.putEntry(transaction, entry);
        });
        await reload();
      } });
    });
  }

  function removeMeal(group, day) {
    setMealTarget(null);
    Alert.alert(`Remove ${group.meal}?`, `${plural(group.entries.length, 'food')} on ${shortDay(day)} will be removed. You can undo right after.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => run(async () => {
        await db.withExclusiveTransactionAsync(async (transaction) => {
          for (const entry of group.entries) await storage.hideEntry(transaction, entry.id);
        });
        await reload();
        setToast({ message: `Removed ${group.meal}`, action: 'Undo', onAction: async () => {
          await db.withExclusiveTransactionAsync(async (transaction) => {
            for (const entry of group.entries) await storage.unhideEntry(transaction, entry.id);
          });
          await reload();
        } });
      }) },
    ]);
  }

  const macroGaps = useMemo(() => missingMacros(visible), [visible]);
  const weeks = useMemo(() => (tab === 'progress' ? {
    thisWeek: weekSummary({ days: weekOf(today), entries: visible, records: healthRecords, workouts, routine, doses }),
    lastWeek: weekSummary({ days: weekOf(shiftDay(today, -7)), entries: visible, records: healthRecords, workouts, routine, doses }),
  } : null), [tab, today, visible, healthRecords, workouts, routine, doses]);
  function applyMacros(updated) {
    setFilling(false);
    run(async () => {
      await db.withExclusiveTransactionAsync(async (transaction) => {
        for (const entry of updated) await storage.putEntry(transaction, entry);
      });
      await reload();
      setToast({ message: `Filled in macros for ${plural(updated.length, 'entry')}` });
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
        settings: await storage.readSettings(db), health: await storage.readHealthSamples(db), ...(await recordLists(db)) }));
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
        ...(await recordLists(db)) });
      const lines = [
        plural(preview.add.filter((entry) => !entry.hidden).length, 'entry') + ' to add',
        plural(preview.hide.length, 'entry') + ' removed in the backup',
        plural(preview.unchanged, 'entry') + ' already on this phone (kept as is)',
        plural(extras.favorites.length, 'favorite') + ' to add',
        plural(extras.workouts.length, 'workout') + ', ' + plural(extras.doses.length, 'dose') + ' and ' + plural(extras.meals.length, 'saved meal') + ' to add',
        plural(extras.drinks.length, 'water log') + ', ' + plural(extras.notes.length, 'note') + ' and ' + plural(extras.scans.length, 'body scan') + ' to add',
        plural(extras.health.length, 'Apple Health sample') + ' to copy',
      ];
      if (extras.pantry.length || extras.pantryMoves.length) {
        lines.push(plural(extras.pantry.length, 'pantry item') + ' and ' + plural(extras.pantryMoves.length, 'stock change') + ' to add');
      }
      if (extras.shopping.length || extras.mealPlans.length) {
        lines.push(plural(extras.shopping.length, 'shopping record') + ' and ' + plural(extras.mealPlans.length, 'planned meal') + ' to add');
      }
      if (preview.conflicts.length) lines.push(plural(preview.conflicts.length, 'entry') + ' skipped: daily total and foods on the same date');
      Alert.alert('Restore backup from ' + (backup.exportedAt ?? '').slice(0, 10) + '?', lines.join('\n') +
        '\n\nNothing on this phone is deleted except entries removed in the backup.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Restore', onPress: () => run(async () => {
          let result;
          await db.withExclusiveTransactionAsync(async (transaction) => {
            result = restorePlan(backup, await storage.readEntries(transaction));
            const more = restoreExtras(backup, { favorites: await storage.readFavorites(transaction),
              settings: await storage.readSettings(transaction), ...(await recordLists(transaction)) });
            for (const name of recordNames) {
              for (const item of more[name]) await storage.putRecord(transaction, name, item);
            }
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
      <MotionScreen cue={tab} style={styles.grow}>
      {tab === 'today' && <TodayScreen repulse={repulseWorkouts} onRemoveRepulse={removeRepulseWorkout} day={today} entries={onDay(today)} supplements={supplementsFor(today)} goals={goals} onOpen={setOpen}
        onLog={(meal) => startLog(today, meal)} onScan={() => startLog(today, undefined, { mode: 'scan' })} onRecipe={() => setRecipeOpen(true)}
        pantry={<PantryCard stocks={stocks} shoppingCount={groceries.needed.length} onPress={() => setPantryOpen('inventory')}
          onShopping={() => setPantryOpen('shopping')} />}
        onSetGoals={openGoals} onSaveMeal={setBuilding} onMealMenu={(group) => setMealTarget({ group, day: today })}
        workout={{ routine, session: todaySession, week: trainingWeek, onStart: openWorkout }}
        dashboard={<TodayDashboard totals={dayTotals(onDay(today))} goals={goals} empty={!onDay(today).length}
          water={waterToday} waterGoal={settings.bodyGoals?.water}
          onSetGoals={openGoals} />}
        next={<NextUp protein={goals.protein ? { goal: goals.protein, eaten: todayTotals.protein.value ?? 0,
            left: goals.protein - (todayTotals.protein.value ?? 0) } : null}
          picks={proteinPicks(recents)} dose={doseNow} workout={workoutState(routine, today, todaySession)}
          onPick={(food) => startLog(today, undefined, { food })} onTaken={takenNow} onWorkout={openWorkout} />}
        water={<WaterQuick logged={drinksToday.reduce((sum, drink) => sum + drink.ml, 0) || null}
          fromHealth={healthWaterToday} goal={settings.bodyGoals?.water}
          onAdd={addWater} onUndo={undoWater} />}
        note={<DayNote note={noteFor(today)} onSave={(text) => saveNote(today, text)} />}
        body={<BodyCard day={today} records={healthRecords} doses={doses} connected={Boolean(settings.healthConnected)}
          supported={healthSupported} copied={settings.healthCopiedFrom} onConnect={connect} onLogDose={() => setDosing(true)} />} />}
      {tab === 'diary' && <DiaryScreen repulse={repulseWorkouts} onRemoveRepulse={removeRepulseWorkout} day={diaryDay} today={today} entries={onDay(diaryDay)} supplements={supplementsFor(diaryDay)} goals={goals}
        history={visible} onRepeat={(group) => copyMeal(group, today)} weekEntries={[...visible, ...supplementLogs].filter((entry) => week.has(entry.day))} onSelectDay={setDiaryDay} onOpen={setOpen}
        onLog={(meal, mode) => startLog(diaryDay, meal, mode ? { mode } : {})} onCopy={() => copyToToday()} onSaveMeal={setBuilding}
        onMealMenu={(group) => setMealTarget({ group, day: diaryDay })}
        extras={{
          window: <EatingWindow window={eatingWindow(onDay(diaryDay))} />,
          note: <DayNote note={noteFor(diaryDay)} onSave={(text) => saveNote(diaryDay, text)} />,
          fill: macroGaps.length ? <Notice icon="construct-outline" tone={colors.secondary}>
            <T variant="caption" color={colors.secondary} onPress={() => setFilling(true)} accessibilityRole="button">
              {`${plural(macroGaps.reduce((sum, group) => sum + group.entries.length, 0), 'entry')} have calories but no macros. Tap to fill them in from similar foods.`}
            </T>
          </Notice> : null,
        }} />}
      {tab === 'progress' && <ProgressScreen summary={progress} goals={goals} today={today}
        range={{ ...range, days: rangeDays.length }} onPreset={(key) => { if (key === 'custom' && !customRange) setCustomRange({ from: range.from, to: range.to }); setRangeKey(key); }}
        onCustom={setCustomRange}
        training={{ routine, sessions: strength, walks, repulse: repulseWorkouts, onRemoveRepulse: removeRepulseWorkout, week: { ...trainingWeek, days: weekOf(today) },
          onEditRoutine: () => setEditingRoutine(true), onLogWalk: () => setWalking(true), onExercise: setExerciseView }}
        onCoach={() => setAiOpen(true)}
        supplements={<SupplementCard history entries={supplementLogs.filter((entry) => entry.day >= range.from && entry.day <= range.to)}
          onAdd={() => setSupplement({ day: today })} onOpen={openSupplement} />}
        weekly={<WeekSummaryCard goals={goals} thisWeek={weeks.thisWeek} lastWeek={weeks.lastWeek} />}
        weight={<WeightCard records={healthRecords} scans={scans} goal={settings.bodyGoals} range={range} />}
        body={<>
          <BodyCompositionCard records={healthRecords} range={range} />
          <BodyScansCard scans={scans} range={range} onAdd={() => setScanning(true)}
            onEdit={(scan) => { setEditingScan(scan); setScanning(true); }} />
        </>}
        medication={<DosesCard doses={doses} schedule={doseSchedule} onLogDose={() => setDosing(true)} onEditDose={setDosing} onTaken={takenNow}
          onSchedule={() => setScheduling(true)} />} />}
      {tab === 'settings' && <SettingsScreen initialPage={settingsPage}
        savedProducts={<SavedProducts settings={settings} onSave={rememberPackage} />}
        connectionStatus={syncStatus.last?.error ? 'Phone sync needs attention' : syncStatus.last?.ok
          ? `Phone sync · ${shortDay(localDay(new Date(syncStatus.last.ok)))} at ${clockTime(syncStatus.last.ok)}`
          : settings.healthLastSync ? `Apple Health · ${shortDay(localDay(new Date(settings.healthLastSync)))} at ${clockTime(settings.healthLastSync)}`
            : 'Phone sync, Apple Health, and scales'}
        goals={goals} busy={busy} version={appBuild ? `${appVersion} (build ${appBuild})` : appVersion} bodyGoals={settings.bodyGoals}
        onSaveBodyGoals={(value) => run(async () => { await storage.writeSetting(db, 'bodyGoals', value); await reload(); })}
        aiCoach={<AiCoachCard config={settings.aiCoach} onOpen={() => setAiOpen(true)}
          onQuickChatGpt={openQuickChatGpt} onQuickGemini={openQuickGemini} />}
        sync={<SyncCard status={syncStatus} busy={busy} syncing={syncSlow} onStart={startSync} onJoin={() => setJoining(true)}
          onSyncNow={() => runSyncNow({ loud: true })} onShowCode={() => run(async () => setPairCode((await loadPairing())?.code ?? null))}
          onLeave={leaveSync} onErase={eraseSync} />}
        glasses={glasses.supported ? <GlassesCard glasses={glasses} /> : null}
        health={<HealthSettings supported={healthSupported} copied={settings.healthCopiedFrom} connected={Boolean(settings.healthConnected)} lastSync={settings.healthLastSync}
          records={healthRecords} errors={healthErrors} busy={busy} onConnect={connect} onSync={() => syncHealth()} onDisconnect={disconnect} />}
        onSaveGoals={(value) => run(async () => { await storage.writeSetting(db, 'goals', value); await reload(); })}
        imported={visible.filter((entry) => entry.source === 'cronometer' || entry.source === 'summary').length}
        reminders={<RemindersCard choices={reminderChoices} routine={routine} doseSchedule={doseSchedule} onChange={setReminder} />}
        onImport={chooseImport} onBackup={exportBackup} onRestore={chooseRestore} />}
      </MotionScreen>
      {syncSlow ? <View style={styles.syncPill} pointerEvents="none" accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={colors.accent} />
        <T variant="caption" color={colors.text}>Updating your shared journal…</T>
      </View> : null}
      <Toast key={toast?.message} message={toast?.message} action={toast?.action}
        onAction={() => { const action = toast.onAction; setToast(null); run(action); }} onHide={() => setToast(null)} />
    </View>
    <TabBar tab={tab} onChange={changeTab} onAdd={() => setAdding(true)} />
    {supplement ? <SupplementSheet key={supplement.editing?.id ?? supplement.day} day={supplement.day}
      editing={supplement.editing} recent={recentSupplements} makeId={randomUUID} onSave={saveSupplement} onRemove={remove}
      onClose={() => setSupplement(null)} /> : null}
    {pantryOpen ? <PantrySheet startPage={pantryOpen} stocks={stocks} settings={settings} onRememberPackage={rememberPackage}
      onClose={() => setPantryOpen(null)} onAdd={addPantryItem} onEdit={editPantryItem} onAdjust={adjustPantry}
      shopping={{ list: groceries, meals, plans: mealPlans, today, onAdd: addShoppingItem, onStore: setShoppingStore,
        onCheck: checkShoppingItems, onPlan: planMeal, onPlanDone: updatePlan, onRemovePlan: updatePlan }} /> : null}
    {recipeOpen ? <RecipeSheet key={today} day={today} initialMeal={defaultMeal()} recents={[...recents, ...favorites]}
      totals={todayTotals} goals={goals} summary={onDay(today).some((entry) => entry.source === 'summary')}
      stocks={stocks} packageSettings={settings} onRememberPackage={rememberPackage} makeId={randomUUID} onSave={saveRecipe} onLog={async (items, name, moves) => {
        if (await saveMany(items, name, moves, !moves.length)) setRecipeOpen(false);
      }} onClose={() => setRecipeOpen(false)} /> : null}
    {compareOpen ? <ProductCompare settings={settings} totals={todayTotals} goals={goals} onRemember={rememberPackage}
      onClose={() => setCompareOpen(false)} /> : null}
    {photoDay ? <MealPhotoSheet key={photoDay} day={photoDay} initialMeal={defaultMeal()} makeId={randomUUID}
      recents={[...recents, ...favorites]} onClose={() => setPhotoDay(null)} onLog={async (items) => {
        if (await saveMany(items, 'meal photo', [], true)) setPhotoDay(null);
      }} /> : null}
    <QuickActions visible={adding} onClose={() => setAdding(false)} actions={quickActions} />
    <LogFoodSheet visible={Boolean(log)} day={log?.day ?? today} initialMeal={log?.meal} initialMode={log?.mode}
      initialFood={log?.food} editing={log?.editing} today={today} recents={recents} favorites={favorites} savedMeals={meals} makeId={randomUUID}
      packageSettings={settings} onRememberPackage={rememberPackage} onClose={() => setLog(null)} onSave={saveEntry}
      onSaveMany={(items, name, usePantry) => saveMany(items, name, [], usePantry)} onDeleteMeal={deleteMeal} />
    <PairingSheet code={pairCode} onClose={() => setPairCode(null)} />
    <JoinSheet visible={joining} onClose={() => setJoining(false)} onJoin={joinSync} />
    <MealBuilder group={building} onClose={() => setBuilding(null)} onSave={saveMeal} />
    <EntrySheet entry={open} favorite={open ? favoriteKeys.has(foodKey(open)) : false} onClose={() => setOpen(null)}
      onRemove={remove} onFavorite={toggleFavorite}
      onEdit={(entry) => afterSheet(() => setLog({ day: entry.day, meal: entry.meal, editing: entry }))}
      onAgain={(entry) => startLog(today, entry.meal, { food: { ...toFood(entry), key: foodKey(entry) } })} />
    <DoseSheet visible={Boolean(dosing)} editing={typeof dosing === 'object' ? dosing : null}
      last={doses.find((dose) => dose.origin === 'manual')} onClose={() => setDosing(false)} onSave={saveDose} />
    <MealActionsSheet target={mealTarget} today={today} onClose={() => setMealTarget(null)}
      onSave={(group) => { setMealTarget(null); afterSheet(() => setBuilding(group)); }} onCopy={copyMeal} onMove={moveMeal} onRemove={removeMeal} />
    {Platform.OS === 'android'
      ? <IncomingScan onReport={showIncomingScan} onError={incomingScanError} /> : null}
    <ScanSheet visible={scanning} today={today} incoming={incomingScan} editing={editingScan} onClose={closeScan} onSave={saveScan} />
    <MacroFillSheet visible={filling} groups={macroGaps} onClose={() => setFilling(false)} onApply={applyMacros} />
    <DoseScheduleSheet visible={scheduling} schedule={doseSchedule} last={doses[0]} onClose={() => setScheduling(false)}
      onSave={saveDoseSchedule} onRemove={removeDoseSchedule} />
    <RoutineEditor visible={editingRoutine} routine={routine} onClose={() => setEditingRoutine(false)} onSave={saveRoutine} onReset={resetRoutine} />
    <ExerciseHistorySheet exercise={exerciseView} sessions={strength} onClose={() => setExerciseView(null)} />
    <WalkSheet visible={walking} today={today} onClose={() => setWalking(false)} onSave={saveWalk} />
    <WorkoutSheet session={workout} history={strength} onChange={changeWorkout} onFinish={finishWorkout}
      onDiscard={discardWorkout} onClose={() => setWorkout(null)} />
    <ImportReview visible={Boolean(review)} parsed={review?.parsed} plan={review?.plan} selected={selected} busy={busy}
      onToggle={(id) => setSelected({ ...selected, [id]: !selected[id] })} onCancel={() => setReview(null)} onConfirm={finishImport} />
    <AiCoachSheet visible={aiOpen} onClose={() => setAiOpen(false)} data={aiData} config={settings.aiCoach}
      onSaveConfig={(value) => run(async () => { await storage.writeSetting(db, 'aiCoach', value); await reload(); })}
      onToast={(message) => setToast({ message })} />
  </SafeAreaView>;
}

// Suggests the meal by time of day; the sheet always shows it before saving.
// Every record list that backups carry and restores merge, in one place so none is left out.
const recordNames = ['workouts', 'doses', 'meals', 'drinks', 'notes', 'scans', 'pantry', 'pantryMoves', 'shopping', 'mealPlans'];
async function recordLists(database) {
  const lists = {};
  for (const name of recordNames) lists[name] = await storage.readRecords(database, name);
  return lists;
}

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
    backgroundColor: colors.surface, paddingTop: 6, paddingHorizontal: 4 },
  tab: { flex: 1, minHeight: touch + 8, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabIcon: { width: 48, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
  tabIconActive: { backgroundColor: colors.elevated, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  addSlot: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  add: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  actionGroup: { gap: space.sm },
  primaryAction: { width: '25%' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md },
  action: { width: '33.33%', alignItems: 'center', gap: 6, paddingVertical: space.sm, minHeight: 78 },
  actionIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.elevated, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
  syncPill: { position: 'absolute', top: space.sm, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 999, backgroundColor: colors.elevated,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
});
