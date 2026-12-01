import React, { useRef, useState } from 'react';
import { requireOptionalNativeModule } from 'expo';
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync } from 'expo-image-picker';
import { extractTextFromImage } from 'expo-text-extractor';
import { File } from 'expo-file-system';
import { Button, Notice, Row, styles as ui } from './ui';

const extractor = requireOptionalNativeModule('ExpoTextExtractor');

export async function labelText(uri) {
  if (extractor?.extractTextLayoutsFromImage) {
    const [, rows] = await extractor.extractTextLayoutsFromImage(uri.replace('file://', ''));
    return rows;
  }
  return extractTextFromImage(uri);
}

export async function mealLabels(uri) {
  if (!extractor?.classifyMealPhoto) throw new Error('Photo suggestions need the latest app build. You can still add foods below.');
  return extractor.classifyMealPhoto(uri.replace('file://', ''));
}

export default function LabelPhoto({ title = 'Take photo', analyze = labelText, onResult, onBusy, disabled }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  async function pick(camera) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    onBusy?.(true);
    let uri;
    try {
      if (camera && !(await requestCameraPermissionsAsync()).granted) {
        throw new Error('Camera access is off. Use a photo or enable the camera in Settings.');
      }
      const options = { mediaTypes: ['images'], quality: 0.9, exif: false };
      const result = await (camera ? launchCameraAsync(options) : launchImageLibraryAsync(options));
      uri = result.assets?.[0]?.uri;
      if (!result.canceled && uri) await onResult(await analyze(uri));
    } catch (problem) {
      setError(problem.message || 'Could not read the photo. Try again with better light.');
    } finally {
      if (camera && uri?.startsWith('file://')) {
        try { new File(uri).delete(); } catch { /* The picker cache can expire independently. */ }
      }
      pending.current = false;
      onBusy?.(false);
      setBusy(false);
    }
  }

  return <>
    <Row>
      <Button style={ui.grow} icon="camera-outline" disabled={busy || disabled} onPress={() => pick(true)}>{busy ? 'Reading…' : title}</Button>
      <Button style={ui.grow} icon="images-outline" disabled={busy || disabled} onPress={() => pick(false)}>Choose photo</Button>
    </Row>
    {error ? <Notice>{error}</Notice> : null}
  </>;
}
