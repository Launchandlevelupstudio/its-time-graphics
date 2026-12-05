// Estimate math for the customer quote calculator.
// Line amounts are materials and production only.
// Design, extra weeding, application, pressing, and installation are hours
// collected for the Estimated labor section. This file has no shop prices
// and no labor rate. Those come from the price list at runtime.

export const NUMBER_HEIGHTS = ['2–3 inches', '4 inches', '5–6 inches', '7–8 inches', '9–10 inches'];
export const NUMBER_MATERIALS = ['2-mil cut vinyl', 'Special print / laminate / cut'];

export const ARTWORK = [
  ['ready', 'Ready-to-produce artwork'],
  ['basic', 'Basic layout / adaptation'],
  ['custom', 'Custom design from scratch'],
  ['complex', 'Complex custom design / multiple revisions'],
];

export const STRIPE_ARTWORK = [
  ['ready', 'Ready-to-produce artwork'],
  ['basic', 'Basic stripe layout / adaptation'],
  ['custom', 'Custom stripe design from scratch'],
  ['complex', 'Complex custom design / multiple revisions'],
];

export const WEEDING = [
  ['simple', 'Simple straight strips'],
  ['moderate', 'Custom-shaped — moderate weeding'],
  ['detailed', 'Detailed contours / difficult weeding'],
];

export const STRIPE_PROCESS = [
  ['solid', 'Solid-color cut vinyl — cut, weed, and mask'],
  ['print', 'Print / laminate / contour-cut / weed and mask'],
];

export const STRIPE_GRADE = [
  ['standard', 'Standard vehicle vinyl'],
  ['cast', 'Premium cast vehicle vinyl'],
];

export const MATERIAL_SOURCE = [
  ['stock', 'In-stock material'],
  ['special', 'Special-order material'],
  ['customer', 'Customer-supplied material'],
];

export const GARMENTS = ['Standard T-shirt', 'Apron', 'Hoodie / sweatshirt', 'Other garment'];

export const FINISHES = [
  ['', 'Standard included finish'],
  ['Gloss laminate', 'Gloss laminate'],
  ['Matte laminate', 'Matte laminate'],
  ['Dry-erase laminate', 'Dry-erase laminate'],
  ['Anti-graffiti laminate', 'Anti-graffiti laminate'],
];

export const SHAPES = [
  ['', 'Rectangle / square'],
  ['Rounded corners', 'Rounded corners'],
  ['Custom contour', 'Custom contour / arch / circle'],
];

export const EDGES = [
  ['', 'Hemmed edges'],
  ['Straight trim', 'Straight trim — no hem'],
  ['Reinforced hems', 'Reinforced hems and corners'],
  ['Pole pocket top', '3-inch pole pocket — top'],
  ['Pole pockets top and bottom', '3-inch pole pockets — top and bottom'],
  ['Pole pockets sides', '3-inch pole pockets — left and right'],
];

export const SIDES = [
  ['single', 'Single-sided'],
  ['same', 'Double-sided — same artwork'],
  ['different', 'Double-sided — different artwork'],
];

const HIDDEN_PROFILES = new Set(['addon', 'garment', 'transfer']);

// Written labor rules from the owner’s calculator.
// Design: basic 0.5 h, custom 1.5 h, complex 3 h, once per line.
// Extra weeding: moderate 0.125 h/piece, detailed 0.25 h/piece, rounded to quarter hours.
// Labor rate is $75/hour and lives on pricing settings, not in this object.
// Number application dollars (5, 5, 5, 10, 10) are recorded only. The function
// that applied them was cut off, so estimates do not add them.
// Installation hour formulas were not in the source. Those hours stay 0
// unless someone later types a real rule. Floor graphics name a $500 retail
// flat install. Pressing is $6 retail / $5 trade per location, not an hour rate.
export function defaultLaborRules() {
  return {
    round_to: 0.25,
    design_hours: { ready: 0, basic: 0.5, custom: 1.5, complex: 3 },
    weeding_hours_per_piece: { simple: 0, moderate: 0.125, detailed: 0.25 },
    numbers_labor_dollars: {
      '2–3 inches': 5,
      '4 inches': 5,
      '5–6 inches': 5,
      '7–8 inches': 10,
      '9–10 inches': 10,
    },
    apply_numbers_labor: false,
    press_flat: { retail: 6, wholesale: 5 },
    wholesale_production_minimum: 50,
    floor_install_flat: { retail: 500, wholesale: null },
    install_hours: {
      striping_per_piece: 0,
      apparel_per_location: 0,
      per_sqft: 0,
      per_item: 0,
      per_vehicle: 0,
      per_flat: 0,
      partial_wrap: 0,
      full_wrap: 0,
      removal_per_sqft: 0,
    },
  };
}

