// Staff price list. Customers never load this screen's supplier or margin fields.

import * as store from './store.js';
import { alertBox, esc } from './ui.js';
import { NUMBER_HEIGHTS, defaultLaborRules, money, normalizeRules } from './quote-calc.js';

const UNITS = ['sqft', 'item', 'vehicle', 'flat', 'hour'];
const PROFILES = ['numbers', 'striping', 'apparel', 'sign', 'sqft', 'item', 'vehicle', 'flat', 'hour', 'wrap_partial', 'wrap_full', 'floor', 'design', 'install', 'removal', 'garment', 'transfer', 'addon'];

function rulesForm(rules, margin) {
  const design = rules.design_hours;
  const weed = rules.weeding_hours_per_piece;
  const install = rules.install_hours;
  const heights = NUMBER_HEIGHTS.map((height) => {
    const value = rules.numbers_hours_per_piece[height];
    return `<label>${esc(height)} <input name="nh_${esc(height)}" type="number" min="0" step="0.25" value="${esc(value)}"></label>`;
  }).join('');
  const installFields = Object.keys(install).map((key) => {
    return `<label>${esc(key.replace(/_/g, ' '))} <input name="in_${esc(key)}" type="number" min="0" step="0.05" value="${esc(install[key])}"></label>`;
  }).join('');
  return `<details>
    <summary>Labor hour rules</summary>
    <div class="rule-grid">
      <label>Round labor to (hours) <input name="round_to" type="number" min="0.25" step="0.25" value="${esc(rules.round_to)}"></label>
      <label>Design, ready (hours) <input name="design_ready" type="number" min="0" step="0.25" value="${esc(design.ready)}"></label>
      <label>Design, basic (hours) <input name="design_basic" type="number" min="0" step="0.25" value="${esc(design.basic)}"></label>
      <label>Design, custom (hours) <input name="design_custom" type="number" min="0" step="0.25" value="${esc(design.custom)}"></label>
      <label>Design, complex (hours) <input name="design_complex" type="number" min="0" step="0.25" value="${esc(design.complex)}"></label>
      <label>Extra weeding, simple (hours each) <input name="weed_simple" type="number" min="0" step="0.125" value="${esc(weed.simple)}"></label>
      <label>Extra weeding, moderate (hours each) <input name="weed_moderate" type="number" min="0" step="0.125" value="${esc(weed.moderate)}"></label>
      <label>Extra weeding, detailed (hours each) <input name="weed_detailed" type="number" min="0" step="0.125" value="${esc(weed.detailed)}"></label>
    </div>
    <h3>Number application hours per location</h3>
    <div class="rule-grid">${heights}</div>
    <h3>Other labor hours</h3>
    <div class="rule-grid">${installFields}</div>
    <label for="material-margin">Material margin <span class="req-mark">(staff only, optional)</span></label>
    <input id="material-margin" name="material_margin" type="number" min="0" step="0.01" value="${esc(margin)}">
    <p class="help">Stored for your notes. Customer estimates do not use it, and customers cannot read it.</p>
  </details>`;
}

function readRules(form) {
  const base = defaultLaborRules();
  const value = (name) => form.elements[name] ? form.elements[name].value : '';
  base.round_to = value('round_to');
  base.design_hours.ready = value('design_ready');
  base.design_hours.basic = value('design_basic');
  base.design_hours.custom = value('design_custom');
  base.design_hours.complex = value('design_complex');
  base.weeding_hours_per_piece.simple = value('weed_simple');
  base.weeding_hours_per_piece.moderate = value('weed_moderate');
  base.weeding_hours_per_piece.detailed = value('weed_detailed');
  NUMBER_HEIGHTS.forEach((height) => {
    base.numbers_hours_per_piece[height] = value(`nh_${height}`);
  });
  Object.keys(base.install_hours).forEach((key) => {
    base.install_hours[key] = value(`in_${key}`);
  });
  return normalizeRules(base);
}

