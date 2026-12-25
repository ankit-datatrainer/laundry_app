export type Role = 'customer' | 'partner' | 'admin';
export type ThemePref = 'system' | 'light' | 'dark';

export type ServiceCategory = 'wash_fold' | 'dry_clean' | 'iron' | 'bedding' | 'shoes' | 'alterations';
export type Unit = 'lb' | 'item' | 'pair';

export interface ServiceItem {
  id: string;
  category: ServiceCategory;
  name: string;
  description?: string;
  priceCents: number;
  unit: Unit;
  popular?: boolean;
  available: boolean;
}

export interface DayHours {
  /** 0 = Sunday */
  day: number;
  open: string; // "07:00"
  close: string; // "21:00"
  closed?: boolean;
}

export type CoverPattern = 'bubbles' | 'waves' | 'stripes' | 'rings' | 'grid' | 'arcs';

export interface Laundry {
  id: string;
  name: string;
  tagline: string;
  about: string;
  neighborhood: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  phone: string;
  distanceMi: number;
  rating: number;
  reviewCount: number;
  priceLevel: 1 | 2 | 3;
  serviceZips?: string[];
  serviceRules?: string;
  sameDayLimit?: number;
  cutoffHour?: number;
  turnaroundHrs: number;
  expressAvailable: boolean;
  expressFeeCents: number;
  expressHrs: number;
  minOrderCents: number;
  deliveryFeeCents: number;
  freeDeliveryOverCents: number;
  tags: string[];
  eco: boolean;
  acceptingOrders: boolean;
  hours: DayHours[];
  services: ServiceItem[];
  cover: { colors: [string, string]; pattern: CoverPattern; icon: string };
  ownerId?: string;
  isNew?: boolean;
  featured?: boolean;
  /** Checked by Crisply admins. */
  verified?: boolean;
  /** Hidden from customers by an admin. */
  suspended?: boolean;
  yearsInBusiness: number;
  ordersCompleted: number;
  createdAt: number;
}

export interface Review {
  id: string;
  laundryId: string;
  orderId?: string;
  userId?: string;
  author: string;
  rating: number;
  text: string;
  tags?: string[];
  at: number;
  reply?: { text: string; at: number };
}

export interface Address {
  id: string;
  label: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  zip: string;
  instructions?: string;
}

export type CardBrand = 'visa' | 'mastercard' | 'amex' | 'discover';
export interface PaymentMethod {
  id: string;
  brand: CardBrand;
  last4: string;
  exp: string;
  holder: string;
}

export interface CarePreferences {
  detergent: 'standard' | 'hypoallergenic' | 'scent_free' | 'eco';
  waterTemp: 'cold' | 'warm' | 'hot';
  dryHeat: 'low' | 'medium' | 'high';
  softener: boolean;
  finish: 'fold' | 'hang';
  starch: 'none' | 'light' | 'heavy';
  notes: string;
}

export interface NotificationPrefs {
  orderUpdates: boolean;
  promotions: boolean;
  reminders: boolean;
  sms: boolean;
}

export interface User {
  driverAccount?: boolean;
  id: string;
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  role: Role;
  laundryId?: string;
  createdAt: number;
  addresses: Address[];
  defaultAddressId?: string;
  payments: PaymentMethod[];
  defaultPaymentId?: string;
  carePrefs: CarePreferences;
  notifPrefs: NotificationPrefs;
  favorites: string[];
  creditCents: number;
  referralCode: string;
  hiddenReviewIds: string[];
  usedPromos: string[];
  /** Referral code of the user who invited this account. Rewarded on the first delivered order. */
  referredBy?: string;
  referralRewarded?: boolean;
  suspended?: boolean;
  isDemo?: boolean;
}

export interface CartLine {
  itemId: string;
  qty: number;
}
export interface Cart {
  laundryId: string;
  lines: CartLine[];
}

export type OrderStatus =
  /** Online orders wait here until the Stripe payment hold is in place. Laundries never see them. */
  | 'awaiting_payment'
  | 'placed'
  | 'confirmed'
  | 'driver_to_pickup'
  | 'picked_up'
  | 'processing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'declined';

export interface OrderLine {
  itemId: string;
  name: string;
  category: ServiceCategory;
  unit: Unit;
  priceCents: number;
  qty: number;
}