export function normalizeRules(raw) {
  const base = defaultLaborRules();
  const src = raw && typeof raw === 'object' ? raw : {};
  const num = (value, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const step = num(src.round_to, base.round_to);
  base.round_to = step > 0 ? step : 0.25;
  const copy = (bucket, keys) => {
    const from = src[bucket];
    if (!from || typeof from !== 'object') return;
    keys.forEach((key) => {
      base[bucket][key] = num(from[key], base[bucket][key]);
    });
  };
  const copyNullable = (bucket, keys) => {
    const from = src[bucket];
    if (!from || typeof from !== 'object') return;
    keys.forEach((key) => {
      if (!Object.prototype.hasOwnProperty.call(from, key)) return;
      if (from[key] == null || from[key] === '') {
        base[bucket][key] = null;
        return;
      }
      base[bucket][key] = num(from[key], base[bucket][key]);
    });
  };
  copy('design_hours', Object.keys(base.design_hours));
  copy('weeding_hours_per_piece', Object.keys(base.weeding_hours_per_piece));
  copy('numbers_labor_dollars', Object.keys(base.numbers_labor_dollars));
  copy('press_flat', Object.keys(base.press_flat));
  copyNullable('floor_install_flat', Object.keys(base.floor_install_flat));
  copy('install_hours', Object.keys(base.install_hours));
  base.wholesale_production_minimum = num(src.wholesale_production_minimum, base.wholesale_production_minimum);
  // The number-labor function was truncated. Do not turn those dollars into a charge.
  base.apply_numbers_labor = false;
  return base;
}

export function roundHours(hours, step) {
  const value = Number(hours);
  if (!Number.isFinite(value) || value <= 0) return 0;
  const size = Number(step) > 0 ? Number(step) : 0.25;
  const n = Math.round(value / size + 1e-9);
  if (n <= 0) return 0;
  return Math.round(n * size * 1000) / 1000;
}

export function roundMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function money(value) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(roundMoney(value) || 0);
}

export function numberVariant(height, material) {
  return `${height} | ${material}`;
}

export function stripeVariant(process, grade) {
  if (process === 'print' && grade === 'cast') return 'Print — premium cast';
  if (process === 'print') return 'Print — standard vehicle vinyl';
  return 'Solid-color cut vinyl';
}

export function transferBand(widthIn, heightIn) {
  const longest = Math.max(Number(widthIn) || 0, Number(heightIn) || 0);
  if (longest <= 4) return 'Up to 4 inches';
  if (longest <= 8) return 'Up to 8 inches';
  return longest <= 12 ? 'Up to 12 inches' : 'Over 12 inches';
}

export function catalogFrom(items) {
  const order = [];
  const groups = new Map();
  (items || []).forEach((item) => {
    if (!item || item.active === false || item.tbd || HIDDEN_PROFILES.has(item.labor_profile)) return;
    if (!groups.has(item.group_name)) {
      groups.set(item.group_name, []);
      order.push(item.group_name);
    }
    const list = groups.get(item.group_name);
    if (!list.some((row) => row.name === item.name)) {
      list.push({
        group: item.group_name,
        name: item.name,
        profile: item.labor_profile,
        note: item.note || '',
      });
    }
  });
  return order.map((name) => ({ name, services: groups.get(name) }));
}

export function findPrice(items, name, variant) {
  const want = variant || '';
  const rows = (items || []).filter((item) => item && item.active !== false && item.name === name);
  const exact = rows.find((item) => (item.variant || '') === want);
  if (exact) return exact;
  if (!want && rows.length === 1) return rows[0];
  return null;
}

export function addonNames(items, kind) {
  return (items || [])
    .filter((item) => item && item.active !== false && !item.tbd && item.unit_price != null && item.labor_profile === 'addon' && item.variant === kind)
    .map((item) => item.name);
}

function inches(value, units) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return units === 'ft' ? n * 12 : n;
}

function areaSqft(draft, qty) {
  const w = inches(draft.width, draft.units);
  const h = inches(draft.height, draft.units);
  if (!w || !h) return 0;
  return (w * h * qty) / 144;
}