function itemForm(editing) {
  const row = editing || {
    id: '', group_name: '', name: '', variant: '', unit: 'item', retail_price: '', wholesale_price: '',
    supplier_cost: '', note: '', labor_profile: 'item', sort_order: '', active: true,
  };
  const unitOpts = UNITS.map((unit) => `<option value="${unit}"${row.unit === unit ? ' selected' : ''}>${unit}</option>`).join('');
  const profileOpts = PROFILES.map((profile) => `<option value="${profile}"${row.labor_profile === profile ? ' selected' : ''}>${profile}</option>`).join('');
  return `<form id="item-form" class="panel" data-id="${esc(row.id || '')}">
    <h2>${row.id ? 'Edit service' : 'Add a service'}</h2>
    ${alertBox()}
    <div class="pair">
      <div><label for="pi-group">Group</label><input id="pi-group" name="group_name" required value="${esc(row.group_name)}"></div>
      <div><label for="pi-name">Service</label><input id="pi-name" name="name" required value="${esc(row.name)}"></div>
    </div>
    <label for="pi-variant">Variant <span class="req-mark">(optional)</span></label>
    <input id="pi-variant" name="variant" value="${esc(row.variant || '')}">
    <div class="pair">
      <div><label for="pi-unit">Unit</label><select id="pi-unit" name="unit">${unitOpts}</select></div>
      <div><label for="pi-profile">Labor profile</label><select id="pi-profile" name="labor_profile">${profileOpts}</select></div>
    </div>
    <div class="pair">
      <div><label for="pi-retail">Retail price</label><input id="pi-retail" name="retail_price" type="number" min="0" step="0.01" required value="${esc(row.retail_price)}"></div>
      <div><label for="pi-wholesale">Wholesale price</label><input id="pi-wholesale" name="wholesale_price" type="number" min="0" step="0.01" required value="${esc(row.wholesale_price)}"></div>
    </div>
    <label for="pi-cost">Supplier cost <span class="req-mark">(staff only, optional)</span></label>
    <input id="pi-cost" name="supplier_cost" type="number" min="0" step="0.01" value="${row.supplier_cost == null ? '' : esc(row.supplier_cost)}">
    <p class="help">Customers never see supplier cost. The estimate uses only the tier price for their organization.</p>
    <label for="pi-note">Customer note <span class="req-mark">(optional)</span></label>
    <textarea id="pi-note" name="note">${esc(row.note || '')}</textarea>
    <div class="pair">
      <div><label for="pi-sort">Sort order</label><input id="pi-sort" name="sort_order" type="number" min="0" step="1" value="${esc(row.sort_order || '')}"></div>
      <label class="check" for="pi-active"><input id="pi-active" name="active" type="checkbox"${row.active !== false ? ' checked' : ''}> Active</label>
    </div>
    <div class="actions">
      <button class="btn p" type="submit">${row.id ? 'Save service' : 'Add service'}</button>
      ${row.id ? `<button type="button" class="btn o" data-action="delete-price" data-id="${esc(row.id)}">Delete</button>` : ''}
    </div>
  </form>`;
}

