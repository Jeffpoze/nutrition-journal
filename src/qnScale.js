// Qingniu ("QN") scale protocol, used by Arboleaf scales. Frames are [opcode, length, version, ..., checksum],
// with the checksum being the byte sum of everything before it. Reimplemented from the public protocol notes at
// github.com/PavelDemyanov/qn-scale (PROTOCOL.md); no code was copied.
//   scale → 0x12 hello (version, MAC)       app → 0x13 units, then 0x02 time
//   scale → 0x14 settings accepted          app → 0x20 time sync
//   scale → 0x10 measurement: weight (hundredths of a kg, big-endian), steady flag, two impedances (ohms)

const SERVICE = '0000fff0-0000-1000-8000-00805f9b34fb';
const NOTIFY = '0000fff1-0000-1000-8000-00805f9b34fb';
const WRITE = '0000fff2-0000-1000-8000-00805f9b34fb';
const KG_TO_LB = 2.2046226218;

const checksum = (bytes) => bytes.reduce((sum, byte) => (sum + byte) & 0xff, 0);
const withChecksum = (bytes) => [...bytes, checksum(bytes)];

function fromHex(hex) {
  const bytes = [];
  for (let i = 0; i + 1 < hex.length; i += 2) bytes.push(parseInt(hex.slice(i, i + 2), 16));
  return bytes;
}

const valid = (bytes) => bytes.length >= 3 && checksum(bytes.slice(0, -1)) === bytes[bytes.length - 1];

// Seconds since 2000-01-01 in local time, little-endian.
function scaleTime(date = new Date()) {
  const seconds = Math.floor(date.getTime() / 1000) - 946684800 - date.getTimezoneOffset() * 60;
  return [seconds & 0xff, (seconds >> 8) & 0xff, (seconds >> 16) & 0xff, (seconds >>> 24) & 0xff];
}

const unitsFrame = (version) => withChecksum([0x13, 0x09, version, 0x01, 0x10, 0x00, 0x00, 0x00]);
const timeFrame = (date) => [0x02, ...scaleTime(date)];
const syncFrame = (version, date) => withChecksum([0x20, 0x08, version, ...scaleTime(date)]);

// What to send back for a frame from the scale, and what it means.
function respond(bytes, date = new Date()) {
  if (!valid(bytes)) return { kind: 'invalid', replies: [] };
  const [opcode, , version] = bytes;
  if (opcode === 0x12) return { kind: 'hello', version, replies: [unitsFrame(version), timeFrame(date)] };
  if (opcode === 0x14) return { kind: 'accepted', version, replies: [syncFrame(version, date)] };
  if (opcode === 0x10) {
    const reading = readMeasurement(bytes);
    return reading ? { kind: 'measurement', version, reading, replies: [] } : { kind: 'other', opcode, version, replies: [] };
  }
  return { kind: 'other', opcode, version, replies: [] };
}

// Three layouts share opcode 0x10, told apart by length:
//   12 bytes — classic QN body scale: weight big-endian at 3–4
//   20 bytes — 8-electrode CS10E, packet 1 (byte 2 = 0x01): weight little-endian at 4–5; later packets carry impedances
//   18 bytes — QN-KS food scale (see kitchenScale.js), not a body weight at all
function readMeasurement(bytes) {
  if (bytes.length === 18) return null;
  if (bytes.length === 20) {
    if (bytes[2] !== 0x01) return null;
    const kg = (bytes[4] | (bytes[5] << 8)) / 100;
    return { kg, lb: Math.round(kg * KG_TO_LB * 10) / 10, steady: true, impedance: [], extra: bytes.slice(6, -1) };
  }
  const kg = ((bytes[3] << 8) | bytes[4]) / 100;
  return {
    kg, lb: Math.round(kg * KG_TO_LB * 10) / 10,
    steady: bytes[5] === 0x01,
    impedance: [(bytes[6] << 8) | bytes[7], (bytes[8] << 8) | bytes[9]],
    extra: bytes.slice(10, -1),
  };
}

module.exports = { SERVICE, NOTIFY, WRITE, checksum, fromHex, valid, respond, readMeasurement, unitsFrame, timeFrame, syncFrame, scaleTime };
