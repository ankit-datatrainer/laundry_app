import { computePricing, deliverySlots, firstAvailable, pickupSlots } from '@/lib/pricing';
import { toDateKey } from '@/lib/format';
import type {
  Address,
  AppNotification,
  CarePreferences,
  DayHours,
  Driver,
  Laundry,
  NotificationPrefs,
  Order,
  OrderLine,
  OrderStatus,
  Review,
  ServiceCategory,
  ServiceItem,
  Unit,
  User,
} from '@/lib/types';

/* ------------------------------------------------------------------ */
/* Service catalogue                                                   */
/* ------------------------------------------------------------------ */

type Tpl = { key: string; category: ServiceCategory; name: string; description?: string; cents: number; unit: Unit; popular?: boolean };

export const SERVICE_TEMPLATES: Tpl[] = [
  { key: 'wf', category: 'wash_fold', name: 'Wash & Fold', description: 'Sorted, washed, tumble dried and folded.', cents: 195, unit: 'lb', popular: true },
  { key: 'wf_del', category: 'wash_fold', name: 'Delicates (hang dry)', description: 'Gentle cycle in mesh bags, air dried.', cents: 325, unit: 'lb' },
  { key: 'wf_sep', category: 'wash_fold', name: 'Whites, separated', description: 'Washed hot on their own with oxygen brightener.', cents: 225, unit: 'lb' },
  { key: 'dc_shirt', category: 'dry_clean', name: 'Dress shirt', description: 'Laundered and pressed, on a hanger.', cents: 375, unit: 'item', popular: true },
  { key: 'dc_blouse', category: 'dry_clean', name: 'Blouse', cents: 795, unit: 'item' },
  { key: 'dc_pants', category: 'dry_clean', name: 'Pants / slacks', cents: 895, unit: 'item', popular: true },
  { key: 'dc_sweater', category: 'dry_clean', name: 'Sweater', cents: 950, unit: 'item' },
  { key: 'dc_blazer', category: 'dry_clean', name: 'Blazer / jacket', cents: 1250, unit: 'item' },
  { key: 'dc_suit', category: 'dry_clean', name: 'Two-piece suit', cents: 2195, unit: 'item', popular: true },
  { key: 'dc_dress', category: 'dry_clean', name: 'Dress', cents: 1695, unit: 'item' },
  { key: 'dc_coat', category: 'dry_clean', name: 'Coat', description: 'Wool, down or trench.', cents: 2495, unit: 'item' },
  { key: 'dc_tie', category: 'dry_clean', name: 'Tie / scarf', cents: 550, unit: 'item' },
  { key: 'ir_shirt', category: 'iron', name: 'Shirt, press only', cents: 325, unit: 'item', popular: true },
  { key: 'ir_pants', category: 'iron', name: 'Pants, press only', cents: 495, unit: 'item' },
  { key: 'ir_dress', category: 'iron', name: 'Dress, press only', cents: 895, unit: 'item' },
  { key: 'ir_linen', category: 'iron', name: 'Table linen', cents: 695, unit: 'item' },
  { key: 'bd_comf', category: 'bedding', name: 'Comforter', description: 'Any size, synthetic or down.', cents: 3495, unit: 'item', popular: true },
  { key: 'bd_duvet', category: 'bedding', name: 'Duvet cover', cents: 1795, unit: 'item' },
  { key: 'bd_sheets', category: 'bedding', name: 'Sheet set', description: 'Fitted, flat and two pillowcases.', cents: 1595, unit: 'item' },
  { key: 'bd_blanket', category: 'bedding', name: 'Blanket / throw', cents: 1695, unit: 'item' },
  { key: 'bd_pillow', category: 'bedding', name: 'Pillow', cents: 1095, unit: 'item' },
  { key: 'sh_sneak', category: 'shoes', name: 'Sneaker deep clean', description: 'Uppers, midsoles and laces.', cents: 2500, unit: 'pair', popular: true },
  { key: 'sh_leather', category: 'shoes', name: 'Leather clean & polish', cents: 1995, unit: 'pair' },
  { key: 'sh_suede', category: 'shoes', name: 'Suede refresh', cents: 2995, unit: 'pair' },
  { key: 'al_hem', category: 'alterations', name: 'Hem pants', cents: 1600, unit: 'item', popular: true },
  { key: 'al_zip', category: 'alterations', name: 'Replace zipper', cents: 2200, unit: 'item' },
  { key: 'al_button', category: 'alterations', name: 'Sew on button', cents: 300, unit: 'item' },
  { key: 'al_waist', category: 'alterations', name: 'Take in waist', cents: 2000, unit: 'item' },
];

