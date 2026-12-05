import * as store from './store.js';
import { ID } from './demo-data.js';
import { estimateHtml } from './quote-calc.js';
import {
  alertBox, areaBlurb, badgeHtml, bindZoom, esc, filesHtml, formatDate, imgTag,
  kindFor, openZoom, parseHash, showAlert, statusMeta, stepBars, stepsFor, summaryHtml,
  timelineHtml, validEmail, focusHeading,
} from './ui.js';

const fileBin = new Map();
let focusNext = true;
let renderSeq = 0;
let flowCache = null;
let pendingSubmitKey = '';

function emptyDraft() {
  return { templateId: '', vehicleId: '', workType: '', values: {}, quantity: '', notes: '', unitNumber: '', details: '' };
}

function loadDraft(kind, areaId) {
  try {
    const raw = sessionStorage.getItem(`itg-draft:${kind}:${areaId}`);
    if (!raw) return emptyDraft();
    const parsed = JSON.parse(raw);
    return { ...emptyDraft(), ...parsed, values: parsed.values || {} };
  } catch (error) {
    return emptyDraft();
  }
}

function saveDraft(kind, areaId, draft) {
  try {
    sessionStorage.setItem(`itg-draft:${kind}:${areaId}`, JSON.stringify(draft));
  } catch (error) {
    /* the request can still be sent in this visit */
  }
}

function clearDraft(kind, areaId) {
  try { sessionStorage.removeItem(`itg-draft:${kind}:${areaId}`); } catch (error) { /* ignore */ }
  fileBin.delete(areaId);
}

function go(hash) {
  if (location.hash === hash) {
    focusNext = true;
    render();
    return;
  }
  location.hash = hash;
}

function setTitle(text) {
  document.title = `${text} | It’s Time Graphics`;
}

function page(title, body, extras) {
  setTitle(title);
  const extra = extras || '';
  return `<div class="wrap narrow">${extra}${body}</div>`;
}

async function boot() {
  bind();
  bindZoom();
  const main = document.getElementById('main');
  try {
    await store.init();
    syncMode();
    await render();
  } catch (error) {
    main.innerHTML = page('Portal', `<h1>Something went wrong</h1><p>${esc(error.message)}</p>`);
  }
  window.addEventListener('hashchange', () => {
    focusNext = true;
    render();
  });
}

function syncMode() {
  const banner = document.getElementById('demo-banner');
  if (banner) banner.hidden = store.getMode() !== 'demo';
  document.body.dataset.mode = store.getMode();
}

function bind() {
  document.getElementById('main').addEventListener('click', onClick);
  document.getElementById('main').addEventListener('submit', onSubmit);
  const out = document.getElementById('nav-out');
  if (out) out.addEventListener('click', onSignOut);
  const reset = document.getElementById('demo-reset');
  if (reset) reset.addEventListener('click', onReset);
}

async function onSignOut() {
  await store.signOut();
  focusNext = true;
  go('#/signin');
}

async function onReset() {
  if (store.getMode() !== 'demo') return;
  if (!confirm('Reset example data on this browser? Requests you added in demo mode will be removed.')) return;
  await store.resetDemo();
  fileBin.clear();
  location.hash = '#/signin';
  location.reload();
}

function syncChrome(session) {
  const signedIn = !!(session && !session.pending && session.role === 'customer');
  const out = document.getElementById('nav-out');
  const dash = document.getElementById('nav-dash');
  if (out) out.hidden = !session;
  if (dash) dash.hidden = !signedIn;
  const quote = document.getElementById('nav-quote');
  if (quote) quote.hidden = !signedIn;
}

async function render() {
  const seq = ++renderSeq;
  const focus = focusNext;
  focusNext = false;
  const main = document.getElementById('main');
  try {
    const session = await store.getSession();
    if (seq !== renderSeq) return;
    syncChrome(session);
    const html = await draw(session, parseHash());
    if (seq !== renderSeq || !html) return;
    main.innerHTML = html;
    afterRender(focus);
  } catch (error) {
    if (seq !== renderSeq) return;
    main.innerHTML = page('Portal', `<h1>Something went wrong</h1><p>${esc(error.message)}</p>`);
  }
}

