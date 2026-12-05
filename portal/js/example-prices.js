// Shop prices taken from the owner’s calculator dump.
// Retail is the first price and wholesale is the second, matching the
// 10 × 10 ft floor example: 100 sq ft × $7.50 + $500 install = $1,250 retail.
// A null price is not $0. It is missing because the dump was cut off,
// and that tier is not selectable.
// Line prices exclude labor. Labor rules live in quote-calc.js.

import { NUMBER_HEIGHTS, NUMBER_MATERIALS, defaultLaborRules, numberVariant } from './quote-calc.js';

const TBD = 'TBD – needs price from owner';

const CATALOG = {
  'Vehicle graphics': ['Vehicle numbers', 'Door lettering / logos', 'Vehicle striping', 'Fleet graphics package', 'Partial wrap', 'Full wrap', 'Reflective graphics', 'HIP reflective graphics', 'Chevrons', 'Window perforated film'],
  'Print & cut vinyl': ['Standard print + laminate', 'Cast print + laminate', 'Print on customer vinyl', 'Print only', 'Print / laminate / contour-cut', 'Cut / weed / mask vinyl', 'Stickers / labels', 'Decals'],
  'Signs & banners': ['Yard signs', 'Coroplast signs', 'PVC signs', 'Aluminum / ACM signs', 'Acrylic signs', 'Vehicle magnets', 'Retractable banner', 'A-frame signs', 'Fabric / stretch backdrop', 'Rigid / foam-board signs', 'Posters / photo board', 'Standard banner', 'Mesh banner', 'Flags', 'Routed / dimensional letters', 'Window graphics', 'Wall graphics', 'Floor graphics'],
  'Events & displays': ['Backdrop wrap — customer panels', 'Backdrop — fabricated & supplied', 'Arch / half-moon / insert panel', 'Foam display cubes / towers', 'Cardboard display cubes / towers', 'Reusable display structure', 'Freestanding stand / cutout', 'Welcome sign', 'Seating chart', 'Event foam-board display', 'Dance-floor / floor graphic', 'Event banner', 'Event package', 'Display rental', 'Event delivery', 'Event setup', 'Event removal'],
  'Apparel & badges': ['DTF graphics applied to apparel', 'Apparel package', 'PVC badges', 'Standard T-shirt', 'Apron', 'Hoodie / sweatshirt', 'Other garment', 'DTF transfer'],
  'Design & labor': ['Design / layout', 'Artwork recreation / vector work', 'Installation only', 'Graphics removal', 'Custom service'],
};

const PROFILE = {
  'Door lettering / logos': 'sqft',
  'Vehicle striping': 'striping',
  'Fleet graphics package': 'vehicle',
  'Partial wrap': 'wrap_partial',
  'Full wrap': 'wrap_full',
  'Reflective graphics': 'sqft',
  'HIP reflective graphics': 'sqft',
  'Chevrons': 'sqft',
  'Window perforated film': 'sqft',
  'Standard print + laminate': 'sqft',
  'Cast print + laminate': 'sqft',
  'Print on customer vinyl': 'sqft',
  'Print only': 'sqft',
  'Print / laminate / contour-cut': 'sqft',
  'Cut / weed / mask vinyl': 'sqft',
  'Stickers / labels': 'sqft',
  'Decals': 'sqft',
  'Yard signs': 'sign',
  'Coroplast signs': 'sign',
  'PVC signs': 'sign',
  'Aluminum / ACM signs': 'sign',
  'Acrylic signs': 'sign',
  'Vehicle magnets': 'item',
  'Retractable banner': 'item',
  'A-frame signs': 'item',
  'Fabric / stretch backdrop': 'sign',
  'Rigid / foam-board signs': 'sign',
  'Posters / photo board': 'sqft',
  'Standard banner': 'sign',
  'Mesh banner': 'sign',
  'Flags': 'item',
  'Routed / dimensional letters': 'item',
  'Window graphics': 'sqft',
  'Wall graphics': 'sqft',
  'Floor graphics': 'floor',
  'Backdrop wrap — customer panels': 'sqft',
  'Backdrop — fabricated & supplied': 'flat',
  'Arch / half-moon / insert panel': 'sqft',
  'Foam display cubes / towers': 'item',
  'Cardboard display cubes / towers': 'item',
  'Reusable display structure': 'item',
  'Freestanding stand / cutout': 'item',
  'Welcome sign': 'item',
  'Seating chart': 'item',
  'Event foam-board display': 'item',
  'Dance-floor / floor graphic': 'floor',
  'Event banner': 'sign',
  'Event package': 'flat',
  'Display rental': 'flat',
  'Event delivery': 'flat',
  'Event setup': 'flat',
  'Event removal': 'flat',
  'DTF graphics applied to apparel': 'apparel',
  'Apparel package': 'apparel',
  'PVC badges': 'item',
  'Standard T-shirt': 'garment',
  'Apron': 'garment',
  'Hoodie / sweatshirt': 'garment',
  'Other garment': 'garment',
  'DTF transfer': 'transfer',
  'Design / layout': 'design',
  'Artwork recreation / vector work': 'design',
  'Installation only': 'install',
  'Graphics removal': 'removal',
  'Custom service': 'flat',
};