/** Round to a friendly .x5 / .x9 price. */
const tidy = (cents: number) => {
  const r = Math.round(cents / 5) * 5;
  return Math.max(50, r);
};

export function buildServices(laundryId: string, categories: ServiceCategory[], multiplier = 1, skip: string[] = []): ServiceItem[] {
  return SERVICE_TEMPLATES.filter((t) => categories.includes(t.category) && !skip.includes(t.key)).map((t) => ({
    id: `${laundryId}_${t.key}`,
    category: t.category,
    name: t.name,
    description: t.description,
    priceCents: tidy(t.cents * multiplier),
    unit: t.unit,
    popular: t.popular,
    available: true,
  }));
}

export const hoursPreset = (open: string, close: string, opts: { sunClosed?: boolean; satClose?: string; sunOpen?: string; sunClose?: string } = {}): DayHours[] =>
  [0, 1, 2, 3, 4, 5, 6].map((day) => ({
    day,
    open: day === 0 ? (opts.sunOpen ?? open) : open,
    close: day === 0 ? (opts.sunClose ?? close) : day === 6 ? (opts.satClose ?? close) : close,
    closed: day === 0 ? !!opts.sunClosed : false,
  }));

/* ------------------------------------------------------------------ */
/* Laundries (fictional businesses)                                    */
/* ------------------------------------------------------------------ */

const ALL: ServiceCategory[] = ['wash_fold', 'dry_clean', 'iron', 'bedding', 'shoes', 'alterations'];
const DAY = 86400000;

type L = Omit<Laundry, 'services' | 'createdAt' | 'acceptingOrders' | 'state' | 'city'> & { cats: ServiceCategory[]; mult: number; skip?: string[] };

