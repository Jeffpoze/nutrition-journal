// Reads a body composition report: a PDF from Files (rendered page by page), or screenshots of the Arboleaf
// app's In-depth Report from Photos (several at once). Text recognition runs on the phone (Apple Vision /
// Google ML Kit); the report never leaves the device. Photos uses the system picker, so only the chosen
// screenshots are shared with the app and no photo-library permission is needed.
import { getDocumentAsync } from 'expo-document-picker';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { extractTextFromImage, isSupported } from 'expo-text-extractor';
import PdfThumbnail from 'react-native-pdf-thumbnail';
import { File, Paths } from 'expo-file-system';
import { parseArboleafReport } from './scanReport';

export const canReadReports = isSupported;

async function readImages(images, label) {
  const lines = [];
  for (const uri of images) lines.push(...(await extractTextFromImage(uri)));
  // The last recognised text stays on this phone (replaced each time) so a misread can be looked into.
  try {
    const file = new File(Paths.document, 'last-report-text.json');
    if (!file.exists) file.create();
    file.writeSync(JSON.stringify({ at: new Date().toISOString(), pages: images.length, lines }));
  } catch { /* not essential */ }
  return { ...parseArboleafReport(lines), file: label };
}

export async function pickAndReadReport() {
  const picked = await getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true, multiple: false });
  if (picked.canceled || !picked.assets?.length) return null;
  const asset = picked.assets[0];
  const isPdf = asset.mimeType === 'application/pdf' || /\.pdf$/i.test(asset.name ?? '');
  // Text recognition needs a sharp page: render PDFs at full quality, capped so huge pages don't exhaust memory.
  const images = isPdf
    ? (await PdfThumbnail.generateAllPages(asset.uri, { quality: 100, maxWidth: 2400, maxHeight: 4000 })).map((page) => page.uri)
    : [asset.uri];
  return readImages(images, asset.name ?? (isPdf ? 'report.pdf' : 'screenshot'));
}

export async function pickAndReadScreenshots() {
  const picked = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 6,
    orderedSelection: true, quality: 1 });
  if (picked.canceled || !picked.assets?.length) return null;
  const count = picked.assets.length;
  return readImages(picked.assets.map((asset) => asset.uri), `${count} ${count === 1 ? 'screenshot' : 'screenshots'}`);
}
