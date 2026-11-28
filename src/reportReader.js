// Reads a body composition report: a PDF from Files (rendered page by page), or screenshots of the Arboleaf
// app's In-depth Report from Photos (several at once). Text recognition runs on the phone (Apple Vision /
// Google ML Kit); the report never leaves the device. Photos uses the system picker, so only the chosen
// screenshots are shared with the app and no photo-library permission is needed.
import { requireOptionalNativeModule } from 'expo';
import { getDocumentAsync } from 'expo-document-picker';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { extractTextFromImage, isSupported } from 'expo-text-extractor';
import PdfThumbnail from 'react-native-pdf-thumbnail';
import { File } from 'expo-file-system';
import { parseArboleafLayouts } from './scanReport';

export const canReadReports = isSupported;

const extractor = requireOptionalNativeModule('ExpoTextExtractor');

async function readImages(images, label, pdf) {
  const natural = [];
  const rows = [];
  for (const uri of images) {
    if (pdf && extractor?.extractTextLayoutsFromImage) {
      const [defaultLines, rowLines] = await extractor.extractTextLayoutsFromImage(uri.replace('file://', ''));
      natural.push(...defaultLines);
      rows.push(...rowLines);
    } else {
      natural.push(...(await extractTextFromImage(uri)));
    }
  }
  return { ...parseArboleafLayouts(natural, rows), file: label };
}

const isPdf = ({ mimeType, name }) => mimeType === 'application/pdf' || /\.pdf$/i.test(name ?? '');

export async function readReportFiles(assets) {
  if (!assets.length) return null;
  const pdfs = assets.filter(isPdf);
  if (pdfs.length && assets.length !== 1) throw new Error('Import one PDF report at a time.');
  if (assets.length > 6) throw new Error('Choose up to six screenshots from one report.');
  if (!pdfs.length && assets.some((asset) => !asset.mimeType?.startsWith('image/') && !/\.(png|jpe?g|heic|webp)$/i.test(asset.name ?? ''))) {
    throw new Error('Choose an Arboleaf PDF or report screenshots.');
  }

  const asset = assets[0];
  const rendered = pdfs.length
    ? (await PdfThumbnail.generateAllPages(asset.uri, { quality: 100, maxWidth: 2400, maxHeight: 4000 })).map((page) => page.uri)
    : [];
  try {
    if (pdfs.length && !rendered.length) throw new Error('No pages could be opened in this PDF.');
    const images = pdfs.length ? rendered : assets.map((item) => item.uri);
    return await readImages(images, pdfs.length ? (asset.name ?? 'Arboleaf PDF') : `${images.length} screenshot${images.length === 1 ? '' : 's'}`, Boolean(pdfs.length));
  } finally {
    for (const uri of rendered) {
      try { new File(uri).delete(); } catch { /* Cache files may already have been cleared. */ }
    }
  }
}

export async function pickAndReadReport() {
  const picked = await getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true, multiple: false });
  if (picked.canceled || !picked.assets?.length) return null;
  const asset = picked.assets[0];
  try {
    return await readReportFiles([asset]);
  } finally {
    try { new File(asset.uri).delete(); } catch { /* The picker copy may already have been cleared. */ }
  }
}

export async function pickAndReadScreenshots() {
  const picked = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 6,
    orderedSelection: true, quality: 1 });
  if (picked.canceled || !picked.assets?.length) return null;
  return readReportFiles(picked.assets.map((asset) => ({ ...asset, mimeType: asset.mimeType ?? 'image/*' })));
}
