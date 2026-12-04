import * as store from './store.js';
import { CARD_FIELDS, ID, WORK_TYPES } from './demo-data.js';
import { deletePriceItem, handlePriceForm, pricesView } from './admin-prices.js';
import { bookFromRows, checkedEstimateHtml, estimateHtml } from './quote-calc.js';
import {
  alertBox, badgeHtml, bindZoom, esc, filesHtml, formatDate, formatWhen, imgTag,
  isImageRef, openZoom, parseHash, showAlert, statusMeta, summaryHtml, timelineHtml, typeLabel, focusHeading,
} from './ui.js';

let focusNext = true;
let renderSeq = 0;
let flash = '';
let fieldState = [];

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

function frame(title, body, wide) {
  setTitle(title);
  const note = flash ? `<div class="notice" role="status">${esc(flash)}</div>` : '';
  flash = '';
  return `<div class="wrap${wide ? ' wide' : ' narrow'}">${note}${body}</div>`;
}

async function boot() {
  bind();
  bindZoom();
  try {
    await store.init();
    syncMode();
    await render();
  } catch (error) {
    document.getElementById('main').innerHTML = frame('Staff', `<h1>Something went wrong</h1><p>${esc(error.message)}</p>`);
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
  const main = document.getElementById('main');
  main.addEventListener('click', onClick);
  main.addEventListener('submit', onSubmit);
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
  if (!confirm('Reset example data on this browser? Changes you made in demo mode will be removed.')) return;
  await store.resetDemo();
  location.hash = '#/signin';
  location.reload();
}

function syncChrome(session, route) {
  const admin = !!(session && session.role === 'admin');
  const out = document.getElementById('nav-out');
  if (out) out.hidden = !session;
  const nav = document.getElementById('subnav');
  if (!nav) return;
  nav.hidden = !admin;
  const key = !route.parts[0] || route.parts[0] === 'request' ? 'requests' : route.parts[0];
  nav.querySelectorAll('a').forEach((link) => {
    if (link.dataset.nav === key) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

async function render() {
  const seq = ++renderSeq;
  const focus = focusNext;
  focusNext = false;
  const main = document.getElementById('main');
  try {
    const session = await store.getSession();
    const route = parseHash();
    if (seq !== renderSeq) return;
    syncChrome(session, route);
    const html = await draw(session, route);
    if (seq !== renderSeq || !html) return;
    main.innerHTML = html;
    afterRender(focus);
  } catch (error) {
    if (seq !== renderSeq) return;
    main.innerHTML = frame('Staff', `<h1>Something went wrong</h1><p>${esc(error.message)}</p>`);
  }
}

function afterRender(focus) {
  const filters = document.getElementById('filters');
  if (filters) {
    filters.querySelectorAll('select').forEach((select) => {
      select.addEventListener('change', () => {
        const params = new URLSearchParams();
        const org = document.getElementById('f-org').value;
        const area = document.getElementById('f-area').value;
        const status = document.getElementById('f-status').value;
        if (org) params.set('org', org);
        if (select.id !== 'f-org' && area) params.set('area', area);
        if (status) params.set('status', status);
        focusNext = false;
        go(`#/${params.toString() ? `?${params}` : ''}`);
      });
    });
  }
  const search = document.getElementById('f-q');
  if (search) {
    search.addEventListener('input', () => {
      const term = search.value.trim().toLowerCase();
      let shown = 0;
      document.querySelectorAll('#req-table tbody tr').forEach((row) => {
        const hide = term && !(row.dataset.search || '').includes(term);
        row.classList.toggle('is-hidden', hide);
        if (!hide) shown += 1;
      });
      const empty = document.getElementById('filter-empty');
      if (empty) empty.hidden = shown !== 0;
      const count = document.getElementById('req-count');
      if (count) count.textContent = `${shown} request${shown === 1 ? '' : 's'}`;
    });
  }
  if (focus) focusHeading();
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
  if (session.role !== 'admin') {
    return frame('Staff', `<h1>This area is for It’s Time Graphics staff</h1><p>You’re signed in as a customer.</p><p><a class="btn p" href="../">Go to my requests</a></p>`);
  }
  if (route.path === '/signin') {
    location.replace(`${location.pathname}${location.search}#/`);
    return '';
  }
  if (route.parts[0] === 'request' && route.parts[1]) return requestView(route.parts[1]);
  if (route.parts[0] === 'orgs') return orgsView(route);
  if (route.parts[0] === 'areas') return areasView(route);
  if (route.parts[0] === 'templates') return templatesView(route);
  if (route.parts[0] === 'vehicles') return vehiclesView(route);
  if (route.parts[0] === 'invites') return invitesView();
  if (route.parts[0] === 'prices') return frame('Price list', await pricesView(route), true);
  return requestsView(route, session);
}

function signInView(authProblem, session) {
  if (session && session.pending) {
    return frame('Invitation needed', `<h1>Check your invitation</h1><p>${esc(session.pendingMessage || 'This email isn’t on an invitation yet.')}</p>`);
  }
  const problem = authProblem ? `<div class="form-alert" role="alert">${esc(authProblem)}</div>` : '';
  const demo = store.getMode() === 'demo' ? `
    <section class="demo-pick" aria-labelledby="demo-heading">
      <h2 id="demo-heading">Preview as the owner</h2>
      <p>Supabase isn’t connected. This opens example data stored in this browser.</p>
      <button type="button" class="btn p" id="demo-admin" data-action="demo" data-id="${ID.userAdmin}">Continue as demo owner</button>
      <p class="help">Example staff sign-in for Daniel. Not a real account.</p>
    </section>` : '';
  return frame('Staff sign-in', `
    <h1>Staff sign-in</h1>
    <p>We’ll email you a sign-in link. No password to remember.</p>
    ${problem}
    <form id="magic-form">
      ${alertBox()}
      <label for="magic-email">Email</label>
      <input id="magic-email" name="email" type="email" autocomplete="email" required>
      <button class="btn p" type="submit">Email me a sign-in link</button>
    </form>
    ${demo}
    <p class="help staff-link"><a href="../">Customer sign-in</a></p>`);
}

async function requestsView(route, session) {
  const orgId = route.query.get('org') || '';
  const areaId = route.query.get('area') || '';
  const status = route.query.get('status') || '';
  const [orgs, areas, requests] = await Promise.all([
    store.listOrganizations(),
    store.listProductAreas(orgId || null, false),
    store.listRequests({ organization_id: orgId, product_area_id: areaId, status }),
  ]);
  const orgOptions = [`<option value="">All organizations</option>`].concat(orgs.map((org) => {
    return `<option value="${esc(org.id)}"${org.id === orgId ? ' selected' : ''}>${esc(org.name)}</option>`;
  })).join('');
  const areaOptions = [`<option value="">All product areas</option>`].concat(areas.map((area) => {
    return `<option value="${esc(area.id)}"${area.id === areaId ? ' selected' : ''}>${esc(area.name)}</option>`;
  })).join('');
  const statuses = [
    ['', 'All statuses'],
    ['awaiting', 'Awaiting'],
    ['proof_sent', 'Proof sent'],
    ['approved', 'Approved'],
    ['completed', 'Completed'],
    ['correction_requested', 'Correction requested'],
  ];
  const statusOptions = statuses.map(([value, label]) => `<option value="${value}"${value === status ? ' selected' : ''}>${label}</option>`).join('');
  const rows = requests.map((row) => {
    const hay = [row.reference, row.org_name, row.area_name, row.template_name, row.vehicle_label, row.work_type, row.notes, JSON.stringify(row.values || {})].join(' ').toLowerCase();
    return `<tr data-search="${esc(hay)}">
      <td data-label="Request"><a href="#/request/${esc(row.id)}">${esc(row.reference)}</a><span class="req-sub">${esc(formatDate(row.updated_at || row.created_at))}</span></td>
      <td data-label="Organization">${esc(row.org_name)}</td>
      <td data-label="Product area">${esc(row.area_name)}</td>
      <td data-label="Status">${badgeHtml(row)}</td>
    </tr>`;
  }).join('');
  return frame('Requests', `
    <p class="kicker">Signed in as ${esc(session.display_name || session.email)}</p>
    <h1>Requests</h1>
    <p>Every customer request. Open one to send a proof or mark it done.</p>
    <form id="filters" class="filters">
      <div><label for="f-org">Organization</label><select id="f-org">${orgOptions}</select></div>
      <div><label for="f-area">Product area</label><select id="f-area">${areaOptions}</select></div>
      <div><label for="f-status">Status</label><select id="f-status">${statusOptions}</select></div>
      <div><label for="f-q">Search</label><input id="f-q" type="search" placeholder="Number or vehicle" autocomplete="off"></div>
    </form>
    <p id="req-count" class="help">${requests.length} request${requests.length === 1 ? '' : 's'}</p>
    <div class="table-wrap">
      <table class="reqs" id="req-table">
        <thead><tr><th>Request</th><th>Organization</th><th>Product area</th><th>Status</th></tr></thead>
        <tbody>${rows || ''}</tbody>
      </table>
    </div>
    <p id="filter-empty" class="help"${requests.length ? ' hidden' : ''}>No requests match those filters.</p>`, true);
}

async function requestView(id) {
  const bundle = await store.getRequest(id);
  if (!bundle) return frame('Request', `<h1>We can’t find that request</h1><p><a href="#/">Back to requests</a></p>`);
  const meta = statusMeta(bundle, 'admin');
  const previews = (bundle.proofs || []).filter((proof) => proof.kind !== 'print');
  const prints = (bundle.proofs || []).filter((proof) => proof.kind === 'print');
  const latest = previews[previews.length - 1];
  const proofBlock = latest ? `<section class="panel"><h2>Latest proof</h2><p class="help">Version ${esc(latest.version)} · ${esc(formatWhen(latest.uploaded_at))}</p>${proofFigure(latest)}</section>` : '';
  const printBlock = prints.length ? `<section class="panel"><h2>Print files</h2><p class="help">Customers cannot see these.</p>${filesHtml(prints.map((file) => ({ ...file, storage_path: file.file_path, url: file.url })))}</section>` : '';
  const done = bundle.status === 'completed';
  const upload = done ? '<p>This request is completed, so new proofs stay off.</p>' : `
    <form id="proof-form" class="panel" data-id="${esc(bundle.id)}">
      <h2>Upload proof</h2>
      ${alertBox()}
      <label for="proof-file">Proof file</label>
      <input id="proof-file" name="proof" type="file" accept="image/*,.pdf" required>
      <label class="check" for="proof-print"><input id="proof-print" name="print" type="checkbox"> This is a print file. Customers cannot see it.</label>
      <p class="help">Leave this unchecked for a proof the customer can approve. A print file does not change the status.</p>
      <label for="proof-note">Note <span class="req-mark">(optional)</span></label>
      <textarea id="proof-note" name="note"></textarea>
      <button class="btn p" type="submit">Upload proof</button>
    </form>`;
  const complete = done ? '' : `<form id="complete-form" class="panel" data-id="${esc(bundle.id)}"><h2>Finish</h2>${alertBox()}<p>Mark the request completed when the work is done.</p><button class="btn p" type="submit">Mark completed</button></form>`;
  return frame(bundle.reference, `
    <p class="back"><a href="#/">Back to requests</a></p>
    <p class="kicker">${esc(bundle.org_name)} · ${esc(bundle.area_name)}</p>
    <h1>Request ${esc(bundle.reference)}</h1>
    <p>${badgeHtml(bundle)}</p>
    <p>${esc(meta.sentence)}</p>
    <div class="detail-grid">
      <div>
        ${proofBlock}
        <h2>What they sent</h2>
        ${summaryHtml(bundle)}
        <h2>Uploads</h2>
        ${filesHtml(bundle.files)}
        ${printBlock}
        <h2>Activity</h2>
        ${timelineHtml(bundle.events)}
      </div>
      <div class="side-panel">
        ${upload}
        ${complete}
        <form id="note-form" class="panel" data-id="${esc(bundle.id)}">
          <h2>Staff note</h2>
          ${alertBox()}
          <label for="staff-note">Note</label>
          <textarea id="staff-note" name="note" required></textarea>
          <p class="help">Only staff can see this note.</p>
          <button class="btn o" type="submit">Save note</button>
        </form>
        <aside class="panel quote-panel">
          <h2>Customer estimate</h2>
          ${bundle.quote ? await staffQuoteHtml(bundle) : '<p>No estimate yet. When the customer sends one from Get an estimate, it shows here for review.</p>'}
        </aside>
      </div>
    </div>`, true);
}

async function staffQuoteHtml(bundle) {
  try {
    const [items, settings, orgs] = await Promise.all([
      store.listPriceItems(),
      store.getPricingSettings(),
      store.listOrganizations(),
    ]);
    const org = orgs.find((row) => row.id === bundle.organization_id);
    const tier = org && org.price_tier === 'wholesale' ? 'wholesale' : 'retail';
    const book = bookFromRows(items, {
      ...settings,
      example: store.getMode() === 'demo' || settings.example,
    }, tier);
    return checkedEstimateHtml(bundle.quote, book);
  } catch (error) {
    return `<div class="form-alert" role="alert">${esc(error.message)}</div>${estimateHtml(bundle.quote)}`;
  }
}

function proofFigure(proof) {
  if (proof.url && isImageRef(proof.url)) {
    return `<button type="button" class="zoom-hit proof-hit" data-action="zoom" data-cap="Proof version ${esc(proof.version)}">${imgTag(proof.url, `Proof version ${proof.version}`)}</button>`;
  }
  return `<p>${esc(proof.file_name)}</p>`;
}

function orgOptions(orgs, selected) {
  return [`<option value="">Choose an organization</option>`].concat(orgs.map((org) => {
    return `<option value="${esc(org.id)}"${org.id === selected ? ' selected' : ''}>${esc(org.name)}</option>`;
  })).join('');
}

async function orgsView(route) {
  const orgs = await store.listOrganizations();
  const editing = orgs.find((org) => org.id === route.query.get('id')) || null;
  const rows = orgs.map((org) => `<li><a href="#/orgs?id=${esc(org.id)}">${esc(org.name)}</a>${org.notes ? `<span class="req-sub">${esc(org.notes)}</span>` : ''}</li>`).join('');
  return frame('Organizations', `
    <h1>${editing ? 'Edit organization' : 'Organizations'}</h1>
    <p>Add a customer here. Their product areas, vehicles, and requests hang off this name. No code change.</p>
    <form id="org-form" data-id="${editing ? esc(editing.id) : ''}">
      ${alertBox()}
      <label for="org-name">Name</label>
      <input id="org-name" name="org_name" required value="${esc(editing ? editing.name : '')}">
      <label for="org-notes">Notes <span class="req-mark">(optional, staff only)</span></label>
      <textarea id="org-notes" name="notes">${esc(editing ? editing.notes || '' : '')}</textarea>
      <label for="org-tier">Price tier</label>
      <select id="org-tier" name="price_tier">
        <option value="retail"${!editing || editing.price_tier !== 'wholesale' ? ' selected' : ''}>Retail</option>
        <option value="wholesale"${editing && editing.price_tier === 'wholesale' ? ' selected' : ''}>Wholesale / trade</option>
      </select>
      <p class="help">The customer cannot change this. Their estimates use only this tier.</p>
      <div class="actions"><button class="btn p" type="submit">${editing ? 'Save changes' : 'Add organization'}</button>${editing ? '<a class="btn o" href="#/orgs">Add another</a>' : ''}</div>
    </form>
    <h2>Current organizations</h2>
    <ul class="plain-list">${rows || '<li>None yet.</li>'}</ul>`);
}

async function areasView(route) {
  const orgs = await store.listOrganizations();
  const areas = await store.listProductAreas(null, false);
  const editing = areas.find((area) => area.id === route.query.get('id')) || null;
  const work = editing && editing.config && editing.config.work_types ? editing.config.work_types.join('\n') : WORK_TYPES.join('\n');
  const rows = areas.map((area) => {
    const org = orgs.find((item) => item.id === area.organization_id);
    return `<li><a href="#/areas?id=${esc(area.id)}">${esc(area.name)}</a><span class="req-sub">${esc(org ? org.name : '')} · ${esc(typeLabel(area.type))}${area.active ? '' : ' · Hidden'}</span></li>`;
  }).join('');
  return frame('Product areas', `
    <h1>${editing ? 'Edit product area' : 'Product areas'}</h1>
    <p>A product area is one kind of order for one organization, such as business cards or fleet graphics.</p>
    <form id="area-form" data-id="${editing ? esc(editing.id) : ''}">
      ${alertBox()}
      <label for="area-org">Organization</label>
      <select id="area-org" name="organization_id" required>${orgOptions(orgs, editing ? editing.organization_id : '')}</select>
      <label for="area-name">Name</label>
      <input id="area-name" name="area_name" required value="${esc(editing ? editing.name : '')}">
      <label for="area-type">Type</label>
      <select id="area-type" name="type">
        ${['business_cards', 'fleet_graphics', 'other'].map((type) => `<option value="${type}"${editing && editing.type === type ? ' selected' : ''}>${esc(typeLabel(type))}</option>`).join('')}
      </select>
      <p class="help">Business cards use approved versions. Fleet graphics use the vehicle list. Other is a short form you can reuse.</p>
      <label for="area-work">Fleet work types <span class="req-mark">(one per line)</span></label>
      <textarea id="area-work" name="work_types">${esc(work)}</textarea>
      <label for="area-blurb">Short description <span class="req-mark">(optional)</span></label>
      <input id="area-blurb" name="blurb" value="${esc(editing && editing.config ? editing.config.blurb || '' : '')}">
      <label for="area-sort">Sort order</label>
      <input id="area-sort" name="sort_order" type="number" value="${esc(editing ? editing.sort_order : areas.length + 1)}">
      <label class="check" for="area-active"><input id="area-active" name="active" type="checkbox"${!editing || editing.active ? ' checked' : ''}> Show this to the customer</label>
      <div class="actions"><button class="btn p" type="submit">${editing ? 'Save changes' : 'Add product area'}</button>${editing ? '<a class="btn o" href="#/areas">Add another</a>' : ''}</div>
    </form>
    <h2>Current product areas</h2>
    <ul class="plain-list">${rows || '<li>None yet.</li>'}</ul>`);
}

function fieldListHtml(fields) {
  if (!fields.length) return '<li class="help">No fields yet.</li>';
  return fields.map((field, index) => `<li class="field-row" data-id="${esc(field.id || '')}">
    <label>Label <input class="f-label" value="${esc(field.label || '')}" aria-label="Field label ${index + 1}"></label>
    <label>Type <select class="f-type" aria-label="Field type ${index + 1}">
      ${['text', 'email', 'tel', 'textarea'].map((type) => `<option value="${type}"${field.type === type ? ' selected' : ''}>${type === 'text' ? 'Short text' : type === 'textarea' ? 'Long text' : type === 'tel' ? 'Phone' : 'Email'}</option>`).join('')}
    </select></label>
    <label class="check"><input class="f-req" type="checkbox"${field.required ? ' checked' : ''}> Required</label>
    <button type="button" class="text-btn" data-action="field-up" data-index="${index}">Move up</button>
    <button type="button" class="text-btn" data-action="field-down" data-index="${index}">Move down</button>
    <button type="button" class="text-btn" data-action="field-remove" data-index="${index}">Remove</button>
  </li>`).join('');
}

function snapshotFields() {
  const list = document.getElementById('field-list');
  if (!list) return fieldState;
  fieldState = [...list.querySelectorAll('.field-row')].map((row) => ({
    id: row.dataset.id || '',
    label: row.querySelector('.f-label').value.trim(),
    type: row.querySelector('.f-type').value,
    required: row.querySelector('.f-req').checked,
  }));
  return fieldState;
}

function paintFields() {
  const list = document.getElementById('field-list');
  if (list) list.innerHTML = fieldListHtml(fieldState);
}

async function templatesView(route) {
  const areas = await store.listProductAreas(null, false);
  const editingId = route.query.get('id') || '';
  let editing = null;
  for (const area of areas) {
    const rows = await store.listTemplates(area.id, false);
    const found = rows.find((row) => row.id === editingId);
    if (found) editing = found;
  }
  fieldState = editing && editing.fields ? editing.fields.map((field) => ({ ...field })) : [];
  const cards = areas.filter((area) => area.type === 'business_cards');
  const options = areas.map((area) => `<option value="${esc(area.id)}"${editing && editing.product_area_id === area.id ? ' selected' : ''}>${esc(area.name)} · ${esc(typeLabel(area.type))}</option>`).join('');
  const list = [];
  for (const area of areas) {
    const rows = await store.listTemplates(area.id, false);
    rows.forEach((row) => list.push(`<li><a href="#/templates?id=${esc(row.id)}">${esc(row.name)}</a><span class="req-sub">${esc(area.name)}${row.active ? '' : ' · Hidden'}</span></li>`));
  }
  const imageNote = editing && String(editing.front_image || '').startsWith('data:') ? '<p class="help">A front image is already saved in this browser.</p>' : '';
  const backNote = editing && String(editing.back_image || '').startsWith('data:') ? '<p class="help">A back image is already saved in this browser.</p>' : '';
  return frame('Templates', `
    <h1>${editing ? 'Edit template' : 'Templates'}</h1>
    <p>A template is one approved version. The field list becomes the customer’s form. They still can’t edit the artwork.</p>
    <form id="template-form" data-id="${editing ? esc(editing.id) : ''}">
      ${alertBox()}
      <label for="tpl-area">Product area</label>
      <select id="tpl-area" name="product_area_id" required><option value="">Choose a product area</option>${options}</select>
      <label for="tpl-name">Name</label>
      <input id="tpl-name" name="tpl_name" required value="${esc(editing ? editing.name : '')}">
      <label for="front-path">Front image path</label>
      <input id="front-path" name="front_path" value="${esc(editing && !String(editing.front_image || '').startsWith('data:') ? editing.front_image || '' : '')}" placeholder="img/card-a-front.svg">
      ${imageNote}
      <label for="front-file">Or upload a front image</label>
      <input id="front-file" name="front_file" type="file" accept="image/*">
      <label for="back-path">Back image path</label>
      <input id="back-path" name="back_path" value="${esc(editing && !String(editing.back_image || '').startsWith('data:') ? editing.back_image || '' : '')}" placeholder="img/card-a-back.svg">
      ${backNote}
      <label for="back-file">Or upload a back image</label>
      <input id="back-file" name="back_file" type="file" accept="image/*">
      <p class="help">Leave a path blank to keep the current image. Uploaded pictures stay with this portal. Use placeholder art until a real approved card is ready.</p>
      <label for="qty">Quantity options</label>
      <input id="qty" name="quantity_options" value="${esc((editing && editing.quantity_options ? editing.quantity_options : [250, 500, 1000]).join(', '))}">
      <p class="help">Comma-separated numbers, such as 250, 500, 1000.</p>
      <label for="tpl-sort">Sort order</label>
      <input id="tpl-sort" name="sort_order" type="number" value="${esc(editing ? editing.sort_order : 1)}">
      <label class="check" for="tpl-active"><input id="tpl-active" name="active" type="checkbox"${!editing || editing.active ? ' checked' : ''}> Show this version to the customer</label>
      <h2>Fields</h2>
      <ul class="field-editor" id="field-list">${fieldListHtml(fieldState)}</ul>
      <div class="actions">
        <button type="button" class="btn o" data-action="add-field">Add a field</button>
        ${cards.length ? '<button type="button" class="btn o" data-action="usual-fields">Add the usual card fields</button>' : ''}
      </div>
      <div class="actions"><button class="btn p" type="submit">${editing ? 'Save changes' : 'Add template'}</button>${editing ? '<a class="btn o" href="#/templates">Add another</a>' : ''}</div>
    </form>
    <h2>Current templates</h2>
    <ul class="plain-list">${list.join('') || '<li>None yet.</li>'}</ul>`);
}

async function vehiclesView(route) {
  const orgs = await store.listOrganizations();
  const selectedOrg = route.query.get('org') || (orgs[0] && orgs[0].id) || '';
  const vehicles = selectedOrg ? await store.listVehicles(selectedOrg, false) : [];
  const editing = vehicles.find((vehicle) => vehicle.id === route.query.get('id')) || null;
  const rows = vehicles.map((vehicle) => `<li><a href="#/vehicles?org=${esc(selectedOrg)}&id=${esc(vehicle.id)}">${esc(vehicle.label)}</a><span class="req-sub">${esc([vehicle.vehicle_type, vehicle.make_model].filter(Boolean).join(' · '))}${vehicle.active ? '' : ' · Hidden'}</span></li>`).join('');
  return frame('Vehicles', `
    <h1>Vehicles</h1>
    <p>Customers pick from this list when they ask for fleet graphics. Uncheck “Active” to hide a vehicle from new requests.</p>
    <form id="vehicle-org" class="inline-form">
      <label for="veh-org">Organization</label>
      <select id="veh-org" name="organization_id">${orgs.map((org) => `<option value="${esc(org.id)}"${org.id === selectedOrg ? ' selected' : ''}>${esc(org.name)}</option>`).join('')}</select>
    </form>
    <form id="vehicle-form" data-id="${editing ? esc(editing.id) : ''}">
      ${alertBox()}
      <h2>${editing ? 'Edit vehicle' : 'Add a vehicle'}</h2>
      <label for="veh-label">Label</label>
      <input id="veh-label" name="label" required value="${esc(editing ? editing.label : '')}" placeholder="Example – Ford F-250 pickup">
      <label for="veh-type">Type</label>
      <input id="veh-type" name="vehicle_type" value="${esc(editing ? editing.vehicle_type || '' : '')}">
      <label for="veh-make">Make and model</label>
      <input id="veh-make" name="make_model" value="${esc(editing ? editing.make_model || '' : '')}">
      <label for="veh-notes">Notes</label>
      <textarea id="veh-notes" name="notes">${esc(editing ? editing.notes || '' : '')}</textarea>
      <label class="check" for="veh-active"><input id="veh-active" name="active" type="checkbox"${!editing || editing.active ? ' checked' : ''}> Active</label>
      <button class="btn p" type="submit">${editing ? 'Save vehicle' : 'Add vehicle'}</button>
    </form>
    <form id="csv-form">
      <h2>Paste a list</h2>
      ${alertBox()}
      <label for="csv">CSV</label>
      <textarea id="csv" name="csv" placeholder="label,type,make_model,notes"></textarea>
      <p class="help">One vehicle per line. A header row is optional. This adds rows. It does not erase the current list.</p>
      <button class="btn o" type="submit">Add these vehicles</button>
    </form>
    <h2>Current list</h2>
    <ul class="plain-list">${rows || '<li>No vehicles for this organization.</li>'}</ul>`);
}

async function invitesView() {
  const [orgs, invites, people] = await Promise.all([
    store.listOrganizations(),
    store.listInvites(),
    store.listProfiles(),
  ]);
  const inviteRows = invites.map((invite) => `<li>${esc(invite.email)} <span class="req-sub">${esc(invite.role)}${invite.org_name ? ` · ${esc(invite.org_name)}` : ''}${invite.accepted_at ? ' · Accepted' : ' · Not accepted yet'}</span></li>`).join('');
  const peopleRows = people.map((person) => `<li>${esc(person.display_name || person.email)} <span class="req-sub">${esc(person.email)} · ${esc(person.role)}${person.org_name ? ` · ${esc(person.org_name)}` : ''}</span></li>`).join('');
  const demo = store.getMode() === 'demo' ? '<p class="help">Demo mode saves the invitation in this browser. Email starts working after Supabase is connected.</p>' : '<p class="help">Saving also emails a sign-in link when Supabase email is turned on.</p>';
  return frame('Invitations', `
    <h1>Invitations</h1>
    <p>Invite a person by email. Customers only see the organization you pick. Staff can see every organization.</p>
    ${demo}
    <form id="invite-form">
      ${alertBox()}
      <label for="invite-email">Email</label>
      <input id="invite-email" name="email" type="email" required autocomplete="off">
      <label for="invite-role">Role</label>
      <select id="invite-role" name="role"><option value="customer">Customer</option><option value="admin">Staff</option></select>
      <label for="invite-org">Organization</label>
      <select id="invite-org" name="organization_id"><option value="">No organization (staff)</option>${orgs.map((org) => `<option value="${esc(org.id)}">${esc(org.name)}</option>`).join('')}</select>
      <button class="btn p" type="submit">Save invitation</button>
    </form>
    <h2>Invitations</h2>
    <ul class="plain-list">${inviteRows || '<li>None yet.</li>'}</ul>
    <h2>People who can sign in</h2>
    <ul class="plain-list">${peopleRows || '<li>Nobody yet. The first staff account is created from the setup notes.</li>'}</ul>`);
}

async function onSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  const button = form.querySelector('[type="submit"]');
  if (button) button.disabled = true;
  try {
    if (form.id === 'magic-form') {
      await store.sendMagicLink(new FormData(form).get('email'));
      showAlert(form, 'Check your email for a sign-in link. Open it on this device.', 'ok');
      return;
    }
    if (form.id === 'org-form') {
      const saved = await store.saveOrganization({
        id: form.dataset.id,
        name: form.elements.org_name.value,
        notes: form.elements.notes.value,
        price_tier: form.elements.price_tier.value,
      });
      flash = `Saved ${saved.name}.`;
      focusNext = true;
      go(`#/orgs?id=${saved.id}`);
      return;
    }
    if (form.id === 'area-form') {
      const saved = await store.saveProductArea({
        id: form.dataset.id,
        organization_id: form.elements.organization_id.value,
        name: form.elements.area_name.value,
        type: form.elements.type.value,
        work_types: form.elements.work_types.value.split(/\n+/),
        blurb: form.elements.blurb.value,
        sort_order: form.elements.sort_order.value,
        active: form.elements.active.checked,
      });
      flash = `Saved ${saved.name}.`;
      focusNext = true;
      go(`#/areas?id=${saved.id}`);
      return;
    }
    if (form.id === 'template-form') {
      snapshotFields();
      const areas = await store.listProductAreas(null, false);
      let existing = null;
      if (form.dataset.id) {
        for (const area of areas) {
          const rows = await store.listTemplates(area.id, false);
          existing = rows.find((row) => row.id === form.dataset.id) || existing;
        }
      }
      const saved = await store.saveTemplate({
        id: form.dataset.id,
        product_area_id: form.elements.product_area_id.value,
        name: form.elements.tpl_name.value,
        front_image: form.elements.front_path.value.trim() || (existing ? existing.front_image : ''),
        back_image: form.elements.back_path.value.trim() || (existing ? existing.back_image : ''),
        front_file: form.elements.front_file.files[0] || null,
        back_file: form.elements.back_file.files[0] || null,
        quantity_options: form.elements.quantity_options.value,
        sort_order: form.elements.sort_order.value,
        active: form.elements.active.checked,
        fields: fieldState,
      });
      flash = `Saved ${saved.name}.`;
      fieldState = saved.fields || [];
      focusNext = true;
      go(`#/templates?id=${saved.id}`);
      return;
    }
    if (form.id === 'vehicle-form') {
      const org = document.getElementById('veh-org').value;
      const saved = await store.saveVehicle({
        id: form.dataset.id,
        organization_id: org,
        label: form.elements.label.value,
        vehicle_type: form.elements.vehicle_type.value,
        make_model: form.elements.make_model.value,
        notes: form.elements.notes.value,
        active: form.elements.active.checked,
      });
      flash = `Saved ${saved.label}.`;
      focusNext = true;
      go(`#/vehicles?org=${org}&id=${saved.id}`);
      return;
    }
    if (form.id === 'csv-form') {
      const org = document.getElementById('veh-org').value;
      const saved = await store.importVehicles(org, form.elements.csv.value);
      flash = `Added ${saved.length} vehicle${saved.length === 1 ? '' : 's'}.`;
      focusNext = true;
      go(`#/vehicles?org=${org}`);
      return;
    }
    if (form.id === 'invite-form') {
      const result = await store.inviteUser({
        email: form.elements.email.value,
        role: form.elements.role.value,
        organization_id: form.elements.organization_id.value,
      });
      if (result.demo) flash = 'Invitation saved in this browser. Email starts after Supabase is connected.';
      else if (result.emailSent) flash = 'Invitation saved and a sign-in link was sent.';
      else flash = `Invitation saved, but the email was not sent. ${result.emailError || ''}`.trim();
      focusNext = true;
      go('#/invites');
      return;
    }
    if (form.id === 'proof-form') {
      const file = document.getElementById('proof-file').files[0];
      const isPrint = document.getElementById('proof-print').checked;
      const updated = await store.uploadProof(form.dataset.id, file, {
        print: isPrint,
        note: document.getElementById('proof-note').value,
      });
      flash = isPrint
        ? 'Print file saved. The customer can’t see it. The status was not changed.'
        : `Proof sent. ${updated.reference} is waiting for the customer.`;
      focusNext = true;
      go(`#/request/${form.dataset.id}`);
      return;
    }
    if (form.id === 'complete-form') {
      if (!confirm('Mark this request completed?')) return;
      await store.markCompleted(form.dataset.id);
      flash = 'Marked completed.';
      focusNext = true;
      go(`#/request/${form.dataset.id}`);
      return;
    }
    if (form.id === 'note-form') {
      await store.addNote(form.dataset.id, form.elements.note.value);
      flash = 'Staff note saved.';
      focusNext = true;
      go(`#/request/${form.dataset.id}`);
      return;
    }
    const priced = await handlePriceForm(form);
    if (priced) {
      if (priced.cancel) return;
      if (priced.hash) {
        flash = priced.flash;
        focusNext = true;
        go(priced.hash);
        return;
      }
      flash = priced;
      focusNext = true;
      go('#/prices');
    }
  } catch (error) {
    showAlert(form, error.message);
  } finally {
    if (button) button.disabled = false;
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
      go('#/');
    } catch (error) {
      button.disabled = false;
      const form = document.getElementById('magic-form');
      if (form) showAlert(form, error.message);
    }
    return;
  }
  if (action === 'delete-price') {
    button.disabled = true;
    try {
      const message = await deletePriceItem(button.dataset.id);
      if (!message) {
        button.disabled = false;
        return;
      }
      flash = message;
      focusNext = true;
      go('#/prices');
    } catch (error) {
      button.disabled = false;
      const form = document.getElementById('item-form');
      if (form) showAlert(form, error.message);
    }
    return;
  }
  if (action === 'zoom') {
    const img = button.querySelector('img');
    if (img) openZoom(img.currentSrc || img.src, img.alt, button.dataset.cap || img.alt);
    return;
  }
  if (action === 'add-field') {
    snapshotFields();
    fieldState.push({ id: '', label: '', type: 'text', required: false });
    paintFields();
    return;
  }
  if (action === 'usual-fields') {
    snapshotFields();
    const have = new Set(fieldState.map((field) => field.id));
    CARD_FIELDS.forEach((field) => {
      if (!have.has(field.id)) fieldState.push({ ...field });
    });
    paintFields();
    return;
  }
  if (action === 'field-remove' || action === 'field-up' || action === 'field-down') {
    snapshotFields();
    const index = Number(button.dataset.index);
    if (action === 'field-remove') fieldState.splice(index, 1);
    if (action === 'field-up' && index > 0) {
      const [row] = fieldState.splice(index, 1);
      fieldState.splice(index - 1, 0, row);
    }
    if (action === 'field-down' && index < fieldState.length - 1) {
      const [row] = fieldState.splice(index, 1);
      fieldState.splice(index + 1, 0, row);
    }
    paintFields();
  }
}

document.getElementById('main').addEventListener('change', (event) => {
  if (event.target && event.target.id === 'veh-org') {
    focusNext = false;
    go(`#/vehicles?org=${event.target.value}`);
  }
});

boot();
