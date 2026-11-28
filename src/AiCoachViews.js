// 1-tap AI Coach for ChatGPT & Gemini + live Markdown export + optional hands-free sync endpoint.
import React, { useEffect, useMemo, useState } from 'react';
import { Linking, Share, StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as SecureStore from 'expo-secure-store';
import { File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { colors, radius, space } from './theme';
import { Button, Card, Chip, Field, Notice, Press, Row, T, styles as ui } from './ui';
import { Sheet } from './components';
import { AI_GOALS, AI_PRESETS, GEMINI_URL, buildAiBrief, chatGptUrl, isValidSyncUrl, pushAiWebhook } from './aiCoach';

const TOKEN_KEY = 'nutrition-journal.ai.syncToken';

export async function loadAiToken() {
  return (await SecureStore.getItemAsync(TOKEN_KEY).catch(() => null)) ?? '';
}

export async function saveAiToken(token) {
  const value = String(token ?? '').trim();
  if (!value) await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
  else await SecureStore.setItemAsync(TOKEN_KEY, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
}

export function AiCoachCard({ config, onOpen, onQuickChatGpt, onQuickGemini }) {
  const synced = isValidSyncUrl(config?.syncUrl);
  return <Card>
    <Row>
      <Ionicons name="sparkles-outline" size={22} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">AI Coach · ChatGPT & Gemini</T>
        <T variant="caption">
          {synced
            ? 'Live sync endpoint configured · send nutrition, body & REPULSE workouts'
            : 'Send your meals, macros, weight, recovery & REPULSE workouts to your own AI'}
        </T>
      </View>
    </Row>
    <Row>
      <View style={ui.grow}><Button kind="primary" icon="sparkles" compact onPress={onQuickChatGpt}>ChatGPT</Button></View>
      <View style={ui.grow}><Button icon="planet-outline" compact onPress={onQuickGemini}>Gemini</Button></View>
      <Button icon="options-outline" compact onPress={onOpen}>More</Button>
    </Row>
  </Card>;
}

export function AiCoachSheet({ visible, onClose, data, config, onSaveConfig, onToast }) {
  const [goal, setGoal] = useState(config?.goal || AI_GOALS[0]);
  const [preset, setPreset] = useState('week');
  const [showPreview, setShowPreview] = useState(false);
  const [showWebhook, setShowWebhook] = useState(false);
  const [syncUrl, setSyncUrl] = useState(config?.syncUrl ?? '');
  const [autoPush, setAutoPush] = useState(Boolean(config?.autoPush));
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (!visible) return;
    setGoal(config?.goal || AI_GOALS[0]);
    setSyncUrl(config?.syncUrl ?? '');
    setAutoPush(Boolean(config?.autoPush));
    setStatus('');
    loadAiToken().then(setToken);
  }, [visible, config]);

  const brief = useMemo(
    () => (visible ? buildAiBrief({ ...data, goal, preset }) : ''),
    [visible, data, goal, preset],
  );

  function updateGoal(nextGoal) {
    setGoal(nextGoal);
    onSaveConfig?.({ ...(config ?? {}), goal: nextGoal });
  }

  async function writeMarkdownFile(text) {
    const file = new File(Paths.cache, 'NutriJournal-AI-Coach.md');
    if (file.exists) file.delete();
    file.create();
    await file.write(text);
    return file;
  }

  async function openChatGpt() {
    try {
      await writeMarkdownFile(brief).catch(() => {});
      await Linking.openURL(chatGptUrl(brief));
      setStatus('Opened ChatGPT with your live NutriJournal + REPULSE brief.');
      onToast?.('Opened ChatGPT with your weekly brief');
    } catch (error) {
      setStatus(error.message);
    }
  }

  async function shareOrCopyBrief({ openGeminiAfter = false } = {}) {
    try {
      await writeMarkdownFile(brief).catch(() => {});
      const result = await Share.share({
        title: 'NutriJournal AI Brief',
        message: brief,
      });
      if (openGeminiAfter && result.action !== Share.dismissedAction) {
        await Linking.openURL(GEMINI_URL).catch(() => {});
      }
      setStatus(openGeminiAfter
        ? 'Shared/copied brief — paste into your Gemini chat or Gem.'
        : 'Shared/copied your NutriJournal + REPULSE brief.');
    } catch (error) {
      setStatus(error.message);
    }
  }

  async function openGemini() {
    try {
      await writeMarkdownFile(brief).catch(() => {});
      // Let the user tap Copy or send directly to Gemini via the native iOS/Android share sheet,
      // then offer a 1-tap jump straight into Gemini.
      await Share.share({ title: 'NutriJournal AI Brief (for Gemini)', message: brief });
      setStatus('Tap "Open Gemini app" below after copying, or share directly to Gemini.');
    } catch (error) {
      setStatus(error.message);
    }
  }

  async function exportMarkdownFile() {
    try {
      if (!(await isAvailableAsync())) throw new Error('File sharing is unavailable on this device.');
      const file = await writeMarkdownFile(brief);
      await shareAsync(file.uri, {
        mimeType: 'text/markdown',
        UTI: 'net.daringfireball.markdown',
        dialogTitle: 'Save NutriJournal-AI-Coach.md',
      });
      setStatus('Exported NutriJournal-AI-Coach.md (great for Google Drive / Gemini Gem / ChatGPT Project).');
    } catch (error) {
      setStatus(error.message);
    }
  }

  async function saveWebhookSettings() {
    const cleanUrl = syncUrl.trim();
    await saveAiToken(token);
    onSaveConfig?.({ ...(config ?? {}), goal, syncUrl: cleanUrl, autoPush });
    setStatus('Saved AI sync settings.');
  }

  async function pushNow() {
    setBusy(true);
    setStatus('');
    try {
      await saveWebhookSettings();
      await pushAiWebhook({
        url: syncUrl,
        token,
        brief,
        meta: { today: data.today, goal, preset },
      });
      setStatus('Synced live nutrition & workout brief to your AI endpoint.');
      onToast?.('Synced brief to your AI endpoint');
    } catch (error) {
      setStatus(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <Sheet visible={visible} onClose={onClose} title="AI Coach" subtitle="ChatGPT & Gemini · Nutrition + REPULSE">
    <T variant="caption">
      Packages your meals, macros, water, weight trend, sleep/HRV, body scans, doses, and synced REPULSE workouts into one clean brief for your own ChatGPT or Gemini account.
    </T>

    <Card style={styles.sectionCard}>
      <T variant="caption" weight="semibold" color={colors.accent}>YOUR GOAL</T>
      <View style={styles.chips}>
        {AI_GOALS.map((item) => <Chip key={item} selected={goal === item} onPress={() => updateGoal(item)}>{item}</Chip>)}
      </View>
    </Card>

    <Card style={styles.sectionCard}>
      <T variant="caption" weight="semibold" color={colors.accent}>WHAT DO YOU WANT TO ASK?</T>
      <View style={styles.chips}>
        {AI_PRESETS.map((item) => <Chip key={item.key} selected={preset === item.key} onPress={() => setPreset(item.key)}>{item.label}</Chip>)}
      </View>

      <Button kind="primary" icon="sparkles" onPress={openChatGpt}>Ask ChatGPT (pre-filled)</Button>
      <Button icon="planet-outline" onPress={openGemini}>Send / Copy for Gemini</Button>
      <Row>
        <View style={ui.grow}><Button icon="open-outline" compact onPress={() => Linking.openURL(GEMINI_URL)}>Open Gemini</Button></View>
        <View style={ui.grow}><Button icon="document-text-outline" compact onPress={exportMarkdownFile}>Save .md</Button></View>
        <Button icon="share-outline" compact onPress={() => shareOrCopyBrief()}>Share</Button>
      </Row>
      {status ? <Notice icon="checkmark-circle-outline" tone={colors.accent}>{status}</Notice> : null}
      <T variant="caption">
        Tip: Save NutriJournal-AI-Coach.md to Google Drive and attach it to a Gemini Gem (or ChatGPT Project) so your AI always sees your full week.
      </T>
    </Card>

    <Card style={styles.sectionCard}>
      <Press onPress={() => setShowPreview((v) => !v)} label="Preview data sent to AI" style={styles.collapseHeader}>
        <T variant="caption" weight="semibold">PREVIEW DATA SENT TO AI</T>
        <Ionicons name={showPreview ? 'chevron-up' : 'chevron-down'} size={18} color={colors.accent} />
      </Press>
      {showPreview ? <View style={styles.previewBox}>
        <Text selectable style={styles.previewText}>{brief}</Text>
      </View> : null}
    </Card>

    <Card style={styles.sectionCard}>
      <Press onPress={() => setShowWebhook((v) => !v)} label="Hands-free AI Sync" style={styles.collapseHeader}>
        <T variant="caption" weight="semibold" color={isValidSyncUrl(syncUrl) ? colors.accent : colors.secondary}>
          HANDS-FREE AI SYNC (OPTIONAL)
        </T>
        <Ionicons name={showWebhook ? 'chevron-up' : 'chevron-down'} size={18} color={colors.accent} />
      </Press>
      {showWebhook ? <View style={styles.webhookBody}>
        <T variant="caption">
          Optional: paste your personal Cloudflare Worker or MCP sync URL to push your latest nutrition + REPULSE brief automatically.
        </T>
        <Field label="Sync endpoint URL" value={syncUrl} onChangeText={setSyncUrl}
          placeholder="https://your-worker.workers.dev/nutrijournal" autoCapitalize="none" keyboardType="url" />
        <Field label="Bearer token (stored in Keychain)" value={token} onChangeText={setToken}
          placeholder="Optional secret token" autoCapitalize="none" secureTextEntry />
        <Row style={styles.switchRow}>
          <T style={ui.grow}>Auto-sync when data updates</T>
          <Switch value={autoPush} onValueChange={setAutoPush} trackColor={{ true: colors.accent, false: colors.border }} thumbColor="#FFFFFF" />
        </Row>
        <Row>
          <View style={ui.grow}><Button compact onPress={saveWebhookSettings}>Save</Button></View>
          <View style={ui.grow}><Button kind="primary" compact icon="cloud-upload-outline" disabled={busy || !isValidSyncUrl(syncUrl)} onPress={pushNow}>
            {busy ? 'Syncing…' : 'Push now'}
          </Button></View>
        </Row>
      </View> : null}
    </Card>
  </Sheet>;
}

const styles = StyleSheet.create({
  sectionCard: { backgroundColor: colors.elevated, gap: space.sm + 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  collapseHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 },
  previewBox: { backgroundColor: colors.background, borderRadius: radius.control, padding: space.sm + 4 },
  previewText: { color: colors.secondary, fontSize: 12, lineHeight: 17, fontFamily: 'Courier' },
  webhookBody: { gap: space.sm + 2 },
  switchRow: { minHeight: 44 },
});
