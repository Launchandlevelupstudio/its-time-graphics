// Customer estimate wizard. Prices come from the signed-in organization's tier.

import * as store from './store.js';
import { ID } from './demo-data.js';
import {
  alertBox, esc, focusHeading, showAlert, stepBars,
} from './ui.js';
import {
  ARTWORK, EDGES, FINISHES, GARMENTS, MATERIAL_SOURCE, NUMBER_HEIGHTS, NUMBER_MATERIALS,
  SHAPES, STRIPE_ARTWORK, STRIPE_GRADE, STRIPE_PROCESS, WEEDING,
  addonChoices, buildLine, catalogFrom, estimateHtml, hasPricedTransfer, money, publicEstimate, selectionFrom,
} from './quote-calc.js';

const KEY = 'itg-portal-quote-v1';

function blankState() {
  return { view: 'step', step: 1, draft: blankDraft(), lines: [], owner: '' };
}

let state = blankState();
let activeOwner = '';
let viewerId = '';
let book = null;
let requests = [];
let focusNext = true;
let renderSeq = 0;

function blankDraft() {
  return {
    group: '',
    service: '',
    serviceId: '',
    description: '',
    numbers: '',
    vehicleCount: '1',
    heightBand: '4 inches',
    numberMaterial: '2-mil cut vinyl',
    locations: 2,
    process: 'solid',
    grade: 'standard',
    source: 'stock',
    weeding: 'simple',
    artwork: 'ready',
    mask: 'yes',
    garmentSource: 'itg',
    garmentType: 'Standard T-shirt',
    garmentId: '',
    printLocations: 1,
    width: '',
    height: '',
    units: 'in',
    quantity: '1',
    sides: 'single',
    finish: '',
    shape: '',
    edge: '',
    holeCount: '0',
    stakeType: '',
    stakeQty: '1',
    accessory1: '',
    accessoryQty1: '1',
    accessory2: '',
    accessoryQty2: '1',
    accessory3: '',
    accessoryQty3: '1',
    installHours: '1',
    materialCost: '',
    materialShipping: '',
    materialNote: '',
    blankCost: '',
    transferCost: '',
  };
}

function ownerKey(session) {
  if (!session || session.role !== 'customer' || !session.id) return '';
  return `${KEY}:${session.id}:${session.organization_id || ''}`;
}

function readStored(key) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !data.draft || !Array.isArray(data.lines)) return null;
    return data;
  } catch (error) {
    return null;
  }
}

function dropLegacyDraft() {
  try {
    sessionStorage.removeItem(KEY);
  } catch (error) {
    /* storage can be blocked */
  }
}

function restoreLines(lines) {
  if (!book) return [];
  return (lines || []).map((line) => {
    const selection = selectionFrom(line && line.selection);
    if (!selection) return null;
    const built = buildLine(selection, book);
    if (built.error || !built.line) return null;
    built.line.selection = selection;
    return built.line;
  }).filter(Boolean);
}

function remember(session) {
  dropLegacyDraft();
  const key = ownerKey(session);
  if (!key) {
    state = blankState();
    activeOwner = '';
    return;
  }
  if (key === activeOwner) return;
  activeOwner = key;
  const stored = readStored(key);
  if (!stored || stored.owner !== key) {
    try { sessionStorage.removeItem(key); } catch (error) { /* ignore */ }
    state = blankState();
    state.owner = key;
    return;
  }
  state = stored;
  state.owner = key;
  state.lines = restoreLines(state.lines);
  if (!state.lines.length && state.view === 'summary') {
    state.view = 'step';
    state.step = 1;
  }
}

function saveState() {
  if (!state.owner || state.owner !== activeOwner) return;
  try {
    sessionStorage.setItem(state.owner, JSON.stringify(state));
  } catch (error) {
    /* private mode can block storage; the estimate still works in memory */
  }
}

function clearDraft() {
  try {
    if (state.owner) sessionStorage.removeItem(state.owner);
    sessionStorage.removeItem(KEY);
  } catch (error) {
    /* ignore */
  }
  state = blankState();
  activeOwner = '';
}

function setTitle(text) {
  document.title = `${text} | It’s Time Graphics`;
}

function page(title, body, wide) {
  setTitle(title);
  return `<div class="wrap${wide ? ' wide' : ' narrow'}">${body}</div>`;
}

function currentProfile() {
  const groups = catalogFrom(book ? book.items : []);
  for (const group of groups) {
    const hit = group.services.find((row) => row.id === state.draft.serviceId);
    if (hit) return hit;
  }
  return null;
}

