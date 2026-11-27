import { Business, PROMOS } from '@/config/brand';

import { fromDateKey, toDateKey } from './format';
import type { DayHours, Laundry, OrderLine, Pricing, Slot } from './types';

export function computePricing(opts: {
  laundry: Pick<Laundry, 'expressFeeCents' | 'deliveryFeeCents' | 'freeDeliveryOverCents' | 'state'>;
  lines: Pick<OrderLine, 'priceCents' | 'qty'>[];
  speed: 'standard' | 'express';
  tipCents?: number;
  promoCode?: string;
  availableCreditCents?: number;
  /** Ship-to state decides the tax rate. */
  state?: string;
}): Pricing {
  const { laundry, lines, speed } = opts;
  const subtotalCents = lines.reduce((s, l) => s + Math.round(l.priceCents * l.qty), 0);
  const expressFeeCents = speed === 'express' ? laundry.expressFeeCents : 0;
  let deliveryFeeCents = subtotalCents >= laundry.freeDeliveryOverCents ? 0 : laundry.deliveryFeeCents;
  const serviceFeeCents = subtotalCents === 0
    ? 0
    : Math.min(Business.serviceFeeMaxCents, Math.max(Business.serviceFeeMinCents, Math.round(subtotalCents * Business.serviceFeeRate)));

  let discountCents = 0;
  const promo = opts.promoCode ? PROMOS[opts.promoCode] : undefined;
  if (promo) {
    if (promo.kind === 'percent') discountCents = Math.min(promo.maxCents ?? Infinity, Math.round(subtotalCents * promo.value));
    if (promo.kind === 'flat') discountCents = Math.min(subtotalCents, promo.value);
    if (promo.kind === 'free_delivery') {
      discountCents = deliveryFeeCents;
      deliveryFeeCents = deliveryFeeCents; // shown, then discounted, so the saving is visible
    }
  }

  const taxRate = Business.serviceTaxByState[opts.state ?? laundry.state] ?? 0;
  const taxable = Math.max(0, subtotalCents + expressFeeCents - (promo?.kind === 'free_delivery' ? 0 : discountCents));
  const taxCents = Math.round(taxable * taxRate);
  const tipCents = opts.tipCents ?? 0;

  const beforeCredit = subtotalCents + expressFeeCents + deliveryFeeCents + serviceFeeCents - discountCents + taxCents;
  const creditCents = Math.min(opts.availableCreditCents ?? 0, Math.max(0, beforeCredit));
  const totalCents = Math.max(0, beforeCredit - creditCents) + tipCents;

  return { subtotalCents, expressFeeCents, deliveryFeeCents, serviceFeeCents, discountCents, creditCents, taxCents, tipCents, totalCents };
}

/** What the laundry earns on an order after platform commission. */
export const partnerPayout = (p: Pricing) => {
  const gross = p.subtotalCents + p.expressFeeCents;
  return Math.round(gross * (1 - Business.partnerCommissionRate));
};

export const PICKUP_WINDOWS = ['07:00-09:00', '09:00-11:00', '11:00-13:00', '13:00-15:00', '15:00-17:00', '17:00-19:00', '19:00-21:00'];

const startHour = (w: string) => Number(w.split('-')[0].split(':')[0]);
const endHour = (w: string) => Number(w.split('-')[1].split(':')[0]);

function isOpenFor(hours: DayHours[], date: Date, window: string) {
  const h = hours.find((x) => x.day === date.getDay());
  if (!h || h.closed) return false;
  const open = Number(h.open.split(':')[0]);
  const close = Number(h.close.split(':')[0]);
  return startHour(window) >= open && endHour(window) <= close;
}

export interface DaySlots {
  date: string;
  windows: { window: string; available: boolean }[];
}

/** Pickup windows for the next `days` days. Windows that start in under 60 minutes are unavailable. */
export function pickupSlots(hours: DayHours[], days = 7, now = new Date()): DaySlots[] {
  const out: DaySlots[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const windows = PICKUP_WINDOWS.map((w) => {
      let available = isOpenFor(hours, d, w);
      if (available && i === 0) {
        const cutoff = new Date(d);
        cutoff.setHours(startHour(w), 0, 0, 0);
        available = cutoff.getTime() - now.getTime() > 60 * 60 * 1000;
      }
      return { window: w, available };
    });
    out.push({ date: toDateKey(d), windows });
  }
  return out;
}

/** Delivery windows that respect the laundry's turnaround from the end of the pickup window. */
export function deliverySlots(hours: DayHours[], pickup: Slot, turnaroundHrs: number, days = 6): DaySlots[] {
  const base = fromDateKey(pickup.date);
  const readyAt = new Date(base);
  readyAt.setHours(endHour(pickup.window) + turnaroundHrs, 0, 0, 0);
  const out: DaySlots[] = [];
  for (let i = 0; out.length < days && i < 14; i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
    const windows = PICKUP_WINDOWS.map((w) => {
      const start = new Date(d);
      start.setHours(startHour(w), 0, 0, 0);
      return { window: w, available: isOpenFor(hours, d, w) && start.getTime() >= readyAt.getTime() };
    });
    if (windows.some((w) => w.available)) out.push({ date: toDateKey(d), windows });
  }
  return out;
}

export const firstAvailable = (days: DaySlots[]): Slot | undefined => {
  for (const d of days) {
    const w = d.windows.find((x) => x.available);
    if (w) return { date: d.date, window: w.window };
  }
  return undefined;
};

export function isOpenNow(hours: DayHours[], now = new Date()) {
  const h = hours.find((x) => x.day === now.getDay());
  if (!h || h.closed) return false;
  const mins = now.getHours() * 60 + now.getMinutes();
  const [oh, om] = h.open.split(':').map(Number);
  const [ch, cm] = h.close.split(':').map(Number);
  return mins >= oh * 60 + om && mins < ch * 60 + cm;
}
