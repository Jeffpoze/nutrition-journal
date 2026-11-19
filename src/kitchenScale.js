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
  // The weight is always grams; byte 7 only says which unit the display is set to (0x01 = g, then 0x02, 0x04, 0x08).
  return { grams, steady: (bytes[8] & 0x08) !== 0, unit: bytes[7] };
}

// Grams from a logged amount such as "150 g" or "1 bar (40 g)", to turn a weight into servings.
function gramsIn(amount) {
  const match = String(amount ?? '').match(/(\d+(?:[.,]\d+)?)\s*g\b/i);
  return match ? Number(match[1].replace(',', '.')) : null;
}

module.exports = { NAME, readKitchen, gramsIn };
