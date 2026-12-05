// Data layer. Demo mode uses localStorage. Live mode uses Supabase.

import { SUPABASE_ANON_KEY, SUPABASE_URL, isConfigured } from './config.js';
import { seedData } from './demo-data.js';
import { parsePricePaste } from './price-import.js';
import { duplicateActiveItem, duplicateActiveMessage, normalizeRules } from './quote-calc.js';
import { fieldId, parseVehicleCsv, portalAsset, slugify, validEmail } from './ui.js';

const DATA_KEY = 'itg-portal-demo-v1';
const SESSION_KEY = 'itg-portal-session';
const SUPABASE_ESM = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';
const FILE_LIMIT = 25 * 1024 * 1024;
const DEMO_IMAGE_LIMIT = 1024 * 1024;

let backend = null;
let listenersReady = false;

function newId() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.random() * 16 | 0;
    const v = ch === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function clean(value, max) {
  return String(value ?? '').trim().slice(0, max || 4000);
}

function fail(error, fallback) {
  const message = (error && error.message) || fallback || 'Something went wrong.';
  if (/No invitation/i.test(message)) {
    return new Error('This email isn’t on an invitation yet. Ask It’s Time Graphics to invite you.');
  }
  return new Error(message);
}

async function blobToDataUrl(file) {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Couldn’t read that file.'));
      reader.readAsDataURL(file);
    });
  }
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  const btoaFn = globalThis.btoa || ((value) => Buffer.from(value, 'binary').toString('base64'));
  return `data:${file.type || 'application/octet-stream'};base64,${btoaFn(binary)}`;
}

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

function ensureDemoPricing(data) {
  const fresh = seedData();
  let changed = false;
  if (data.pricing_version !== fresh.pricing_version || !Array.isArray(data.price_items) || !data.price_items.length || !data.pricing_settings) {
    data.price_items = fresh.price_items;
    data.pricing_settings = fresh.pricing_settings;
    data.pricing_version = fresh.pricing_version;
    changed = true;
  }
  data.organizations.forEach((org) => {
    if (!org.price_tier) {
      const match = fresh.organizations.find((row) => row.id === org.id);
      org.price_tier = match ? match.price_tier : 'retail';
      changed = true;
    }
  });
  fresh.product_areas.forEach((area) => {
    if (area.type === 'other' && !data.product_areas.some((row) => row.id === area.id)) {
      data.product_areas.push(area);
      changed = true;
    }
  });
  (data.requests || []).forEach((row) => {
    if (row.submitted_by) return;
    const match = fresh.requests.find((item) => item.id === row.id);
    if (!match || !match.submitted_by) return;
    row.submitted_by = match.submitted_by;
    changed = true;
  });
  return changed;
}

function tierOf(value, fallback) {
  if (value === 'wholesale' || value === 'retail') return value;
  return fallback === 'wholesale' ? 'wholesale' : 'retail';
}

function customerPriceBook(data, tier) {
  const settings = data.pricing_settings || { labor_rate: 0, labor_rules: {} };
  const useWholesale = tier === 'wholesale';
  const margin = settings.material_margin == null || settings.material_margin === '' ? null : Number(settings.material_margin);
  return {
    example: !!settings.example,
    tier: useWholesale ? 'wholesale' : 'retail',
    labor_rate: Number(settings.labor_rate) || 0,
    labor_rules: normalizeRules(settings.labor_rules),
    material_margin: Number.isFinite(margin) ? margin : null,
    items: (data.price_items || []).filter((item) => item.active !== false).map((item) => {
      const unitPrice = useWholesale ? item.wholesale_price : item.retail_price;
      const missing = unitPrice == null || unitPrice === '';
      return {
        id: item.id,
        group_name: item.group_name,
        name: item.name,
        variant: item.variant || '',
        unit: item.unit,
        unit_price: missing ? null : Number(unitPrice),
        tbd: missing,
        note: item.note || '',
        labor_profile: item.labor_profile,
        sort_order: item.sort_order || 0,
      };
    }),
  };
}

// Numeric caps here match public.sanitize_quote() in portal/supabase/schema.sql.
function sanitizeQuote(quote) {
  const src = quote && typeof quote === 'object' ? quote : null;
  if (!src || !Array.isArray(src.lines) || !src.lines.length) throw new Error('Add at least one line to the estimate.');
  if (src.lines.length > 30) throw new Error('Send 30 lines or fewer.');
  const clamp = (value, max) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.round(Math.min(n, max) * 100) / 100;
  };
  const num = (value) => clamp(value, 1000000);
  const total = (value) => clamp(value, 10000000);
  const hours = (value) => clamp(value, 1000);
  const text = (value, max) => clean(value, max);
  return {
    example: !!src.example,
    customer_submitted: true,
    verified: false,
    disclaimer: text(src.disclaimer, 400) || 'Estimate only. Subject to review by It’s Time Graphics.',
    selections: (Array.isArray(src.selections) ? src.selections : []).slice(0, 30).map((row) => {
      const selection = {};
      [
        'service', 'serviceId', 'description', 'numbers', 'vehicleCount', 'heightBand', 'numberMaterial',
        'locations', 'quantity', 'width', 'height', 'units', 'process', 'grade', 'source',
        'weeding', 'artwork', 'mask', 'garmentSource', 'garmentType', 'garmentId', 'printLocations',
        'sides', 'finish', 'shape', 'edge', 'holeCount', 'stakeType', 'stakeQty',
        'accessory1', 'accessoryQty1', 'accessory2', 'accessoryQty2', 'accessory3', 'accessoryQty3',
        'installHours', 'materialCost', 'materialShipping', 'materialNote', 'blankCost', 'transferCost',
      ].forEach((key) => {
        if (row && row[key] != null) selection[key] = text(row[key], 500);
      });
      return selection.serviceId || selection.service ? selection : null;
    }).filter(Boolean),
    lines: src.lines.map((line) => ({
      name: text(line.name, 160),
      group: text(line.group, 160),
      detail: text(line.detail, 1000),
      qty_label: text(line.qty_label, 180),
      material: num(line.material),
      notes: Array.isArray(line.notes) ? line.notes.slice(0, 8).map((note) => text(note, 400)) : [],
    })),
    labor: (Array.isArray(src.labor) ? src.labor : []).slice(0, 80).map((row) => ({
      label: text(row.label, 200),
      service: text(row.service, 160),
      hours: hours(row.hours),
      amount: num(row.amount),
      flat: !!row.flat || (!(Number(row.hours) > 0) && num(row.amount) > 0),
    })),
    material_total: total(src.material_total),
    labor_total: total(src.labor_total),
    total: total(src.total),
    labor_rate: num(src.labor_rate),
  };
}

