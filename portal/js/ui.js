// Shared display helpers. No network and no storage.

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

export function textBlock(value) {
  return esc(value).replace(/\n/g, '<br>');
}

export function parseHash() {
  let raw = '';
  if (typeof location !== 'undefined') raw = location.hash.replace(/^#/, '');
  if (!raw || raw.includes('access_token') || raw.includes('error=') || raw.includes('error_description')) {
    raw = '/';
  }
  const qIndex = raw.indexOf('?');
  const pathPart = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const query = new URLSearchParams(qIndex >= 0 ? raw.slice(qIndex + 1) : '');
  const parts = pathPart.split('/').filter(Boolean);
  return { path: '/' + parts.join('/'), parts, query };
}

export function portalAsset(path) {
  if (!path) return '';
  const value = String(path);
  if (/^(data:|blob:|https?:)/.test(value)) return value;
  let admin = false;
  if (typeof location !== 'undefined') admin = /\/admin(\/|$)/.test(location.pathname);
  return (admin ? '../' : '') + value.replace(/^\//, '');
}

export function safeSrc(url) {
  const value = String(url || '');
  if (value.startsWith('img/') || value.startsWith('../img/')) return value;
  if (value.startsWith('data:image/')) return value;
  if (value.startsWith('blob:')) return value;
  if (value.startsWith('https://') || value.startsWith('http://')) return value;
  return '';
}

export function imgTag(url, alt) {
  const src = safeSrc(url);
  if (!src) return `<span class="no-img">${esc(alt || 'No preview')}</span>`;
  return `<img src="${esc(src)}" alt="${esc(alt || '')}" width="1050" height="600">`;
}

export function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(d);
}

export function formatWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(d);
}

export function statusMeta(req, audience) {
  const correction = req && req.correction_requested && req.status === 'awaiting';
  if (correction) {
    return {
      key: 'correction_requested',
      label: 'Correction requested',
      sentence: audience === 'admin'
        ? 'The customer asked for a change. Send a new proof when it is ready.'
        : 'You asked for a change. A new proof will show up on this page.',
    };
  }
  const key = (req && req.status) || 'awaiting';
  const copy = {
    awaiting: {
      label: 'Awaiting',
      customer: 'We have your request. A proof will show up on this page.',
      admin: 'This request is waiting for a proof.',
    },
    proof_sent: {
      label: 'Proof sent',
      customer: 'Please look over the proof. Approve it, or tell us what to fix.',
      admin: 'The customer can approve this proof or ask for a correction.',
    },
    approved: {
      label: 'Approved',
      customer: 'You approved the proof. We’ll take it from here.',
      admin: 'The customer approved the proof.',
    },
    completed: {
      label: 'Completed',
      customer: 'This request is done.',
      admin: 'This request is marked completed.',
    },
  };
  const row = copy[key] || copy.awaiting;
  return { key, label: row.label, sentence: audience === 'admin' ? row.admin : row.customer };
}

export function badgeHtml(req) {
  const meta = statusMeta(req);
  return `<span class="badge ${meta.key}">${esc(meta.label)}</span>`;
}

const EVENT_LABELS = {
  submitted: 'Request submitted',
  proof_uploaded: 'Proof sent',
  approved: 'Proof approved',
  correction_requested: 'Correction requested',
  completed: 'Marked completed',
  note: 'Staff note',
  comment: 'Message',
};

export function eventLabel(event) {
  return EVENT_LABELS[event.event_type] || 'Update';
}

export function timelineHtml(events) {
  const list = events || [];
  if (!list.length) return '<p class="help">No activity yet.</p>';
  return `<ol class="timeline">${list.map((event) => {
    const msg = event.message ? `<p>${textBlock(event.message)}</p>` : '';
    return `<li><span class="when">${esc(formatWhen(event.created_at))}</span><strong>${esc(eventLabel(event))}</strong>${msg}</li>`;
  }).join('')}</ol>`;
}

export function summaryRows(bundle) {
  const rows = [];
  const values = bundle.values || {};
  if (bundle.org_name) rows.push(['Organization', bundle.org_name]);
  if (bundle.area_name) rows.push(['Request type', bundle.area_name]);
  if (bundle.template_name) rows.push(['Card version', bundle.template_name]);
  if (bundle.vehicle_label) rows.push(['Vehicle', bundle.vehicle_label]);
  if (bundle.work_type) rows.push(['Work', bundle.work_type]);
  const fields = (bundle.template && bundle.template.fields) || [];
  if (fields.length) {
    fields.forEach((field) => rows.push([field.label, values[field.id] || '']));
  } else {
    if (values.unit_number) rows.push(['Unit or asset number', values.unit_number]);
    if (values.details) rows.push(['Details', values.details]);
  }
  if (bundle.quantity) {
    const qty = bundle.area_type === 'business_cards' ? `${bundle.quantity} cards` : String(bundle.quantity);
    rows.push(['How many', qty]);
  }
  if (bundle.notes && bundle.notes !== values.details) rows.push(['Notes', bundle.notes]);
  return rows;
}

export function summaryHtml(bundle) {
  const rows = summaryRows(bundle);
  if (!rows.length) return '<p class="help">No details yet.</p>';
  return `<dl class="kv">${rows.map(([label, value]) => {
    return `<div><dt>${esc(label)}</dt><dd>${textBlock(value || 'Not provided')}</dd></div>`;
  }).join('')}</dl>`;
}