function afterRender(focus) {
  const drop = document.getElementById('drop');
  const input = document.getElementById('file-input');
  if (drop && input) {
    const areaId = drop.dataset.area;
    const block = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    ['dragenter', 'dragover'].forEach((name) => drop.addEventListener(name, (event) => {
      block(event);
      drop.classList.add('over');
    }));
    ['dragleave', 'drop'].forEach((name) => drop.addEventListener(name, (event) => {
      block(event);
      drop.classList.remove('over');
    }));
    drop.addEventListener('drop', (event) => addFiles(areaId, event.dataTransfer.files));
    input.addEventListener('change', () => {
      addFiles(areaId, input.files);
      input.value = '';
    });
  }
  const search = document.getElementById('fleet-search');
  if (search) {
    search.addEventListener('input', () => {
      const term = search.value.trim().toLowerCase();
      let shown = 0;
      document.querySelectorAll('[data-vehicle]').forEach((button) => {
        const hide = term && !button.dataset.vehicle.includes(term);
        button.classList.toggle('is-hidden', hide);
        if (!hide) shown += 1;
      });
      const empty = document.getElementById('vehicle-empty');
      if (empty) empty.hidden = shown !== 0;
    });
  }
  if (focus) focusHeading();
}

function addFiles(areaId, list) {
  const next = fileBin.get(areaId) || [];
  const form = document.getElementById('step-form');
  for (const file of Array.from(list || [])) {
    if (file.size > 25 * 1024 * 1024) {
      if (form) showAlert(form, 'Each file needs to be 25 MB or smaller.');
      continue;
    }
    if (next.length >= 12) {
      if (form) showAlert(form, 'Attach 12 files or fewer.');
      break;
    }
    if (!next.some((item) => item.name === file.name && item.size === file.size)) next.push(file);
  }
  fileBin.set(areaId, next);
  focusNext = false;
  render();
}

async function draw(session, route) {
  const authProblem = store.consumeAuthError();
  if (!session || session.pending || session.role === 'none') {
    if (route.path !== '/signin') {
      location.replace(`${location.pathname}${location.search}#/signin`);
      return '';
    }
    return signInView(authProblem, session);
  }
  if (session.role === 'admin') return staffView(session);
  if (route.path === '/signin') {
    location.replace(`${location.pathname}${location.search}#/`);
    return '';
  }
  if (route.parts[0] === 'request' && route.parts[1]) return requestView(route.parts[1], route.query.get('new') === '1');
  if (['cards', 'fleet', 'order'].includes(route.parts[0]) && route.parts[1]) {
    return flowView(route.parts[0], route.parts[1], Math.max(1, Number(route.query.get('step')) || 1));
  }
  return dashboardView(session);
}

function signInView(authProblem, session) {
  if (session && session.pending) {
    return page('Invitation needed', `<h1>Check your invitation</h1><p>${esc(session.pendingMessage || 'This email isn’t on an invitation yet.')}</p><p>Ask It’s Time Graphics to invite this address, then use the sign-in link again.</p>`);
  }
  const problem = authProblem ? `<div class="form-alert" role="alert">${esc(authProblem)}</div>` : '';
  const demo = store.getMode() === 'demo' ? `
    <section class="demo-pick" aria-labelledby="demo-heading">
      <h2 id="demo-heading">Preview with example data</h2>
      <p>Supabase isn’t connected, so these are not real accounts. Nothing you do here leaves this browser.</p>
      <div class="stack">
        <button type="button" class="btn p" id="demo-bhpd" data-action="demo" data-id="${ID.userBhpd}">Continue as Berwyn Heights Police Department</button>
        <button type="button" class="btn p" id="demo-wssc" data-action="demo" data-id="${ID.userWssc}">Continue as WSSC Water</button>
      </div>
      <p class="help">Example organizations only.</p>
    </section>` : '';
  return page('Customer sign-in', `
    <h1>Customer sign-in</h1>
    <p>We’ll email you a sign-in link. No password to remember.</p>
    ${problem}
    <form id="magic-form">
      ${alertBox()}
      <label for="magic-email">Email</label>
      <input id="magic-email" name="email" type="email" autocomplete="email" required inputmode="email">
      <button class="btn p" type="submit">Email me a sign-in link</button>
    </form>
    ${demo}
    <p class="help staff-link"><a href="admin/">Staff sign-in</a></p>`);
}

function staffView(session) {
  return page('Staff sign-in', `
    <h1>You’re signed in as staff</h1>
    <p>${esc(session.display_name || 'Staff')} can manage organizations in the staff area. Customer orders are placed from a customer sign-in.</p>
    <p><a class="btn p" href="admin/">Go to the staff area</a></p>`);
}