function positiveInt(value, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 1) return fallback;
  return n;
}

function laborPart(code, label, rawHours, rules, rate, flatAmount) {
  if (flatAmount != null) {
    const amount = roundMoney(flatAmount);
    if (!(amount > 0)) return null;
    return { code, label, hours: 0, amount, flat: true };
  }
  const hours = roundHours(rawHours, rules.round_to);
  if (hours <= 0) return null;
  return { code, label, hours, amount: roundMoney(hours * rate) };
}

function designPart(draft, rules, rate, stripe) {
  const key = draft.artwork || 'ready';
  const hours = Number(rules.design_hours[key]) || 0;
  const list = stripe ? STRIPE_ARTWORK : ARTWORK;
  const label = (list.find((row) => row[0] === key) || ['', 'Design'])[1];
  return laborPart('design', `Design — ${label}`, hours, rules, rate);
}

const TBD = 'TBD – needs price from owner';

export function materialMargin(book) {
  const raw = Number(book && book.material_margin);
  if (!Number.isFinite(raw) || raw < 0 || raw >= 1) return null;
  return raw;
}

function markedUp(cost, margin) {
  return roundMoney(Number(cost) / (1 - margin));
}

function enteredMoney(value) {
  if (value == null || String(value).trim() === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

function unitPrice(row) {
  if (!row || row.tbd || row.unit_price == null || row.unit_price === '') return null;
  const n = Number(row.unit_price);
  return Number.isFinite(n) ? n : null;
}

function standardYardSign(draft) {
  const w = inches(draft.width, draft.units);
  const h = inches(draft.height, draft.units);
  return (Math.abs(w - 18) < 0.05 && Math.abs(h - 24) < 0.05)
    || (Math.abs(w - 24) < 0.05 && Math.abs(h - 18) < 0.05);
}

function fail(message) {
  return { error: message };
}

export function buildLine(draft, book) {
  const input = draft || {};
  const items = (book && book.items) || [];
  const rules = normalizeRules(book && book.labor_rules);
  const rate = Number(book && book.labor_rate);
  const laborRate = Number.isFinite(rate) && rate >= 0 ? rate : 0;
  const service = (items || []).find((item) => item && item.active !== false && item.name === input.service && !HIDDEN_PROFILES.has(item.labor_profile));
  if (!service) return fail('Choose a service from the list.');
  const description = String(input.description || '').trim();
  if (description.length < 3) return fail('Add a short description so we know what this is and where it goes.');
  const profile = service.labor_profile;
  const notes = [];
  const parts = [];
  let material = 0;
  let qtyLabel = '';
  let detail = description;

  const pushPart = (part) => {
    if (part) parts.push(part);
  };

  if (profile === 'numbers') {
    const tokens = String(input.numbers || '').trim().split(/[\s,;]+/).filter(Boolean);
    if (!tokens.length) return fail('Enter the number or numbers to apply.');
    const vehicles = tokens.length > 1 ? tokens.length : positiveInt(input.vehicleCount, 0);
    if (!vehicles) return fail('Enter how many vehicles get this number.');
    const locations = positiveInt(input.locations, 0);
    if (!locations || locations > 4) return fail('Choose how many locations per vehicle.');
    const height = NUMBER_HEIGHTS.includes(input.heightBand) ? input.heightBand : '';
    const materialName = NUMBER_MATERIALS.includes(input.numberMaterial) ? input.numberMaterial : '';
    if (!height || !materialName) return fail('Choose the number height and material.');
    const row = findPrice(items, service.name, numberVariant(height, materialName));
    const each = unitPrice(row);
    if (each == null) return fail(`${TBD}. That number size has no ${book && book.tier === 'wholesale' ? 'wholesale' : 'retail'} price in the source.`);
    const pieces = vehicles * locations;
    material = roundMoney(each * pieces);
    qtyLabel = `${pieces} number location${pieces === 1 ? '' : 's'}`;
    detail = `${description}. Numbers ${tokens.join(', ')}. ${vehicles} vehicle${vehicles === 1 ? '' : 's'}, ${locations} location${locations === 1 ? '' : 's'} each. ${height}, ${materialName}.`;
    notes.push(`${TBD}. Application labor for numbers was not added. The source lists 5, 5, 5, 10, and 10 beside the five heights, and the function that uses them was cut off.`);
  } else if (profile === 'striping') {
    const qty = positiveInt(input.quantity, 0);
    if (!qty) return fail('Enter how many strips or pieces.');
    const sqft = areaSqft(input, qty);
    if (!sqft) return fail('Enter the width and height of one strip.');
    if (input.source === 'customer') {
      return fail(`${TBD}. Customer-supplied material pricing was not in the source.`);
    }
    const variant = stripeVariant(input.process, input.grade);
    const row = findPrice(items, service.name, variant);
    const rateEach = unitPrice(row);
    if (input.source !== 'special' && rateEach == null) {
      return fail(`${TBD}. ${variant} has no price in the source. Only simple solid-color striping was priced.`);
    }
    material = rateEach == null ? 0 : roundMoney(rateEach * sqft);
    if (input.source === 'special') {
      const purchase = enteredMoney(input.materialCost);
      const shipping = enteredMoney(input.materialShipping) || 0;
      if (purchase == null) return fail(`${TBD}. Enter the special-order purchase cost. That price replaces the in-stock allowance and was not in the price table.`);
      const margin = materialMargin(book);
      if (margin == null) return fail(`${TBD}. The material margin is missing, so special-order pricing cannot run.`);
      const landed = roundMoney(purchase + shipping);
      material = markedUp(landed, margin);
      notes.push(`Special-order price replaces the in-stock allowance with the landed cost ${money(landed)} at a ${Math.round(margin * 100)}% material margin (cost ÷ ${(1 - margin).toFixed(2)}). It does not guarantee the whole job’s profit margin.`);
      if (String(input.materialNote || '').trim()) notes.push(String(input.materialNote).trim());
    }
    const minimum = Number(rules.wholesale_production_minimum) || 0;
    if (book && book.tier === 'wholesale' && minimum > 0 && material < minimum) {
      material = roundMoney(minimum);
      notes.push(`Wholesale production minimum of ${money(minimum)} applied. The source states this for striping. No quantity discount is applied.`);
    }
    qtyLabel = `${qty} piece${qty === 1 ? '' : 's'} · ${sqft.toFixed(2)} sq ft`;
    const weedKey = input.weeding || 'simple';
    const weedLabel = (WEEDING.find((rowItem) => rowItem[0] === weedKey) || ['', 'Weeding'])[1];
    detail = `${description}. ${variant}. ${weedLabel}. ${qtyLabel}.`;
    if (input.mask === 'no') notes.push('No application mask requested.');
    pushPart(designPart(input, rules, laborRate, true));
    const per = Number(rules.weeding_hours_per_piece[weedKey]) || 0;
    pushPart(laborPart('weeding', `Extra weeding — ${weedLabel}`, per * qty, rules, laborRate));
    const installEach = Number(rules.install_hours.striping_per_piece) || 0;
    if (installEach > 0) pushPart(laborPart('install', 'Installation — striping', installEach * qty, rules, laborRate));
    else notes.push(`Installation: ${TBD}. The source says striping installation is separate and does not give an hour formula.`);
  } else if (profile === 'apparel') {
    const qty = positiveInt(input.quantity, 0);
    if (!qty) return fail('Enter how many garments.');
    const locations = positiveInt(input.printLocations, 0);
    if (!locations || locations > 4) return fail('Choose how many print locations per garment.');
    const sqft = areaSqft(input, 1);
    if (!sqft) return fail('Enter the width and height of the applied design.');
    const garmentName = GARMENTS.includes(input.garmentType) ? input.garmentType : '';
    if (!garmentName) return fail('Choose a garment type.');
    const widthIn = inches(input.width, input.units);
    const heightIn = inches(input.height, input.units);
    const band = transferBand(widthIn, heightIn);
    const margin = materialMargin(book);
    let garmentAmount = 0;
    if (input.garmentSource !== 'customer') {
      const blank = enteredMoney(input.blankCost);
      if (blank != null) {
        if (margin == null) return fail(`${TBD}. The material margin is missing, so the blank cost cannot be priced.`);
        garmentAmount = roundMoney(markedUp(blank, margin) * qty);
        notes.push(`Garment price is the blank cost ÷ ${(1 - margin).toFixed(2)}.`);
      } else {
        const garment = findPrice(items, garmentName, '');
        const garmentEach = unitPrice(garment);
        if (garmentEach == null) {
          return fail(`${TBD}. ${garmentName} has no ${book && book.tier === 'wholesale' ? 'wholesale' : 'retail'} list price. Enter the blank cost, or this line stays unpriced.`);
        }
        garmentAmount = roundMoney(garmentEach * qty);
      }
    }
    const transferOrder = enteredMoney(input.transferCost);
    let transferAmount = 0;
    if (transferOrder != null) {
      if (margin == null) return fail(`${TBD}. The material margin is missing, so the transfer order cannot be priced.`);
      transferAmount = markedUp(transferOrder, margin);
      notes.push(`Transfer price is the order cost, including shipping, ÷ ${(1 - margin).toFixed(2)}.`);
      const pressEach = book && book.tier === 'wholesale'
        ? Number(rules.press_flat && rules.press_flat.wholesale)
        : Number(rules.press_flat && rules.press_flat.retail);
      if (Number.isFinite(pressEach) && pressEach > 0) {
        pushPart(laborPart('press', 'Press application', 0, rules, laborRate, pressEach * locations * qty));
      }
    } else {
      const transfer = findPrice(items, 'DTF transfer', band);
      const transferEach = unitPrice(transfer);
      if (transferEach == null) {
        return fail(`${TBD}. Size-based transfer prices were cut off. Enter the transfer order cost, including shipping, to price this line.`);
      }
      transferAmount = roundMoney(transferEach * locations * qty);
    }
    material = roundMoney(garmentAmount + transferAmount);
    const who = input.garmentSource === 'customer' ? 'Customer supplies the garments' : 'It’s Time Graphics supplies the garments';
    qtyLabel = `${qty} garment${qty === 1 ? '' : 's'} · ${locations} location${locations === 1 ? '' : 's'}`;
    detail = `${description}. ${who}. ${garmentName}. Design ${band}. ${qtyLabel}.`;
    if (input.garmentSource === 'customer') notes.push('Garments are not included. The line is the transfer only.');
    pushPart(designPart(input, rules, laborRate, false));
  } else if (profile === 'design') {
    const key = input.artwork || 'basic';
    if (key === 'ready') return fail('Choose the design level so we can estimate the time.');
    qtyLabel = 'Design, once for this line';
    detail = `${description}. ${(ARTWORK.find((row) => row[0] === key) || ['', key])[1]}.`;
    pushPart(designPart({ artwork: key }, rules, laborRate, false));
  } else if (profile === 'install') {
    const hours = Number(input.installHours);
    if (!Number.isFinite(hours) || hours <= 0) return fail('Enter the hours to estimate.');
    qtyLabel = `${roundHours(hours, rules.round_to) || hours} h estimated`;
    detail = description;
    pushPart(laborPart('install', 'Installation', hours, rules, laborRate));
  } else if (profile === 'removal') {
    const qty = positiveInt(input.quantity, 0);
    if (!qty) return fail('Enter how many pieces.');
    const sqft = areaSqft(input, qty);
    if (!sqft) return fail('Enter the width and height of the graphic to remove.');
    const row = findPrice(items, service.name, '') || service;
    const each = unitPrice(row);
    if (each == null) return fail(`${TBD}. Removal pricing was not in the source.`);
    material = roundMoney(each * sqft);
    qtyLabel = `${sqft.toFixed(2)} sq ft`;
    detail = `${description}. ${qtyLabel}.`;
    const per = Number(rules.install_hours.removal_per_sqft) || 0;
    if (per > 0) pushPart(laborPart('removal', 'Removal', per * sqft, rules, laborRate));
    else notes.push(`Removal labor: ${TBD}. The source does not give a removal hour formula.`);
  } else {
    const qty = positiveInt(input.quantity, 0);
    if (!qty) return fail('Enter a quantity.');
    if (profile === 'sign' && input.sides && input.sides !== 'single') {
      return fail(`${TBD}. Double-sided pricing was not in the source.`);
    }
    if (service.name === 'Yard signs' && !standardYardSign(input)) {
      return fail(`${TBD}. The listed yard-sign price is one 18 × 24 inch single-sided sign. Other sizes were not priced.`);
    }
    const row = findPrice(items, service.name, '') || service;
    const each = unitPrice(row);
    if (each == null) return fail(`${TBD}. ${service.name} was cut off before a price was listed.`);
    const unit = row.unit || 'item';
    let measure = qty;
    if (unit === 'sqft' || profile === 'sign' && unit !== 'item' && unit !== 'flat' && unit !== 'vehicle') {
      const sqft = areaSqft(input, qty);
      if (!sqft) return fail('Enter the width and height.');
      measure = sqft;
      qtyLabel = `${qty} × ${sqft.toFixed(2)} sq ft`;
    } else if (unit === 'vehicle' || profile === 'wrap_partial' || profile === 'wrap_full') {
      qtyLabel = `${qty} vehicle${qty === 1 ? '' : 's'}`;
    } else if (unit === 'flat') {
      qtyLabel = qty === 1 ? '1 job' : `${qty} jobs`;
    } else {
      qtyLabel = `${qty}`;
    }
    material = roundMoney(each * measure);
    detail = `${description}. ${qtyLabel}.`;
    if (profile === 'sign') {
      const extras = signExtras(input, items, qty);
      if (extras.error) return fail(extras.error);
      material = roundMoney(material + extras.amount);
      extras.notes.forEach((note) => notes.push(note));
      if (extras.detail) detail += ` ${extras.detail}`;
    }
    pushPart(designPart(input, rules, laborRate, false));
    if (profile === 'floor') {
      const flat = rules.floor_install_flat || {};
      const amount = book && book.tier === 'wholesale' ? flat.wholesale : flat.retail;
      if (amount == null || amount === '') notes.push(`Installation: ${TBD}. The source gives a $500 retail flat install for floor graphics and no trade amount.`);
      else pushPart(laborPart('install', 'Installation — floor graphics', 0, rules, laborRate, amount));
    } else {
      const raw = installRaw(profile, unit, measure, qty, rules);
      if (raw > 0) pushPart(laborPart('install', 'Installation', raw, rules, laborRate));
      else notes.push(`Installation: ${TBD}. The source says installation is separate and does not give an hour formula.`);
    }
  }

  if (service.note) notes.push(service.note);

  return {
    line: {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      group: service.group_name,
      name: service.name,
      profile,
      detail,
      qty_label: qtyLabel,
      material: roundMoney(material),
      labor: parts,
      notes,
    },
  };
}

function installRaw(profile, unit, measure, qty, rules) {
  const hours = rules.install_hours;
  if (profile === 'wrap_partial') return qty * (Number(hours.partial_wrap) || 0);
  if (profile === 'wrap_full') return qty * (Number(hours.full_wrap) || 0);
  if (profile === 'vehicle' || unit === 'vehicle') return qty * (Number(hours.per_vehicle) || 0);
  if (unit === 'flat') return qty * (Number(hours.per_flat) || 0);
  if (unit === 'sqft') return measure * (Number(hours.per_sqft) || 0);
  if (unit === 'hour') return 0;
  return qty * (Number(hours.per_item) || 0);
}

function signExtras(draft, items, qty) {
  const notes = [];
  let amount = 0;
  const bits = [];
  const add = (label, name, count) => {
    if (!name) return null;
    const n = Math.round(Number(count) || 0);
    if (n < 1) return `${label} needs a quantity.`;
    const row = (items || []).find((item) => item && item.active !== false && item.labor_profile === 'addon' && item.name === name);
    const each = unitPrice(row);
    if (each == null) return `${label}: ${TBD}.`;
    const part = roundMoney(each * n);
    amount = roundMoney(amount + part);
    bits.push(`${name} × ${n}`);
    return null;
  };
  const checks = [
    add('The finish', draft.finish, qty),
    add('The shape', draft.shape, qty),
    add('The edge', draft.edge, qty),
    add('Stakes', draft.stakeType, draft.stakeQty),
    add('Grommets', draft.holeCount > 0 ? 'Grommet' : '', draft.holeCount),
    add('Accessory 1', draft.accessory1, draft.accessoryQty1),
    add('Accessory 2', draft.accessory2, draft.accessoryQty2),
    add('Accessory 3', draft.accessory3, draft.accessoryQty3),
  ];
  const error = checks.find(Boolean);
  if (error) return { error };
  if (draft.stakeType) notes.push('Stakes are hardware. Installation is estimated separately.');
  return { amount, notes, detail: bits.join('. ') };
}

export function summarize(lines, laborRate) {
  const list = Array.isArray(lines) ? lines : [];
  const material = roundMoney(list.reduce((sum, line) => sum + (Number(line.material) || 0), 0));
  const laborLines = [];
  list.forEach((line) => {
    (line.labor || []).forEach((part) => {
      if (!part) return;
      const hours = Number(part.hours) || 0;
      const amount = roundMoney(part.amount);
      if (!(hours > 0) && !(amount > 0)) return;
      laborLines.push({
        label: part.label,
        service: line.name,
        hours,
        amount,
        flat: !!part.flat || !(hours > 0),
      });
    });
  });
  const labor = roundMoney(laborLines.reduce((sum, row) => sum + row.amount, 0));
  return {
    material,
    labor,
    total: roundMoney(material + labor),
    laborLines,
    labor_rate: roundMoney(laborRate),
  };
}

const SELECTION_KEYS = [
  'service', 'description', 'numbers', 'vehicleCount', 'heightBand', 'numberMaterial',
  'locations', 'quantity', 'width', 'height', 'units', 'process', 'grade', 'source',
  'weeding', 'artwork', 'mask', 'garmentSource', 'garmentType', 'printLocations',
  'sides', 'finish', 'shape', 'edge', 'holeCount', 'stakeType', 'stakeQty',
  'accessory1', 'accessoryQty1', 'accessory2', 'accessoryQty2', 'accessory3', 'accessoryQty3',
  'installHours', 'materialCost', 'materialShipping', 'materialNote', 'blankCost', 'transferCost',
];

export function selectionFrom(raw) {
  const src = raw && typeof raw === 'object' ? raw : null;
  if (!src) return null;
  const out = {};
  SELECTION_KEYS.forEach((key) => {
    if (src[key] == null) return;
    out[key] = String(src[key]).trim().slice(0, 500);
  });
  return out.service ? out : null;
}

export function bookFromRows(rows, settings, tier) {
  const wholesale = tier === 'wholesale';
  const source = settings || {};
  const margin = source.material_margin == null || source.material_margin === ''
    ? null
    : Number(source.material_margin);
  return {
    example: !!source.example,
    tier: wholesale ? 'wholesale' : 'retail',
    labor_rate: Number(source.labor_rate) || 0,
    labor_rules: normalizeRules(source.labor_rules),
    material_margin: Number.isFinite(margin) ? margin : null,
    items: (rows || []).filter((row) => row && row.active !== false).map((row) => {
      const hasListPrice = Object.prototype.hasOwnProperty.call(row, 'retail_price')
        || Object.prototype.hasOwnProperty.call(row, 'wholesale_price');
      const chosen = hasListPrice
        ? (wholesale ? row.wholesale_price : row.retail_price)
        : row.unit_price;
      const missing = chosen == null || chosen === '';
      return {
        id: row.id,
        group_name: row.group_name,
        name: row.name,
        variant: row.variant || '',
        unit: row.unit,
        unit_price: missing ? null : Number(chosen),
        tbd: missing,
        note: row.note || '',
        labor_profile: row.labor_profile,
        sort_order: row.sort_order || 0,
      };
    }),
  };
}

export function publicEstimate(lines, book) {
  const summary = summarize(lines, book && book.labor_rate);
  const selections = [];
  (lines || []).forEach((line) => {
    const selection = selectionFrom(line && line.selection);
    if (selection) selections.push(selection);
  });
  return {
    example: !!(book && book.example),
    disclaimer: 'Estimate only. Subject to review by It’s Time Graphics. This is not an invoice.',
    selections,
    lines: (lines || []).map((line) => ({
      name: line.name,
      group: line.group,
      detail: line.detail,
      qty_label: line.qty_label,
      material: roundMoney(line.material),
      notes: line.notes || [],
    })),
    labor: summary.laborLines,
    material_total: summary.material,
    labor_total: summary.labor,
    total: summary.total,
    labor_rate: summary.labor_rate,
  };
}

function unverifiedBox(paragraphs) {
  const body = paragraphs.filter(Boolean).map((text) => `<p>${text}</p>`).join('');
  return `<div class="form-alert" role="status" id="quote-check"><p><strong>Not verified.</strong></p>${body}</div>`;
}

export function checkedEstimateHtml(quote, book) {
  const selections = Array.isArray(quote && quote.selections) ? quote.selections.map(selectionFrom).filter(Boolean) : [];
  if (!quote || !Array.isArray(quote.lines) || !quote.lines.length) return '';
  const submitted = {
    material: roundMoney(quote.material_total),
    labor: roundMoney(quote.labor_total),
    total: roundMoney(quote.total),
  };
  const submittedText = `Submitted totals, not checked: materials ${esc(money(submitted.material))}, labor ${esc(money(submitted.labor))}, total ${esc(money(submitted.total))}.`;
  if (!selections.length) {
    return unverifiedBox([
      'This estimate didn’t include the job choices, so none of the lines could be priced again from the current list.',
      submittedText,
    ]) + estimateHtml({ ...quote, unverified: true });
  }
  const lines = [];
  const problems = [];
  selections.forEach((selection, index) => {
    const built = buildLine(selection, book);
    if (built.error || !built.line) {
      problems.push(`Line ${index + 1} could not be priced from the current list. ${built.error || ''}`.trim());
      return;
    }
    lines.push(built.line);
  });
  if (problems.length) {
    const failedAll = lines.length === 0;
    const banner = unverifiedBox([
      failedAll
        ? 'Every line failed to price from the current list. Nothing was recalculated.'
        : `${problems.length} line${problems.length === 1 ? '' : 's'} could not be priced from the current list. Any recalculated figures leave those lines out, so they are not a checked total.`,
      ...problems.map((problem) => esc(problem)),
      submittedText,
    ]);
    if (failedAll) return banner + estimateHtml({ ...quote, unverified: true });
    const partial = publicEstimate(lines, book);
    partial.unverified = true;
    return banner + estimateHtml(partial);
  }
  const current = publicEstimate(lines, book);
  const same = current.material_total === submitted.material
    && current.labor_total === submitted.labor
    && current.total === submitted.total;
  if (same) {
    return `<p class="help" id="quote-check">Checked against the current price list. It matches what the customer submitted.</p>${estimateHtml(current)}`;
  }
  const banner = `<div class="form-alert" role="status" id="quote-check"><p><strong>Checked against the current price list.</strong> The figures below were recalculated from the saved choices. They don’t match the submitted totals (materials ${esc(money(submitted.material))}, labor ${esc(money(submitted.labor))}, total ${esc(money(submitted.total))}).</p></div>`;
  return banner + estimateHtml(current);
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

export function estimateHtml(quote) {
  if (!quote || !Array.isArray(quote.lines) || !quote.lines.length) return '';
  const lines = quote.lines.map((line, index) => {
    const notes = (line.notes || []).map((note) => `<p class="help">${esc(note)}</p>`).join('');
    return `<li>
      <h3>${esc(line.name)}</h3>
      <p>${esc(line.detail || '')}</p>
      <p class="line-price">Materials and production <strong class="line-material" id="line-material-${index}" data-material="${esc(line.material)}">${esc(money(line.material))}</strong></p>
      <p class="help">Labor is not included in this line.</p>
      ${notes}
    </li>`;
  }).join('');
  const labor = (quote.labor || []).map((row) => {
    const flat = row.flat || !(Number(row.hours) > 0);
    const time = flat ? '' : ` — ${esc(row.hours)} h`;
    return `<li>${esc(row.service)} — ${esc(row.label)}${time} — ${esc(money(row.amount))}</li>`;
  }).join('');
  const example = quote.example ? '<p class="example-flag"><strong>Example prices.</strong> Round placeholders for preview, not the shop price list.</p>' : '';
  const unverified = quote.unverified
    ? '<p class="unverified-flag" id="quote-unverified"><strong>Not verified.</strong> At least one line could not be priced from the current list.</p>'
    : '';
  const heading = quote.heading === false ? '' : '<h2 id="estimate-heading">Your estimate</h2>';
  return `<section id="estimate-summary" class="estimate-summary" aria-labelledby="estimate-heading">
    ${example}
    ${unverified}
    <p class="kicker">Estimate only</p>
    ${heading}
    <p>${esc(quote.disclaimer || 'Estimate only. Subject to review by It’s Time Graphics.')}</p>
    <div class="estimate-layout">
      <div>
        <h3>Materials and production</h3>
        <ol class="estimate-lines">${lines}</ol>
        <p class="line-price">Materials subtotal <strong id="material-total" data-amount="${esc(quote.material_total)}">${esc(money(quote.material_total))}</strong></p>
      </div>
      <div id="labor-section" class="labor-block">
        <h3>Estimated labor</h3>
        ${labor ? `<ul>${labor}</ul>` : '<p>No extra labor hours for these choices.</p>'}
        <p class="line-price">Estimated labor <strong id="labor-total" data-amount="${esc(quote.labor_total)}">${esc(money(quote.labor_total))}</strong></p>
        <p class="estimate-total">Estimated total <strong id="estimate-total" data-amount="${esc(quote.total)}">${esc(money(quote.total))}</strong></p>
        <p class="help">It’s Time Graphics will review the scope, materials, and time before this becomes a price.</p>
      </div>
    </div>
  </section>`;
}