function choices(field, options, current) {
  return `<div class="choices">${options.map((option) => {
    const value = Array.isArray(option) ? option[0] : option;
    const label = Array.isArray(option) ? option[1] : option;
    const disabled = Array.isArray(option) && option[2] === true;
    if (disabled) {
      return `<button type="button" class="choice" disabled aria-disabled="true">${esc(label)}</button>`;
    }
    const pressed = String(current) === String(value);
    return `<button type="button" class="choice" data-action="pick" data-field="${esc(field)}" data-value="${esc(value)}" aria-pressed="${pressed ? 'true' : 'false'}">${esc(label)}</button>`;
  }).join('')}</div>`;
}

function field(id, label, control, help) {
  return `<div class="field">${label ? `<label for="${esc(id)}">${label}</label>` : ''}${control}${help ? `<p class="help">${help}</p>` : ''}</div>`;
}

function textInput(id, value, extra) {
  const attrs = extra || '';
  const type = /\btype=/.test(attrs) ? '' : 'type="text"';
  return `<input id="${esc(id)}" name="${esc(id)}" value="${esc(value ?? '')}" ${type} ${attrs}>`;
}

function numberInput(id, value, extra) {
  return textInput(id, value, `type="number" ${extra || ''}`);
}

function selectInput(id, options, current) {
  const opts = options.map((option) => {
    const value = Array.isArray(option) ? option[0] : option;
    const label = Array.isArray(option) ? option[1] : option;
    const disabled = Array.isArray(option) && option[2] === true;
    const selected = !disabled && String(current) === String(value) ? ' selected' : '';
    return `<option value="${esc(value)}"${selected}${disabled ? ' disabled' : ''}>${esc(label)}</option>`;
  }).join('');
  return `<select id="${esc(id)}" name="${esc(id)}">${opts}</select>`;
}

async function boot() {
  dropLegacyDraft();
  const main = document.getElementById('main');
  main.addEventListener('click', onClick);
  main.addEventListener('submit', onSubmit);
  main.addEventListener('change', onChange);
  const out = document.getElementById('nav-out');
  if (out) out.addEventListener('click', onSignOut);
  const reset = document.getElementById('demo-reset');
  if (reset) reset.addEventListener('click', onReset);
  try {
    await store.init();
    const banner = document.getElementById('demo-banner');
    if (banner) banner.hidden = store.getMode() !== 'demo';
    await render();
  } catch (error) {
    main.innerHTML = page('Estimate', `<h1>Something went wrong</h1><p>${esc(error.message)}</p>`);
  }
}

async function onSignOut() {
  clearDraft();
  await store.signOut();
  focusNext = true;
  await render();
}

async function onReset() {
  if (store.getMode() !== 'demo') return;
  if (!confirm('Reset example data on this browser? Requests you added in demo mode will be removed.')) return;
  await store.resetDemo();
  clearDraft();
  location.reload();
}

async function render() {
  const seq = ++renderSeq;
  const focus = focusNext;
  focusNext = false;
  const main = document.getElementById('main');
  try {
    const session = await store.getSession();
    if (seq !== renderSeq) return;
    const out = document.getElementById('nav-out');
    if (out) out.hidden = !session;
    main.innerHTML = await draw(session);
    if (seq !== renderSeq) return;
    if (focus) {
      const scroller = document.querySelector('.scroller');
      if (scroller) scroller.scrollTop = 0;
      window.scrollTo(0, 0);
      focusHeading();
    }
  } catch (error) {
    if (seq !== renderSeq) return;
    main.innerHTML = page('Estimate', `<h1>Something went wrong</h1><p>${esc(error.message)}</p>`);
  }
}

async function draw(session) {
  if (!session || session.pending || session.role === 'none') return signInView(session);
  if (session.role !== 'customer') return staffGate();
  book = await store.listCustomerPrices();
  viewerId = session.id || '';
  remember(session);
  requests = await store.listRequests();
  if (state.view === 'summary') return summaryView();
  return stepView();
}

