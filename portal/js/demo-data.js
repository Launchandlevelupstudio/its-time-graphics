// Example data for demo mode. Not real customers, people, vehicles, or artwork.
// Example prices live in example-prices.js and are placeholders, not the shop list.

import { examplePriceItems, examplePricingSettings } from './example-prices.js';

export const CARD_FIELDS = [
  { id: 'full_name', label: 'Full name', type: 'text', required: true },
  { id: 'rank', label: 'Rank/Title', type: 'text', required: true },
  { id: 'badge', label: 'Badge number', type: 'text', required: true },
  { id: 'division', label: 'Division', type: 'text', required: false },
  { id: 'phone', label: 'Direct phone', type: 'tel', required: true },
  { id: 'email', label: 'Email', type: 'email', required: true },
];

export const QUANTITIES = [250, 500, 1000];

export const WORK_TYPES = [
  'Unit numbers',
  'Decals/logos',
  'Striping',
  'Removal',
  'Repair/replacement',
  'Other',
];

export const ID = {
  orgBhpd: '11111111-1111-4111-8111-000000000001',
  orgWssc: '11111111-1111-4111-8111-000000000002',
  areaCards: '22222222-2222-4222-8222-000000000001',
  areaFleet: '22222222-2222-4222-8222-000000000002',
  areaEstimateBhpd: '22222222-2222-4222-8222-000000000003',
  areaEstimateWssc: '22222222-2222-4222-8222-000000000004',
  tplA: '33333333-3333-4333-8333-000000000001',
  tplB: '33333333-3333-4333-8333-000000000002',
  tplC: '33333333-3333-4333-8333-000000000003',
  veh1: '44444444-4444-4444-8444-000000000001',
  veh2: '44444444-4444-4444-8444-000000000002',
  veh3: '44444444-4444-4444-8444-000000000003',
  veh4: '44444444-4444-4444-8444-000000000004',
  veh5: '44444444-4444-4444-8444-000000000005',
  userBhpd: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001',
  userWssc: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002',
  userAdmin: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000003',
  invite: '99999999-9999-4999-8999-000000000001',
  reqA1: '55555555-5555-4555-8555-000000000001',
  reqA2: '55555555-5555-4555-8555-000000000002',
  reqA3: '55555555-5555-4555-8555-000000000003',
  reqA4: '55555555-5555-4555-8555-000000000004',
  reqA5: '55555555-5555-4555-8555-000000000005',
  reqB1: '55555555-5555-4555-8555-000000000011',
  reqB2: '55555555-5555-4555-8555-000000000012',
  reqB3: '55555555-5555-4555-8555-000000000013',
  reqB4: '55555555-5555-4555-8555-000000000014',
  reqB5: '55555555-5555-4555-8555-000000000015',
};

const NOTE = 'Example request. Not a real order.';

function person(fullName, rank, badge, email) {
  return {
    full_name: fullName,
    rank,
    badge,
    division: 'Example Division',
    phone: `(240) 555-01${badge.slice(-2)}`,
    email,
  };
}