export interface Pricing {
  subtotalCents: number;
  expressFeeCents: number;
  deliveryFeeCents: number;
  serviceFeeCents: number;
  discountCents: number;
  creditCents: number;
  taxCents: number;
  tipCents: number;
  totalCents: number;
}

export interface Slot {
  /** yyyy-mm-dd */
  date: string;
  /** e.g. "08:00-10:00" */
  window: string;
}

export interface Driver {
  name: string;
  vehicle: string;
  plate: string;
  rating: number;
  phone: string;
}

export interface OrderIssue {
  kind: string;
  details: string;
  at: number;
  resolved?: boolean;
  resolution?: string;
  creditCents?: number;
  resolvedAt?: number;
}

/** How the customer pays: Stripe online, cash on delivery, or a simulated test card (demo). */
export type PaymentMode = 'demo' | 'stripe' | 'cash';
export type PaymentStatus =
  | 'none'
  | 'pending'
  | 'failed'
  | 'authorized'
  | 'paid'
  | 'balance_due'
  | 'partially_refunded'
  | 'refunded'
  | 'released'
  | 'free'
  | 'cash_due'
  | 'cash_collected';
export type OnlineMethod = 'card' | 'apple_pay' | 'google_pay' | 'cashapp' | 'amazon_pay' | 'link';

/** What checkout may offer, set by the super admin. */
export interface PaymentConfig {
  stripe: boolean;
  cash: boolean;
  demo: boolean;
  cashMaxCents: number;
  methods: Record<OnlineMethod, boolean>;
  mode: 'test' | 'live';
}

/** One attempt to collect money for an order (a Stripe hold or charge, or cash at delivery). */
export interface OrderPayment {
  id: string;
  orderId: string;
  kind: 'checkout' | 'balance' | 'cash';
  provider: 'stripe' | 'cash';
  status: string;
  amountCents: number;
  capturableCents: number;
  capturedCents: number;
  refundedCents: number;
  methodType?: string;
  methodLabel?: string;
  receiptUrl?: string;
  failureMessage?: string;
  paymentIntentId?: string;
  livemode: boolean;
  createdAt: number;
}

export type PilotAction = 'assign_pickup' | 'collect' | 'receive' | 'approve' | 'assign_return' | 'release' | 'deliver' | 'complete';

export interface PilotRecord {
  delay?: { at: number; note: string };
  assignedLeg?: 'pickup' | 'return';
  rules?: string;
  estimate: number;
  bags?: number;
  receivedAt?: number;
  returnAssigned?: boolean;
  completedAt?: number;
  partnerCents?: number;
  proposal?: { weight: number; pricing: Pricing; lines: OrderLine[] };
  events: { action: PilotAction; at: number; by: string; driver?: string; plate?: string; bags?: number; total?: number }[];
}

export interface Order {
  pilot?: PilotRecord;
  id: string;
  number: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  laundryId: string;
  laundryName: string;
  lines: OrderLine[];
  speed: 'standard' | 'express';
  pickup: Slot;
  delivery: Slot;
  address: Address;
  carePrefs: CarePreferences;
  pricing: Pricing;
  /** Whether weight-based lines are still an estimate (before the laundry weighs the load). */
  estimated: boolean;
  actualWeightLb?: number;
  promoCode?: string;
  paymentLabel: string;
  status: OrderStatus;
  timeline: { status: OrderStatus; at: number }[];
  createdAt: number;
  driver: Driver;
  rated?: boolean;
  /** Demo engine advances simulated orders automatically. Partner-managed orders are advanced by the laundry. */
  simulated: boolean;
  issue?: OrderIssue;
  cancelReason?: string;
  /** Undefined on older orders and in the offline demo, which use test cards. */
  paymentMode?: PaymentMode;
  paymentStatus?: PaymentStatus;
  /** Currently on hold on the customer's payment method (Stripe). */
  amountHeldCents?: number;
  /** Collected and kept (after refunds). */
  amountPaidCents?: number;
  amountRefundedCents?: number;
  /** Still to pay: a declined top-up after weigh-in, or cash due at delivery. */
  balanceDueCents?: number;
  /** An unpaid online order is cancelled after this time. */
  paymentExpiresAt?: number;
  dispute?: { status?: string; reason?: string; amountCents?: number; evidenceDueBy?: number };
}

export interface AppNotification {
  id: string;
  userId: string;
  kind: 'order' | 'promo' | 'system' | 'partner';
  title: string;
  body: string;
  at: number;
  read: boolean;
  orderId?: string;
}