function signInView(session) {
  if (session && session.pending) {
    return page('Invitation needed', `<h1>Check your invitation</h1><p>${esc(session.pendingMessage || 'This email isn’t on an invitation yet.')}</p>`);
  }
  const demo = store.getMode() === 'demo' ? `
    <section class="demo-pick" aria-labelledby="demo-heading">
      <h2 id="demo-heading">Preview with example data</h2>
      <p>Supabase isn’t connected, so these are not real accounts. Example prices stay in this browser.</p>
      <div class="stack">
        <button type="button" class="btn p" data-action="demo" data-id="${ID.userBhpd}">Continue as Berwyn Heights Police Department</button>
        <button type="button" class="btn p" data-action="demo" data-id="${ID.userWssc}">Continue as WSSC Water</button>
      </div>
    </section>` : '';
  return page('Get an estimate', `
    <h1>Get an estimate</h1>
    <p>Sign in and we’ll walk through the job. The result is an estimate for It’s Time Graphics to review.</p>
    <form id="magic-form">
      ${alertBox()}
      <label for="magic-email">Email</label>
      <input id="magic-email" name="email" type="email" autocomplete="email" required inputmode="email">
      <button class="btn p" type="submit">Email me a sign-in link</button>
    </form>
    ${demo}
    <p class="help staff-link"><a href="../admin/">Staff sign-in</a></p>`);
}

function staffGate() {
  return page('Get an estimate', `
    <h1>This estimate is for a customer sign-in</h1>
    <p>The price list is edited in the staff area. A customer’s organization decides which prices they see.</p>
    <p><a class="btn p" href="../admin/#/prices">Open the price list</a></p>
    ${store.getMode() === 'demo' ? `<div class="stack">
      <button type="button" class="btn o" data-action="demo" data-id="${ID.userBhpd}">Preview as Berwyn Heights Police Department</button>
      <button type="button" class="btn o" data-action="demo" data-id="${ID.userWssc}">Preview as WSSC Water</button>
    </div>` : ''}`);
}

function exampleNote() {
  if (!book || !book.example) return '';
  return '<p class="example-flag"><strong>Example prices.</strong> Round placeholders for this preview, not the shop price list.</p>';
}

function savedNote() {
  if (!state.lines.length) return '';
  return `<p class="help">${state.lines.length} line${state.lines.length === 1 ? '' : 's'} saved. <button type="button" class="text-btn" data-action="summary">View estimate</button></p>`;
}

function stepView() {
  const step = state.step;
  const service = currentProfile();
  const body = step === 1 ? stepService() : stepForm(step, service);
  return page('Get an estimate', `
    <p class="back"><a href="../">Back to my requests</a></p>
    ${exampleNote()}
    ${stepBars(step, 4)}
    <p class="kicker" id="quote-step">Step ${step} of 4</p>
    ${savedNote()}
    ${body}`);
}

function stepService() {
  const groups = catalogFrom(book.items);
  if (!groups.length) {
    return `<h1>No services yet</h1><p>It’s Time Graphics hasn’t published a price list. Ask them to add one.</p>`;
  }
  const groupButtons = choices('group', groups.map((group) => [group.name, group.name]), state.draft.group);
  const selected = groups.find((group) => group.name === state.draft.group);
  const services = selected ? `<fieldset><legend>Service</legend>${choices('serviceId', selected.services.map((row) => [row.id, row.ask ? `${row.name} — Ask for a price` : row.name, !!row.ask]), state.draft.serviceId)}</fieldset>` : '';
  return `
    <h1>What are we making?</h1>
    <p>Pick a group, then the service. You’ll add the details next. This is an estimate, and It’s Time Graphics reviews it before it becomes a price.</p>
    <div id="group-list"><fieldset><legend>Service group</legend>${groupButtons}</fieldset></div>
    <div id="service-list">${services}</div>`;
}

function stepForm(step, service) {
  if (!service || service.ask) {
    state.step = 1;
    state.draft.serviceId = '';
    state.draft.service = '';
    return stepService();
  }
  const draft = state.draft;
  const profile = service.profile;
  let inner = '';
  let title = service.name;
  let intro = service.note || '';
  if (step === 2) inner = detailsFields(profile, draft);
  if (step === 3) inner = sizeFields(profile, draft);
  if (step === 4) return reviewBlock(service);
  const titles = { 2: 'Tell us about this line', 3: 'Size and quantity' };
  return `
    <h1>${esc(titles[step] || title)}</h1>
    <p class="kicker">${esc(service.group)} · ${esc(title)}</p>
    ${intro && step === 2 ? `<p>${esc(intro)}</p>` : ''}
    <form id="quote-form" data-step="${step}">
      ${alertBox()}
      ${inner}
      <div class="actions">
        <button type="button" class="btn o" data-action="back">Back</button>
        <button class="btn p" type="submit">${step === 3 ? 'Review this line' : 'Continue'}</button>
      </div>
    </form>`;
}

function defaultGarmentId() {
  const row = (book.items || []).find((item) => item && item.active !== false && item.labor_profile === 'garment' && item.name === 'Standard T-shirt');
  return row ? row.id : '';
}

