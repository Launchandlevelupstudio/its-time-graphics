// Parse a staff paste of the price list. CSV or JSON. No sample shop prices.

const UNITS = new Set(['sqft', 'item', 'vehicle', 'flat', 'hour']);

function num(value, fallback) {
  if (value == null || String(value).trim() === '') return fallback;
  const n = Number(String(value).replace(/[$,]/g, ''));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

function text(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

function priceOrTbd(value, index, label) {
  if (value == null || String(value).trim() === '' || String(value).trim().toLowerCase() === 'tbd') return null;
  const n = num(value, null);
  if (n == null) throw new Error(`Row ${index}: ${label} must be a number, or blank for TBD – needs price from owner.`);
  return n;
}

function flag(value) {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return true;
  if (['false', 'no', '0', 'off'].includes(raw)) return false;
  return true;
}

// RFC 4180: commas, quotes, and newlines live inside a quoted field.
// A quote inside a quoted field is written as two quotes.
function parseCsvRecords(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  const records = [];
  let row = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cur);
      cur = '';
    } else if (ch === '\n' || (ch === '\r' && src[i + 1] !== '\n')) {
      row.push(cur);
      records.push(row);
      row = [];
      cur = '';
    } else if (ch !== '\r') {
      cur += ch;
    }
  }
  if (quoted) throw new Error('A quoted field was left open. Close it with a quote.');
  if (cur.length || row.length) {
    row.push(cur);
    records.push(row);
  }
  return records.filter((record) => record.some((cell) => String(cell).trim() !== ''));
}

function rowFrom(raw, index) {
  const unit = text(raw.unit, 20).toLowerCase();
  if (!UNITS.has(unit)) throw new Error(`Row ${index}: unit must be sqft, item, vehicle, flat, or hour.`);
  const name = text(raw.name, 160);
  const group = text(raw.group || raw.group_name, 160);
  if (!group || !name) throw new Error(`Row ${index}: group and name are required.`);
  const retail = priceOrTbd(raw.retail_price, index, 'retail_price');
  const wholesale = priceOrTbd(raw.wholesale_price, index, 'wholesale_price');
  const supplier = num(raw.supplier_cost, null);
  return {
    group_name: group,
    name,
    variant: text(raw.variant, 160),
    unit,
    retail_price: retail,
    wholesale_price: wholesale,
    supplier_cost: raw.supplier_cost == null || String(raw.supplier_cost).trim() === '' ? null : supplier,
    note: text(raw.note, 500),
    labor_profile: text(raw.labor_profile, 40) || 'item',
    sort_order: Number(raw.sort_order) > 0 ? Math.round(Number(raw.sort_order)) : index,
    active: flag(raw.active),
  };
}

function parseCsv(text) {
  const records = parseCsvRecords(text);
  if (records.length < 2) throw new Error('The CSV needs a header row and at least one service.');
  const header = records[0].map((cell) => String(cell).trim().toLowerCase());
  const items = records.slice(1).map((cells, index) => {
    const raw = {};
    header.forEach((key, cell) => {
      raw[key] = cells[cell];
    });
    return rowFrom(raw, index + 2);
  });
  return { items };
}

function rulesFrom(raw) {
  if (raw == null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('labor_rules must be an object.');
  return raw;
}

function parseJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error('That JSON could not be read. Check the commas and quotes.');
  }
  const body = Array.isArray(data) ? { items: data } : data;
  if (!body || typeof body !== 'object' || !Array.isArray(body.items)) {
    throw new Error('JSON needs an items array, or be an array of services.');
  }
  const items = body.items.map((row, index) => rowFrom(row, index + 1));
  const result = { items };
  if (body.labor_rate != null && String(body.labor_rate).trim() !== '') {
    const rate = num(body.labor_rate, null);
    if (rate == null) throw new Error('labor_rate must be a number.');
    result.labor_rate = rate;
  }
  if (body.labor_rules != null) result.labor_rules = rulesFrom(body.labor_rules);
  if (body.material_margin != null && String(body.material_margin).trim() !== '') {
    const margin = num(body.material_margin, null);
    if (margin == null) throw new Error('material_margin must be a number or empty.');
    result.material_margin = margin;
  }
  return result;
}

export function parsePricePaste(text) {
  const raw = String(text || '').trim();
  if (!raw) throw new Error('Paste a CSV or JSON price list first.');
  if (raw.startsWith('{') || raw.startsWith('[')) return parseJson(raw);
  return parseCsv(raw);
}