function moneyOrNull(value, label) {
  if (value == null || String(value).trim() === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${label} has to be a number, or blank for TBD – needs price from owner.`);
  return Math.round(n * 100) / 100;
}

function priceRecord(input, existing) {
  const unit = ['sqft', 'item', 'vehicle', 'flat', 'hour'].includes(input.unit) ? input.unit : 'item';
  const retail = moneyOrNull(input.retail_price, 'Retail price');
  const wholesale = moneyOrNull(input.wholesale_price, 'Wholesale price');
  const group = clean(input.group_name, 160);
  const name = clean(input.name, 160);
  if (!group || !name) throw new Error('Add a group and a service name.');
  let supplier = null;
  if (input.supplier_cost != null && String(input.supplier_cost).trim() !== '') {
    supplier = Number(input.supplier_cost);
    if (!Number.isFinite(supplier) || supplier < 0) throw new Error('Supplier cost has to be a number, or blank.');
  }
  return {
    id: (existing && existing.id) || input.id || newId(),
    group_name: group,
    name,
    variant: clean(input.variant, 160),
    unit,
    retail_price: retail,
    wholesale_price: wholesale,
    supplier_cost: supplier == null ? null : Math.round(supplier * 100) / 100,
    note: clean(input.note, 500),
    labor_profile: clean(input.labor_profile, 40) || 'item',
    sort_order: Number(input.sort_order) > 0 ? Math.round(Number(input.sort_order)) : (existing && existing.sort_order) || 1,
    active: input.active !== false,
  };
}

function createDemoBackend(storage) {
  const ls = storage || globalThis.localStorage;

  function load() {
    try {
      const raw = ls.getItem(DATA_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (data && data.version === 1 && Array.isArray(data.organizations)) {
          if (ensureDemoPricing(data)) save(data);
          return data;
        }
      }
    } catch (error) {
      /* fall through and reseed */
    }
    const data = seedData();
    ls.setItem(DATA_KEY, JSON.stringify(data));
    return data;
  }

  function save(data) {
    ls.setItem(DATA_KEY, JSON.stringify(data));
  }

  function session() {
    const id = ls.getItem(SESSION_KEY);
    if (!id) return null;
    const data = load();
    const profile = data.profiles.find((row) => row.id === id);
    return profile ? publicProfile(profile) : null;
  }

  function requireSession() {
    const current = session();
    if (!current) throw new Error('Sign in first.');
    return current;
  }

  function requireAdmin() {
    const current = requireSession();
    if (current.role !== 'admin') throw new Error('This action is for It’s Time Graphics staff.');
    return current;
  }

  function orgIdFor(current, requested) {
    if (current.role === 'admin') return requested || null;
    return current.organization_id;
  }

  function byId(list, id) {
    return list.find((row) => row.id === id) || null;
  }

  function visibleProofs(rows, current) {
    const proofs = rows.slice().sort((a, b) => a.version - b.version || String(a.uploaded_at).localeCompare(String(b.uploaded_at)));
    if (current.role === 'admin') return proofs;
    return proofs.filter((row) => row.kind !== 'print');
  }

  function visibleEvents(rows, current) {
    const events = rows.slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    if (current.role === 'admin') return events;
    return events.filter((row) => row.audience !== 'staff');
  }

  function imageUrl(path) {
    if (!path || String(path).startsWith('example:') || String(path).startsWith('demo:')) return '';
    if (String(path).startsWith('img/') || String(path).startsWith('data:') || String(path).startsWith('blob:') || String(path).startsWith('http')) {
      return portalAsset(path);
    }
    return '';
  }

  function decorateTemplate(template) {
    if (!template) return null;
    return { ...template, front_url: imageUrl(template.front_image), back_url: imageUrl(template.back_image) };
  }

  function packList(data, row) {
    const org = byId(data.organizations, row.organization_id);
    const area = byId(data.product_areas, row.product_area_id);
    const template = byId(data.templates, row.template_id);
    const vehicle = byId(data.vehicles, row.vehicle_id);
    return {
      id: row.id,
      reference: row.reference,
      status: row.status,
      correction_requested: !!row.correction_requested,
      quantity: row.quantity,
      work_type: row.work_type || '',
      notes: row.notes || '',
      values: row.values || {},
      created_at: row.created_at,
      updated_at: row.updated_at,
      organization_id: row.organization_id,
      org_name: org ? org.name : '',
      product_area_id: row.product_area_id,
      area_name: area ? area.name : '',
      area_type: area ? area.type : '',
      template_id: row.template_id,
      template_name: template ? template.name : '',
      vehicle_id: row.vehicle_id,
      vehicle_label: vehicle ? vehicle.label : '',
      quote: row.quote || null,
      submitted_by: row.submitted_by || null,
    };
  }

  function packDetail(data, row, current) {
    const list = packList(data, row);
    const template = decorateTemplate(byId(data.templates, row.template_id));
    const vehicle = byId(data.vehicles, row.vehicle_id);
    const area = byId(data.product_areas, row.product_area_id);
    const files = data.request_files.filter((file) => file.request_id === row.id).map((file) => ({
      ...file,
      url: imageUrl(file.storage_path),
    }));
    const proofs = visibleProofs(data.proofs.filter((proof) => proof.request_id === row.id), current).map((proof) => ({
      ...proof,
      url: imageUrl(proof.file_path),
    }));
    const events = visibleEvents(data.events.filter((event) => event.request_id === row.id), current);
    return {
      ...list,
      template,
      vehicle,
      area,
      files,
      proofs,
      events,
    };
  }

  function nextReference(data) {
    const numbers = data.requests.map((row) => {
      const match = String(row.reference || '').match(/(\d+)$/);
      return match ? Number(match[1]) : 0;
    });
    const next = Math.max(2000, ...numbers) + 1;
    return `ITG-${String(next).padStart(4, '0')}`;
  }

  return {
    mode: 'demo',
    authError: '',

    async reset() {
      ls.setItem(DATA_KEY, JSON.stringify(seedData()));
      ls.removeItem(SESSION_KEY);
    },

    async getSession() {
      return session();
    },

    async signInDemo(profileId) {
      const data = load();
      const profile = byId(data.profiles, profileId);
      if (!profile) throw new Error('That demo account is missing. Reset example data.');
      ls.setItem(SESSION_KEY, profile.id);
      return publicProfile(profile);
    },

    async signOut() {
      ls.removeItem(SESSION_KEY);
    },

    async sendMagicLink() {
      throw new Error('Email sign-in starts after Supabase is connected. Use a demo button to preview the portal.');
    },

    async listOrganizations() {
      const current = requireSession();
      const data = load();
      let rows = data.organizations.slice();
      if (current.role !== 'admin') {
        rows = rows.filter((row) => row.id === current.organization_id).map((row) => {
          const copy = { ...row };
          delete copy.price_tier;
          return copy;
        });
      }
      rows.sort((a, b) => a.name.localeCompare(b.name));
      return rows;
    },

    async saveOrganization(input) {
      const current = requireAdmin();
      const data = load();
      const name = clean(input.name, 160);
      if (!name) throw new Error('Add the organization name.');
      const now = new Date().toISOString();
      let row = input.id ? byId(data.organizations, input.id) : null;
      if (input.id && !row) throw new Error('That organization is missing.');
      if (!row) {
        let slug = slugify(name);
        const used = new Set(data.organizations.map((org) => org.slug));
        let n = 2;
        while (used.has(slug)) {
          slug = `${slugify(name)}-${n}`;
          n += 1;
        }
        row = {
          id: newId(),
          name,
          slug,
          notes: clean(input.notes, 2000),
          price_tier: tierOf(input.price_tier, 'retail'),
          created_at: now,
        };
        data.organizations.push(row);
      } else {
        row.name = name;
        row.notes = clean(input.notes, 2000);
        row.price_tier = tierOf(input.price_tier, row.price_tier);
      }
      save(data);
      return row;
    },

    async listProductAreas(orgId, activeOnly) {
      const current = requireSession();
      const data = load();
      const scoped = orgIdFor(current, orgId);
      let rows = data.product_areas.slice();
      if (scoped) rows = rows.filter((row) => row.organization_id === scoped);
      if (current.role !== 'admin') rows = rows.filter((row) => row.organization_id === current.organization_id);
      if (activeOnly) rows = rows.filter((row) => row.active);
      rows.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
      return rows;
    },

    async saveProductArea(input) {
      requireAdmin();
      const data = load();
      const name = clean(input.name, 160);
      if (!name) throw new Error('Add a name for this product area.');
      const org = byId(data.organizations, input.organization_id);
      if (!org) throw new Error('Choose an organization.');
      const type = ['business_cards', 'fleet_graphics', 'other'].includes(input.type) ? input.type : 'other';
      const workTypes = Array.isArray(input.work_types)
        ? input.work_types.map((item) => clean(item, 80)).filter(Boolean)
        : [];
      const config = {
        blurb: clean(input.blurb, 400),
        work_types: type === 'fleet_graphics' ? workTypes : [],
      };
      let row = input.id ? byId(data.product_areas, input.id) : null;
      if (input.id && !row) throw new Error('That product area is missing.');
      if (!row) {
        row = {
          id: newId(),
          organization_id: org.id,
          name,
          type,
          config,
          sort_order: Number(input.sort_order) || data.product_areas.length + 1,
          active: input.active !== false,
          created_at: new Date().toISOString(),
        };
        data.product_areas.push(row);
      } else {
        row.organization_id = org.id;
        row.name = name;
        row.type = type;
        row.config = config;
        row.sort_order = Number(input.sort_order) || row.sort_order || 1;
        row.active = input.active !== false;
      }
      save(data);
      return row;
    },

    async listTemplates(areaId, activeOnly) {
      const current = requireSession();
      const data = load();
      const area = byId(data.product_areas, areaId);
      if (!area) return [];
      if (current.role !== 'admin' && area.organization_id !== current.organization_id) return [];
      let rows = data.templates.filter((row) => row.product_area_id === areaId);
      if (activeOnly) rows = rows.filter((row) => row.active);
      rows.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
      return rows.map((row) => decorateTemplate(row));
    },

    async saveTemplate(input) {
      requireAdmin();
      const data = load();
      const area = byId(data.product_areas, input.product_area_id);
      if (!area) throw new Error('Choose a product area.');
      const name = clean(input.name, 160);
      if (!name) throw new Error('Add a name for this version.');
      const fields = normalizeFields(input.fields);
      const quantityOptions = normalizeQuantities(input.quantity_options);
      let row = input.id ? byId(data.templates, input.id) : null;
      if (input.id && !row) throw new Error('That template is missing.');
      const front = await storedImage(input.front_file, input.front_image, row && row.front_image);
      const back = await storedImage(input.back_file, input.back_image, row && row.back_image);
      if (!row) {
        row = {
          id: input.id || newId(),
          product_area_id: area.id,
          name,
          front_image: front,
          back_image: back,
          fields,
          quantity_options: quantityOptions,
          sort_order: Number(input.sort_order) || 1,
          active: input.active !== false,
          created_at: new Date().toISOString(),
        };
        data.templates.push(row);
      } else {
        row.product_area_id = area.id;
        row.name = name;
        row.front_image = front;
        row.back_image = back;
        row.fields = fields;
        row.quantity_options = quantityOptions;
        row.sort_order = Number(input.sort_order) || row.sort_order || 1;
        row.active = input.active !== false;
      }
      save(data);
      return decorateTemplate(row);
    },

    async listVehicles(orgId, activeOnly) {
      const current = requireSession();
      const data = load();
      const scoped = current.role === 'admin' ? orgId : current.organization_id;
      if (!scoped) return [];
      let rows = data.vehicles.filter((row) => row.organization_id === scoped);
      if (activeOnly) rows = rows.filter((row) => row.active);
      rows.sort((a, b) => a.label.localeCompare(b.label));
      return rows;
    },

    async saveVehicle(input) {
      requireAdmin();
      const data = load();
      const org = byId(data.organizations, input.organization_id);
      if (!org) throw new Error('Choose an organization.');
      const label = clean(input.label, 160);
      if (!label) throw new Error('Add a vehicle label.');
      let row = input.id ? byId(data.vehicles, input.id) : null;
      if (input.id && !row) throw new Error('That vehicle is missing.');
      if (!row) {
        row = {
          id: newId(),
          organization_id: org.id,
          label,
          vehicle_type: clean(input.vehicle_type, 80),
          make_model: clean(input.make_model, 120),
          notes: clean(input.notes, 1000),
          active: input.active !== false,
          created_at: new Date().toISOString(),
        };
        data.vehicles.push(row);
      } else {
        row.organization_id = org.id;
        row.label = label;
        row.vehicle_type = clean(input.vehicle_type, 80);
        row.make_model = clean(input.make_model, 120);
        row.notes = clean(input.notes, 1000);
        row.active = input.active !== false;
      }
      save(data);
      return row;
    },

    async importVehicles(orgId, text) {
      const rows = parseVehicleCsv(text);
      if (!rows.length) throw new Error('No vehicle rows found. Use one vehicle per line.');
      const saved = [];
      for (const row of rows) {
        saved.push(await this.saveVehicle({ ...row, organization_id: orgId }));
      }
      return saved;
    },

    async listRequests(filters) {
      const current = requireSession();
      const data = load();
      const filter = filters || {};
      let rows = data.requests.slice();
      if (current.role !== 'admin') rows = rows.filter((row) => row.organization_id === current.organization_id);
      else if (filter.organization_id) rows = rows.filter((row) => row.organization_id === filter.organization_id);
      if (filter.product_area_id) rows = rows.filter((row) => row.product_area_id === filter.product_area_id);
      if (filter.status === 'correction_requested') {
        rows = rows.filter((row) => row.status === 'awaiting' && row.correction_requested);
      } else if (filter.status === 'awaiting') {
        rows = rows.filter((row) => row.status === 'awaiting' && !row.correction_requested);
      } else if (filter.status) rows = rows.filter((row) => row.status === filter.status);
      rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      return rows.map((row) => packList(data, row));
    },

    async getRequest(id) {
      const current = requireSession();
      const data = load();
      const row = byId(data.requests, id);
      if (!row) return null;
      if (current.role !== 'admin' && row.organization_id !== current.organization_id) return null;
      return packDetail(data, row, current);
    },

    async createRequest(input) {
      const current = requireSession();
      if (current.role !== 'customer') throw new Error('Use a customer sign-in to send a request.');
      const data = load();
      const area = byId(data.product_areas, input.product_area_id);
      if (!area || area.organization_id !== current.organization_id || !area.active) {
        throw new Error('That product area isn’t on your account.');
      }
      let template = null;
      if (area.type === 'business_cards') {
        template = byId(data.templates, input.template_id);
        if (!template || template.product_area_id !== area.id || !template.active) {
          throw new Error('Choose a card version.');
        }
      }
      let vehicle = null;
      if (area.type === 'fleet_graphics') {
        vehicle = byId(data.vehicles, input.vehicle_id);
        if (!vehicle || vehicle.organization_id !== current.organization_id || !vehicle.active) {
          throw new Error('Choose a vehicle.');
        }
        const types = (area.config && area.config.work_types) || [];
        if (!types.includes(input.work_type)) throw new Error('Choose a kind of work.');
        if (!clean(input.values && input.values.unit_number, 80)) throw new Error('Add the unit or asset number.');
        if (!clean(input.values && input.values.details, 4000)) throw new Error('Add the details.');
      }
      if (template) {
        (template.fields || []).forEach((field) => {
          const value = clean(input.values && input.values[field.id], 500);
          if (field.required && !value) throw new Error(`Add ${field.label}.`);
          if (field.type === 'email' && value && !validEmail(value)) throw new Error(`Check the email for ${field.label}.`);
        });
      }
      const quantity = input.quantity == null || input.quantity === '' ? null : Number(input.quantity);
      if (template && template.quantity_options && template.quantity_options.length) {
        if (!template.quantity_options.includes(quantity)) throw new Error('Choose a quantity from the list.');
      }
      const files = Array.from(input.files || []);
      if (files.length > 12) throw new Error('Attach 12 files or fewer.');
      files.forEach((file) => {
        if (file.size > FILE_LIMIT) throw new Error('Each file needs to be 25 MB or smaller.');
      });
      const clientKey = clean(input.client_key, 80);
      if (clientKey) {
        const existing = data.requests.find((item) => item.submitted_by === current.id && item.client_key === clientKey);
        if (existing) return packDetail(data, existing, current);
      }
      const now = new Date().toISOString();
      const row = {
        id: newId(),
        client_key: clientKey || null,
        organization_id: current.organization_id,
        product_area_id: area.id,
        template_id: template ? template.id : null,
        vehicle_id: vehicle ? vehicle.id : null,
        work_type: clean(input.work_type, 80),
        values: input.values || {},
        quantity,
        notes: clean(input.notes, 4000),
        status: 'awaiting',
        correction_requested: false,
        reference: nextReference(data),
        created_at: now,
        updated_at: now,
        submitted_by: current.id,
        quote: input.quote && typeof input.quote === 'object'
          ? { ...input.quote, verified: false, customer_submitted: true }
          : (input.quote || null),
      };
      data.requests.push(row);
      files.forEach((file) => {
        data.request_files.push({
          id: newId(),
          request_id: row.id,
          file_name: clean(file.name, 180) || 'file',
          storage_path: `demo:${clean(file.name, 180) || 'file'}`,
          uploaded_at: now,
        });
      });
      data.events.push({
        id: newId(),
        request_id: row.id,
        event_type: 'submitted',
        message: clean(input.event_message, 500) || 'Request submitted.',
        actor_email: current.email,
        audience: 'shared',
        created_at: now,
      });
      save(data);
      return packDetail(data, row, current);
    },

    async listCustomerPrices() {
      const current = requireSession();
      if (current.role !== 'customer') throw new Error('Sign in as a customer to build an estimate.');
      const data = load();
      const org = byId(data.organizations, current.organization_id);
      const tier = org && org.price_tier === 'wholesale' ? 'wholesale' : 'retail';
      return customerPriceBook(data, tier);
    },

    async listPriceItems() {
      requireAdmin();
      const data = load();
      return (data.price_items || []).slice().sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0) || a.name.localeCompare(b.name));
    },

    async getPricingSettings() {
      requireAdmin();
      const data = load();
      const settings = data.pricing_settings || { labor_rate: 0, labor_rules: {}, material_margin: null };
      return {
        labor_rate: Number(settings.labor_rate) || 0,
        labor_rules: normalizeRules(settings.labor_rules),
        material_margin: settings.material_margin == null ? null : Number(settings.material_margin),
        example: !!settings.example,
      };
    },

    async savePricingSettings(input) {
      requireAdmin();
      const data = load();
      const rate = Number(input.labor_rate);
      if (!Number.isFinite(rate) || rate < 0) throw new Error('Enter a labor rate.');
      let margin = null;
      if (input.material_margin != null && String(input.material_margin).trim() !== '') {
        margin = Number(input.material_margin);
        if (!Number.isFinite(margin) || margin < 0 || margin >= 1) throw new Error('Enter the margin as a fraction under 1, such as 0.40 for 40%, or leave it blank.');
      }
      data.pricing_settings = {
        id: 1,
        labor_rate: Math.round(rate * 100) / 100,
        labor_rules: normalizeRules(input.labor_rules),
        material_margin: margin,
        example: !!(data.pricing_settings && data.pricing_settings.example),
      };
      save(data);
      return data.pricing_settings;
    },

    async savePriceItem(input) {
      requireAdmin();
      const data = load();
      if (!Array.isArray(data.price_items)) data.price_items = [];
      const existing = input.id ? byId(data.price_items, input.id) : null;
      if (input.id && !existing) throw new Error('That service is missing.');
      const row = priceRecord(input, existing);
      const next = data.price_items.filter((item) => item.id !== row.id).concat([row]);
      const duplicate = duplicateActiveItem(next);
      if (duplicate) throw new Error(duplicateActiveMessage(duplicate));
      if (existing) Object.assign(existing, row);
      else data.price_items.push(row);
      save(data);
      return row;
    },

    async deletePriceItem(id) {
      requireAdmin();
      const data = load();
      const before = (data.price_items || []).length;
      data.price_items = (data.price_items || []).filter((item) => item.id !== id);
      if (data.price_items.length === before) throw new Error('That service is missing.');
      save(data);
    },

    async importPriceList(text) {
      requireAdmin();
      const parsed = parsePricePaste(text);
      if (!parsed.items.length) throw new Error('The price list needs at least one service.');
      const data = load();
      const nextItems = parsed.items.map((item, index) => priceRecord({ ...item, sort_order: item.sort_order || index + 1 }));
      const duplicate = duplicateActiveItem(nextItems);
      if (duplicate) throw new Error(duplicateActiveMessage(duplicate));
      const nextSettings = { ...(data.pricing_settings || { id: 1, labor_rate: 0, labor_rules: {}, material_margin: null, example: true }) };
      if (parsed.labor_rate != null) nextSettings.labor_rate = parsed.labor_rate;
      if (parsed.labor_rules) nextSettings.labor_rules = normalizeRules(parsed.labor_rules);
      if (Object.prototype.hasOwnProperty.call(parsed, 'material_margin')) nextSettings.material_margin = parsed.material_margin;
      data.price_items = nextItems;
      data.pricing_settings = nextSettings;
      save(data);
      return { count: data.price_items.length };
    },

    async submitEstimate(input) {
      const current = requireSession();
      if (current.role !== 'customer') throw new Error('Use a customer sign-in to send an estimate.');
      const quote = sanitizeQuote(input.quote);
      const data = load();
      if (input.request_id) {
        const row = byId(data.requests, input.request_id);
        if (!row || row.organization_id !== current.organization_id) throw new Error('That request isn’t on your account.');
        if (row.submitted_by !== current.id) throw new Error('You can only attach an estimate to a request you submitted.');
        if (row.status !== 'awaiting') throw new Error('This request can no longer be changed.');
        const now = new Date().toISOString();
        row.quote = quote;
        row.updated_at = now;
        data.events.push({
          id: newId(),
          request_id: row.id,
          event_type: 'comment',
          message: 'Customer attached an estimate for review.',
          actor_email: current.email,
          audience: 'shared',
          created_at: now,
        });
        save(data);
        return packDetail(data, row, current);
      }
      const areas = data.product_areas.filter((area) => area.organization_id === current.organization_id && area.active);
      const area = areas.find((item) => item.type === 'other' && /estimate/i.test(item.name)) || areas.find((item) => item.type === 'other');
      if (!area) throw new Error('Ask It’s Time Graphics to add an Estimates product area (type Other) on your account.');
      return this.createRequest({
        product_area_id: area.id,
        work_type: 'Estimate',
        values: { details: 'Estimate sent from the quote calculator.' },
        notes: input.notes,
        quote,
        client_key: input.client_key,
        event_message: 'Estimate submitted for review.',
      });
    },

    async uploadProof(requestId, file, options) {
      const current = requireAdmin();
      if (!file) throw new Error('Choose a proof file.');
      if (file.size > FILE_LIMIT) throw new Error('That file needs to be 25 MB or smaller.');
      const opts = options || {};
      const data = load();
      const row = byId(data.requests, requestId);
      if (!row) throw new Error('That request is missing.');
      if (row.status === 'completed') throw new Error('This request is already completed.');
      const version = data.proofs.filter((proof) => proof.request_id === row.id).reduce((max, proof) => Math.max(max, proof.version || 0), 0) + 1;
      const isPrint = !!opts.print;
      let filePath = `demo:${clean(file.name, 180) || 'proof'}`;
      if (!isPrint && file.type && file.type.startsWith('image/')) {
        if (file.size > DEMO_IMAGE_LIMIT) throw new Error('Demo mode keeps proof images under 1 MB. Use a smaller image, or connect Supabase.');
        filePath = await blobToDataUrl(file);
      }
      const now = new Date().toISOString();
      data.proofs.push({
        id: newId(),
        request_id: row.id,
        file_path: filePath,
        file_name: clean(file.name, 180) || 'proof',
        version,
        kind: isPrint ? 'print' : 'preview',
        note: clean(opts.note, 2000),
        uploaded_at: now,
      });
      if (isPrint) {
        data.events.push({
          id: newId(),
          request_id: row.id,
          event_type: 'note',
          message: `Print file saved: ${clean(file.name, 180) || 'file'}`,
          actor_email: current.email,
          audience: 'staff',
          created_at: now,
        });
      } else {
        row.status = 'proof_sent';
        row.correction_requested = false;
        row.updated_at = now;
        data.events.push({
          id: newId(),
          request_id: row.id,
          event_type: 'proof_uploaded',
          message: clean(opts.note, 2000) || `Proof version ${version} is ready.`,
          actor_email: current.email,
          audience: 'shared',
          created_at: now,
        });
      }
      save(data);
      return packDetail(data, row, current);
    },

    async approveRequest(requestId) {
      const current = requireSession();
      const data = load();
      const row = byId(data.requests, requestId);
      if (!row || (current.role !== 'admin' && row.organization_id !== current.organization_id)) {
        throw new Error('That request is missing.');
      }
      if (row.status !== 'proof_sent') throw new Error('A proof has to be waiting for approval.');
      const now = new Date().toISOString();
      row.status = 'approved';
      row.correction_requested = false;
      row.updated_at = now;
      data.events.push({
        id: newId(),
        request_id: row.id,
        event_type: 'approved',
        message: 'Proof approved.',
        actor_email: current.email,
        audience: 'shared',
        created_at: now,
      });
      save(data);
      return packDetail(data, row, current);
    },

    async requestCorrection(requestId, message) {
      const current = requireSession();
      const note = clean(message, 2000);
      if (!note) throw new Error('Add a message so we know what to fix.');
      const data = load();
      const row = byId(data.requests, requestId);
      if (!row || (current.role !== 'admin' && row.organization_id !== current.organization_id)) {
        throw new Error('That request is missing.');
      }
      if (row.status !== 'proof_sent') throw new Error('A proof has to be waiting before you can request a correction.');
      const now = new Date().toISOString();
      row.status = 'awaiting';
      row.correction_requested = true;
      row.updated_at = now;
      data.events.push({
        id: newId(),
        request_id: row.id,
        event_type: 'correction_requested',
        message: note,
        actor_email: current.email,
        audience: 'shared',
        created_at: now,
      });
      save(data);
      return packDetail(data, row, current);
    },

    async markCompleted(requestId) {
      const current = requireAdmin();
      const data = load();
      const row = byId(data.requests, requestId);
      if (!row) throw new Error('That request is missing.');
      if (row.status === 'completed') return packDetail(data, row, current);
      const now = new Date().toISOString();
      row.status = 'completed';
      row.correction_requested = false;
      row.updated_at = now;
      data.events.push({
        id: newId(),
        request_id: row.id,
        event_type: 'completed',
        message: 'Marked completed.',
        actor_email: current.email,
        audience: 'shared',
        created_at: now,
      });
      save(data);
      return packDetail(data, row, current);
    },

    async addNote(requestId, message) {
      const current = requireAdmin();
      const note = clean(message, 2000);
      if (!note) throw new Error('Write a note first.');
      const data = load();
      const row = byId(data.requests, requestId);
      if (!row) throw new Error('That request is missing.');
      const now = new Date().toISOString();
      data.events.push({
        id: newId(),
        request_id: row.id,
        event_type: 'note',
        message: note,
        actor_email: current.email,
        audience: 'staff',
        created_at: now,
      });
      row.updated_at = now;
      save(data);
      return packDetail(data, row, current);
    },

    async listInvites() {
      requireAdmin();
      const data = load();
      return data.invites.map((invite) => ({
        ...invite,
        org_name: (byId(data.organizations, invite.organization_id) || {}).name || '',
      })).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    },

    async listProfiles() {
      requireAdmin();
      const data = load();
      return data.profiles.map((profile) => ({
        ...publicProfile(profile),
        org_name: (byId(data.organizations, profile.organization_id) || {}).name || '',
      }));
    },

    async inviteUser(input) {
      requireAdmin();
      const email = clean(input.email, 180).toLowerCase();
      if (!validEmail(email)) throw new Error('Enter a valid email address.');
      const role = input.role === 'admin' ? 'admin' : 'customer';
      const data = load();
      if (role === 'customer' && !byId(data.organizations, input.organization_id)) {
        throw new Error('Choose an organization for this customer.');
      }
      const orgId = role === 'admin' ? (input.organization_id || null) : input.organization_id;
      let invite = data.invites.find((row) => row.email === email && !row.accepted_at);
      if (!invite) {
        invite = {
          id: newId(),
          email,
          organization_id: orgId,
          role,
          created_at: new Date().toISOString(),
          accepted_at: null,
        };
        data.invites.push(invite);
      } else {
        invite.organization_id = orgId;
        invite.role = role;
      }
      save(data);
      return { invite, emailSent: false, emailError: '', demo: true };
    },
  };
}

function publicProfile(profile) {
  return {
    id: profile.id,
    email: profile.email,
    role: profile.role,
    organization_id: profile.organization_id,
    display_name: profile.display_name || profile.email,
    pending: false,
  };
}

function normalizeFields(fields) {
  const list = Array.isArray(fields) ? fields : [];
  const used = new Set();
  return list.map((field) => {
    const label = clean(field.label, 80);
    if (!label) return null;
    const type = ['text', 'email', 'tel', 'textarea'].includes(field.type) ? field.type : 'text';
    const id = field.id ? clean(field.id, 40) : fieldId(label, used);
    if (field.id) used.add(id);
    return { id, label, type, required: !!field.required };
  }).filter(Boolean);
}

function normalizeQuantities(value) {
  const source = Array.isArray(value) ? value.join(',') : String(value || '');
  const numbers = source.split(/[^0-9]+/).map((part) => Number(part)).filter((num) => num > 0 && num < 1000000);
  return Array.from(new Set(numbers));
}

async function storedImage(file, typedPath, previous) {
  if (file) {
    if (!file.type || !file.type.startsWith('image/')) throw new Error('Preview images need to be PNG, JPG, SVG, or WebP.');
    if (file.size > DEMO_IMAGE_LIMIT) throw new Error('Demo mode keeps preview images under 1 MB.');
    return blobToDataUrl(file);
  }
  const typed = clean(typedPath, 500);
  if (typed) return typed;
  return previous || '';
}

function appUrl(which) {
  if (typeof location === 'undefined') return '';
  const url = new URL(location.href);
  const marker = '/portal/';
  const index = url.pathname.indexOf(marker);
  const base = index >= 0 ? url.origin + url.pathname.slice(0, index) + marker : url.origin + '/portal/';
  return which === 'admin' ? `${base}admin/` : base;
}

async function createLiveBackend() {
  let createClient;
  try {
    const mod = await import(SUPABASE_ESM);
    createClient = mod.createClient;
  } catch (error) {
    throw new Error('Couldn’t load the sign-in library. Check the network, or clear the Supabase keys to use demo mode.');
  }
  const supabase = createClient(SUPABASE_URL.trim(), SUPABASE_ANON_KEY.trim(), {
    auth: {
      flowType: 'implicit',
      detectSessionInUrl: true,
      persistSession: true,
      autoRefreshToken: true,
    },
  });
  let authError = '';
  const hadToken = typeof location !== 'undefined' && (location.hash.includes('access_token') || location.hash.includes('error_description'));
  const { error: sessionError } = await supabase.auth.getSession();
  if (sessionError) authError = sessionError.message;
  if (hadToken && typeof location !== 'undefined') {
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    const desc = params.get('error_description');
    if (desc) authError = desc.replace(/\+/g, ' ');
    history.replaceState(null, '', `${location.pathname}${location.search}#/`);
  }

  async function session() {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw fail(error);
    if (!data.session) return null;
    const user = data.session.user;
    const { data: existing, error: profileError } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (profileError) throw fail(profileError);
    if (existing) return publicProfile(existing);
    const { data: created, error: acceptError } = await supabase.rpc('accept_invite');
    if (acceptError) {
      return {
        id: user.id,
        email: user.email,
        role: 'none',
        organization_id: null,
        display_name: user.email,
        pending: true,
        pendingMessage: fail(acceptError).message,
      };
    }
    const profile = Array.isArray(created) ? created[0] : created;
    return publicProfile(profile);
  }

  function imageUrl(path) {
    if (!path || String(path).startsWith('example:') || String(path).startsWith('demo:')) return '';
    if (String(path).startsWith('img/') || String(path).startsWith('data:') || String(path).startsWith('blob:') || String(path).startsWith('http')) {
      return portalAsset(path);
    }
    return '';
  }

  async function signed(bucket, path) {
    if (!path || path.includes('..')) return '';
    const direct = imageUrl(path);
    if (direct || String(path).startsWith('example:') || String(path).startsWith('demo:')) return direct;
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 60 * 60);
    if (error) return '';
    return data.signedUrl || '';
  }

  async function decorateTemplate(template) {
    if (!template) return null;
    return {
      ...template,
      front_url: await signed('previews', template.front_image),
      back_url: await signed('previews', template.back_image),
    };
  }

  function packList(row) {
    const org = row.organization || {};
    const area = row.product_area || {};
    const template = row.template || {};
    const vehicle = row.vehicle || {};
    return {
      id: row.id,
      reference: row.reference,
      status: row.status,
      correction_requested: !!row.correction_requested,
      quantity: row.quantity,
      work_type: row.work_type || '',
      notes: row.notes || '',
      values: row.values || {},
      created_at: row.created_at,
      updated_at: row.updated_at,
      organization_id: row.organization_id,
      org_name: org.name || '',
      product_area_id: row.product_area_id,
      area_name: area.name || '',
      area_type: area.type || '',
      template_id: row.template_id,
      template_name: template.name || '',
      vehicle_id: row.vehicle_id,
      vehicle_label: vehicle.label || '',
      submitted_by: row.submitted_by || null,
    };
  }

  const listSelect = `
    id, reference, status, correction_requested, quantity, work_type, notes, values, created_at, updated_at,
    organization_id, product_area_id, template_id, vehicle_id, submitted_by,
    organization:organizations(name),
    product_area:product_areas(name, type),
    template:templates(name),
    vehicle:vehicles(label)
  `;

  async function uploadStorage(bucket, path, file) {
    const { error } = await supabase.storage.from(bucket).upload(path, file, {
      upsert: true,
      contentType: file.type || undefined,
    });
    if (error) throw fail(error, 'The file didn’t upload.');
  }

  function safeName(name) {
    return clean(name, 80).replace(/[^a-zA-Z0-9._-]+/g, '-') || 'file';
  }

  return {
    mode: 'live',
    authError,

    async reset() {
      throw new Error('Reset is only for demo mode.');
    },

    async getSession() {
      return session();
    },

    async signInDemo() {
      throw new Error('Demo sign-in is off because Supabase is connected.');
    },

    async signOut() {
      const { error } = await supabase.auth.signOut();
      if (error) throw fail(error);
    },

    async sendMagicLink(email) {
      const address = clean(email, 180).toLowerCase();
      if (!validEmail(address)) throw new Error('Enter a valid email address.');
      const { error } = await supabase.auth.signInWithOtp({
        email: address,
        options: { emailRedirectTo: appUrl(typeof location !== 'undefined' && /\/admin(\/|$)/.test(location.pathname) ? 'admin' : 'customer') },
      });
      if (error) throw fail(error, 'The sign-in email didn’t send.');
    },

    async listOrganizations() {
      const current = await session();
      const columns = current && current.role === 'admin' ? '*' : 'id, name, slug, notes, created_at';
      const { data, error } = await supabase.from('organizations').select(columns).order('name');
      if (error) throw fail(error);
      return data || [];
    },

    async saveOrganization(input) {
      const name = clean(input.name, 160);
      if (!name) throw new Error('Add the organization name.');
      const payload = { name, notes: clean(input.notes, 2000), slug: slugify(name) };
      if (input.price_tier === 'retail' || input.price_tier === 'wholesale') payload.price_tier = input.price_tier;
      if (input.id) {
        const { data, error } = await supabase.from('organizations').update(payload).eq('id', input.id).select().single();
        if (error) throw fail(error);
        return data;
      }
      const { data, error } = await supabase.from('organizations').insert(payload).select().single();
      if (error) throw fail(error);
      return data;
    },

    async listProductAreas(orgId, activeOnly) {
      let query = supabase.from('product_areas').select('*').order('sort_order');
      if (orgId) query = query.eq('organization_id', orgId);
      if (activeOnly) query = query.eq('active', true);
      const { data, error } = await query;
      if (error) throw fail(error);
      return data || [];
    },

    async saveProductArea(input) {
      const name = clean(input.name, 160);
      if (!name) throw new Error('Add a name for this product area.');
      if (!input.organization_id) throw new Error('Choose an organization.');
      const type = ['business_cards', 'fleet_graphics', 'other'].includes(input.type) ? input.type : 'other';
      const workTypes = Array.isArray(input.work_types) ? input.work_types.map((item) => clean(item, 80)).filter(Boolean) : [];
      const payload = {
        organization_id: input.organization_id,
        name,
        type,
        config: { blurb: clean(input.blurb, 400), work_types: type === 'fleet_graphics' ? workTypes : [] },
        sort_order: Number(input.sort_order) || 1,
        active: input.active !== false,
      };
      if (input.id) {
        const { data, error } = await supabase.from('product_areas').update(payload).eq('id', input.id).select().single();
        if (error) throw fail(error);
        return data;
      }
      const { data, error } = await supabase.from('product_areas').insert(payload).select().single();
      if (error) throw fail(error);
      return data;
    },

    async listTemplates(areaId, activeOnly) {
      let query = supabase.from('templates').select('*').eq('product_area_id', areaId).order('sort_order');
      if (activeOnly) query = query.eq('active', true);
      const { data, error } = await query;
      if (error) throw fail(error);
      const rows = [];
      for (const row of data || []) rows.push(await decorateTemplate(row));
      return rows;
    },

    async saveTemplate(input) {
      if (!input.product_area_id) throw new Error('Choose a product area.');
      const name = clean(input.name, 160);
      if (!name) throw new Error('Add a name for this version.');
      const id = input.id || newId();
      const { data: area, error: areaError } = await supabase.from('product_areas').select('organization_id').eq('id', input.product_area_id).single();
      if (areaError) throw fail(areaError);
      let front = clean(input.front_image, 500);
      let back = clean(input.back_image, 500);
      if (input.front_file) {
        const path = `${area.organization_id}/${id}/front-${safeName(input.front_file.name)}`;
        await uploadStorage('previews', path, input.front_file);
        front = path;
      }
      if (input.back_file) {
        const path = `${area.organization_id}/${id}/back-${safeName(input.back_file.name)}`;
        await uploadStorage('previews', path, input.back_file);
        back = path;
      }
      const payload = {
        id,
        product_area_id: input.product_area_id,
        name,
        front_image: front,
        back_image: back,
        fields: normalizeFields(input.fields),
        quantity_options: normalizeQuantities(input.quantity_options),
        sort_order: Number(input.sort_order) || 1,
        active: input.active !== false,
      };
      const { data, error } = await supabase.from('templates').upsert(payload).select().single();
      if (error) throw fail(error);
      return decorateTemplate(data);
    },

    async listVehicles(orgId, activeOnly) {
      let query = supabase.from('vehicles').select('*').order('label');
      if (orgId) query = query.eq('organization_id', orgId);
      if (activeOnly) query = query.eq('active', true);
      const { data, error } = await query;
      if (error) throw fail(error);
      return data || [];
    },

    async saveVehicle(input) {
      const label = clean(input.label, 160);
      if (!label) throw new Error('Add a vehicle label.');
      if (!input.organization_id) throw new Error('Choose an organization.');
      const payload = {
        organization_id: input.organization_id,
        label,
        vehicle_type: clean(input.vehicle_type, 80),
        make_model: clean(input.make_model, 120),
        notes: clean(input.notes, 1000),
        active: input.active !== false,
      };
      if (input.id) {
        const { data, error } = await supabase.from('vehicles').update(payload).eq('id', input.id).select().single();
        if (error) throw fail(error);
        return data;
      }
      const { data, error } = await supabase.from('vehicles').insert(payload).select().single();
      if (error) throw fail(error);
      return data;
    },

    async importVehicles(orgId, text) {
      const rows = parseVehicleCsv(text);
      if (!rows.length) throw new Error('No vehicle rows found. Use one vehicle per line.');
      const saved = [];
      for (const row of rows) saved.push(await this.saveVehicle({ ...row, organization_id: orgId }));
      return saved;
    },

    async listRequests(filters) {
      const filter = filters || {};
      let query = supabase.from('requests').select(listSelect).order('created_at', { ascending: false }).limit(500);
      if (filter.organization_id) query = query.eq('organization_id', filter.organization_id);
      if (filter.product_area_id) query = query.eq('product_area_id', filter.product_area_id);
      if (filter.status === 'correction_requested') query = query.eq('status', 'awaiting').eq('correction_requested', true);
      else if (filter.status === 'awaiting') query = query.eq('status', 'awaiting').eq('correction_requested', false);
      else if (filter.status) query = query.eq('status', filter.status);
      const { data, error } = await query;
      if (error) throw fail(error);
      return (data || []).map(packList);
    },

    async getRequest(id) {
      const { data, error } = await supabase.from('requests').select(`
        *,
        organization:organizations(id, name, notes),
        product_area:product_areas(id, name, type, config),
        template:templates(id, name, front_image, back_image, fields, quantity_options),
        vehicle:vehicles(id, label, vehicle_type, make_model, notes),
        request_files(id, file_name, storage_path, uploaded_at),
        proofs(id, file_name, file_path, version, kind, note, uploaded_at),
        events:request_events(id, event_type, message, actor_email, audience, created_at)
      `).eq('id', id).maybeSingle();
      if (error) throw fail(error);
      if (!data) return null;
      const current = await session();
      const list = packList(data);
      const template = await decorateTemplate(data.template);
      const files = [];
      for (const file of data.request_files || []) {
        files.push({ ...file, url: await signed('uploads', file.storage_path) });
      }
      const proofs = [];
      const proofRows = (data.proofs || []).slice().sort((a, b) => a.version - b.version);
      for (const proof of proofRows) {
        if (current && current.role !== 'admin' && proof.kind === 'print') continue;
        proofs.push({ ...proof, url: await signed('proofs', proof.file_path) });
      }
      let events = (data.events || []).slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
      if (current && current.role !== 'admin') events = events.filter((event) => event.audience !== 'staff');
      return { ...list, template, vehicle: data.vehicle, area: data.product_area, files, proofs, events, quote: data.quote || null };
    },

    async createRequest(input) {
      const current = await session();
      if (!current || current.role !== 'customer') throw new Error('Use a customer sign-in to send a request.');
      const files = Array.from(input.files || []);
      if (files.length > 12) throw new Error('Attach 12 files or fewer.');
      files.forEach((file) => {
        if (file.size > FILE_LIMIT) throw new Error('Each file needs to be 25 MB or smaller.');
      });
      const quote = input.quote && typeof input.quote === 'object'
        ? { ...input.quote, verified: false, customer_submitted: true }
        : null;
      const { data: requestId, error } = await supabase.rpc('submit_request', {
        area_id: input.product_area_id,
        work_type: clean(input.work_type, 80),
        vals: input.values || {},
        qty: input.quantity == null || input.quantity === '' ? null : Number(input.quantity),
        note: clean(input.notes, 4000),
        quote_payload: quote,
        template_id: input.template_id || null,
        vehicle_id: input.vehicle_id || null,
        client_key: clean(input.client_key, 80),
        event_message: clean(input.event_message, 500) || 'Request submitted.',
      });
      if (error) throw fail(error);
      for (const file of files) {
        const path = `${current.organization_id}/${requestId}/${Date.now()}-${safeName(file.name)}`;
        await uploadStorage('uploads', path, file);
        const { error: fileError } = await supabase.from('request_files').insert({
          request_id: requestId,
          file_name: clean(file.name, 180) || 'file',
          storage_path: path,
        });
        if (fileError) throw fail(fileError);
      }
      return this.getRequest(requestId);
    },

    async uploadProof(requestId, file, options) {
      if (!file) throw new Error('Choose a proof file.');
      if (file.size > FILE_LIMIT) throw new Error('That file needs to be 25 MB or smaller.');
      const current = await session();
      const opts = options || {};
      const bundle = await this.getRequest(requestId);
      if (!bundle) throw new Error('That request is missing.');
      if (bundle.status === 'completed') throw new Error('This request is already completed.');
      const version = (bundle.proofs || []).reduce((max, proof) => Math.max(max, proof.version || 0), 0) + 1;
      const isPrint = !!opts.print;
      const folder = isPrint ? 'print' : 'preview';
      const path = `${bundle.organization_id}/${folder}/${requestId}/v${version}-${safeName(file.name)}`;
      await uploadStorage('proofs', path, file);
      const { error } = await supabase.from('proofs').insert({
        request_id: requestId,
        file_path: path,
        file_name: clean(file.name, 180) || 'proof',
        version,
        kind: isPrint ? 'print' : 'preview',
        note: clean(opts.note, 2000),
      });
      if (error) throw fail(error);
      if (!isPrint) {
        const { error: updateError } = await supabase.from('requests').update({
          status: 'proof_sent',
          correction_requested: false,
        }).eq('id', requestId);
        if (updateError) throw fail(updateError);
      }
      const { error: eventError } = await supabase.from('request_events').insert({
        request_id: requestId,
        event_type: isPrint ? 'note' : 'proof_uploaded',
        message: isPrint
          ? `Print file saved: ${clean(file.name, 180) || 'file'}`
          : (clean(opts.note, 2000) || `Proof version ${version} is ready.`),
        actor_email: current ? current.email : '',
        audience: isPrint ? 'staff' : 'shared',
      });
      if (eventError) throw fail(eventError);
      return this.getRequest(requestId);
    },

    async approveRequest(requestId) {
      const { error } = await supabase.rpc('approve_request', { req_id: requestId });
      if (error) throw fail(error);
      return this.getRequest(requestId);
    },

    async requestCorrection(requestId, message) {
      const note = clean(message, 2000);
      if (!note) throw new Error('Add a message so we know what to fix.');
      const { error } = await supabase.rpc('request_correction', { req_id: requestId, msg: note });
      if (error) throw fail(error);
      return this.getRequest(requestId);
    },

    async markCompleted(requestId) {
      const current = await session();
      const { error } = await supabase.from('requests').update({
        status: 'completed',
        correction_requested: false,
      }).eq('id', requestId);
      if (error) throw fail(error);
      const { error: eventError } = await supabase.from('request_events').insert({
        request_id: requestId,
        event_type: 'completed',
        message: 'Marked completed.',
        actor_email: current ? current.email : '',
        audience: 'shared',
      });
      if (eventError) throw fail(eventError);
      return this.getRequest(requestId);
    },

    async addNote(requestId, message) {
      const current = await session();
      const note = clean(message, 2000);
      if (!note) throw new Error('Write a note first.');
      const { error } = await supabase.from('request_events').insert({
        request_id: requestId,
        event_type: 'note',
        message: note,
        actor_email: current ? current.email : '',
        audience: 'staff',
      });
      if (error) throw fail(error);
      return this.getRequest(requestId);
    },

    async listInvites() {
      const { data, error } = await supabase.from('invites').select('*, organization:organizations(name)').order('created_at', { ascending: false });
      if (error) throw fail(error);
      return (data || []).map((row) => ({ ...row, org_name: row.organization ? row.organization.name : '' }));
    },

    async listProfiles() {
      const { data, error } = await supabase.from('profiles').select('*, organization:organizations(name)').order('email');
      if (error) throw fail(error);
      return (data || []).map((row) => ({
        ...publicProfile(row),
        org_name: row.organization ? row.organization.name : '',
      }));
    },

    async inviteUser(input) {
      const email = clean(input.email, 180).toLowerCase();
      if (!validEmail(email)) throw new Error('Enter a valid email address.');
      const role = input.role === 'admin' ? 'admin' : 'customer';
      if (role === 'customer' && !input.organization_id) throw new Error('Choose an organization for this customer.');
      const payload = {
        email,
        role,
        organization_id: role === 'admin' ? (input.organization_id || null) : input.organization_id,
      };
      const { data: existing, error: existingError } = await supabase.from('invites').select('*').eq('email', email).is('accepted_at', null).maybeSingle();
      if (existingError) throw fail(existingError);
      let invite = existing;
      if (invite) {
        const { data, error } = await supabase.from('invites').update(payload).eq('id', invite.id).select().single();
        if (error) throw fail(error);
        invite = data;
      } else {
        const { data, error } = await supabase.from('invites').insert(payload).select().single();
        if (error) throw fail(error);
        invite = data;
      }
      const { error: mailError } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: appUrl(role === 'admin' ? 'admin' : 'customer') },
      });
      return {
        invite,
        emailSent: !mailError,
        emailError: mailError ? mailError.message : '',
        demo: false,
      };
    },

    async listCustomerPrices() {
      const current = await session();
      if (!current || current.role !== 'customer') throw new Error('Sign in as a customer to build an estimate.');
      const { data, error } = await supabase.rpc('my_price_book');
      if (error) throw fail(error);
      const book = data || {};
      const margin = book.material_margin == null || book.material_margin === '' ? null : Number(book.material_margin);
      return {
        example: false,
        tier: book.tier === 'wholesale' ? 'wholesale' : 'retail',
        labor_rate: Number(book.labor_rate) || 0,
        labor_rules: normalizeRules(book.labor_rules),
        material_margin: Number.isFinite(margin) ? margin : null,
        items: (Array.isArray(book.items) ? book.items : []).map((row) => ({
          ...row,
          variant: row.variant || '',
          unit_price: row.unit_price == null || row.unit_price === '' ? null : Number(row.unit_price),
          tbd: row.unit_price == null || row.unit_price === '',
        })),
      };
    },

    async listPriceItems() {
      const { data, error } = await supabase.from('price_items').select('*').order('sort_order');
      if (error) throw fail(error);
      return data || [];
    },

    async getPricingSettings() {
      const { data, error } = await supabase.from('pricing_settings').select('labor_rate, labor_rules, material_margin').eq('id', 1).maybeSingle();
      if (error) throw fail(error);
      return {
        labor_rate: data ? Number(data.labor_rate) || 0 : 0,
        labor_rules: normalizeRules(data && data.labor_rules),
        material_margin: data && data.material_margin != null ? Number(data.material_margin) : null,
        example: false,
      };
    },

    async savePricingSettings(input) {
      const rate = Number(input.labor_rate);
      if (!Number.isFinite(rate) || rate < 0) throw new Error('Enter a labor rate.');
      let margin = null;
      if (input.material_margin != null && String(input.material_margin).trim() !== '') {
        margin = Number(input.material_margin);
        if (!Number.isFinite(margin) || margin < 0 || margin >= 1) throw new Error('Enter the margin as a fraction under 1, such as 0.40 for 40%, or leave it blank.');
      }
      const payload = {
        id: 1,
        labor_rate: Math.round(rate * 100) / 100,
        labor_rules: normalizeRules(input.labor_rules),
        material_margin: margin,
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await supabase.from('pricing_settings').upsert(payload).select('labor_rate, labor_rules, material_margin').single();
      if (error) throw fail(error);
      return data;
    },

    async savePriceItem(input) {
      const existingId = input.id || null;
      const row = priceRecord(input, existingId ? { id: existingId } : null);
      const { data: currentRows, error: listError } = await supabase.from('price_items').select('id, name, variant, labor_profile, active');
      if (listError) throw fail(listError);
      const next = (currentRows || []).filter((item) => item.id !== row.id).concat([row]);
      const duplicate = duplicateActiveItem(next);
      if (duplicate) throw new Error(duplicateActiveMessage(duplicate));
      const { data, error } = await supabase.from('price_items').upsert(row).select('*').single();
      if (error) throw fail(error);
      return data;
    },

    async deletePriceItem(id) {
      const { error } = await supabase.from('price_items').delete().eq('id', id);
      if (error) throw fail(error);
    },

    async importPriceList(text) {
      const parsed = parsePricePaste(text);
      if (!parsed.items.length) throw new Error('The price list needs at least one service.');
      const rows = parsed.items.map((item, index) => priceRecord({ ...item, sort_order: item.sort_order || index + 1 }));
      const duplicate = duplicateActiveItem(rows);
      if (duplicate) throw new Error(duplicateActiveMessage(duplicate));
      const settings = {};
      if (parsed.labor_rate != null) settings.labor_rate = parsed.labor_rate;
      if (parsed.labor_rules) settings.labor_rules = normalizeRules(parsed.labor_rules);
      if (Object.prototype.hasOwnProperty.call(parsed, 'material_margin')) settings.material_margin = parsed.material_margin;
      const { data, error } = await supabase.rpc('replace_price_list', {
        items: rows,
        settings: Object.keys(settings).length ? settings : null,
      });
      if (error) throw fail(error);
      return { count: Number(data) || rows.length };
    },

    async submitEstimate(input) {
      const current = await session();
      if (!current || current.role !== 'customer') throw new Error('Use a customer sign-in to send an estimate.');
      const quote = sanitizeQuote(input.quote);
      if (input.request_id) {
        const { error } = await supabase.rpc('attach_estimate', { req_id: input.request_id, payload: quote });
        if (error) throw fail(error);
        return this.getRequest(input.request_id);
      }
      const areas = await this.listProductAreas(current.organization_id, true);
      const area = areas.find((item) => item.type === 'other' && /estimate/i.test(item.name)) || areas.find((item) => item.type === 'other');
      if (!area) throw new Error('Ask It’s Time Graphics to add an Estimates product area (type Other) on your account.');
      return this.createRequest({
        product_area_id: area.id,
        work_type: 'Estimate',
        values: { details: 'Estimate sent from the quote calculator.' },
        notes: clean(input.notes, 4000),
        quote,
        client_key: input.client_key,
        event_message: 'Estimate submitted for review.',
      });
    },
  };
}