async function dashboardView(session) {
  const orgs = await store.listOrganizations();
  const org = orgs[0];
  if (!org) {
    return page('My requests', `<h1>No organization yet</h1><p>Your sign-in isn’t tied to an organization. Ask It’s Time Graphics to send an invitation.</p>`);
  }
  const areas = (await store.listProductAreas(org.id, true)).filter((area) => !(area.type === 'other' && /estimate/i.test(area.name)));
  const requests = await store.listRequests();
  const estimateCard = `<article class="area-card"><h3>Get an estimate</h3><p>Tell us the job. Each line is materials and production. Estimated labor is listed at the end, and It’s Time Graphics reviews it before it becomes a price.</p><a class="btn p" href="quote/">Get an estimate</a></article>`;
  const areaCards = areas.map((area) => {
    const kind = kindFor(area);
    return `<article class="area-card"><h3>${esc(area.name)}</h3><p>${esc(areaBlurb(area))}</p><a class="btn p" href="#/${kind}/${area.id}">Start a request</a></article>`;
  }).join('');
  const cards = `<div class="area-grid" id="area-list">${estimateCard}${areaCards}</div>`;
  const list = requests.length ? `<div class="req-list" id="request-list">${requests.map((row) => {
    const detail = [row.template_name || row.vehicle_label || row.work_type, formatDate(row.created_at)].filter(Boolean).join(' · ');
    return `<a class="req" href="#/request/${row.id}" data-status="${esc(statusMeta(row).key)}"><span><span class="req-ref">${esc(row.reference)}</span><span class="req-sub">${esc(row.area_name)}${detail ? ` · ${esc(detail)}` : ''}</span></span>${badgeHtml(row)}</a>`;
  }).join('')}</div>` : '<p>You don’t have any requests yet.</p>';
  const demoLine = store.getMode() === 'demo' ? '<p class="help">Example organization for preview. Not a live account.</p>' : '';
  return page(org.name, `
    <p class="kicker">Signed in as ${esc(session.display_name || session.email)}</p>
    <h1>${esc(org.name)}</h1>
    ${demoLine}
    <h2>What do you need?</h2>
    ${cards}
    <h2>My requests</h2>
    ${list}`);
}

async function flowView(kind, areaId, step) {
  const areas = await store.listProductAreas(null, false);
  const area = areas.find((item) => item.id === areaId);
  if (!area || !area.active) {
    return page('Request', `<h1>That service isn’t available</h1><p><a href="#/">Back to my requests</a></p>`);
  }
  const expected = kindFor(area);
  if (expected !== kind) {
    return page(area.name, `<h1>${esc(area.name)}</h1><p>This service uses a different form.</p><p><a class="btn p" href="#/${expected}/${area.id}">Continue</a></p>`);
  }
  const templates = kind === 'cards' ? await store.listTemplates(area.id, true) : [];
  const vehicles = kind === 'fleet' ? await store.listVehicles(area.organization_id, true) : [];
  const draft = loadDraft(kind, area.id);
  const total = stepsFor(kind);
  const blocked = firstGap(kind, draft, templates);
  if (blocked && step > blocked) {
    location.replace(`${location.pathname}${location.search}#/${kind}/${area.id}?step=${blocked}`);
    return '';
  }
  const current = Math.min(step, total);
  flowCache = { kind, area, templates, vehicles, draft, step: current };
  const body = renderStep(kind, area, templates, vehicles, draft, current, total);
  return page(area.name, `
    <p class="back"><a href="#/">Back to my requests</a></p>
    ${stepBars(current, total)}
    <p class="kicker">Step ${current} of ${total}</p>
    ${body}`);
}

function firstGap(kind, draft, templates) {
  if (kind === 'cards') {
    const template = templates.find((item) => item.id === draft.templateId);
    if (!template) return 1;
    if (fieldError(template, draft.values)) return 2;
    if (quantityError(template, draft.quantity)) return 3;
  }
  if (kind === 'fleet') {
    if (!draft.vehicleId) return 1;
    if (!draft.workType) return 2;
    if (!draft.unitNumber || !draft.details) return 3;
  }
  if (kind === 'order' && !draft.details) return 1;
  return 0;
}

function fieldError(template, values) {
  const data = values || {};
  for (const field of template.fields || []) {
    const value = String(data[field.id] || '').trim();
    if (field.required && !value) return `Add ${field.label}.`;
    if (field.type === 'email' && value && !validEmail(value)) return `Check the email for ${field.label}.`;
  }
  return '';
}

function quantityError(template, quantity) {
  const options = template.quantity_options || [];
  if (!options.length) {
    const qty = Number(quantity);
    if (!qty || qty < 1) return 'Enter how many you need.';
    return '';
  }
  if (!options.map(Number).includes(Number(quantity))) return 'Choose how many.';
  return '';
}