function garmentOptions() {
  return GARMENTS.map((name) => {
    const rows = (book.items || []).filter((item) => item && item.active !== false && item.labor_profile === 'garment' && item.name === name);
    if (rows.length !== 1) return [name, `${name} — Ask for a price`, true];
    return [rows[0].id, name];
  });
}

function transferCostReady(draft) {
  const n = Number(draft.transferCost);
  return Number.isFinite(n) && n >= 0 && n <= 1000000 && String(draft.transferCost || '').trim() !== '';
}

function garmentSourceChoices(draft) {
  const ready = hasPricedTransfer(book.items) || transferCostReady(draft);
  if (!ready && draft.garmentSource === 'customer') draft.garmentSource = 'itg';
  return `${choices('garmentSource', [
    ['itg', 'It’s Time Graphics supplies the garments'],
    ['customer', ready ? 'Customer supplies the garments' : 'Customer supplies the garments — price coming soon / ask us', !ready],
  ], draft.garmentSource)}
  ${ready ? '' : '<p class="help">Price coming soon / ask us. Customer-supplied garments stay off until a transfer price is on the list, or you enter the cost of one print location below.</p>'}
  ${ready ? '' : field('transferCost', 'Transfer cost for one print location, including shipping ($)', numberInput('transferCost', draft.transferCost, 'inputmode="decimal" min="0" max="1000000" step="0.01"'), 'Enter this to unlock customer-supplied garments. It is priced per print location, then multiplied by locations and garments, the same way press is counted.')}`;
}