export function createDemoBackendForTests(storage) {
  return createDemoBackend(storage || memoryStorage());
}

export async function init() {
  if (isConfigured()) backend = await createLiveBackend();
  else backend = createDemoBackend();
  listenersReady = true;
  return backend.mode;
}

export function getMode() {
  return backend ? backend.mode : 'demo';
}

export function consumeAuthError() {
  if (!backend) return '';
  const message = backend.authError || '';
  backend.authError = '';
  return message;
}

function api(name) {
  return async (...args) => {
    if (!backend) throw new Error('The portal is still loading.');
    return backend[name](...args);
  };
}

export const resetDemo = api('reset');
export const getSession = api('getSession');
export const signInDemo = api('signInDemo');
export const signOut = api('signOut');
export const sendMagicLink = api('sendMagicLink');
export const listOrganizations = api('listOrganizations');
export const saveOrganization = api('saveOrganization');
export const listProductAreas = api('listProductAreas');
export const saveProductArea = api('saveProductArea');
export const listTemplates = api('listTemplates');
export const saveTemplate = api('saveTemplate');
export const listVehicles = api('listVehicles');
export const saveVehicle = api('saveVehicle');
export const importVehicles = api('importVehicles');
export const listRequests = api('listRequests');
export const getRequest = api('getRequest');
export const createRequest = api('createRequest');
export const uploadProof = api('uploadProof');
export const approveRequest = api('approveRequest');
export const requestCorrection = api('requestCorrection');
export const markCompleted = api('markCompleted');
export const addNote = api('addNote');
export const listInvites = api('listInvites');
export const listProfiles = api('listProfiles');
export const inviteUser = api('inviteUser');
export const listCustomerPrices = api('listCustomerPrices');
export const listPriceItems = api('listPriceItems');
export const getPricingSettings = api('getPricingSettings');
export const savePricingSettings = api('savePricingSettings');
export const savePriceItem = api('savePriceItem');
export const deletePriceItem = api('deletePriceItem');
export const importPriceList = api('importPriceList');
export const submitEstimate = api('submitEstimate');

export function listenersAreReady() {
  return listenersReady;
}
