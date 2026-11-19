// Qingniu ("QN") Bluetooth basics shared by Arboleaf scales: the service, the notify characteristic, and the
// frame checksum (the byte sum of everything before the last byte). The food scale's own frames are read in
// kitchenScale.js. Reimplemented from the public notes at github.com/PavelDemyanov/qn-scale; no code was copied.

const SERVICE = '0000fff0-0000-1000-8000-00805f9b34fb';
const NOTIFY = '0000fff1-0000-1000-8000-00805f9b34fb';

const checksum = (bytes) => bytes.reduce((sum, byte) => (sum + byte) & 0xff, 0);

function fromHex(hex) {
  const bytes = [];
  for (let i = 0; i + 1 < hex.length; i += 2) bytes.push(parseInt(hex.slice(i, i + 2), 16));
  return bytes;
}

const valid = (bytes) => bytes.length >= 3 && checksum(bytes.slice(0, -1)) === bytes[bytes.length - 1];

module.exports = { SERVICE, NOTIFY, checksum, fromHex, valid };
