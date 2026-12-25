import type { Address, CardBrand, OnlineMethod, Order, OrderStatus, PaymentStatus, ServiceCategory, Slot, Unit } from './types';

export const money = (cents: number) => {
  const neg = cents < 0;
  const v = Math.abs(cents) / 100;
  return `${neg ? '-' : ''}$${v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
};

export const moneyShort = (cents: number) => (cents % 100 === 0 ? `$${cents / 100}` : money(cents));

export const unitLabel = (u: Unit) => (u === 'lb' ? 'lb' : u === 'pair' ? 'pair' : 'item');
export const perUnit = (cents: number, u: Unit) => `${money(cents)}/${unitLabel(u)}`;
export const qtyLabel = (qty: number, u: Unit) =>
  u === 'lb' ? `${qty} lb` : `${qty} ${u === 'pair' ? (qty === 1 ? 'pair' : 'pairs') : qty === 1 ? 'item' : 'items'}`;

export const uid = (prefix = 'id') => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const orderNumber = () => `CR-${Math.floor(10000 + Math.random() * 89999)}`;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const dayName = (d: number, long = false) => (long ? DAYS_LONG : DAYS)[d];

export const toDateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const fromDateKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const hour12 = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hr = h % 12 === 0 ? 12 : h % 12;
  return m ? `${hr}:${String(m).padStart(2, '0')} ${suffix}` : `${hr} ${suffix}`;
};

export const windowLabel = (w: string) => {
  const [a, b] = w.split('-');
  return `${hour12(a)} – ${hour12(b)}`;
};

export const relativeDay = (key: string) => {
  const d = fromDateKey(key);
  const today = fromDateKey(toDateKey(new Date()));
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
};

export const slotLabel = (s: Slot) => `${relativeDay(s.date)}, ${windowLabel(s.window)}`;

export const shortDate = (ts: number) => {
  const d = new Date(ts);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
};

export const fullDate = (ts: number) => {
  const d = new Date(ts);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
};

export const clock = (ts: number) => {
  const d = new Date(ts);
  return hour12(`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`);
};

export const timeAgo = (ts: number) => {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return 'Just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return shortDate(ts);
};

export const addressLine = (a: Address) => `${a.line1}${a.line2 ? `, ${a.line2}` : ''}`;
export const addressFull = (a: Address) => `${addressLine(a)}, ${a.city}, ${a.state} ${a.zip}`;

export const turnaroundLabel = (hrs: number) => (hrs <= 12 ? `${hrs} hr` : hrs <= 24 ? '24 hr' : hrs <= 48 ? '48 hr' : `${Math.round(hrs / 24)} days`);

export const brandLabel: Record<CardBrand, string> = { visa: 'Visa', mastercard: 'Mastercard', amex: 'Amex', discover: 'Discover' };

export const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};

export const initials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

export const CATEGORY_META: Record<ServiceCategory, { label: string; short: string; icon: string; blurb: string }> = {
  wash_fold: { label: 'Wash & Fold', short: 'Wash & Fold', icon: 'water-outline', blurb: 'Everyday laundry, washed, dried and neatly folded. Priced by the pound.' },
  dry_clean: { label: 'Dry Cleaning', short: 'Dry Clean', icon: 'shirt-outline', blurb: 'Expert care for suits, dresses and delicate fabrics. Returned on hangers.' },
  iron: { label: 'Press & Iron', short: 'Ironing', icon: 'flame-outline', blurb: 'Crisp, wrinkle-free pressing for clothes you have already washed.' },
  bedding: { label: 'Bedding & Bulky', short: 'Bedding', icon: 'bed-outline', blurb: 'Comforters, duvets, blankets and pillows in oversized machines.' },
  shoes: { label: 'Shoe Care', short: 'Shoes', icon: 'footsteps-outline', blurb: 'Deep cleaning and restoration for sneakers and leather shoes.' },
  alterations: { label: 'Alterations', short: 'Tailoring', icon: 'cut-outline', blurb: 'Hems, zippers, buttons and simple repairs by an in-house tailor.' },
};

export const CATEGORY_ORDER: ServiceCategory[] = ['wash_fold', 'dry_clean', 'iron', 'bedding', 'shoes', 'alterations'];

export const STATUS_META: Record<
  OrderStatus,
  { label: string; customer: string; partner: string; icon: string; tone: 'info' | 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  awaiting_payment: { label: 'Waiting for payment', customer: 'Finish paying to send your order to the laundry', partner: 'Waiting for payment', icon: 'card-outline', tone: 'warning' },
  placed: { label: 'Order placed', customer: 'Waiting for the laundry to confirm', partner: 'New request', icon: 'receipt-outline', tone: 'warning' },
  confirmed: { label: 'Confirmed', customer: 'Your pickup is scheduled', partner: 'Awaiting pickup', icon: 'checkmark-circle-outline', tone: 'info' },
  driver_to_pickup: { label: 'Driver on the way', customer: 'Your driver is heading to you', partner: 'Driver heading to customer', icon: 'car-outline', tone: 'info' },
  picked_up: { label: 'Picked up', customer: 'Your laundry is on its way to the cleaner', partner: 'In transit to you', icon: 'bag-handle-outline', tone: 'info' },
  processing: { label: 'Being cleaned', customer: 'Washing, drying and finishing', partner: 'In progress', icon: 'water-outline', tone: 'info' },
  ready: { label: 'Ready', customer: 'Clean, packed and ready for delivery', partner: 'Ready for delivery', icon: 'sparkles-outline', tone: 'success' },
  out_for_delivery: { label: 'Out for delivery', customer: 'Your fresh laundry is on its way', partner: 'Out for delivery', icon: 'navigate-outline', tone: 'info' },
  delivered: { label: 'Delivered', customer: 'Enjoy your fresh laundry', partner: 'Completed', icon: 'home-outline', tone: 'success' },
  cancelled: { label: 'Cancelled', customer: 'This order was cancelled', partner: 'Cancelled by customer', icon: 'close-circle-outline', tone: 'danger' },
  declined: { label: 'Declined', customer: 'The laundry could not take this order. You were not charged.', partner: 'Declined', icon: 'close-circle-outline', tone: 'danger' },
};

export const STATUS_FLOW: OrderStatus[] = ['placed', 'confirmed', 'driver_to_pickup', 'picked_up', 'processing', 'ready', 'out_for_delivery', 'delivered'];

export function pilotLabel({ pilot, status }: Order) {
  if (!pilot) return;
  if (status === 'delivered') return pilot.completedAt ? 'Completed' : 'Awaiting receipt';
  if (status === 'picked_up' && pilot.proposal) return 'Price approval needed';
  if (status === 'picked_up' && pilot.receivedAt) return 'At laundry';
  if (status === 'ready' && pilot.returnAssigned) return 'Return assigned';
}

export const customerPending = (o: Order) => isActive(o.status) || (o.status === 'delivered' && !!o.pilot && !o.pilot.completedAt);

export const isActive = (s: OrderStatus) => s !== 'delivered' && s !== 'cancelled' && s !== 'declined';
export const canCancel = (s: OrderStatus) => s === 'awaiting_payment' || s === 'placed' || s === 'confirmed';

/** How each payment state reads to the customer (and to admins, who see the same words). */
export const PAYMENT_META: Record<PaymentStatus, { label: string; tone: 'info' | 'success' | 'warning' | 'danger' | 'neutral'; icon: string }> = {
  none: { label: 'No payment', tone: 'neutral', icon: 'card-outline' },
  pending: { label: 'Waiting for payment', tone: 'warning', icon: 'time-outline' },
  failed: { label: 'Payment failed', tone: 'danger', icon: 'alert-circle-outline' },
  authorized: { label: 'Hold placed', tone: 'info', icon: 'lock-closed-outline' },
  paid: { label: 'Paid', tone: 'success', icon: 'checkmark-circle-outline' },
  balance_due: { label: 'Balance due', tone: 'danger', icon: 'alert-circle-outline' },
  partially_refunded: { label: 'Partly refunded', tone: 'info', icon: 'return-down-back-outline' },
  refunded: { label: 'Refunded', tone: 'neutral', icon: 'return-down-back-outline' },
  released: { label: 'Hold released', tone: 'neutral', icon: 'lock-open-outline' },
  free: { label: 'Covered by credit', tone: 'success', icon: 'gift-outline' },
  cash_due: { label: 'Cash on delivery', tone: 'warning', icon: 'cash-outline' },
  cash_collected: { label: 'Paid in cash', tone: 'success', icon: 'cash-outline' },
};

/** Online payment methods the admin can switch on, in the order checkout shows them. */
export const ONLINE_METHODS: { key: OnlineMethod; label: string; icon: string; note?: string }[] = [
  { key: 'card', label: 'Credit & debit cards', icon: 'card-outline', note: 'Visa, Mastercard, Amex, Discover' },
  { key: 'apple_pay', label: 'Apple Pay', icon: 'logo-apple' },
  { key: 'google_pay', label: 'Google Pay', icon: 'logo-google' },
  { key: 'cashapp', label: 'Cash App Pay', icon: 'cash-outline' },
  { key: 'amazon_pay', label: 'Amazon Pay', icon: 'logo-amazon' },
  { key: 'link', label: 'Link', icon: 'link-outline', note: "Stripe's one-click checkout" },
];

export const isValidEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());
export const digits = (s: string) => s.replace(/\D/g, '');
export const formatPhone = (s: string) => {
  const d = digits(s).slice(0, 10);
  if (d.length < 4) return d;
  if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
};

export const US_STATES = ['AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'];
