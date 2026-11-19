// Read-only Apple Health access. Nothing here writes to HealthKit.
import {
  isHealthDataAvailable, queryCategorySamplesWithAnchor, queryMedicationEvents, queryQuantitySamplesWithAnchor,
  requestAuthorization, requestPerObjectReadAuthorization,
} from '@kingstinct/react-native-healthkit';
import { healthTypes, localDay, toRecord } from './healthData';

export const healthSupported = true;
export const healthAvailable = () => isHealthDataAvailable();

export async function connectHealth() {
  await requestAuthorization({ toRead: healthTypes.map((type) => type.identifier) });
}

// Incremental read per type: the first read backfills (limited for high-volume types), later reads use the anchor.
export async function fetchHealthChanges(anchors = {}) {
  const results = {};
  for (const type of healthTypes) {
    const anchor = anchors[type.key];
    const options = { limit: 0, ...(anchor ? { anchor } : {}) };
    if (!anchor && type.sinceDays) {
      const since = new Date();
      since.setDate(since.getDate() - type.sinceDays);
      options.filter = { date: { startDate: since } };
    }
    try {
      const response = type.kind === 'category'
        ? await queryCategorySamplesWithAnchor(type.identifier, options)
        : await queryQuantitySamplesWithAnchor(type.identifier, { ...options, unit: type.unit });
      results[type.key] = {
        records: response.samples.map((sample) => toRecord(type, sample)),
        deleted: response.deletedSamples.map((sample) => sample.uuid),
        anchor: response.newAnchor,
      };
    } catch (error) {
      results[type.key] = { error: error?.message ?? String(error) };
    }
  }
  return results;
}

// Medication doses logged in the Health app (iOS 26+). Asks once which medications to share.
export async function fetchMedicationDoses({ ask = false } = {}) {
  try {
    if (ask) await requestPerObjectReadAuthorization('HKUserAnnotatedMedicationTypeIdentifier');
    const events = await queryMedicationEvents({ limit: 0, ascending: false });
    return events.filter((event) => event.logStatus === 4).map((event) => ({
      id: 'health:' + event.uuid,
      day: localDay(event.startDate),
      takenAt: new Date(event.startDate).toISOString(),
      medication: event.medicationDisplayText || 'Medication',
      dose: event.doseQuantity != null ? `${event.doseQuantity} ${event.unit ?? ''}`.trim() : '',
      origin: 'health',
      source: event.sourceRevision?.source?.name ?? 'Health',
    }));
  } catch (error) {
    return { error: error?.message ?? String(error) };
  }
}