function renderStep(kind, area, templates, vehicles, draft, step, total) {
  if (kind === 'cards') return cardStep(area, templates, draft, step, total);
  if (kind === 'fleet') return fleetStep(area, vehicles, draft, step, total);
  return orderStep(area, draft, step, total);
}

function formOpen(kind, area, step) {
  return `<form id="step-form" data-kind="${esc(kind)}" data-area="${esc(area.id)}" data-step="${step}">${alertBox()}`;
}

function formClose(step) {
  const back = '<button type="button" class="btn o" data-action="back">Back</button>';
  const next = stepLabel(step);
  return `<div class="actions">${back}<button class="btn p" type="submit">${next}</button></div></form>`;
}

function stepLabel(step) {
  const total = flowCache ? stepsFor(flowCache.kind) : step;
  return step >= total ? 'Submit request' : 'Continue';
}

function cardStep(area, templates, draft, step) {
  if (!templates.length) {
    return `<h1>No card versions yet</h1><p>Ask It’s Time Graphics to add approved card versions before you order.</p>`;
  }
  if (step === 1) {
    const versions = templates.map((template) => {
      const on = template.id === draft.templateId;
      return `<article class="version${on ? ' is-selected' : ''}">
        <h2>${esc(template.name)}</h2>
        <div class="faces">
          <div><span class="face-label">Front</span><button type="button" class="zoom-hit" data-action="zoom" data-cap="${esc(template.name)}, front. Example placeholder, not real artwork.">${imgTag(template.front_url, `${template.name} front, example placeholder, not real artwork`)}</button></div>
          <div><span class="face-label">Back</span><button type="button" class="zoom-hit" data-action="zoom" data-cap="${esc(template.name)}, back. Example placeholder, not real artwork.">${imgTag(template.back_url, `${template.name} back, example placeholder, not real artwork`)}</button></div>
        </div>
        <button type="button" class="btn p pick" data-action="pick-template" data-id="${esc(template.id)}" aria-pressed="${on ? 'true' : 'false'}">${on ? `${esc(template.name)} selected` : `Choose ${esc(template.name)}`}</button>
      </article>`;
    }).join('');
    return `<h1>Choose a card</h1>
      <p>Pick one approved version. You can’t change the artwork. Click a picture to enlarge it.</p>
      <div class="versions">${versions}</div>
      ${formOpen('cards', area, 1)}
      <div class="actions"><button type="button" class="btn o" data-action="back">Back</button><button class="btn p" type="submit">Continue</button></div>
      </form>`;
  }
  const template = templates.find((item) => item.id === draft.templateId);
  if (!template) return `<h1>Choose a card</h1><p><a href="#/cards/${area.id}">Go back and choose a version.</a></p>`;
  if (step === 2) {
    const fields = (template.fields || []).map((field) => {
      const value = esc((draft.values || {})[field.id] || '');
      const required = field.required ? 'required' : '';
      const star = field.required ? ' <span class="req-mark">(required)</span>' : '';
      const control = field.type === 'textarea'
        ? `<textarea id="f-${esc(field.id)}" name="f-${esc(field.id)}" data-field="${esc(field.id)}" ${required}>${value}</textarea>`
        : `<input id="f-${esc(field.id)}" name="f-${esc(field.id)}" data-field="${esc(field.id)}" type="${esc(field.type || 'text')}" value="${value}" ${required} autocomplete="${field.type === 'email' ? 'email' : field.type === 'tel' ? 'tel' : 'name'}">`;
      return `<div><label for="f-${esc(field.id)}">${esc(field.label)}${star}</label>${control}</div>`;
    }).join('');
    return `<h1>Your details</h1><p>These words print on ${esc(template.name)}. The design stays as approved.</p>${formOpen('cards', area, 2)}${fields}${formClose(2)}`;
  }
  if (step === 3) {
    const options = template.quantity_options || [];
    const choices = options.length ? `<div class="choices">${options.map((qty) => {
      const checked = Number(draft.quantity) === Number(qty) ? 'checked' : '';
      return `<label class="choice"><input type="radio" name="qty" value="${esc(qty)}" ${checked} required><span>${esc(qty)}</span></label>`;
    }).join('')}</div>` : `<label for="qty-custom">How many?</label><input id="qty-custom" name="qty" type="number" min="1" required value="${esc(draft.quantity || '')}">`;
    return `<h1>How many?</h1><p>Choose a quantity. Add a note if something about this order is unusual.</p>
      ${formOpen('cards', area, 3)}
      <fieldset><legend>Quantity</legend>${choices}</fieldset>
      <label for="notes">Anything we should know? <span class="req-mark">(optional)</span></label>
      <textarea id="notes" name="notes">${esc(draft.notes || '')}</textarea>
      ${formClose(3)}`;
  }
  return reviewCard(area, template, draft);
}