const RAW: L[] = [
  {
    id: 'l_fold_feather', name: 'Fold & Feather', tagline: 'Small-batch laundry, folded like a boutique', neighborhood: 'Park Slope',
    about: 'A family-run wash house on 7th Avenue. Every order gets its own machine, is never mixed with another customer\'s load, and is hand folded and wrapped in paper.',
    address: '412 7th Ave', zip: '11215', phone: '(718) 555-0142', distanceMi: 0.6, rating: 4.9, reviewCount: 1284, priceLevel: 2,
    turnaroundHrs: 24, expressAvailable: true, expressFeeCents: 900, expressHrs: 8, minOrderCents: 3000, deliveryFeeCents: 399, freeDeliveryOverCents: 4500,
    tags: ['Top rated', 'Own machine per order', 'Paper wrapped'], eco: false, hours: hoursPreset('07:00', '21:00', { sunOpen: '09:00', sunClose: '19:00' }),
    cover: { colors: ['#0F5C4D', '#5FBFA5'], pattern: 'bubbles', icon: 'water' }, featured: true, yearsInBusiness: 11, ordersCompleted: 48200,
    cats: ['wash_fold', 'dry_clean', 'iron', 'bedding'], mult: 1, ownerId: 'u_partner',
  },
  {
    id: 'l_daily_press', name: 'The Daily Press', tagline: 'Dry cleaning for people who notice the details', neighborhood: 'Brooklyn Heights',
    about: 'Third-generation dry cleaners specialising in tailoring, suiting and formalwear. Hand-finished pressing and a solvent-free wet-clean option on request.',
    address: '88 Montague St', zip: '11201', phone: '(718) 555-0177', distanceMi: 1.4, rating: 4.8, reviewCount: 932, priceLevel: 3,
    turnaroundHrs: 48, expressAvailable: true, expressFeeCents: 1200, expressHrs: 24, minOrderCents: 3500, deliveryFeeCents: 499, freeDeliveryOverCents: 6000,
    tags: ['Suit specialists', 'Hand finished', 'In-house tailor'], eco: false, hours: hoursPreset('07:00', '19:00', { sunClosed: true, satClose: '17:00' }),
    cover: { colors: ['#1E2A4A', '#6C7FD1'], pattern: 'stripes', icon: 'shirt' }, featured: true, yearsInBusiness: 34, ordersCompleted: 126000,
    cats: ['dry_clean', 'iron', 'alterations', 'bedding'], mult: 1.18,
  },
  {
    id: 'l_evergreen', name: 'Evergreen Eco Wash', tagline: 'Cold-water, plant-based, plastic-free', neighborhood: 'Williamsburg',
    about: 'Brooklyn\'s first carbon-neutral wash house. High-efficiency machines, fragrance-free plant-based detergent by default, and delivery by e-bike in reusable bags.',
    address: '231 Bedford Ave', zip: '11211', phone: '(718) 555-0119', distanceMi: 2.1, rating: 4.8, reviewCount: 761, priceLevel: 2,
    turnaroundHrs: 24, expressAvailable: false, expressFeeCents: 0, expressHrs: 24, minOrderCents: 3000, deliveryFeeCents: 299, freeDeliveryOverCents: 4000,
    tags: ['Eco certified', 'E-bike delivery', 'Fragrance free'], eco: true, hours: hoursPreset('08:00', '20:00'),
    cover: { colors: ['#2E6B3A', '#B5D86A'], pattern: 'arcs', icon: 'leaf' }, featured: true, yearsInBusiness: 6, ordersCompleted: 31900,
    cats: ['wash_fold', 'bedding', 'iron'], mult: 1.08,
  },
  {
    id: 'l_brightside', name: 'Brightside Wash House', tagline: 'Fast, friendly and open late', neighborhood: 'Crown Heights',
    about: 'A neighbourhood laundromat with a serious delivery operation. Same-day turnaround on orders picked up before noon, seven days a week.',
    address: '745 Franklin Ave', zip: '11238', phone: '(718) 555-0163', distanceMi: 1.1, rating: 4.6, reviewCount: 2140, priceLevel: 1,
    turnaroundHrs: 24, expressAvailable: true, expressFeeCents: 700, expressHrs: 6, minOrderCents: 2500, deliveryFeeCents: 299, freeDeliveryOverCents: 3500,
    tags: ['Best value', 'Same-day', 'Open late'], eco: false, hours: hoursPreset('06:00', '23:00'),
    cover: { colors: ['#C2571A', '#F4B860'], pattern: 'rings', icon: 'sunny' }, yearsInBusiness: 8, ordersCompleted: 88400,
    cats: ['wash_fold', 'bedding', 'iron', 'dry_clean'], mult: 0.86, skip: ['dc_coat', 'dc_tie', 'ir_linen'],
  },
  {
    id: 'l_juniper', name: 'Juniper Laundry Studio', tagline: 'Garment care for wardrobes you love', neighborhood: 'Cobble Hill',
    about: 'A boutique studio for delicate fabrics: silk, cashmere, linen and vintage. Each piece is inspected, treated by hand and returned in a breathable garment bag.',
    address: '176 Court St', zip: '11201', phone: '(718) 555-0128', distanceMi: 1.7, rating: 4.9, reviewCount: 418, priceLevel: 3,
    turnaroundHrs: 48, expressAvailable: true, expressFeeCents: 1500, expressHrs: 24, minOrderCents: 4000, deliveryFeeCents: 599, freeDeliveryOverCents: 7500,
    tags: ['Delicates experts', 'Hand treated', 'Garment bags'], eco: true, hours: hoursPreset('08:00', '19:00', { sunClosed: true }),
    cover: { colors: ['#5B3A6E', '#D49AC8'], pattern: 'waves', icon: 'flower' }, yearsInBusiness: 5, ordersCompleted: 12700,
    cats: ['dry_clean', 'wash_fold', 'iron', 'alterations'], mult: 1.3, skip: ['wf_sep'],
  },
  {
    id: 'l_suds_social', name: 'Suds Social', tagline: 'Big loads, bedding and everything bulky', neighborhood: 'Bushwick',
    about: 'Oversized 80 lb machines built for comforters, family loads and Airbnb turnovers. Volume discounts for weekly customers.',
    address: '1090 Broadway', zip: '11221', phone: '(718) 555-0186', distanceMi: 3.2, rating: 4.5, reviewCount: 1503, priceLevel: 1,
    turnaroundHrs: 24, expressAvailable: true, expressFeeCents: 800, expressHrs: 8, minOrderCents: 2500, deliveryFeeCents: 399, freeDeliveryOverCents: 4000,
    tags: ['Bulky items', 'Family loads', 'Host friendly'], eco: false, hours: hoursPreset('07:00', '22:00'),
    cover: { colors: ['#1B5E8C', '#7CC8E8'], pattern: 'grid', icon: 'bed' }, yearsInBusiness: 9, ordersCompleted: 67300,
    cats: ['wash_fold', 'bedding'], mult: 0.9,
  },
  {
    id: 'l_harbor', name: 'Harbor Street Cleaners', tagline: 'Shirts, suits and shoe care under one roof', neighborhood: 'DUMBO',
    about: 'A full-service cleaner two blocks from the waterfront, with a dedicated shoe-care bench and a tailor on site Tuesday through Saturday.',
    address: '55 Water St', zip: '11201', phone: '(718) 555-0104', distanceMi: 1.9, rating: 4.7, reviewCount: 689, priceLevel: 2,
    turnaroundHrs: 48, expressAvailable: true, expressFeeCents: 1000, expressHrs: 24, minOrderCents: 3000, deliveryFeeCents: 399, freeDeliveryOverCents: 5000,
    tags: ['Shoe care', 'Tailor on site', 'Office pickups'], eco: false, hours: hoursPreset('07:00', '20:00', { sunOpen: '10:00', sunClose: '17:00' }),
    cover: { colors: ['#22333B', '#8FB8C9'], pattern: 'waves', icon: 'boat' }, yearsInBusiness: 15, ordersCompleted: 54100,
    cats: ALL, mult: 1.05, skip: ['wf_del', 'wf_sep'],
  },
  {
    id: 'l_marigold', name: 'Marigold Wash & Fold', tagline: 'Sensitive-skin laundry done right', neighborhood: 'Fort Greene',
    about: 'Hypoallergenic and scent-free by default, with a dedicated allergen-free line for babies and sensitive skin. Pediatrician recommended.',
    address: '302 DeKalb Ave', zip: '11205', phone: '(718) 555-0155', distanceMi: 0.9, rating: 4.7, reviewCount: 356, priceLevel: 2,
    turnaroundHrs: 24, expressAvailable: true, expressFeeCents: 900, expressHrs: 8, minOrderCents: 3000, deliveryFeeCents: 349, freeDeliveryOverCents: 4500,
    tags: ['Hypoallergenic', 'Baby safe', 'Scent free'], eco: true, hours: hoursPreset('07:00', '20:00'),
    cover: { colors: ['#B8860B', '#F6D776'], pattern: 'bubbles', icon: 'happy' }, yearsInBusiness: 3, ordersCompleted: 9800,
    cats: ['wash_fold', 'bedding', 'iron'], mult: 1.04, isNew: true,
  },
];

