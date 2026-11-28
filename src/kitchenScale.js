// Arboleaf Smart Food Scale ("QN-KS", Qingniu kitchen protocol). Once connected it streams 18-byte frames on
// FFF1 about four times a second, no handshake needed:
//   10 12 <version> 01 02 05 <display unit> <flags> <weight hi> <weight lo> ... <checksum>
// Weight is big-endian in tenths of a gram; flags 0xF8 = steady, 0xF0 = settling. Confirmed against the
// scale's own display (raw 765 = 76.5 g).
const { checksum } = require('./qnScale');

const NAME = /^QN-KS/i;

function readKitchen(bytes) {
  if (bytes.length !== 18 || bytes[0] !== 0x10 || bytes[1] !== 0x12 || checksum(bytes.slice(0, -1)) !== bytes[bytes.length - 1]) return null;
  const grams = ((bytes[9] << 8) | bytes[10]) / 10;
  // The weight is always grams; byte 7 only says which unit the display is set to (see displayValue).
  return { grams, steady: (bytes[8] & 0x08) !== 0, unit: bytes[7] };
}

// The display units, by the flag in byte 7. The scale cycles fl oz → lb oz → g → ml → milk ml; flags captured
// from g onward were 0x01 g, 0x02 ml, 0x04 milk ml, 0x08 fl oz, 0x10 lb oz. Conversions match the scale's own
// readings, which cut off rather than round (220 g → 219 ml, 212 milk ml, 7.7 fl oz; 96.5 g → 3.4 fl oz).
const OUNCE = 28.35;
const POUND = 16 * OUNCE;
const units = {
  0x02: { label: 'ml', per: 1.0045, decimals: 0 },
  0x04: { label: 'milk ml', per: 1.0377, decimals: 0 },
  0x08: { label: 'fl oz', per: OUNCE, decimals: 1 },
};

// What the scale's own display reads, or null when it's on grams or a unit not decoded yet.
function displayValue(grams, unit) {
  if (unit === 0x10) {
    const pounds = Math.floor(grams / POUND + 1e-9);
    const ounces = Math.floor(((grams - pounds * POUND) / OUNCE) * 10 + 1e-9) / 10;
    return { value: grams / POUND, label: 'lb oz', text: `${pounds} lb ${ounces.toFixed(1)} oz` };
  }
  const known = units[unit];
  if (!known) return null;
  const factor = 10 ** known.decimals;
  const value = Math.floor((grams / known.per) * factor + 1e-9) / factor;
  return { value, label: known.label, text: `${value.toFixed(known.decimals)} ${known.label}` };
}

// Grams from a logged amount such as "150 g" or "1 bar (40 g)", to turn a weight into servings.
function gramsIn(amount) {
  const text = String(amount ?? '').trim();
  const grams = text.match(/(\d+(?:[.,]\d+)?)\s*g\b/i);
  if (grams) return Number(grams[1].replace(',', '.'));
  const weight = text.match(/^(\d+(?:[.,]\d+)?)\s*(kg|lbs?|oz)$/i);
  if (!weight) return null;
  const conversion = { kg: 1000, lb: 453.59237, lbs: 453.59237, oz: 28.349523125 };
  return Number(weight[1].replace(',', '.')) * conversion[weight[2].toLowerCase()];
}

module.exports = { NAME, readKitchen, gramsIn, displayValue };