function reviewCard(area, template, draft) {
  const bundle = {
    area_name: area.name,
    area_type: area.type,
    template_name: template.name,
    template,
    values: draft.values,
    quantity: Number(draft.quantity),
    notes: draft.notes,
  };
  return `<h1>Review and send</h1>
    <p>Check the details. You still can’t edit the artwork.</p>
    <div class="faces review-faces">
      <div><span class="face-label">Front</span><button type="button" class="zoom-hit" data-action="zoom" data-cap="${esc(template.name)} front">${imgTag(template.front_url, `${template.name} front`)}</button></div>
      <div><span class="face-label">Back</span><button type="button" class="zoom-hit" data-action="zoom" data-cap="${esc(template.name)} back">${imgTag(template.back_url, `${template.name} back`)}</button></div>
    </div>
    ${summaryHtml(bundle)}
    ${formOpen('cards', area, 4)}
    ${formClose(4)}`;
}

function fleetStep(area, vehicles, draft, step) {
  if (!vehicles.length) {
    return `<h1>No vehicles yet</h1><p>Ask It’s Time Graphics to add your vehicle list before you send a request.</p>`;
  }
  if (step === 1) {
    const rows = vehicles.map((vehicle) => {
      const on = vehicle.id === draft.vehicleId;
      const hay = `${vehicle.label} ${vehicle.vehicle_type || ''} ${vehicle.make_model || ''}`.toLowerCase();
      return `<button type="button" class="choice vehicle" data-action="pick-vehicle" data-id="${esc(vehicle.id)}" data-vehicle="${esc(hay)}" aria-pressed="${on ? 'true' : 'false'}">
        <img src="img/vehicle-example.svg" alt="" width="96" height="42">
        <span><strong>${esc(vehicle.label)}</strong><span class="req-sub">${esc([vehicle.vehicle_type, vehicle.make_model].filter(Boolean).join(' · '))}</span></span>
      </button>`;
    }).join('');
    return `<h1>Which vehicle?</h1>
      <p>Pick the vehicle this request is for. The pictures are placeholders, not your fleet.</p>
      <label for="fleet-search">Search vehicles</label>
      <input id="fleet-search" type="search" placeholder="Search by name or type" autocomplete="off">
      <div class="choices" id="vehicle-list">${rows}</div>
      <p id="vehicle-empty" class="help" hidden>No vehicles match that search.</p>
      ${formOpen('fleet', area, 1)}
      <div class="actions"><button type="button" class="btn o" data-action="back">Back</button><button class="btn p" type="submit">Continue</button></div>
      </form>`;
  }
  if (step === 2) {
    const types = (area.config && area.config.work_types) || [];
    if (!types.length) return `<h1>Work types aren’t set up</h1><p>Ask It’s Time Graphics to add the kinds of fleet work you can request.</p>`;
    const choices = types.map((type) => {
      const checked = draft.workType === type ? 'checked' : '';
      return `<label class="choice"><input type="radio" name="work" value="${esc(type)}" ${checked} required><span>${esc(type)}</span></label>`;
    }).join('');
    return `<h1>What kind of work?</h1>${formOpen('fleet', area, 2)}<fieldset><legend>Work type</legend><div class="choices">${choices}</div></fieldset>${formClose(2)}`;
  }
  if (step === 3) {
    return `<h1>Unit number and details</h1>
      <p>Tell us which unit and what you need done. No prices are shown here.</p>
      ${formOpen('fleet', area, 3)}
      <label for="unit-number">Unit or asset number</label>
      <input id="unit-number" name="unit" required value="${esc(draft.unitNumber || '')}" autocomplete="off">
      <label for="details">Details</label>
      <textarea id="details" name="details" required>${esc(draft.details || '')}</textarea>
      ${formClose(3)}`;
  }
  if (step === 4) {
    const files = fileBin.get(area.id) || [];
    const items = files.length ? `<ul class="file-list">${files.map((file, index) => `<li>${esc(file.name)} <button type="button" class="text-btn" data-action="remove-file" data-index="${index}">Remove</button></li>`).join('')}</ul>` : '<p class="help">No files yet.</p>';
    return `<h1>Photos and files</h1>
      <p>Add photos if you have them. You can send the request without them.</p>
      ${formOpen('fleet', area, 4)}
      <div class="drop" id="drop" data-area="${esc(area.id)}">
        <p>Drag photos here, or choose files.</p>
        <label class="btn o" for="file-input">Choose files</label>
        <input id="file-input" type="file" multiple accept="image/*,.pdf,.heic,.webp">
      </div>
      ${items}
      <p class="help">${store.getMode() === 'demo' ? 'Demo mode keeps the file names only.' : 'Up to 12 files, 25 MB each.'}</p>
      ${formClose(4)}`;
  }
  const vehicle = vehicles.find((item) => item.id === draft.vehicleId);
  const bundle = {
    area_name: area.name,
    area_type: area.type,
    vehicle_label: vehicle ? vehicle.label : '',
    work_type: draft.workType,
    values: { unit_number: draft.unitNumber, details: draft.details },
    notes: draft.details,
  };
  const names = (fileBin.get(area.id) || []).map((file) => file.name);
  const fileLine = names.length ? `<h2>Files</h2><ul class="file-list">${names.map((name) => `<li>${esc(name)}</li>`).join('')}</ul>` : '<p class="help">No files attached.</p>';
  return `<h1>Review and send</h1>${summaryHtml(bundle)}${fileLine}${formOpen('fleet', area, 5)}${formClose(5)}`;
}