export function filesHtml(files) {
  const list = files || [];
  if (!list.length) return '<p class="help">No files attached.</p>';
  return `<ul class="file-list">${list.map((file) => {
    const name = esc(file.file_name || 'File');
    if (file.url) return `<li><a href="${esc(file.url)}" target="_blank" rel="noopener">${name}</a></li>`;
    const hint = String(file.storage_path || '').startsWith('example:')
      ? ' <span class="help">(example file name only)</span>'
      : '';
    return `<li>${name}${hint}</li>`;
  }).join('')}</ul>`;
}

export function isImageRef(path, type) {
  if (type && String(type).startsWith('image/')) return true;
  const value = String(path || '').toLowerCase();
  return value.startsWith('data:image/') || /\.(svg|png|jpe?g|gif|webp)(\?|$)/.test(value);
}

export function slugify(value) {
  const slug = String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return slug || 'item';
}

export function fieldId(label, used) {
  let base = String(label || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'field';
  let id = base;
  let n = 2;
  while (used.has(id)) {
    id = `${base}_${n}`;
    n += 1;
  }
  used.add(id);
  return id;
}

export function parseVehicleCsv(text) {
  const lines = String(text || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return [];
  const split = (line) => {
    const out = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else quoted = !quoted;
      } else if (ch === ',' && !quoted) {
        out.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  let start = 0;
  const head = split(lines[0]).map((cell) => cell.toLowerCase());
  let idx = { label: 0, type: 1, make_model: 2, notes: 3 };
  if (head.includes('label') || head.includes('vehicle')) {
    start = 1;
    idx = {
      label: Math.max(0, head.indexOf('label') === -1 ? head.indexOf('vehicle') : head.indexOf('label')),
      type: head.indexOf('type'),
      make_model: head.findIndex((cell) => cell === 'make_model' || cell === 'make/model' || cell === 'make'),
      notes: head.indexOf('notes'),
    };
  }
  return lines.slice(start).map((line) => {
    const cells = split(line);
    return {
      label: cells[idx.label] || '',
      vehicle_type: idx.type >= 0 ? (cells[idx.type] || '') : '',
      make_model: idx.make_model >= 0 ? (cells[idx.make_model] || '') : '',
      notes: idx.notes >= 0 ? (cells[idx.notes] || '') : '',
      active: true,
    };
  }).filter((row) => row.label);
}

export function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

export function kindFor(area) {
  if (!area) return 'order';
  if (area.type === 'business_cards') return 'cards';
  if (area.type === 'fleet_graphics') return 'fleet';
  return 'order';
}

export function typeLabel(type) {
  if (type === 'business_cards') return 'Business cards';
  if (type === 'fleet_graphics') return 'Fleet graphics';
  return 'Other';
}

export function areaBlurb(area) {
  const custom = area && area.config && area.config.blurb;
  if (custom) return custom;
  if (area && area.type === 'business_cards') {
    return 'Reorder an approved card. You choose the version and the wording. The artwork stays as approved.';
  }
  if (area && area.type === 'fleet_graphics') {
    return 'Ask for graphics on a vehicle from your list. Tell us the unit number and send photos if you have them.';
  }
  return 'Send a request for this service. Tell us what you need and attach files if that helps.';
}

export function stepsFor(kind) {
  if (kind === 'cards') return 4;
  if (kind === 'fleet') return 5;
  return 3;
}

export function stepBars(step, total) {
  let html = '<div class="steps" aria-hidden="true">';
  for (let i = 1; i <= total; i += 1) {
    const cls = i < step ? 'done' : (i === step ? 'on' : '');
    html += `<span class="${cls}"></span>`;
  }
  html += '</div>';
  return html;
}

export function alertBox() {
  return '<div class="form-alert" tabindex="-1" hidden></div>';
}

export function showAlert(form, message, tone) {
  if (!form) return;
  const box = form.querySelector('.form-alert');
  if (!box) return;
  box.hidden = false;
  box.classList.toggle('ok', tone === 'ok');
  box.textContent = message;
  box.focus();
}

export function focusHeading() {
  const heading = document.querySelector('#main h1:not(.sr)') || document.querySelector('#main h2');
  if (!heading) return;
  heading.setAttribute('tabindex', '-1');
  try {
    heading.focus({ preventScroll: true, focusVisible: false });
  } catch (error) {
    heading.focus();
  }
}

export function bindZoom() {
  const zoom = document.getElementById('zoom');
  if (!zoom || zoom.dataset.bound) return;
  zoom.dataset.bound = '1';
  zoom.addEventListener('click', (event) => {
    if (event.target === zoom) zoom.close();
  });
  const close = document.getElementById('zoom-close');
  if (close) close.addEventListener('click', () => zoom.close());
}

export function openZoom(src, alt, caption) {
  const zoom = document.getElementById('zoom');
  const img = document.getElementById('zoom-img');
  if (!zoom || !img) return;
  const safe = safeSrc(src);
  if (!safe) return;
  img.src = safe;
  img.alt = alt || '';
  const cap = document.getElementById('zoom-cap');
  if (cap) cap.textContent = caption || '';
  if (typeof zoom.showModal === 'function') zoom.showModal();
}
