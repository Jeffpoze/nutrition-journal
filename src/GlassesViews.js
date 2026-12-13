// Meta Ray-Ban Display glasses: set up once in Settings → Connections, then show today's card on the lens.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import { colors } from './theme';
import { Button, Card, Notice, Row, T, styles as ui } from './ui';
import {
  glassesSupported, offState, onGlassesAction, onGlassesState, openGlassesAppUpdate, prepareGlasses,
  registerGlasses, showOnGlasses, stopGlasses, unregisterGlasses,
} from '../modules/glasses-hud';

// Only this phone talks to the glasses, so the choice lives in a file here and never syncs.
const setupFile = () => new File(Paths.document, 'glasses.json');
function wasSetUp() {
  try { return setupFile().exists; } catch { return false; }
}
function rememberSetup(on) {
  try {
    const file = setupFile();
    if (on && !file.exists) { file.create(); file.writeSync('{"setUp":true}'); }
    if (!on && file.exists) file.delete();
  } catch { /* the card asks again next time */ }
}

// The glasses' connection state, kept in step with today's card while it is showing.
export function useGlasses({ card, onAction }) {
  const [state, setState] = useState(offState);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const actionRef = useRef(onAction);
  actionRef.current = onAction;
  const cardRef = useRef(card);
  cardRef.current = card;

  useEffect(() => {
    if (!glassesSupported) return undefined;
    const stopState = onGlassesState(setState);
    const stopAction = onGlassesAction((id) => actionRef.current?.(id));
    if (wasSetUp()) {
      prepareGlasses().then((next) => { setState(next); setReady(true); }).catch((problem) => setError(problem.message));
    }
    return () => { stopState(); stopAction(); };
  }, []);

  // A new card replaces the old one on the lens as soon as the numbers change.
  const on = state.display === 'on';
  useEffect(() => {
    if (on && card) showOnGlasses(card).catch((problem) => setError(problem.message));
  }, [on, card]);

  const act = useCallback((work) => async () => {
    setError('');
    setBusy(true);
    try {
      await work();
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }, []);

  return {
    supported: glassesSupported,
    ready,
    state,
    busy,
    error: error || state.error,
    setUp: act(async () => {
      const next = await prepareGlasses();
      rememberSetup(true);
      setState(next);
      setReady(true);
    }),
    register: act(() => registerGlasses()),
    show: act(() => showOnGlasses(cardRef.current)),
    stop: act(() => stopGlasses()),
    update: act(() => openGlassesAppUpdate()),
    forget: act(async () => {
      await unregisterGlasses();
      rememberSetup(false);
      setReady(false);
    }),
  };
}

function statusText(glasses) {
  const { registration, display } = glasses.state;
  if (!glasses.supported) return 'This build of NutriJournal has no glasses support yet. Install the latest build to use it.';
  if (!glasses.ready) return 'Glance at calories, protein, water and macros on Meta Ray-Ban Display glasses, and log water with the Neural Band.';
  if (display === 'on') return 'Showing today on your glasses. It updates as you log. Swipe back on the glasses to close it.';
  if (display === 'connecting') return 'Connecting to your glasses…';
  if (registration === 'registered') return 'Connected to Meta AI. Wear your glasses, then show today on them.';
  if (registration === 'registering') return 'Finish connecting in the Meta AI app.';
  if (registration === 'available') return 'Connect NutriJournal in the Meta AI app to use your glasses.';
  return 'Meta AI is not ready for apps yet. Install Meta AI, pair your glasses, and turn on Developer Mode (Meta AI → Settings → App Info → tap App Version 5 times).';
}

export function GlassesCard({ glasses }) {
  const { registration, display, needsGlassesAppUpdate } = glasses.state;
  const registered = registration === 'registered';
  return <Card>
    <Row>
      <Ionicons name="glasses-outline" size={22} color={display === 'on' ? colors.accent : colors.secondary} />
      <View style={ui.grow}>
        <T weight="semibold">Meta glasses HUD</T>
        <T variant="caption">{statusText(glasses)}</T>
      </View>
    </Row>
    {glasses.error ? <Notice tone={colors.danger}>{glasses.error}</Notice> : null}
    {glasses.supported && !glasses.ready
      ? <Button kind="primary" icon="glasses-outline" onPress={glasses.setUp} disabled={glasses.busy}>Set up glasses</Button> : null}
    {glasses.ready && !registered
      ? <Button kind="primary" icon="link-outline" onPress={glasses.register} disabled={glasses.busy || registration === 'registering'}>
        Connect in Meta AI</Button> : null}
    {glasses.ready && registered ? <Row>
      <View style={ui.grow}>
        {display === 'on'
          ? <Button icon="close-circle-outline" onPress={glasses.stop} disabled={glasses.busy}>Stop showing</Button>
          : <Button kind="primary" icon="eye-outline" onPress={glasses.show} disabled={glasses.busy || display === 'connecting'}>
            Show on glasses</Button>}
      </View>
      <View style={ui.grow}><Button kind="ghost" icon="unlink-outline" onPress={glasses.forget} disabled={glasses.busy}>Disconnect</Button></View>
    </Row> : null}
    {needsGlassesAppUpdate
      ? <Button icon="download-outline" onPress={glasses.update} disabled={glasses.busy}>Update the app on the glasses</Button> : null}
    {glasses.ready ? <T variant="caption">On the glasses, pinch +250 mL to log a glass of water, or Refresh for the latest totals.</T> : null}
  </Card>;
}