export function seedData() {
  const events = [];
  const proofs = [];
  const files = [];
  let eventN = 1;
  let proofN = 1;
  let fileN = 1;

  function addEvent(requestId, eventType, message, createdAt, actor, audience) {
    events.push({
      id: `77777777-7777-4777-8777-${String(eventN).padStart(12, '0')}`,
      request_id: requestId,
      event_type: eventType,
      message,
      actor_email: actor,
      audience: audience || 'shared',
      created_at: createdAt,
    });
    eventN += 1;
  }

  function addProof(requestId, version, kind, fileName, createdAt, note) {
    proofs.push({
      id: `66666666-6666-4666-8666-${String(proofN).padStart(12, '0')}`,
      request_id: requestId,
      file_path: kind === 'print' ? `example:${fileName}` : 'img/proof-example.svg',
      file_name: fileName,
      version,
      kind,
      note: note || '',
      uploaded_at: createdAt,
    });
    proofN += 1;
  }

  const bhpd = 'bhpd.demo@example.com';
  const wssc = 'wssc.demo@example.com';
  const staff = 'owner.demo@example.com';

  const card = (id, templateId, values, quantity, status, correction, reference, created, updated) => ({
    id,
    organization_id: ID.orgBhpd,
    product_area_id: ID.areaCards,
    template_id: templateId,
    vehicle_id: null,
    work_type: '',
    values,
    quantity,
    notes: NOTE,
    status,
    correction_requested: correction,
    reference,
    created_at: created,
    updated_at: updated,
    submitted_by: ID.userBhpd,
  });

  const fleet = (id, vehicleId, workType, unit, details, status, correction, reference, created, updated) => ({
    id,
    organization_id: ID.orgWssc,
    product_area_id: ID.areaFleet,
    template_id: null,
    vehicle_id: vehicleId,
    work_type: workType,
    values: { unit_number: unit, details },
    quantity: null,
    notes: details,
    status,
    correction_requested: correction,
    reference,
    created_at: created,
    updated_at: updated,
    submitted_by: ID.userWssc,
  });

  const requests = [
    card(ID.reqA1, ID.tplA, person('Alex Example', 'Officer', '1001', 'alex.example@example.com'), 250, 'awaiting', false, 'EX-1001', '2026-11-28T15:00:00.000Z', '2026-11-28T15:00:00.000Z'),
    card(ID.reqA2, ID.tplB, person('Jordan Example', 'Sergeant', '1002', 'jordan.example@example.com'), 500, 'proof_sent', false, 'EX-1002', '2026-11-20T15:00:00.000Z', '2026-11-22T18:00:00.000Z'),
    card(ID.reqA3, ID.tplC, person('Sam Example', 'Detective', '1003', 'sam.example@example.com'), 250, 'approved', false, 'EX-1003', '2026-11-12T15:00:00.000Z', '2026-11-15T16:00:00.000Z'),
    card(ID.reqA4, ID.tplA, person('Riley Example', 'Corporal', '1004', 'riley.example@example.com'), 1000, 'completed', false, 'EX-1004', '2026-10-20T15:00:00.000Z', '2026-10-28T16:00:00.000Z'),
    card(ID.reqA5, ID.tplB, person('Casey Example', 'Lieutenant', '1005', 'casey.example@example.com'), 500, 'awaiting', true, 'EX-1005', '2026-11-25T15:00:00.000Z', '2026-11-27T17:00:00.000Z'),
    fleet(ID.reqB1, ID.veh1, 'Unit numbers', 'EX-0001', 'Example request for unit numbers on the driver door.', 'awaiting', false, 'EX-1101', '2026-11-28T16:00:00.000Z', '2026-11-28T16:00:00.000Z'),
    fleet(ID.reqB2, ID.veh2, 'Decals/logos', 'EX-0002', 'Example request for a door decal.', 'proof_sent', false, 'EX-1102', '2026-11-19T15:00:00.000Z', '2026-11-21T18:00:00.000Z'),
    fleet(ID.reqB3, ID.veh3, 'Striping', 'EX-0003', 'Example request for a side stripe.', 'approved', false, 'EX-1103', '2026-11-10T15:00:00.000Z', '2026-11-13T16:00:00.000Z'),
    fleet(ID.reqB4, ID.veh4, 'Removal', 'EX-0004', 'Example request to remove old graphics.', 'completed', false, 'EX-1104', '2026-10-18T15:00:00.000Z', '2026-10-27T16:00:00.000Z'),
    fleet(ID.reqB5, ID.veh5, 'Repair/replacement', 'EX-0005', 'Example request to replace a damaged panel.', 'awaiting', true, 'EX-1105', '2026-11-24T15:00:00.000Z', '2026-11-26T17:00:00.000Z'),
  ];

  addEvent(ID.reqA1, 'submitted', 'Request submitted.', '2026-11-28T15:00:00.000Z', bhpd);
  addEvent(ID.reqA2, 'submitted', 'Request submitted.', '2026-11-20T15:00:00.000Z', bhpd);
  addEvent(ID.reqA2, 'proof_uploaded', 'Example proof is ready to review.', '2026-11-22T18:00:00.000Z', staff);
  addProof(ID.reqA2, 1, 'preview', 'example-proof.svg', '2026-11-22T18:00:00.000Z', 'Example proof. Not real artwork.');
  addEvent(ID.reqA3, 'submitted', 'Request submitted.', '2026-11-12T15:00:00.000Z', bhpd);
  addEvent(ID.reqA3, 'proof_uploaded', 'Example proof is ready to review.', '2026-11-14T18:00:00.000Z', staff);
  addProof(ID.reqA3, 1, 'preview', 'example-proof.svg', '2026-11-14T18:00:00.000Z', 'Example proof. Not real artwork.');
  addEvent(ID.reqA3, 'approved', 'Proof approved.', '2026-11-15T16:00:00.000Z', bhpd);
  addEvent(ID.reqA4, 'submitted', 'Request submitted.', '2026-10-20T15:00:00.000Z', bhpd);
  addEvent(ID.reqA4, 'proof_uploaded', 'Example proof is ready to review.', '2026-10-22T18:00:00.000Z', staff);
  addProof(ID.reqA4, 1, 'preview', 'example-proof.svg', '2026-10-22T18:00:00.000Z', 'Example proof. Not real artwork.');
  addEvent(ID.reqA4, 'approved', 'Proof approved.', '2026-10-23T16:00:00.000Z', bhpd);
  addEvent(ID.reqA4, 'completed', 'Marked completed.', '2026-10-28T16:00:00.000Z', staff);
  addEvent(ID.reqA5, 'submitted', 'Request submitted.', '2026-11-25T15:00:00.000Z', bhpd);
  addEvent(ID.reqA5, 'proof_uploaded', 'Example proof is ready to review.', '2026-11-26T18:00:00.000Z', staff);
  addProof(ID.reqA5, 1, 'preview', 'example-proof.svg', '2026-11-26T18:00:00.000Z', 'Example proof. Not real artwork.');
  addEvent(ID.reqA5, 'correction_requested', 'Please spell the division name in full.', '2026-11-27T17:00:00.000Z', bhpd);

  addEvent(ID.reqB1, 'submitted', 'Request submitted.', '2026-11-28T16:00:00.000Z', wssc);
  addEvent(ID.reqB2, 'submitted', 'Request submitted.', '2026-11-19T15:00:00.000Z', wssc);
  addEvent(ID.reqB2, 'proof_uploaded', 'Example proof is ready to review.', '2026-11-21T18:00:00.000Z', staff);
  addProof(ID.reqB2, 1, 'preview', 'example-proof.svg', '2026-11-21T18:00:00.000Z', 'Example proof. Not real artwork.');
  files.push({
    id: `88888888-8888-4888-8888-${String(fileN).padStart(12, '0')}`,
    request_id: ID.reqB2,
    file_name: 'example-door-photo.jpg',
    storage_path: 'example:example-door-photo.jpg',
    uploaded_at: '2026-11-19T15:05:00.000Z',
  });
  fileN += 1;
  addEvent(ID.reqB3, 'submitted', 'Request submitted.', '2026-11-10T15:00:00.000Z', wssc);
  addEvent(ID.reqB3, 'proof_uploaded', 'Example proof is ready to review.', '2026-11-12T18:00:00.000Z', staff);
  addProof(ID.reqB3, 1, 'preview', 'example-proof.svg', '2026-11-12T18:00:00.000Z', 'Example proof. Not real artwork.');
  addEvent(ID.reqB3, 'approved', 'Proof approved.', '2026-11-13T16:00:00.000Z', wssc);
  addEvent(ID.reqB4, 'submitted', 'Request submitted.', '2026-10-18T15:00:00.000Z', wssc);
  addEvent(ID.reqB4, 'proof_uploaded', 'Example proof is ready to review.', '2026-10-20T18:00:00.000Z', staff);
  addProof(ID.reqB4, 1, 'preview', 'example-proof.svg', '2026-10-20T18:00:00.000Z', 'Example proof. Not real artwork.');
  addProof(ID.reqB4, 2, 'print', 'example-print-file.pdf', '2026-10-24T18:00:00.000Z', 'Example print file. Customers cannot open this.');
  addEvent(ID.reqB4, 'note', 'Print file saved: example-print-file.pdf', '2026-10-24T18:00:00.000Z', staff, 'staff');
  addEvent(ID.reqB4, 'approved', 'Proof approved.', '2026-10-21T16:00:00.000Z', wssc);
  addEvent(ID.reqB4, 'completed', 'Marked completed.', '2026-10-27T16:00:00.000Z', staff);
  addEvent(ID.reqB5, 'submitted', 'Request submitted.', '2026-11-24T15:00:00.000Z', wssc);
  addEvent(ID.reqB5, 'proof_uploaded', 'Example proof is ready to review.', '2026-11-25T18:00:00.000Z', staff);
  addProof(ID.reqB5, 1, 'preview', 'example-proof.svg', '2026-11-25T18:00:00.000Z', 'Example proof. Not real artwork.');
  addEvent(ID.reqB5, 'correction_requested', 'Please send a photo of the damaged door.', '2026-11-26T17:00:00.000Z', wssc);

  return {
    version: 1,
    pricing_version: 2,
    organizations: [
      {
        id: ID.orgBhpd,
        name: 'Berwyn Heights Police Department',
        slug: 'berwyn-heights-police-department',
        notes: 'Example organization. Not a live account.',
        price_tier: 'retail',
        created_at: '2026-10-01T15:00:00.000Z',
      },
      {
        id: ID.orgWssc,
        name: 'WSSC Water',
        slug: 'wssc-water',
        notes: 'Example organization. Not a live account.',
        price_tier: 'wholesale',
        created_at: '2026-10-01T15:00:00.000Z',
      },
    ],
    profiles: [
      {
        id: ID.userBhpd,
        email: bhpd,
        organization_id: ID.orgBhpd,
        role: 'customer',
        display_name: 'Alex Example (demo)',
        created_at: '2026-10-01T15:00:00.000Z',
      },
      {
        id: ID.userWssc,
        email: wssc,
        organization_id: ID.orgWssc,
        role: 'customer',
        display_name: 'Jordan Example (demo)',
        created_at: '2026-10-01T15:00:00.000Z',
      },
      {
        id: ID.userAdmin,
        email: staff,
        organization_id: null,
        role: 'admin',
        display_name: 'Daniel (demo owner)',
        created_at: '2026-10-01T15:00:00.000Z',
      },
    ],
    invites: [
      {
        id: ID.invite,
        email: 'new.person@example.com',
        organization_id: ID.orgWssc,
        role: 'customer',
        created_at: '2026-11-02T15:00:00.000Z',
        accepted_at: null,
      },
    ],
    product_areas: [
      {
        id: ID.areaCards,
        organization_id: ID.orgBhpd,
        name: 'Business Cards',
        type: 'business_cards',
        config: { blurb: '', work_types: [] },
        sort_order: 1,
        active: true,
        created_at: '2026-10-01T15:00:00.000Z',
      },
      {
        id: ID.areaFleet,
        organization_id: ID.orgWssc,
        name: 'Fleet Graphics',
        type: 'fleet_graphics',
        config: { blurb: '', work_types: WORK_TYPES.slice() },
        sort_order: 1,
        active: true,
        created_at: '2026-10-01T15:00:00.000Z',
      },
      {
        id: ID.areaEstimateBhpd,
        organization_id: ID.orgBhpd,
        name: 'Estimates',
        type: 'other',
        config: { blurb: 'Estimates sent from Get an estimate.', work_types: [] },
        sort_order: 2,
        active: true,
        created_at: '2026-10-01T15:00:00.000Z',
      },
      {
        id: ID.areaEstimateWssc,
        organization_id: ID.orgWssc,
        name: 'Estimates',
        type: 'other',
        config: { blurb: 'Estimates sent from Get an estimate.', work_types: [] },
        sort_order: 2,
        active: true,
        created_at: '2026-10-01T15:00:00.000Z',
      },
    ],
    templates: [
      {
        id: ID.tplA,
        product_area_id: ID.areaCards,
        name: 'Version A',
        front_image: 'img/card-a-front.svg',
        back_image: 'img/card-a-back.svg',
        fields: CARD_FIELDS.map((field) => ({ ...field })),
        quantity_options: QUANTITIES.slice(),
        sort_order: 1,
        active: true,
        created_at: '2026-10-01T15:00:00.000Z',
      },
      {
        id: ID.tplB,
        product_area_id: ID.areaCards,
        name: 'Version B',
        front_image: 'img/card-b-front.svg',
        back_image: 'img/card-b-back.svg',
        fields: CARD_FIELDS.map((field) => ({ ...field })),
        quantity_options: QUANTITIES.slice(),
        sort_order: 2,
        active: true,
        created_at: '2026-10-01T15:00:00.000Z',
      },
      {
        id: ID.tplC,
        product_area_id: ID.areaCards,
        name: 'Version C',
        front_image: 'img/card-c-front.svg',
        back_image: 'img/card-c-back.svg',
        fields: CARD_FIELDS.map((field) => ({ ...field })),
        quantity_options: QUANTITIES.slice(),
        sort_order: 3,
        active: true,
        created_at: '2026-10-01T15:00:00.000Z',
      },
    ],
    vehicles: [
      { id: ID.veh1, organization_id: ID.orgWssc, label: 'Example – Ford F-250 pickup', vehicle_type: 'Pickup', make_model: 'Ford F-250', notes: 'Example row. Not a real vehicle.', active: true, created_at: '2026-10-01T15:00:00.000Z' },
      { id: ID.veh2, organization_id: ID.orgWssc, label: 'Example – Ford Transit van', vehicle_type: 'Van', make_model: 'Ford Transit 250', notes: 'Example row. Not a real vehicle.', active: true, created_at: '2026-10-01T15:00:00.000Z' },
      { id: ID.veh3, organization_id: ID.orgWssc, label: 'Example – Chevrolet Silverado', vehicle_type: 'Pickup', make_model: 'Chevrolet Silverado 1500', notes: 'Example row. Not a real vehicle.', active: true, created_at: '2026-10-01T15:00:00.000Z' },
      { id: ID.veh4, organization_id: ID.orgWssc, label: 'Example – Ford Explorer', vehicle_type: 'SUV', make_model: 'Ford Explorer', notes: 'Example row. Not a real vehicle.', active: true, created_at: '2026-10-01T15:00:00.000Z' },
      { id: ID.veh5, organization_id: ID.orgWssc, label: 'Example – Isuzu NPR', vehicle_type: 'Box truck', make_model: 'Isuzu NPR', notes: 'Example row. Not a real vehicle.', active: true, created_at: '2026-10-01T15:00:00.000Z' },
    ],
    requests,
    request_files: files,
    proofs,
    events,
    price_items: examplePriceItems(),
    pricing_settings: examplePricingSettings(),
  };
}