function orderStep(area, draft, step) {
  if (step === 1) {
    return `<h1>${esc(area.name)}</h1><p>${esc(areaBlurb(area))}</p>
      ${formOpen('order', area, 1)}
      <label for="details">What do you need?</label>
      <textarea id="details" name="details" required>${esc(draft.details || '')}</textarea>
      ${formClose(1)}`;
  }
  if (step === 2) {
    const files = fileBin.get(area.id) || [];
    const items = files.length ? `<ul class="file-list">${files.map((file, index) => `<li>${esc(file.name)} <button type="button" class="text-btn" data-action="remove-file" data-index="${index}">Remove</button></li>`).join('')}</ul>` : '<p class="help">No files yet.</p>';
    return `<h1>Files</h1><p>Optional. Add anything that helps us see the job.</p>
      ${formOpen('order', area, 2)}
      <div class="drop" id="drop" data-area="${esc(area.id)}">
        <p>Drag files here, or choose them.</p>
        <label class="btn o" for="file-input">Choose files</label>
        <input id="file-input" type="file" multiple accept="image/*,.pdf,.heic,.webp">
      </div>
      ${items}
      ${formClose(2)}`;
  }
  const bundle = { area_name: area.name, area_type: area.type, values: { details: draft.details }, notes: draft.details };
  const names = (fileBin.get(area.id) || []).map((file) => `<li>${esc(file.name)}</li>`).join('');
  return `<h1>Review and send</h1>${summaryHtml(bundle)}${names ? `<h2>Files</h2><ul class="file-list">${names}</ul>` : ''}${formOpen('order', area, 3)}${formClose(3)}`;
}

function captureForm() {
  const form = document.getElementById('step-form');
  if (!form || !flowCache) return null;
  const draft = readStep(form, loadDraft(form.dataset.kind, form.dataset.area));
  saveDraft(form.dataset.kind, form.dataset.area, draft);
  flowCache.draft = draft;
  return draft;
}

function readStep(form, draft) {
  const next = { ...draft, values: { ...(draft.values || {}) } };
  const step = Number(form.dataset.step);
  const kind = form.dataset.kind;
  if (kind === 'cards' && step === 2) {
    next.values = {};
    form.querySelectorAll('[data-field]').forEach((input) => {
      next.values[input.dataset.field] = input.value.trim();
    });
  }
  if (kind === 'cards' && step === 3) {
    const picked = form.querySelector('input[name="qty"]:checked');
    next.quantity = picked ? picked.value : (form.elements.qty ? form.elements.qty.value : '');
    next.notes = form.elements.notes ? form.elements.notes.value.trim() : '';
  }
  if (kind === 'fleet' && step === 2) {
    const picked = form.querySelector('input[name="work"]:checked');
    next.workType = picked ? picked.value : '';
  }
  if (kind === 'fleet' && step === 3) {
    next.unitNumber = form.elements.unit.value.trim();
    next.details = form.elements.details.value.trim();
  }
  if (kind === 'order' && step === 1) next.details = form.elements.details.value.trim();
  return next;
}

