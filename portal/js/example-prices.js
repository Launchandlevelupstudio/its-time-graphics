// EXAMPLE PRICES for demo mode only.
// Round placeholders so the calculator can be tried before a real price list
// is pasted in the staff Price list. These are not shop prices.

import {
  NUMBER_HEIGHTS,
  NUMBER_MATERIALS,
  defaultLaborRules,
  numberVariant,
} from './quote-calc.js';

const items = [];

function add(group, name, variant, unit, retail, profile, note) {
  let n = items.length + 1;
  // Leave a gap in the example serials.
  if (n >= 70 + 5) n += 1;
  const price = Number(retail) || 0;
  items.push({
    id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, '0')}`,
    group_name: group,
    name,
    variant: variant || '',
    unit,
    retail_price: price,
    wholesale_price: price === 0 ? 0 : price - 4,
    supplier_cost: null,
    note: note || '',
    labor_profile: profile,
    sort_order: n,
    active: true,
  });
}

const VG = 'Vehicle graphics';
const PRINT = 'Print & cut vinyl';
const SIGNS = 'Signs & banners';
const EVENTS = 'Events & displays';
const APPAREL = 'Apparel & badges';
const DESIGN = 'Design & labor';

const AREA = 'Enter the width and height of one piece. The line price is materials and production. Design and installation are estimated at the end.';
const ITEM = 'The line price is materials and production for each one. Installation is estimated at the end.';
const STRIPE = 'Quantity means individual strips or pieces. Enter the bounding width and height of one strip. Design is once for the line. Extra weeding is estimated at the end.';

NUMBER_HEIGHTS.forEach((height, index) => {
  const cut = [18, 28, 48, 56, 72][index];
  const printed = [28, 48, 56, 72, 96][index];
  NUMBER_MATERIALS.forEach((material, which) => {
    add(VG, 'Vehicle numbers', numberVariant(height, material), 'item', which === 0 ? cut : printed, 'numbers',
      'Price is per number location. Application time is estimated at the end, not in this price.');
  });
});

add(VG, 'Door lettering / logos', '', 'sqft', 28, 'sqft', 'Measure each graphic, not the whole door. Design and installation are estimated at the end.');
add(VG, 'Vehicle striping', 'Solid-color cut vinyl', 'sqft', 18, 'striping', STRIPE);
add(VG, 'Vehicle striping', 'Print — standard vehicle vinyl', 'sqft', 28, 'striping', STRIPE);
add(VG, 'Vehicle striping', 'Print — premium cast', 'sqft', 48, 'striping', STRIPE);
add(VG, 'Fleet graphics package', '', 'vehicle', 480, 'vehicle', 'Starting allowance for a basic graphics package. Installation is estimated at the end.');
add(VG, 'Partial wrap', '', 'sqft', 28, 'wrap_partial', 'Enter the printed panel area. Installation is estimated at the end.');
add(VG, 'Full wrap', '', 'sqft', 28, 'wrap_full', 'Enter the production area, including overlap. Installation is estimated at the end.');
add(VG, 'Reflective graphics', '', 'sqft', 56, 'sqft', AREA);
add(VG, 'HIP reflective graphics', '', 'sqft', 64, 'sqft', AREA);
add(VG, 'Chevrons', '', 'sqft', 56, 'sqft', AREA);
add(VG, 'Window perforated film', '', 'sqft', 28, 'sqft', AREA);

add(PRINT, 'Standard print + laminate', '', 'sqft', 18, 'sqft', AREA);
add(PRINT, 'Cast print + laminate', '', 'sqft', 28, 'sqft', AREA);
add(PRINT, 'Print on customer vinyl', '', 'sqft', 18, 'sqft', 'Print on material you supply. Laminate and cutting are not included.');
add(PRINT, 'Print only', '', 'sqft', 18, 'sqft', 'Print only. Laminate and contour cutting are not included.');
add(PRINT, 'Print / laminate / contour-cut', '', 'sqft', 28, 'sqft', 'Ordinary weeding is in this price. Detailed weeding should be quoted as striping so the extra time can be estimated.');
add(PRINT, 'Cut / weed / mask vinyl', '', 'sqft', 28, 'sqft', AREA);
add(PRINT, 'Stickers / labels', '', 'sqft', 48, 'sqft', 'Measure the sheet, including spacing.');
add(PRINT, 'Decals', '', 'sqft', 28, 'sqft', 'Measure the production area, including spacing.');

add(SIGNS, 'Yard signs', '', 'item', 48, 'sign', 'Starting price for one standard single-sided yard sign. Adjust the options for sides, stakes, and hardware.');
add(SIGNS, 'Coroplast signs', '', 'sqft', 18, 'sign', AREA);
add(SIGNS, 'PVC signs', '', 'sqft', 28, 'sign', AREA);
add(SIGNS, 'Aluminum / ACM signs', '', 'sqft', 48, 'sign', AREA);
add(SIGNS, 'Acrylic signs', '', 'sqft', 56, 'sign', AREA);
add(SIGNS, 'Vehicle magnets', '', 'item', 28, 'item', ITEM);
add(SIGNS, 'Retractable banner', '', 'item', 160, 'item', ITEM);
add(SIGNS, 'A-frame signs', '', 'item', 120, 'item', ITEM);
add(SIGNS, 'Fabric / stretch backdrop', '', 'sqft', 28, 'sign', AREA);
add(SIGNS, 'Rigid / foam-board signs', '', 'sqft', 28, 'sign', AREA);
add(SIGNS, 'Posters / photo board', '', 'sqft', 18, 'sqft', AREA);
add(SIGNS, 'Standard banner', '', 'sqft', 18, 'sign', 'Basic hems are included. Choose another edge if you need a different finish. Installation is estimated at the end.');
add(SIGNS, 'Mesh banner', '', 'sqft', 18, 'sign', AREA);
add(SIGNS, 'Flags', '', 'item', 200, 'item', 'Starting allowance for one flag kit. It’s Time Graphics will confirm the size.');
add(SIGNS, 'Routed / dimensional letters', '', 'item', 400, 'item', 'Starting allowance for a small letter set. It’s Time Graphics will confirm the count and thickness.');
add(SIGNS, 'Window graphics', '', 'sqft', 28, 'sqft', AREA);
add(SIGNS, 'Wall graphics', '', 'sqft', 28, 'sqft', AREA);
add(SIGNS, 'Floor graphics', '', 'sqft', 18, 'floor', 'Floor-rated print and laminate. Installation is estimated at the end.');

add(EVENTS, 'Backdrop wrap — customer panels', '', 'sqft', 28, 'sqft', 'Printed vinyl for panels you supply. Wrapping time is estimated at the end.');
add(EVENTS, 'Backdrop — fabricated & supplied', '', 'flat', 2800, 'flat', 'Starting price for a fabricated and wrapped backdrop package. Delivery and on-site setup are separate lines.');
add(EVENTS, 'Arch / half-moon / insert panel', '', 'sqft', 48, 'sqft', AREA);
add(EVENTS, 'Foam display cubes / towers', '', 'item', 640, 'item', ITEM);
add(EVENTS, 'Cardboard display cubes / towers', '', 'item', 720, 'item', ITEM);
add(EVENTS, 'Reusable display structure', '', 'item', 840, 'item', ITEM);
add(EVENTS, 'Freestanding stand / cutout', '', 'item', 640, 'item', ITEM);
add(EVENTS, 'Welcome sign', '', 'item', 240, 'item', ITEM);
add(EVENTS, 'Seating chart', '', 'item', 280, 'item', 'Includes a basic layout. A larger design level adds time in Estimated labor.');
add(EVENTS, 'Event foam-board display', '', 'item', 240, 'item', ITEM);
add(EVENTS, 'Dance-floor / floor graphic', '', 'sqft', 18, 'floor', AREA);
add(EVENTS, 'Event banner', '', 'sqft', 18, 'sign', AREA);
add(EVENTS, 'Event package', '', 'flat', 1200, 'flat', 'Starting allowance for a package. It’s Time Graphics will review what is included.');
add(EVENTS, 'Display rental', '', 'flat', 400, 'flat', 'Rental allowance. Delivery and setup can be added as their own lines.');
add(EVENTS, 'Event delivery', '', 'flat', 160, 'flat', 'Local delivery allowance. It’s Time Graphics will confirm distance.');
add(EVENTS, 'Event setup', '', 'hour', 0, 'install', 'Enter the hours to estimate. The time is listed under Estimated labor.');
add(EVENTS, 'Event removal', '', 'hour', 0, 'install', 'Enter the hours to estimate. The time is listed under Estimated labor.');

add(APPAREL, 'DTF graphics applied to apparel', '', 'item', 0, 'apparel', 'Garments are included only when It’s Time Graphics supplies them. Pressing time is estimated at the end.');
add(APPAREL, 'Apparel package', '', 'item', 0, 'apparel', 'Same steps as applied graphics. Use it when the order is a set of garments.');
add(APPAREL, 'PVC badges', '', 'item', 18, 'item', ITEM);
add(APPAREL, 'Standard T-shirt', '', 'item', 28, 'garment', 'Blank garment price, charged only when It’s Time Graphics supplies it.');
add(APPAREL, 'Apron', '', 'item', 48, 'garment', 'Blank garment price, charged only when It’s Time Graphics supplies it.');
add(APPAREL, 'Hoodie / sweatshirt', '', 'item', 64, 'garment', 'Blank garment price, charged only when It’s Time Graphics supplies it.');
add(APPAREL, 'Other garment', '', 'item', 0, 'garment', 'Placeholder. It’s Time Graphics will price this garment on review.');
add(APPAREL, 'DTF transfer', 'Up to 4 inches', 'item', 18, 'transfer', 'Transfer price for one print location. Pressing is estimated as labor.');
add(APPAREL, 'DTF transfer', 'Up to 8 inches', 'item', 28, 'transfer', 'Transfer price for one print location. Pressing is estimated as labor.');
add(APPAREL, 'DTF transfer', 'Up to 12 inches', 'item', 48, 'transfer', 'Transfer price for one print location. Pressing is estimated as labor.');
add(APPAREL, 'DTF transfer', 'Over 12 inches', 'item', 64, 'transfer', 'Transfer price for one print location. Pressing is estimated as labor.');

add(DESIGN, 'Design / layout', '', 'hour', 0, 'design', 'Charged as time at the end, once for the line.');
add(DESIGN, 'Artwork recreation / vector work', '', 'hour', 0, 'design', 'Charged as time at the end, once for the line.');
add(DESIGN, 'Installation only', '', 'hour', 0, 'install', 'Enter the hours to estimate.');
add(DESIGN, 'Graphics removal', '', 'sqft', 0, 'removal', 'Removal time is estimated from the area.');
add(DESIGN, 'Custom service', '', 'flat', 0, 'flat', 'It’s Time Graphics will review this and confirm the price.');

function addon(name, kind, retail, note) {
  add('Add-ons', name, kind, 'item', retail, 'addon', note);
}

addon('Gloss laminate', 'finish', 18, 'Per sign, added to materials.');
addon('Matte laminate', 'finish', 18, 'Per sign, added to materials.');
addon('Dry-erase laminate', 'finish', 28, 'Per sign, added to materials.');
addon('Anti-graffiti laminate', 'finish', 48, 'Per sign, added to materials.');
addon('Rounded corners', 'shape', 18, 'Per sign, added to materials.');
addon('Custom contour', 'shape', 28, 'Per sign, added to materials.');
addon('Straight trim', 'edge', 0, 'No extra charge in this example list.');
addon('Reinforced hems', 'edge', 18, 'Per sign, added to materials.');
addon('Pole pocket top', 'edge', 18, 'Per sign. Poles are separate.');
addon('Pole pockets top and bottom', 'edge', 28, 'Per sign. Poles are separate.');
addon('Pole pockets sides', 'edge', 28, 'Per sign. Poles are separate.');
addon('Standard H-stake', 'stake', 18, 'Hardware only. Installation is estimated separately.');
addon('Heavy-duty H-stake', 'stake', 28, 'Hardware only. Installation is estimated separately.');
addon('Grommet', 'grommet', 18, 'Each grommet, added to materials.');
addon('Easel', 'hardware', 48, 'Hardware only.');
addon('Display stand', 'hardware', 64, 'Hardware only.');
addon('Suction cup set', 'hardware', 18, 'Hardware only.');

export function examplePriceItems() {
  return items.map((row) => ({ ...row }));
}

export function exampleLaborRate() {
  return 100;
}

export function examplePricingSettings() {
  return {
    id: 1,
    labor_rate: exampleLaborRate(),
    labor_rules: defaultLaborRules(),
    material_margin: null,
    example: true,
  };
}