export const seedLaundries = (now = Date.now()): Laundry[] =>
  RAW.map(({ cats, mult, skip, ...l }) => ({
    ...l,
    city: 'Brooklyn',
    state: 'NY',
    acceptingOrders: true,
    services: buildServices(l.id, cats, mult, skip),
    createdAt: now - l.yearsInBusiness * 365 * DAY,
  }));

/* ------------------------------------------------------------------ */
/* Reviews                                                             */
/* ------------------------------------------------------------------ */

const REVIEW_POOL: { author: string; rating: number; text: string; tags?: string[] }[] = [
  { author: 'Maya R.', rating: 5, text: 'Picked up at 8am, back by dinner, and folded better than I have ever managed. The paper wrap is a lovely touch.', tags: ['On time', 'Neatly folded'] },
  { author: 'Daniel K.', rating: 5, text: 'My shirts came back crisp and on hangers exactly as requested. Driver texted when he was two minutes away.', tags: ['Great pressing', 'Friendly driver'] },
  { author: 'Sofia L.', rating: 4, text: 'Really good clean and everything smelled fresh without being perfumed. Delivery ran about ten minutes late but they let me know.', tags: ['Fresh scent'] },
  { author: 'Jamal W.', rating: 5, text: 'Got a red wine stain out of a linen shirt I had written off. Weighed in the app with a photo so there were no surprises on price.', tags: ['Stain removal', 'Fair pricing'] },
  { author: 'Hannah P.', rating: 5, text: 'Sensitive skin in our house and the scent-free option actually is scent free. Will be weekly from now on.', tags: ['Hypoallergenic'] },
  { author: 'Chris T.', rating: 4, text: 'Solid wash and fold at a fair price. One sock went missing, they credited me straight away without any back and forth.', tags: ['Good support'] },
  { author: 'Priyanka S.', rating: 5, text: 'Comforter came back fluffier than when I bought it. Booking took under a minute.', tags: ['Bulky items', 'Easy booking'] },
  { author: 'Tom B.', rating: 5, text: 'Suit pressed perfectly for a wedding with one day of notice. Express was worth every dollar.', tags: ['Express', 'Great pressing'] },
  { author: 'Elena G.', rating: 3, text: 'Clean was great but my pickup window slipped by half an hour. Good communication though.', tags: ['Communication'] },
  { author: 'Marcus D.', rating: 5, text: 'Everything sorted by person like I asked in the notes. Whoever reads the instructions here deserves a raise.', tags: ['Followed instructions'] },
];