function detailsFields(profile, draft) {
  const description = field('description', 'Description / placement', `<textarea id="description" name="description" required>${esc(draft.description)}</textarea>`, 'Where it goes, and anything we should know.');
  if (profile === 'numbers') {
    return `${description}
      ${field('numbers', 'Number(s) to apply', `<textarea id="numbers" name="numbers" required>${esc(draft.numbers)}</textarea>`, 'For different numbers, enter one per vehicle, separated by commas. For the same number on several vehicles, enter it once. You’ll set the vehicle count next.')}
      <fieldset><legend>Number height</legend>${choices('heightBand', NUMBER_HEIGHTS, draft.heightBand)}</fieldset>
      <fieldset><legend>Material</legend>${choices('numberMaterial', NUMBER_MATERIALS, draft.numberMaterial)}</fieldset>`;
  }
  if (profile === 'striping') {
    const grade = draft.process === 'print' ? `<fieldset><legend>Printed vinyl grade</legend>${choices('grade', STRIPE_GRADE, draft.grade)}</fieldset>` : '';
    return `${description}
      <fieldset><legend>Production type</legend>${choices('process', STRIPE_PROCESS, draft.process)}</fieldset>
      ${grade}
      <fieldset><legend>Material source</legend>${choices('source', MATERIAL_SOURCE, draft.source)}</fieldset>
      <p class="help">In-stock uses the published square-foot price. Special-order replaces that allowance with the landed purchase cost at the material margin. Customer-supplied material has no price in the source, so that choice cannot be estimated yet.</p>
      <fieldset><legend>Stripe shape / weeding</legend>${choices('weeding', WEEDING, draft.weeding)}</fieldset>
      <p class="help">Ordinary weeding is included in the materials price. Moderate and detailed weeding add extra time in Estimated labor, once per piece, rounded to the nearest quarter hour.</p>
      <fieldset><legend>Artwork / design</legend>${choices('artwork', STRIPE_ARTWORK, draft.artwork)}</fieldset>
      <p class="help">Design is estimated once for this line, not once per strip.</p>
      <fieldset><legend>Masking</legend>${choices('mask', [['yes', 'Application tape / mask included'], ['no', 'No application mask requested']], draft.mask)}</fieldset>`;
  }
  if (profile === 'apparel') {
    if (!draft.garmentId) draft.garmentId = defaultGarmentId();
    return `${description}
      <fieldset><legend>Who supplies the garments?</legend>${garmentSourceChoices(draft)}</fieldset>
      <p class="help">Garments are on the line only when we supply them. Retail starting prices are T-shirt $12, apron $15, and hoodie $35. An entered blank cost is cost ÷ 0.60 for retail and wholesale, which is what the source states. If the front and back are different sizes, add each size as its own line and include the garment on only one of them.</p>
      ${field('garmentId', 'Garment type', selectInput('garmentId', garmentOptions(), draft.garmentId || defaultGarmentId()))}
      <fieldset><legend>Print locations per garment</legend>${choices('printLocations', [['1', '1 — front, back, sleeve, or similar'], ['2', '2 — for example front and back'], ['3', '3 locations'], ['4', '4 locations']], draft.printLocations)}</fieldset>
      <fieldset><legend>Artwork / design</legend>${choices('artwork', ARTWORK, draft.artwork)}</fieldset>`;
  }
  if (profile === 'design') {
    return `${description}
      <fieldset><legend>Design level</legend>${choices('artwork', ARTWORK.filter((row) => row[0] !== 'ready'), draft.artwork === 'ready' ? 'basic' : draft.artwork)}</fieldset>
      <p class="help">Design time is listed under Estimated labor. This line has no materials charge.</p>`;
  }
  if (profile === 'install') {
    return `${description}
      ${field('installHours', 'Hours to estimate', numberInput('installHours', draft.installHours, 'inputmode="decimal" min="0.25" max="1000" step="0.25" required'), 'It’s Time Graphics will review the time before this becomes a price.')}`;
  }
  if (profile === 'sign') {
    const addonOptions = (kind, blank, labels) => [[ '', blank ]].concat(addonChoices(book.items, kind).map((row) => [row.id, (labels.find((item) => item[0] === row.name) || [, row.name])[1]]));
    const finishes = addonOptions('finish', 'Standard included finish', FINISHES);
    const shapes = addonOptions('shape', 'Rectangle / square', SHAPES);
    const edges = addonOptions('edge', 'Hemmed edges', EDGES);
    const stakes = addonOptions('stake', 'No stakes', []);
    const hardware = addonOptions('hardware', 'None', []);
    return `${description}
      <fieldset><legend>Printed sides</legend>${choices('sides', [['single', 'Single-sided'], ['same', 'Double-sided — same artwork — price coming soon / ask us', true], ['different', 'Double-sided — different artwork — price coming soon / ask us', true]], 'single')}</fieldset>
      <p class="help">Double-sided stays off until a multiplier is on the price list. A pole pocket replaces hems and grommets, so those are not charged as well. Poles are separate. Finishes, stakes, and hardware stay off this form until they have a price.</p>
      ${field('finish', 'Surface finish', selectInput('finish', finishes, draft.finish))}
      ${field('shape', 'Shape', selectInput('shape', shapes, draft.shape))}
      ${field('edge', 'Edge finishing', selectInput('edge', edges, draft.edge))}
      ${field('stakeType', 'Yard stakes', selectInput('stakeType', stakes, draft.stakeType), 'You’ll enter the total number of stakes on the next step, not stakes per sign.')}
      <fieldset><legend>Display hardware</legend>
        <p class="help">Choose up to three. Hardware is materials. Installation is estimated at the end.</p>
        ${field('accessory1', 'Accessory 1', selectInput('accessory1', hardware, draft.accessory1))}
        ${field('accessory2', 'Accessory 2', selectInput('accessory2', hardware, draft.accessory2))}
        ${field('accessory3', 'Accessory 3', selectInput('accessory3', hardware, draft.accessory3))}
      </fieldset>
      <fieldset><legend>Artwork / design</legend>${choices('artwork', ARTWORK, draft.artwork)}</fieldset>`;
  }
  if (profile === 'removal') return description;
  return `${description}
    <fieldset><legend>Artwork / design</legend>${choices('artwork', ARTWORK, draft.artwork)}</fieldset>
    <p class="help">Ready-to-produce artwork adds no design time. Other choices add hours once for this line, under Estimated labor.</p>`;
}