// Complete priceBook rows from the dump: [unit, retail, wholesale, note].
// Seating chart’s note is cut off mid-word. The prices before that word are complete.
const PRICE_BOOK = {
  'Door lettering / logos': ['sqft', 10, 7, 'Printed, laminated graphics only; measure each graphic, not the whole door.'],
  'Vehicle striping': ['sqft', 10, 7, 'Simple striping material and production; measure the vinyl used. Design and installation are separate.'],
  'Fleet graphics package': ['vehicle', 900, 750, 'Starting allowance for a basic pickup/utility graphics package. Adjust for coverage and material; installation separate.'],
  'Partial wrap': ['sqft', 9, 6, 'Cast printed and laminated graphics; enter actual printed panel area. Installation and design separate.'],
  'Full wrap': ['sqft', 9, 6, 'Cast printed and laminated graphics; enter full production panel area, including bleed/overlap. Installation and design separate.'],
  'Reflective graphics': ['sqft', 25, 20, 'Standard printable reflective graphics only. Installation and artwork separate.'],
  'HIP reflective graphics': ['sqft', 32, 26, 'HIP reflective graphics only; fabrication difficulty can increase the price.'],
  'Chevrons': ['sqft', 25, 20, 'Standard reflective chevrons only. Use HIP service for HIP material; installation separate.'],
  'Window perforated film': ['sqft', 10, 7, 'Printed window perforated film with suitable laminate; installation separate.'],
  'Standard print + laminate': ['sqft', 8, 5, 'Standard printed and laminated vinyl, supplied ready for application.'],
  'Cast print + laminate': ['sqft', 9, 6, 'Cast printed and laminated vinyl, supplied ready for application.'],
  'Print on customer vinyl': ['sqft', 5, 4, 'Print only on customer-supplied material. Lamination and cutting excluded.'],
  'Print only': ['sqft', 6, 4.5, 'Standard vinyl print only; laminate and contour cutting excluded.'],
  'Print / laminate / contour-cut': ['sqft', 10, 7, 'Printed, laminated, contour-cut graphics. Complex weeding may require additional labor.'],
  'Cut / weed / mask vinyl': ['sqft', 9, 6, 'Simple solid-color vinyl lettering, weeded and masked. Detailed artwork may require extra labor.'],
  'Stickers / labels': ['sqft', 12, 8, 'Printed laminated stickers; measure the full production sheet area including spacing and waste.'],
  'Decals': ['sqft', 10, 7, 'Standard printed and laminated contour-cut decals; use production area including spacing.'],
  'Yard signs': ['item', 30, 22, 'One 18 × 24 inch, single-sided printed corrugated-plastic sign, standard stake included. Adjust for size, sides, and quantity.'],
  'Rigid / foam-board signs': ['sqft', 12, 8, 'Standard printed foam-board sign. Specialty substrates, mounting, and hardware extra.'],
  'Posters / photo board': ['sqft', 8, 6, 'Standard photo-board print; enter finished size.'],
  'Standard banner': ['sqft', 7, 5, 'Standard printed vinyl banner with basic hems and grommets. Installation separate.'],
  'Mesh banner': ['sqft', 8, 6, 'Printed mesh banner with basic finishing. Installation separate.'],
  'Flags': ['item', 175, 135, 'Starting allowance for one standard feather flag kit with pole and ground stake. Confirm supplier cost and size.'],
  'Routed / dimensional letters': ['item', 335, 275, 'Starting allowance for a small letter set; confirm supplier quote, thickness, size, and letter count. Installation separate.'],
  'Window graphics': ['sqft', 10, 7, 'Standard printed or cut window graphics; installation separate.'],
  'Wall graphics': ['sqft', 10, 7, 'Printed laminated wall graphics; specialty wall media or surface prep extra. Installation separate.'],
  'Floor graphics': ['sqft', 7.5, 5.5, 'Floor-rated print and laminate only. Suggested flat installation $500; 10 × 10 feet plus install totals $1,250 retail.'],
  'Backdrop wrap — customer panels': ['sqft', 10, 7, 'Printed laminated vinyl only on customer-supplied panels. Wrapping labor is separate.'],
  'Backdrop — fabricated & supplied': ['flat', 2850, 2250, 'Starting price: 8 × 7 foot main panel, 3 × 6 foot half-moon, and 3 × 6.5 foot insert, fabricated and wrapped. Delivery/on-site setup separate.'],
  'Arch / half-moon / insert panel': ['sqft', 20, 15, 'Starting allowance for printed rigid panel fabrication. Supports, specialty materials, and on-site installation separate.'],
  'Foam display cubes / towers': ['item', 600, 450, 'One five-box foam display, standard custom graphics. Balloons, delivery, and setup excluded.'],
  'Cardboard display cubes / towers': ['item', 700, 550, 'One five-cube printed/wrapped cardboard display. Delivery and setup excluded.'],
  'Reusable display structure': ['item', 800, 650, 'Starting allowance for one five-cube modular reusable display. Verify construction cost and supports.'],
  'Freestanding stand / cutout': ['item', 650, 500, 'One standard custom freestanding cardboard display with graphics. Adjust for dimensions and construction.'],
  'Welcome sign': ['item', 225, 150, 'One custom 24 × 36 inch foam-board welcome sign; easel, delivery, and setup excluded.'],
  'Seating chart': ['item', 250, 175, 'One 24 × 36 inch printed seating chart including basic layout. Extensive edits and easel ext — source note cut off here.'],
};

