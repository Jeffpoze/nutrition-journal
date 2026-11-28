import { useEffect, useRef } from 'react';
import { Linking } from 'react-native';
import { useIncomingShare } from 'expo-sharing';
import { readReportFiles } from './reportReader';

// Mounted on builds that register as a native share target.
export function IncomingScan({ onReport, onError }) {
  const { resolvedSharedPayloads, refreshSharePayloads, clearSharedPayloads, error } = useIncomingShare();
  const handled = useRef(null);

  useEffect(() => {
    const subscription = Linking.addEventListener('url', ({ url }) => {
      if (/^\w[\w.+-]*:\/\/expo-sharing(?:[/?#]|$)/i.test(url)) refreshSharePayloads();
    });
    return () => subscription.remove();
  }, [refreshSharePayloads]);

  useEffect(() => {
    if (error) {
      handled.current = null;
      onError('Save the report to Files and import it from Progress → Body.');
      clearSharedPayloads();
      return;
    }
    if (!resolvedSharedPayloads.length) {
      handled.current = null;
      return;
    }
    if (handled.current === resolvedSharedPayloads) return;
    handled.current = resolvedSharedPayloads;
    const assets = resolvedSharedPayloads.map((item) => ({
      uri: item.contentUri, mimeType: item.contentMimeType, name: item.originalName,
    }));
    if (assets.some((asset) => !asset.uri?.startsWith('file:'))) {
      onError('Share a PDF file or screenshots from the report.');
      clearSharedPayloads();
      return;
    }
    readReportFiles(assets).then((report) => {
      if (handled.current === resolvedSharedPayloads) onReport(report);
    }).catch((problem) => {
      if (handled.current === resolvedSharedPayloads) onError(problem.message);
    }).finally(() => {
      // A more recent share may have arrived while OCR was running.
      if (handled.current === resolvedSharedPayloads) clearSharedPayloads();
    });
  }, [resolvedSharedPayloads, clearSharedPayloads, error, onError, onReport]);

  return null;
}