export async function pricesView(route) {
  const [settings, items, orgs] = await Promise.all([
    store.getPricingSettings(),
    store.listPriceItems(),
    store.listOrganizations(),
  ]);
  const rules = normalizeRules(settings.labor_rules);
  const editing = items.find((item) => item.id === (route.query.get('id') || '')) || null;
  const example = store.getMode() === 'demo' || settings.example
    ? '<p class="example-flag"><strong>Example prices.</strong> Round placeholders until you paste your own list. Customers in demo mode see these, labeled as examples.</p>'
    : '';
  const tiers = orgs.map((org) => {
    const tier = org.price_tier === 'wholesale' ? 'wholesale' : 'retail';
    return `<div class="tier-row"><span>${esc(org.name)}</span><select name="tier_${esc(org.id)}" aria-label="Price tier for ${esc(org.name)}">
      <option value="retail"${tier === 'retail' ? ' selected' : ''}>Retail</option>
      <option value="wholesale"${tier === 'wholesale' ? ' selected' : ''}>Wholesale / trade</option>
    </select></div>`;
  }).join('');
  const rows = items.map((item) => {
    return `<tr>
      <td data-label="Service"><a href="#/prices?id=${esc(item.id)}">${esc(item.name)}</a><span class="req-sub">${esc(item.group_name)}${item.variant ? ` · ${esc(item.variant)}` : ''}${item.active === false ? ' · Hidden' : ''}</span></td>
      <td data-label="Unit">${esc(item.unit)}</td>
      <td data-label="Retail">${esc(money(item.retail_price))}</td>
      <td data-label="Wholesale">${esc(money(item.wholesale_price))}</td>
      <td data-label="Profile">${esc(item.labor_profile)}</td>
    </tr>`;
  }).join('');
  const margin = settings.material_margin == null || settings.material_margin === '' ? '' : settings.material_margin;
  return `
    <h1>Price list</h1>
    ${example}
    <p>Customers see one price per service: the tier you set on their organization. They cannot switch tiers. Supplier cost and the margin field stay here.</p>
    <h2>Services</h2>
    <div class="table-wrap price-scroll">
      <table class="reqs" id="price-table">
        <thead><tr><th>Service</th><th>Unit</th><th>Retail</th><th>Wholesale</th><th>Profile</th></tr></thead>
        <tbody>${rows || ''}</tbody>
      </table>
    </div>
    <form id="rate-form" class="panel">
      <h2>Labor rate</h2>
      ${alertBox()}
      <label for="labor-rate">Labor rate per hour</label>
      <input id="labor-rate" name="labor_rate" type="number" min="0" step="0.01" required value="${esc(settings.labor_rate)}">
      <p class="help">Used only for Estimated labor. It is not folded into the line price.</p>
      ${rulesForm(rules, margin)}
      <button class="btn p" type="submit">Save labor settings</button>
    </form>
    <form id="tier-form" class="panel">
      <h2>Organization price tier</h2>
      ${alertBox()}
      <p class="help">Customers never choose this.</p>
      <div class="tier-list">${tiers || '<p>No organizations yet.</p>'}</div>
      <button class="btn p" type="submit">Save tiers</button>
    </form>
    ${itemForm(editing)}
    <form id="import-form" class="panel">
      <h2>Paste a price list</h2>
      ${alertBox()}
      <p>CSV or JSON. Pasting replaces the services. Labor rate and hour rules update only when the JSON includes them.</p>
      <label for="price-paste">CSV or JSON</label>
      <textarea id="price-paste" name="paste" required placeholder="group,name,variant,unit,retail_price,wholesale_price,labor_profile,note,supplier_cost,active,sort_order"></textarea>
      <button class="btn o" type="submit">Replace the price list</button>
    </form>`;
}

function itemPayload(form) {
  const cost = form.elements.supplier_cost.value.trim();
  return {
    id: form.dataset.id || undefined,
    group_name: form.elements.group_name.value,
    name: form.elements.name.value,
    variant: form.elements.variant.value,
    unit: form.elements.unit.value,
    retail_price: form.elements.retail_price.value,
    wholesale_price: form.elements.wholesale_price.value,
    supplier_cost: cost === '' ? null : cost,
    note: form.elements.note.value,
    labor_profile: form.elements.labor_profile.value,
    sort_order: form.elements.sort_order.value,
    active: form.elements.active.checked,
  };
}

export async function handlePriceForm(form) {
  if (form.id === 'rate-form') {
    const margin = form.elements.material_margin.value.trim();
    await store.savePricingSettings({
      labor_rate: form.elements.labor_rate.value,
      labor_rules: readRules(form),
      material_margin: margin === '' ? null : margin,
    });
    return 'Saved labor settings.';
  }
  if (form.id === 'tier-form') {
    const orgs = await store.listOrganizations();
    for (const org of orgs) {
      const select = form.elements[`tier_${org.id}`];
      if (!select) continue;
      await store.saveOrganization({
        id: org.id,
        name: org.name,
        notes: org.notes || '',
        price_tier: select.value,
      });
    }
    return 'Saved price tiers.';
  }
  if (form.id === 'item-form') {
    const saved = await store.savePriceItem(itemPayload(form));
    return { flash: `Saved ${saved.name}.`, hash: `#/prices?id=${saved.id}` };
  }
  if (form.id === 'import-form') {
    if (!confirm('Replace the whole service list with this paste?')) return { cancel: true };
    const result = await store.importPriceList(form.elements.paste.value);
    return `Replaced the list with ${result.count} service${result.count === 1 ? '' : 's'}.`;
  }
  return null;
}

export async function deletePriceItem(id) {
  if (!confirm('Delete this service from the price list?')) return null;
  await store.deletePriceItem(id);
  return 'Deleted that service.';
}