const CUT = [10, 15, 20, 25, 35];
const PRINTED = [15, 20, 30, 35, 45];

const items = [];

function groupOf(name) {
  const found = Object.entries(CATALOG).find((entry) => entry[1].includes(name));
  return found ? found[0] : 'Add-ons';
}

function add(row) {
  const n = items.length + 1;
  items.push({
    id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, '0')}`,
    group_name: row.group_name,
    name: row.name,
    variant: row.variant || '',
    unit: row.unit,
    retail_price: row.retail_price,
    wholesale_price: row.wholesale_price,
    supplier_cost: null,
    note: row.note,
    labor_profile: row.labor_profile,
    sort_order: n,
    active: true,
  });
}

function priced(name, variant, noteExtra) {
  const book = PRICE_BOOK[name];
  const note = noteExtra ? `${book[3]} ${noteExtra}` : book[3];
  add({
    group_name: groupOf(name),
    name,
    variant: variant || '',
    unit: book[0],
    retail_price: book[1],
    wholesale_price: book[2],
    note,
    labor_profile: PROFILE[name] || 'item',
  });
}

function missing(name, variant, unit, profile, why) {
  add({
    group_name: groupOf(name),
    name,
    variant: variant || '',
    unit: unit || 'item',
    retail_price: null,
    wholesale_price: null,
    note: `${TBD}. ${why}`,
    labor_profile: profile || PROFILE[name] || 'item',
  });
}

NUMBER_HEIGHTS.forEach((height, index) => {
  const note = 'Retail price per number location from the source arrays. Wholesale was not listed. Application amounts 5, 5, 5, 10, 10 sit beside these prices; the function was cut off, so they are not added.';
  add({
    group_name: 'Vehicle graphics',
    name: 'Vehicle numbers',
    variant: numberVariant(height, NUMBER_MATERIALS[0]),
    unit: 'item',
    retail_price: CUT[index],
    wholesale_price: null,
    note,
    labor_profile: 'numbers',
  });
  add({
    group_name: 'Vehicle graphics',
    name: 'Vehicle numbers',
    variant: numberVariant(height, NUMBER_MATERIALS[1]),
    unit: 'item',
    retail_price: PRINTED[index],
    wholesale_price: null,
    note,
    labor_profile: 'numbers',
  });
});

priced('Door lettering / logos');
priced('Vehicle striping', 'Solid-color cut vinyl', 'This is the only striping price in the source. It is the simple solid-color rate.');
missing('Vehicle striping', 'Print — standard vehicle vinyl', 'sqft', 'striping', 'Printed striping was not given its own price. Only the simple solid-color rate ($10 retail / $7 wholesale per sq ft) is in the source.');
missing('Vehicle striping', 'Print — premium cast', 'sqft', 'striping', 'Premium cast striping was not given its own price. Only the simple solid-color rate ($10 retail / $7 wholesale per sq ft) is in the source.');
['Fleet graphics package', 'Partial wrap', 'Full wrap', 'Reflective graphics', 'HIP reflective graphics', 'Chevrons', 'Window perforated film'].forEach((name) => priced(name));
['Standard print + laminate', 'Cast print + laminate', 'Print on customer vinyl', 'Print only', 'Print / laminate / contour-cut', 'Cut / weed / mask vinyl', 'Stickers / labels', 'Decals'].forEach((name) => priced(name));
priced('Yard signs');
['Coroplast signs', 'PVC signs', 'Aluminum / ACM signs', 'Acrylic signs', 'Vehicle magnets', 'Retractable banner', 'A-frame signs', 'Fabric / stretch backdrop'].forEach((name) => {
  missing(name, '', PROFILE[name] === 'item' ? 'item' : 'sqft', PROFILE[name], 'This service is in the catalog. The price table was cut off before it.');
});
['Rigid / foam-board signs', 'Posters / photo board', 'Standard banner', 'Mesh banner', 'Flags', 'Routed / dimensional letters', 'Window graphics', 'Wall graphics', 'Floor graphics'].forEach((name) => priced(name));
['Backdrop wrap — customer panels', 'Backdrop — fabricated & supplied', 'Arch / half-moon / insert panel', 'Foam display cubes / towers', 'Cardboard display cubes / towers', 'Reusable display structure', 'Freestanding stand / cutout', 'Welcome sign', 'Seating chart'].forEach((name) => priced(name));
['Event foam-board display', 'Dance-floor / floor graphic', 'Event banner', 'Event package', 'Display rental', 'Event delivery', 'Event setup', 'Event removal'].forEach((name) => {
  const unit = PROFILE[name] === 'floor' || PROFILE[name] === 'sign' ? 'sqft' : 'flat';
  missing(name, '', unit, PROFILE[name], 'This service is in the catalog. The price table was cut off before it. The unit is a placeholder until a price is entered.');
});

const apparelNote = '$0 here is not a garment or transfer price. Those are separate rows. Retail starting garment prices are T-shirt $12, apron $15, and hoodie $35. Wholesale garment prices and size-based transfer prices were not in the source.';
add({
  group_name: 'Apparel & badges',
  name: 'DTF graphics applied to apparel',
  variant: '',
  unit: 'item',
  retail_price: 0,
  wholesale_price: 0,
  note: apparelNote,
  labor_profile: 'apparel',
});
add({
  group_name: 'Apparel & badges',
  name: 'Apparel package',
  variant: '',
  unit: 'item',
  retail_price: 0,
  wholesale_price: 0,
  note: `${apparelNote} Use this when the order is a set of garments.`,
  labor_profile: 'apparel',
});
missing('PVC badges', '', 'item', 'item', 'This service is in the catalog. The price table was cut off before it.');

add({
  group_name: 'Apparel & badges', name: 'Standard T-shirt', variant: '', unit: 'item', retail_price: 12, wholesale_price: null,
  note: `Suggested starting retail selling price. ${TBD} for wholesale. An entered blank cost is priced at cost ÷ 0.60.`,
  labor_profile: 'garment',
});
add({
  group_name: 'Apparel & badges', name: 'Apron', variant: '', unit: 'item', retail_price: 15, wholesale_price: null,
  note: `Suggested starting retail selling price. ${TBD} for wholesale. An entered blank cost is priced at cost ÷ 0.60.`,
  labor_profile: 'garment',
});
add({
  group_name: 'Apparel & badges', name: 'Hoodie / sweatshirt', variant: '', unit: 'item', retail_price: 35, wholesale_price: null,
  note: `Suggested starting retail selling price. ${TBD} for wholesale. An entered blank cost is priced at cost ÷ 0.60.`,
  labor_profile: 'garment',
});
missing('Other garment', '', 'item', 'garment', 'No starting price was listed. Enter the blank cost on the estimate (cost ÷ 0.60) or add a price here.');
['Up to 4 inches', 'Up to 8 inches', 'Up to 12 inches', 'Over 12 inches'].forEach((band) => {
  missing('DTF transfer', band, 'item', 'transfer', 'Size-based combined transfer prices were cut off. Enter the transfer order cost on the estimate (cost ÷ 0.60, plus press).');
});

const designNote = 'No materials charge. This $0 is not a product price. Design time is Estimated labor at $75/hour: basic 0.5 h, custom 1.5 h, complex 3 h, once for the line.';
add({
  group_name: 'Design & labor', name: 'Design / layout', variant: '', unit: 'hour', retail_price: 0, wholesale_price: 0,
  note: designNote, labor_profile: 'design',
});
add({
  group_name: 'Design & labor', name: 'Artwork recreation / vector work', variant: '', unit: 'hour', retail_price: 0, wholesale_price: 0,
  note: designNote, labor_profile: 'design',
});
add({
  group_name: 'Design & labor', name: 'Installation only', variant: '', unit: 'hour', retail_price: 0, wholesale_price: 0,
  note: 'No materials charge. This $0 is not a product price. Enter the hours. Estimated labor uses the $75/hour rate. No automatic install formula was in the source.',
  labor_profile: 'install',
});
missing('Graphics removal', '', 'sqft', 'removal', 'No removal rate was in the source.');
missing('Custom service', '', 'flat', 'flat', 'No custom-service price was in the source.');

[
  ['Gloss laminate', 'finish'],
  ['Matte laminate', 'finish'],
  ['Dry-erase laminate', 'finish'],
  ['Anti-graffiti laminate', 'finish'],
  ['Rounded corners', 'shape'],
  ['Custom contour', 'shape'],
  ['Straight trim', 'edge'],
  ['Reinforced hems', 'edge'],
  ['Pole pocket top', 'edge'],
  ['Pole pockets top and bottom', 'edge'],
  ['Pole pockets sides', 'edge'],
  ['Standard H-stake', 'stake'],
  ['Heavy-duty H-stake', 'stake'],
  ['Grommet', 'grommet'],
].forEach(([name, kind]) => {
  add({
    group_name: 'Add-ons',
    name,
    variant: kind,
    unit: 'item',
    retail_price: null,
    wholesale_price: null,
    note: `${TBD}. Named in the calculator. The source says these are suggested selling prices, and the amounts were cut off.`,
    labor_profile: 'addon',
  });
});

export function examplePriceItems() {
  return items.map((row) => ({ ...row }));
}

export function exampleLaborRate() {
  return 75;
}

export function examplePricingSettings() {
  return {
    id: 1,
    labor_rate: exampleLaborRate(),
    labor_rules: defaultLaborRules(),
    material_margin: 0.4,
    example: false,
  };
}