export const seedReviews = (laundries: Laundry[], now = Date.now()): Review[] => {
  const out: Review[] = [];
  laundries.forEach((l, li) => {
    const count = 4 + (li % 3);
    for (let i = 0; i < count; i++) {
      const r = REVIEW_POOL[(li * 3 + i * 7) % REVIEW_POOL.length];
      out.push({
        id: `r_${l.id}_${i}`,
        laundryId: l.id,
        author: r.author,
        rating: r.rating,
        text: r.text,
        tags: r.tags,
        at: now - (2 + i * 6 + li) * DAY,
        reply: i === 2 ? { text: `Thank you for the kind words, and for the feedback. See you next week. — ${l.name}`, at: now - (1 + i * 6 + li) * DAY } : undefined,
      });
    }
  });
  return out;
};

/* ------------------------------------------------------------------ */
/* Users                                                               */
/* ------------------------------------------------------------------ */

export const defaultCarePrefs: CarePreferences = { detergent: 'standard', waterTemp: 'cold', dryHeat: 'medium', softener: false, finish: 'fold', starch: 'none', notes: '' };
export const defaultNotifPrefs: NotificationPrefs = { orderUpdates: true, promotions: false, reminders: true, sms: false };

export const DEMO = {
  customerEmail: 'demo@crisply.app',
  partnerEmail: 'partner@crisply.app',
  password: 'Fresh2026!',
};

const homeAddress: Address = { id: 'a_home', label: 'Home', line1: '284 Prospect Pl', line2: 'Apt 3B', city: 'Brooklyn', state: 'NY', zip: '11238', instructions: 'Buzz 3B. Leave with the doorman if I am out.' };
const workAddress: Address = { id: 'a_work', label: 'Work', line1: '20 Jay St', line2: 'Suite 410', city: 'Brooklyn', state: 'NY', zip: '11201', instructions: 'Front desk, 4th floor.' };