function sizeFields(profile, draft) {
  if (profile === 'numbers') {
    return `
      ${field('vehicleCount', 'Vehicle count', numberInput('vehicleCount', draft.vehicleCount, 'inputmode="numeric" min="1" max="10000" step="1" required'), 'Used when you entered one number. If you entered several numbers, we count one vehicle per number.')}
      <fieldset><legend>Number placement</legend>${choices('locations', [['1', 'One location per vehicle'], ['2', 'Both sides — 2 locations per vehicle'], ['3', '3 locations per vehicle'], ['4', '4 locations per vehicle']], draft.locations)}</fieldset>`;
  }
  if (profile === 'design') {
    return `<p>Design is estimated once for this line. Continue to review. The time shows under Estimated labor, not as a materials charge.</p>`;
  }
  if (profile === 'install') {
    return `<p>The hours you entered are the labor estimate. Continue to review. There is no materials charge on this line.</p>`;
  }
  const size = profile === 'item' || profile === 'vehicle' || profile === 'flat' ? '' : `
    <fieldset><legend>Size of one piece</legend>
      <div class="choices">${choices('units', [['in', 'Inches'], ['ft', 'Feet']], draft.units)}</div>
      <div class="pair">
        ${field('width', 'Width', numberInput('width', draft.width, 'inputmode="decimal" min="0.01" max="2400" step="any" required'))}
        ${field('height', 'Height', numberInput('height', draft.height, 'inputmode="decimal" min="0.01" max="2400" step="any" required'))}
      </div>
      <p class="help">${profile === 'striping' ? 'Bounding width and height of one strip. No standard size is assumed.' : profile === 'apparel' ? 'Size of the applied design. The longer side picks the transfer price.' : 'Finished size you want.'}</p>
    </fieldset>`;
  const qtyLabel = profile === 'apparel' ? 'How many garments?'
    : profile === 'vehicle' || profile === 'wrap_partial' || profile === 'wrap_full' ? 'How many vehicles?'
      : profile === 'flat' ? 'How many?'
        : profile === 'striping' ? 'How many strips or pieces?'
          : 'Quantity';
  const qtyHelp = profile === 'striping' ? 'Two side strips means quantity 2. Design is once for this line. Wholesale production has a $50 minimum. No quantity discount is applied.' : '';
  let costs = '';
  if (profile === 'striping' && draft.source === 'special') {
    costs = `<fieldset><legend>Special-order material</legend>
      <p class="help">Enter your cost, not a selling price. Include supplier minimums. Do not include shipping twice. The landed cost replaces the in-stock allowance at a 40% margin (cost ÷ 0.60).</p>
      ${field('materialCost', 'Required material purchase cost ($)', numberInput('materialCost', draft.materialCost, 'inputmode="decimal" min="0" max="1000000" step="0.01" required'))}
      ${field('materialShipping', 'Material shipping ($)', numberInput('materialShipping', draft.materialShipping, 'inputmode="decimal" min="0" max="1000000" step="0.01"'), 'Leave blank if shipping is already in the purchase cost.')}
      ${field('materialNote', 'Material / color / order notes', `<textarea id="materialNote" name="materialNote">${esc(draft.materialNote)}</textarea>`)}
    </fieldset>`;
  }
  if (profile === 'apparel') {
    costs = `<fieldset><legend>Actual costs, if you have them</legend>
      <p class="help">Optional. A blank garment cost replaces the starting price: cost ÷ 0.60 for retail and wholesale. The transfer figure is the cost of one print location, including its shipping. It is marked up the same way, then multiplied by print locations and garments. Press is $6 retail or $5 trade for each of those locations.</p>
      ${draft.garmentSource === 'customer' ? '' : field('blankCost', 'Actual blank garment cost each ($)', numberInput('blankCost', draft.blankCost, 'inputmode="decimal" min="0" max="1000000" step="0.01"'))}
      ${field('transferCost', 'Transfer cost for one print location, including shipping ($)', numberInput('transferCost', draft.transferCost, 'inputmode="decimal" min="0" max="1000000" step="0.01"'))}
    </fieldset>`;
  }
  let extra = '';
  if (profile === 'sign') {
    if (addonChoices(book.items, 'grommet').length === 1) {
      extra = field('holeCount', 'Grommets or holes, total for this line', numberInput('holeCount', draft.holeCount, 'inputmode="numeric" min="0" max="10000" step="1"'), 'Enter the total, or 0 if you don’t need any. Pole pockets replace grommets, so a pole-pocket edge does not add them.');
    }
    if (draft.stakeType) {
      const stake = (book.items || []).find((item) => item.id === draft.stakeType);
      extra += field('stakeQty', `How many ${esc(stake ? stake.name : 'stakes')}?`, numberInput('stakeQty', draft.stakeQty, 'inputmode="numeric" min="1" max="10000" step="1" required'), 'Total for this line, not per sign.');
    }
    ['1', '2', '3'].forEach((n) => {
      if (draft[`accessory${n}`]) {
        const accessory = (book.items || []).find((item) => item.id === draft[`accessory${n}`]);
        extra += field(`accessoryQty${n}`, `How many ${esc(accessory ? accessory.name : 'accessories')}?`, numberInput(`accessoryQty${n}`, draft[`accessoryQty${n}`], 'inputmode="numeric" min="1" max="10000" step="1" required'));
      }
    });
  }
  const itemSized = profile === 'item' || profile === 'vehicle' || profile === 'flat';
  return `${size}
    ${field('quantity', qtyLabel, numberInput('quantity', draft.quantity, 'inputmode="numeric" min="1" max="10000" step="1" required'), qtyHelp)}
    ${itemSized ? '' : ''}
    ${extra}
    ${costs}`;
}