function validateCurrent(kind, step, draft) {
  const template = flowCache && flowCache.templates.find((item) => item.id === draft.templateId);
  if (kind === 'cards' && step === 1 && !draft.templateId) return 'Choose a card version.';
  if (kind === 'cards' && step === 2) return template ? fieldError(template, draft.values) : 'Choose a card version.';
  if (kind === 'cards' && step === 3) return template ? quantityError(template, draft.quantity) : 'Choose a card version.';
  if (kind === 'fleet' && step === 1 && !draft.vehicleId) return 'Choose a vehicle.';
  if (kind === 'fleet' && step === 2 && !draft.workType) return 'Choose a kind of work.';
  if (kind === 'fleet' && step === 3 && !draft.unitNumber) return 'Add the unit or asset number.';
  if (kind === 'fleet' && step === 3 && !draft.details) return 'Add the details.';
  if (kind === 'order' && step === 1 && !draft.details) return 'Tell us what you need.';
  return '';
}

async function onSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  if (form.id === 'magic-form') {
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      await store.sendMagicLink(new FormData(form).get('email'));
      showAlert(form, 'Check your email for a sign-in link. Open it on this device.', 'ok');
    } catch (error) {
      showAlert(form, error.message);
    } finally {
      button.disabled = false;
    }
    return;
  }
  if (form.id === 'correction-form') {
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      await store.requestCorrection(form.dataset.id, form.elements.message.value);
      focusNext = true;
      go(`#/request/${form.dataset.id}`);
    } catch (error) {
      showAlert(form, error.message);
      button.disabled = false;
    }
    return;
  }
  if (form.id !== 'step-form') return;
  const draft = captureForm();
  const error = validateCurrent(form.dataset.kind, Number(form.dataset.step), draft);
  if (error) {
    showAlert(form, error);
    return;
  }
  const total = stepsFor(form.dataset.kind);
  if (Number(form.dataset.step) < total) {
    focusNext = true;
    go(`#/${form.dataset.kind}/${form.dataset.area}?step=${Number(form.dataset.step) + 1}`);
    return;
  }
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  button.textContent = 'Sending…';
  try {
    const created = await finishRequest(form.dataset.kind, form.dataset.area, draft);
    clearDraft(form.dataset.kind, form.dataset.area);
    focusNext = true;
    go(`#/request/${created.id}?new=1`);
  } catch (error) {
    showAlert(form, error.message);
    button.disabled = false;
    button.textContent = 'Submit request';
  }
}

async function finishRequest(kind, areaId, draft) {
  const files = fileBin.get(areaId) || [];
  const payload = {
    product_area_id: areaId,
    template_id: draft.templateId || null,
    vehicle_id: draft.vehicleId || null,
    work_type: draft.workType || '',
    values: draft.values || {},
    quantity: draft.quantity || null,
    notes: draft.notes || '',
    files,
  };
  if (kind === 'fleet') {
    payload.values = { unit_number: draft.unitNumber, details: draft.details };
    payload.notes = draft.details;
    payload.quantity = null;
  }
  if (kind === 'order') {
    payload.values = { details: draft.details };
    payload.notes = draft.details;
    payload.quantity = null;
    payload.template_id = null;
    payload.vehicle_id = null;
  }
  if (!pendingSubmitKey) {
    pendingSubmitKey = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID() : `${Date.now()}`;
  }
  payload.client_key = pendingSubmitKey;
  return store.createRequest(payload).then((created) => {
    pendingSubmitKey = '';
    return created;
  });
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
      go('#/');
    } catch (error) {
      button.disabled = false;
      const form = document.getElementById('magic-form');
      if (form) showAlert(form, error.message);
    }
    return;
  }
  if (action === 'zoom') {
    const img = button.querySelector('img');
    if (img) openZoom(img.currentSrc || img.src, img.alt, button.dataset.cap || img.alt);
    return;
  }
  if (action === 'pick-template') {
    if (!flowCache) return;
    const draft = loadDraft('cards', flowCache.area.id);
    draft.templateId = button.dataset.id;
    saveDraft('cards', flowCache.area.id, draft);
    flowCache.draft = draft;
    document.querySelectorAll('[data-action="pick-template"]').forEach((item) => {
      const on = item.dataset.id === draft.templateId;
      item.setAttribute('aria-pressed', on ? 'true' : 'false');
      item.textContent = on ? `${item.closest('.version').querySelector('h2').textContent} selected` : `Choose ${item.closest('.version').querySelector('h2').textContent}`;
      item.closest('.version').classList.toggle('is-selected', on);
    });
    return;
  }
  if (action === 'pick-vehicle') {
    if (!flowCache) return;
    const draft = loadDraft('fleet', flowCache.area.id);
    draft.vehicleId = button.dataset.id;
    saveDraft('fleet', flowCache.area.id, draft);
    flowCache.draft = draft;
    document.querySelectorAll('[data-action="pick-vehicle"]').forEach((item) => {
      item.setAttribute('aria-pressed', item === button ? 'true' : 'false');
    });
    return;
  }
  if (action === 'remove-file') {
    if (!flowCache) return;
    const areaId = flowCache.area.id;
    const files = fileBin.get(areaId) || [];
    files.splice(Number(button.dataset.index), 1);
    fileBin.set(areaId, files);
    focusNext = false;
    render();
    return;
  }
  if (action === 'back') {
    if (!flowCache) {
      go('#/');
      return;
    }
    captureForm();
    const step = flowCache.step;
    focusNext = true;
    if (step <= 1) go('#/');
    else go(`#/${flowCache.kind}/${flowCache.area.id}?step=${step - 1}`);
    return;
  }
  if (action === 'show-correction') {
    const form = document.getElementById('correction-form');
    form.hidden = false;
    document.getElementById('correction-message').focus();
    return;
  }
  if (action === 'approve') {
    if (!confirm('Approve this proof?')) return;
    button.disabled = true;
    try {
      await store.approveRequest(button.dataset.id);
      focusNext = true;
      render();
    } catch (error) {
      button.disabled = false;
      const slot = document.getElementById('detail-alert');
      if (slot) {
        slot.hidden = false;
        slot.textContent = error.message;
      }
    }
  }
}