export const seedUsers = (now = Date.now()): User[] => [
  {
    id: 'u_demo', name: 'Alex Morgan', email: DEMO.customerEmail, phone: '(347) 555-0198',
    passwordHash: 'ebbc197346bd41b2b0c0c9cdc2bb5091499570762e28ee4ac11949a231af06c0',
    role: 'customer', createdAt: now - 210 * DAY,
    addresses: [homeAddress, workAddress], defaultAddressId: 'a_home',
    payments: [
      { id: 'p_visa', brand: 'visa', last4: '4242', exp: '08/29', holder: 'Alex Morgan' },
      { id: 'p_amex', brand: 'amex', last4: '1005', exp: '03/28', holder: 'Alex Morgan' },
    ],
    defaultPaymentId: 'p_visa',
    carePrefs: { ...defaultCarePrefs, detergent: 'hypoallergenic', notes: 'Please keep gym clothes separate.' },
    notifPrefs: defaultNotifPrefs, favorites: ['l_fold_feather', 'l_evergreen'], creditCents: 1000, referralCode: 'ALEX-FRESH', hiddenReviewIds: [], usedPromos: ['FRESH20'], isDemo: true,
  },
  {
    id: 'u_partner', name: 'Priya Shah', email: DEMO.partnerEmail, phone: '(718) 555-0142',
    passwordHash: '6e07b981474c01e57ae87d69e82170201a26d1574578501c1a0fe1db0eba33ef',
    role: 'partner', laundryId: 'l_fold_feather', createdAt: now - 400 * DAY,
    addresses: [], payments: [], carePrefs: defaultCarePrefs, notifPrefs: { ...defaultNotifPrefs, promotions: false },
    favorites: [], creditCents: 0, referralCode: 'PRIYA-FRESH', hiddenReviewIds: [], usedPromos: [], isDemo: true,
  },
];

/* ------------------------------------------------------------------ */
/* Orders                                                              */
/* ------------------------------------------------------------------ */

export const DRIVERS: Driver[] = [
  { name: 'Luis M.', vehicle: 'White Toyota Sienna', plate: 'KJR-4821', rating: 4.9, phone: '(718) 555-0131' },
  { name: 'Aisha N.', vehicle: 'Blue Honda Odyssey', plate: 'HVD-2207', rating: 5.0, phone: '(718) 555-0172' },
  { name: 'Ben O.', vehicle: 'Cargo e-bike', plate: 'Bike 14', rating: 4.8, phone: '(718) 555-0190' },
  { name: 'Grace H.', vehicle: 'Silver Ford Transit', plate: 'LMN-9034', rating: 4.9, phone: '(718) 555-0115' },
];

const FLOW: OrderStatus[] = ['placed', 'confirmed', 'driver_to_pickup', 'picked_up', 'processing', 'ready', 'out_for_delivery', 'delivered'];

function mkOrder(
  laundries: Laundry[],
  o: {
    id: string; number: string; laundryId: string; customer: { id: string; name: string; phone: string; address: Address; prefs?: Partial<CarePreferences> };
    items: [string, number][]; status: OrderStatus; createdAgoMs: number; speed?: 'standard' | 'express'; tipCents?: number; simulated?: boolean;
    pickupInDays?: number; rated?: boolean; weighed?: boolean; now: number;
  },
): Order {
  const laundry = laundries.find((l) => l.id === o.laundryId)!;
  const lines: OrderLine[] = o.items.map(([key, qty]) => {
    const s = laundry.services.find((x) => x.id === `${laundry.id}_${key}`)!;
    return { itemId: s.id, name: s.name, category: s.category, unit: s.unit, priceCents: s.priceCents, qty };
  });
  const speed = o.speed ?? 'standard';
  const pricing = computePricing({ laundry, lines, speed, tipCents: o.tipCents ?? 0, state: o.customer.address.state });
  const createdAt = o.now - o.createdAgoMs;
  const idx = FLOW.indexOf(o.status);
  const steps = idx >= 0 ? FLOW.slice(0, idx + 1) : (['placed', o.status] as OrderStatus[]);
  const span = Math.min(o.createdAgoMs, (speed === 'express' ? laundry.expressHrs : laundry.turnaroundHrs) * 3600000 + 4 * 3600000);
  const timeline = steps.map((status, i) => ({ status, at: Math.round(createdAt + (steps.length === 1 ? 0 : (span * i) / Math.max(1, FLOW.length - 1))) }));
  const pickupDate = new Date(createdAt + (o.pickupInDays ?? 0) * DAY);
  const deliveryDate = new Date(pickupDate.getTime() + Math.ceil((speed === 'express' ? laundry.expressHrs : laundry.turnaroundHrs) / 24) * DAY);
  const hasWeight = lines.some((l) => l.unit === 'lb');
  const weighed = o.weighed ?? idx >= FLOW.indexOf('processing');
  // Orders that have not been collected yet always get real upcoming windows, whatever time the app is first opened.
  const upcoming = o.status === 'placed' || o.status === 'confirmed';
  const days = upcoming ? pickupSlots(laundry.hours, 7, new Date(o.now)) : [];
  const open = days.flatMap((d) => d.windows.filter((w) => w.available).map((w) => ({ date: d.date, window: w.window })));
  const nextPickup = open[Math.min(open.length - 1, (o.pickupInDays ?? 0) * 3)];
  const nextDelivery = nextPickup && firstAvailable(deliverySlots(laundry.hours, nextPickup, speed === 'express' ? laundry.expressHrs : laundry.turnaroundHrs));
  return {
    id: o.id, number: o.number, customerId: o.customer.id, customerName: o.customer.name, customerPhone: o.customer.phone,
    laundryId: laundry.id, laundryName: laundry.name, lines, speed,
    pickup: nextPickup ?? { date: toDateKey(pickupDate), window: o.pickupInDays ? '09:00-11:00' : '17:00-19:00' },
    delivery: nextDelivery ?? { date: toDateKey(deliveryDate), window: '17:00-19:00' },
    address: o.customer.address, carePrefs: { ...defaultCarePrefs, ...o.customer.prefs }, pricing,
    estimated: hasWeight && !weighed,
    actualWeightLb: hasWeight && weighed ? lines.filter((l) => l.unit === 'lb').reduce((s, l) => s + l.qty, 0) : undefined,
    paymentLabel: 'Visa •••• 4242', status: o.status, timeline, createdAt,
    driver: DRIVERS[(o.number.charCodeAt(o.number.length - 1) + o.number.charCodeAt(o.number.length - 2)) % DRIVERS.length],
    rated: o.rated, simulated: o.simulated ?? false,
  };
}