function reviewBlock(service) {
  const built = buildLine(state.draft, book);
  if (built.error) {
    return `
      <h1>Check this line</h1>
      <div class="form-alert" role="alert">${esc(built.error)}</div>
      <div class="actions"><button type="button" class="btn o" data-action="back">Back</button></div>`;
  }
  const line = built.line;
  const hours = (line.labor || []).map((part) => {
    if (part.flat || !(Number(part.hours) > 0)) return `<li>${esc(part.label)} — ${esc(money(part.amount))}</li>`;
    return `<li>${esc(part.label)} — ${esc(part.hours)} h</li>`;
  }).join('');
  return `
    <h1>Review this line</h1>
    <p class="kicker">${esc(service.group)}</p>
    <article class="panel" id="line-review">
      <h2>${esc(line.name)}</h2>
      <p>${esc(line.detail)}</p>
      <p class="line-price">Materials and production <strong id="review-material" data-material="${esc(line.material)}">${esc(money(line.material))}</strong></p>
      <p class="help">This price does not include labor.</p>
      ${(line.notes || []).map((note) => `<p class="help">${esc(note)}</p>`).join('')}
      <div id="review-labor" data-hours="${esc((line.labor || []).reduce((sum, part) => sum + Number(part.hours), 0))}">
        <h3>Estimated labor for this line</h3>
        ${hours ? `<ul>${hours}</ul>` : '<p>No extra labor hours for these choices.</p>'}
        <p class="help">These hours are not in the line price. They are added in Estimated labor at the end.</p>
      </div>
    </article>
    <div class="actions">
      <button type="button" class="btn o" data-action="back">Back</button>
      <button type="button" class="btn o" data-action="add-line" data-next="more">Save line and add another</button>
      <button type="button" class="btn p" data-action="add-line" data-next="summary">Add to estimate</button>
    </div>`;
}

function summaryView() {
  if (!state.lines.length) {
    state.view = 'step';
    state.step = 1;
    return stepView();
  }
  const quote = publicEstimate(state.lines, book);
  quote.heading = false;
  const attachable = requests.filter((row) => row.status === 'awaiting' && row.submitted_by === viewerId);
  const options = attachable.map((row) => `<option value="${esc(row.id)}">${esc(row.reference)} · ${esc(row.area_name)}</option>`).join('');
  const attach = options ? `
    <label for="attach-id">Or attach it to a request you already sent</label>
    <select id="attach-id" name="request_id"><option value="">Choose a request</option>${options}</select>
    <button class="btn o" type="submit" name="mode" value="attach">Attach to that request</button>` : '';
  const remove = state.lines.map((line, index) => {
    return `<li><span>${esc(line.name)}</span> <button type="button" class="text-btn" data-action="remove-line" data-index="${index}">Remove</button></li>`;
  }).join('');
  return page('Your estimate', `
    <p class="back"><button type="button" class="text-btn" data-action="more">Add another service</button></p>
    <h1 id="estimate-heading">Your estimate</h1>
    ${estimateHtml(quote)}
    <h2>Lines in this estimate</h2>
    <ul class="plain-list">${remove}</ul>
    <form id="send-form">
      ${alertBox()}
      <label for="job-note">Note for It’s Time Graphics <span class="req-mark">(optional)</span></label>
      <textarea id="job-note" name="notes" placeholder="Timing, colors, or anything else"></textarea>
      <div class="actions">
        <button class="btn p" type="submit" name="mode" value="new">Send as a new request</button>
        ${attach}
      </div>
      <p class="help">Sending asks It’s Time Graphics to review the estimate. It does not place a paid order.</p>
    </form>`, true);
}

function readForm(form) {
  if (!form) return;
  const draft = state.draft;
  Array.from(form.elements).forEach((el) => {
    if (!el.name || el.type === 'submit') return;
    draft[el.name] = el.value;
  });
  if (draft.artwork === 'ready' && currentProfile() && currentProfile().profile === 'design') draft.artwork = 'basic';
}

function onChange(event) {
  const form = event.target.form;
  if (form && form.id === 'quote-form') {
    readForm(form);
    saveState();
    if (event.target && event.target.name === 'transferCost') {
      focusNext = false;
      render();
    }
  }
}

