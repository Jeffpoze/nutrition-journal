// Reads a body composition report picked from Files: a PDF (rendered page by page) or a screenshot.
// Text recognition runs on the phone (Apple Vision / Google ML Kit); the report never leaves the device.
import { getDocumentAsync } from 'expo-document-picker';
import { extractTextFromImage, isSupported } from 'expo-text-extractor';
import PdfThumbnail from 'react-native-pdf-thumbnail';
import { parseArboleafReport } from './scanReport';

export const canReadReports = isSupported;

export async function pickAndReadReport() {
  const picked = await getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true, multiple: false });
  if (picked.canceled || !picked.assets?.length) return null;
  const asset = picked.assets[0];
  const isPdf = asset.mimeType === 'application/pdf' || /\.pdf$/i.test(asset.name ?? '');
  // Text recognition needs a sharp page: render PDFs at full quality, capped so huge pages don't exhaust memory.
  const images = isPdf
    ? (await PdfThumbnail.generateAllPages(asset.uri, { quality: 100, maxWidth: 2400, maxHeight: 4000 })).map((page) => page.uri)
    : [asset.uri];
  const lines = [];
  for (const uri of images) lines.push(...(await extractTextFromImage(uri)));
  return { ...parseArboleafReport(lines), file: asset.name ?? (isPdf ? 'report.pdf' : 'screenshot') };
}