const guest = (id: string, name: string, phone: string, line1: string, zip: string, line2?: string, prefs?: Partial<CarePreferences>) => ({
  id, name, phone, prefs,
  address: { id: `a_${id}`, label: 'Home', line1, line2, city: 'Brooklyn', state: 'NY', zip } as Address,
});

export const seedOrders = (laundries: Laundry[], users: User[], now = Date.now()): Order[] => {
  const demo = users[0];
  const alex = { id: demo.id, name: demo.name, phone: demo.phone, address: demo.addresses[0], prefs: demo.carePrefs };
  const H = 3600000;
  const g = [
    guest('g1', 'Jordan Ellis', '(347) 555-0111', '51 St Marks Ave', '11217', 'Apt 2', { detergent: 'scent_free' }),
    guest('g2', 'Renee Castillo', '(929) 555-0123', '618 Carroll St', '11215', undefined, { finish: 'hang', notes: 'Hang all work shirts please.' }),
    guest('g3', 'Sam Whitaker', '(646) 555-0144', '77 Berkeley Pl', '11217', 'Garden level'),
    guest('g4', 'Nadia Farouk', '(347) 555-0166', '340 6th Ave', '11215', 'Apt 4R', { detergent: 'eco', waterTemp: 'cold' }),
    guest('g5', 'Owen Brandt', '(917) 555-0182', '129 Lincoln Pl', '11217'),
    guest('g6', 'Leah Kim', '(929) 555-0107', '455 5th St', '11215', 'Apt 1'),
  ];
  const F = 'l_fold_feather';
  const mk = (o: Omit<Parameters<typeof mkOrder>[1], 'now'>) => mkOrder(laundries, { ...o, now });
  return [
    // Demo customer history
    mk({ id: 'o_demo_live', number: 'CR-48213', laundryId: 'l_evergreen', customer: alex, items: [['wf', 18], ['bd_sheets', 1]], status: 'picked_up', createdAgoMs: 3 * H, tipCents: 500, simulated: true, weighed: false }),
    mk({ id: 'o_demo_1', number: 'CR-47120', laundryId: F, customer: alex, items: [['wf', 22], ['dc_shirt', 4]], status: 'delivered', createdAgoMs: 9 * DAY, tipCents: 600, rated: true }),
    mk({ id: 'o_demo_2', number: 'CR-45877', laundryId: 'l_daily_press', customer: alex, items: [['dc_suit', 1], ['dc_shirt', 3], ['al_hem', 1]], status: 'delivered', createdAgoMs: 23 * DAY, tipCents: 500 }),
    mk({ id: 'o_demo_3', number: 'CR-44302', laundryId: 'l_evergreen', customer: alex, items: [['wf', 15]], status: 'delivered', createdAgoMs: 41 * DAY, tipCents: 400, rated: true }),
    // Partner (Fold & Feather) pipeline
    mk({ id: 'o_p_new1', number: 'CR-48251', laundryId: F, customer: g[0], items: [['wf', 14], ['bd_comf', 1]], status: 'placed', createdAgoMs: 6 * 60000, pickupInDays: 1 }),
    mk({ id: 'o_p_new2', number: 'CR-48247', laundryId: F, customer: g[1], items: [['dc_shirt', 6], ['dc_pants', 2]], status: 'placed', createdAgoMs: 19 * 60000, speed: 'express' }),
    mk({ id: 'o_p_conf', number: 'CR-48230', laundryId: F, customer: g[2], items: [['wf', 24]], status: 'confirmed', createdAgoMs: 2 * H, pickupInDays: 1 }),
    mk({ id: 'o_p_proc1', number: 'CR-48198', laundryId: F, customer: g[3], items: [['wf', 16], ['wf_del', 4]], status: 'processing', createdAgoMs: 7 * H, tipCents: 400 }),
    mk({ id: 'o_p_proc2', number: 'CR-48190', laundryId: F, customer: g[4], items: [['wf', 30], ['bd_sheets', 2]], status: 'picked_up', createdAgoMs: 4 * H, weighed: false }),
    mk({ id: 'o_p_ready', number: 'CR-48161', laundryId: F, customer: g[5], items: [['dc_suit', 1], ['ir_shirt', 5]], status: 'ready', createdAgoMs: 22 * H, tipCents: 300 }),
    // Completed history for earnings
    ...[1, 1, 2, 2, 3, 3, 3, 4, 5, 5, 6, 6, 8, 9, 11, 12].map((d, i) =>
      mk({
        id: `o_p_done${i}`, number: `CR-4${7900 - i * 37}`, laundryId: F, customer: g[i % g.length],
        items: i % 3 === 0 ? [['wf', 18 + (i % 5) * 3], ['dc_shirt', 3]] : i % 3 === 1 ? [['wf', 12 + (i % 4) * 4]] : [['bd_comf', 1], ['wf', 20], ['ir_shirt', 4]],
        status: 'delivered', createdAgoMs: d * DAY + (i % 5) * H, tipCents: 300 + (i % 4) * 100, speed: i % 5 === 0 ? 'express' : 'standard',
      }),
    ),
  ];
};

