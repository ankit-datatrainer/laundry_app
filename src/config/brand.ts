/**
 * Single source of truth for brand + business rules.
 * Rename the app or tune marketplace economics here.
 */
export const Brand = {
  name: 'Crisply',
  tagline: 'Laundry day, handled.',
  supportEmail: 'support@crisply.app',
  privacyEmail: 'privacy@crisply.app',
  partnerEmail: 'partners@crisply.app',
  website: 'https://crisply.app',
  accountDeletionUrl: 'https://crisply.app/delete-account',
  legalEntity: 'Crisply, Inc.',
  launchCity: 'Brooklyn, NY',
  lastLegalUpdate: 'November 1, 2026',
} as const;

export const Business = {
  /** Platform service fee charged to customers, as a fraction of subtotal. */
  serviceFeeRate: 0.05,
  serviceFeeMinCents: 99,
  serviceFeeMaxCents: 499,
  /** Commission kept by the platform from the laundry's order subtotal. */
  partnerCommissionRate: 0.15,
  /** A typical household laundry bag, used to help customers estimate weight. */
  lbsPerBag: 12,
  /** Free cancellation until the driver is on the way. */
  cancellationFeeCents: 500,
  /** Garment protection: fixed caps, the norm for US laundry apps. */
  damageCapCentsPerGarment: 10000,
  damageCapCentsPerOrder: 50000,
  claimWindowDays: 14,
  referralCreditCents: 1000,
  /**
   * ESTIMATED state base sales-tax rate applied to laundry / dry-cleaning services,
   * for the states that generally tax them. States not listed are treated as 0%.
   * These are placeholders (no local rates, no exemptions): wire a tax engine such as
   * Stripe Tax and confirm marketplace-facilitator duties before charging real customers.
   */
  serviceTaxByState: {
    AR: 0.065,
    CT: 0.0635,
    HI: 0.04,
    IA: 0.06,
    KS: 0.065,
    KY: 0.06,
    LA: 0.05,
    MN: 0.06875,
    MS: 0.07,
    NJ: 0.06625,
    NM: 0.04875,
    NC: 0.0475,
    OH: 0.0575,
    SC: 0.06,
    SD: 0.042,
    TX: 0.0625,
    WV: 0.06,
    WI: 0.05,
  } as Record<string, number>,
} as const;

export const PROMOS: Record<
  string,
  { code: string; label: string; kind: 'percent' | 'flat' | 'free_delivery'; value: number; maxCents?: number; firstOrderOnly?: boolean }
> = {
  FRESH20: { code: 'FRESH20', label: '20% off your first order (up to $15)', kind: 'percent', value: 0.2, maxCents: 1500, firstOrderOnly: true },
  FREEDROP: { code: 'FREEDROP', label: 'Free pickup & delivery', kind: 'free_delivery', value: 0 },
  CRISP5: { code: 'CRISP5', label: '$5 off any order', kind: 'flat', value: 500 },
};