async function requestView(id, isNew) {
  const bundle = await store.getRequest(id);
  if (!bundle) return page('Request', `<h1>We can’t find that request</h1><p><a href="#/">Back to my requests</a></p>`);
  const meta = statusMeta(bundle, 'customer');
  const notice = isNew ? '<div class="notice" role="status">Request sent. You can follow it on this page.</div>' : '';
  const previews = (bundle.proofs || []).filter((proof) => proof.kind !== 'print');
  const latest = previews[previews.length - 1];
  let proof = '';
  if (latest) {
    const image = isImage(latest) ? `<button type="button" class="zoom-hit proof-hit" data-action="zoom" data-cap="Proof version ${latest.version}">${imgTag(latest.url, `Proof version ${latest.version}`)}</button>` : `<p>${esc(latest.file_name)}</p>`;
    const actions = bundle.status === 'proof_sent' ? `
      <div class="actions">
        <button type="button" class="btn p" id="approve-proof" data-action="approve" data-id="${esc(bundle.id)}">Approve proof</button>
        <button type="button" class="btn o" id="correction-open" data-action="show-correction">Request correction</button>
      </div>
      <form id="correction-form" data-id="${esc(bundle.id)}" hidden>
        ${alertBox()}
        <label for="correction-message">What should change?</label>
        <textarea id="correction-message" name="message" required></textarea>
        <button class="btn p" type="submit">Send correction</button>
      </form>` : '';
    const older = previews.slice(0, -1).map((proofItem) => `<li>Version ${esc(proofItem.version)} · ${esc(formatDate(proofItem.uploaded_at))}</li>`).join('');
    proof = `<section class="panel"><h2>${bundle.status === 'proof_sent' ? 'Proof to review' : 'Latest proof'}</h2><p class="help">Version ${esc(latest.version)}${latest.note ? ` · ${esc(latest.note)}` : ''}</p>${image}${actions}${older ? `<h3>Earlier proofs</h3><ul class="file-list">${older}</ul>` : ''}</section>`;
  }
  const correction = (bundle.events || []).filter((event) => event.event_type === 'correction_requested').pop();
  const correctionNote = bundle.correction_requested && correction ? `<div class="notice">${esc(correction.message)}</div>` : '';
  return page(bundle.reference, `
    <p class="back"><a href="#/">Back to my requests</a></p>
    ${notice}
    <div id="detail-alert" class="form-alert" tabindex="-1" hidden></div>
    <p class="kicker">${esc(bundle.area_name)}</p>
    <h1>Request ${esc(bundle.reference)}</h1>
    <p>${badgeHtml(bundle)}</p>
    <p>${esc(meta.sentence)}</p>
    ${correctionNote}
    ${proof}
    <h2>What you sent</h2>
    ${summaryHtml(bundle)}
    ${bundle.quote ? estimateHtml(bundle.quote) : ''}
    <h2>Files</h2>
    ${filesHtml(bundle.files)}
    <h2>Activity</h2>
    ${timelineHtml(bundle.events)}`);
}

function isImage(proof) {
  const path = String(proof.url || proof.file_path || '').toLowerCase();
  return path.startsWith('data:image/') || /\.(svg|png|jpe?g|gif|webp)(\?|$)/.test(path);
}

boot();