export const seedNotifications = (now = Date.now()): AppNotification[] => [
  { id: 'n1', userId: 'u_demo', kind: 'order', title: 'Laundry picked up', body: 'Order CR-48213 is on its way to Evergreen Eco Wash.', at: now - 40 * 60000, read: false, orderId: 'o_demo_live' },
  { id: 'n2', userId: 'u_demo', kind: 'promo', title: 'You have $10 in credit', body: 'It will be applied automatically at checkout.', at: now - 2 * DAY, read: false },
  { id: 'n3', userId: 'u_demo', kind: 'order', title: 'Delivered', body: 'Order CR-47120 from Fold & Feather was delivered. How did it go?', at: now - 8 * DAY, read: true, orderId: 'o_demo_1' },
  { id: 'n4', userId: 'u_partner', kind: 'partner', title: 'New order request', body: 'Jordan Ellis requested a wash & fold pickup. Tap to review.', at: now - 6 * 60000, read: false, orderId: 'o_p_new1' },
  { id: 'n5', userId: 'u_partner', kind: 'partner', title: 'Express order request', body: 'Renee Castillo placed an express dry-cleaning order.', at: now - 19 * 60000, read: false, orderId: 'o_p_new2' },
  { id: 'n6', userId: 'u_partner', kind: 'system', title: 'Weekly payout sent', body: 'Your payout for last week is on its way to your bank.', at: now - 3 * DAY, read: true },
];
