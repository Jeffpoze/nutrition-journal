const { lookupBarcode } = require('./barcode');

// UPCs published by the brands or Canadian retailers.
const labels = [
  // jamiesonvitamins.com/products/vitamin-d and shoppersdrugmart.ca item 064642052544
  [['064642022004', '064642052544'], 'Jamieson Vitamin D3 tablets', 1000, 'IU'],
  // jamiesonvitamins.com/products/vitamin-d-softgels and /vitamin-d-sublingual-tablets
  [['064642061065'], 'Jamieson Vitamin D3 softgels', 1000, 'IU'],
  [['064642069269'], 'Jamieson Vitamin D3 fast-dissolving tablets', 1000, 'IU'],
  // Familiprix product 000000000000213376; Health Canada NPN 80041741
  [['064642100047'], 'Jamieson Vitamin D3 gummies', 1000, 'IU', {
    npn: '80041741',
    ingredients: [{ name: 'Vitamin D3', strength: 1000, unit: 'IU' }],
  }],
  // jamiesonvitamins.com/products/zinc-gummies lists the amounts per gummy.
  [['064642099945'], 'Jamieson Zinc with Vitamins C & D3 gummies', 15, 'mg', {
    npn: '80123340',
    ingredients: [
      { name: 'Zinc', strength: 15, unit: 'mg' },
      { name: 'Vitamin C', strength: 50, unit: 'mg' },
      { name: 'Vitamin D3', strength: 300, unit: 'IU' },
    ],
  }],
  // jamiesonvitamins.com/products/zinc and /zinc-25-mg
  [['064642021595'], 'Jamieson Zinc 10 mg', 10, 'mg'],
  [['064642021915'], 'Jamieson Zinc 25 mg', 25, 'mg'],
  // vitashop.ca product ORG03126 and Walmart.ca UPC 620365041960
  [['620365031268'], 'Organika Vitamin D3 liquid 1,000 IU'],
  [['620365041960'], 'Organika Vitamin D3 + K2 Drops'],
  // vitashop.ca product ORG03964
  [['620365039646'], 'Organika Vitamin D3 liquid 2,500 IU'],
  // Goodness Me and Walmart.ca product listings
  [['620365031091'], 'Organika Electrolytes + Enhanced Collagen, Lemon Berry'],
  [['620365031039'], 'Organika Electrolytes + Enhanced Collagen, Wild Berry'],
  [['620365031022'], 'Organika Electrolytes + Enhanced Collagen, Strawberry Peach'],
];
const byBarcode = new Map();
const byNpn = new Map();
for (const [codes, name, strength, unit, details] of labels) {
  const label = { name, strength, unit, source: 'Canadian product label', ...details };
  for (const code of codes) byBarcode.set(normalizeBarcode(code), label);
  if (label.npn) byNpn.set(label.npn, label);
}

function normalizeBarcode(code) {
  const digits = String(code ?? '').trim().replace(/[\s-]+/g, '');
  return /^\d{8,14}$/.test(digits) ? digits.padStart(14, '0') : null;
}

function findSupplementLabel({ barcode, npn }) {
  const barcodeLabel = byBarcode.get(normalizeBarcode(barcode));
  const npnLabel = byNpn.get(npn);
  if (barcodeLabel && npnLabel && barcodeLabel !== npnLabel) return undefined;
  return barcodeLabel ?? npnLabel;
}

async function lookupSupplementBarcode(input) {
  const barcode = normalizeBarcode(input);
  if (!barcode) throw new Error('Scan or enter an 8–14 digit barcode.');
  const known = byBarcode.get(barcode);
  if (known) return known;
  const product = await lookupBarcode(String(input).trim().replace(/[\s-]+/g, ''), { allProducts: true });
  const name = product.brand && !product.name.toLowerCase().includes(product.brand.toLowerCase())
    ? `${product.brand} ${product.name}` : product.name;
  return { name, source: 'Open Food Facts' };
}

function readLicence(result, npn) {
  const rows = Array.isArray(result) ? result : [result];
  const matches = rows.filter((row) => String(row?.licence_number ?? '').padStart(8, '0') === npn && typeof row.product_name === 'string' && row.product_name.trim());
  const match = matches.find((row) => Number(row.flag_primary_name) === 1) ?? matches[0];
  return match?.product_name.trim() ?? null;
}

async function lookupSupplementNpn(input) {
  const npn = String(input).trim().replace(/^NPN\s*/i, '');
  if (!/^\d{8}$/.test(npn)) throw new Error('Enter the eight-digit NPN printed on the label.');
  const known = byNpn.get(npn);
  if (known) return known;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch('https://health-products.canada.ca/api/natural-licences/productlicence/?lang=en&type=json&id=' + npn,
      { signal: controller.signal });
    if (!response.ok) throw new Error('Health Canada lookup is unavailable right now.');
    const name = readLicence(await response.json(), npn);
    if (!name) throw new Error('No product matched that NPN.');
    return { name, source: 'Health Canada' };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { normalizeBarcode, lookupSupplementBarcode, lookupSupplementNpn, findSupplementLabel, readLicence };