async function onSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  if (form.id === 'magic-form') {
    const button = form.querySelector('[type="submit"]');
    if (button) button.disabled = true;
    try {
      await store.sendMagicLink(new FormData(form).get('email'));
      showAlert(form, 'Check your email for a sign-in link. Open it on this device.', 'ok');
    } catch (error) {
      showAlert(form, error.message);
    } finally {
      if (button) button.disabled = false;
    }
    return;
  }
  if (form.id === 'quote-form') {
    readForm(form);
    const next = state.step + 1;
    if (next === 4) {
      const built = buildLine(state.draft, book);
      if (built.error) {
        showAlert(form, built.error);
        return;
      }
    }
    state.step = Math.min(4, next);
    saveState();
    focusNext = true;
    await render();
    return;
  }
  if (form.id === 'send-form') {
    const button = event.submitter;
    if (button) button.disabled = true;
    try {
      const mode = button && button.value === 'attach' ? 'attach' : 'new';
      const requestId = mode === 'attach' ? form.elements.request_id.value : '';
      if (mode === 'attach' && !requestId) {
        showAlert(form, 'Choose the request to attach this estimate to.');
        if (button) button.disabled = false;
        return;
      }
      const quote = publicEstimate(state.lines, book);
      if (!state.submitKey) {
        state.submitKey = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID() : `${Date.now()}`;
        saveState();
      }
      const saved = await store.submitEstimate({
        notes: form.elements.notes.value,
        quote,
        request_id: requestId,
        client_key: requestId ? '' : state.submitKey,
      });
      clearDraft();
      location.href = `../#/request/${saved.id}?new=1`;
    } catch (error) {
      showAlert(form, error.message);
      if (button) button.disabled = false;
    }
  }
}

async function onClick(event) {
  const button = event.target.closest('[data-action]');
  if (!button || !document.getElementById('main').contains(button)) return;
  const action = button.dataset.action;
  if (action === 'demo') {
    button.disabled = true;
    try {
      await store.signInDemo(button.dataset.id);
      focusNext = true;
      await render();
    } catch (error) {
      button.disabled = false;
      const form = document.getElementById('magic-form');
      if (form) showAlert(form, error.message);
    }
    return;
  }
  if (action === 'pick') {
    const form = document.getElementById('quote-form');
    if (form) readForm(form);
    const fieldName = button.dataset.field;
    let value = button.dataset.value;
    if (fieldName === 'locations' || fieldName === 'printLocations') value = Number(value);
    state.draft[fieldName] = value;
    if (fieldName === 'group') {
      state.draft.service = '';
      state.draft.serviceId = '';
    }
    if (fieldName === 'serviceId') {
      const picked = currentProfile();
      if (!picked || picked.ask) {
        state.draft.serviceId = '';
        state.draft.service = '';
      } else {
        state.draft.service = picked.name;
        state.step = 2;
        if (picked.profile === 'design') state.draft.artwork = 'basic';
        if (picked.profile === 'apparel' && !state.draft.garmentId) state.draft.garmentId = defaultGarmentId();
        state.draft.sides = 'single';
      }
    }
    if (fieldName === 'garmentId') {
      const row = (book.items || []).find((item) => item.id === value);
      if (row) state.draft.garmentType = row.name;
    }
    if (fieldName === 'stakeType' && value) state.draft.stakeQty = state.draft.stakeQty && Number(state.draft.stakeQty) > 0 ? state.draft.stakeQty : '1';
    saveState();
    focusNext = fieldName === 'serviceId';
    await render();
    return;
  }
  if (action === 'back') {
    const form = document.getElementById('quote-form');
    if (form) readForm(form);
    state.step = Math.max(1, state.step - 1);
    state.view = 'step';
    saveState();
    focusNext = true;
    await render();
    return;
  }
  if (action === 'add-line') {
    const built = buildLine(state.draft, book);
    if (built.error) return;
    built.line.selection = selectionFrom(state.draft);
    state.lines.push(built.line);
    state.draft = blankDraft();
    if (button.dataset.next === 'summary') {
      state.view = 'summary';
    } else {
      state.view = 'step';
      state.step = 1;
    }
    saveState();
    focusNext = true;
    await render();
    return;
  }
  if (action === 'summary') {
    state.view = 'summary';
    saveState();
    focusNext = true;
    await render();
    return;
  }
  if (action === 'more') {
    state.view = 'step';
    state.step = 1;
    saveState();
    focusNext = true;
    await render();
    return;
  }
  if (action === 'remove-line') {
    const index = Number(button.dataset.index);
    state.lines.splice(index, 1);
    if (!state.lines.length) {
      state.view = 'step';
      state.step = 1;
    }
    saveState();
    focusNext = false;
    await render();
  }
}

boot();
