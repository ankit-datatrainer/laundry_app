import { router, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { Card, Divider, EmptyState, Header, Icon, IconName, ListRow, Notice, Row, Screen, T, goBack } from '@/components/ui';
import { Brand, Business } from '@/config/brand';
import { money, moneyShort } from '@/lib/format';
import { spacing, useTheme } from '@/theme';

interface Section {
  h: string;
  p?: string[];
  bullets?: string[];
  /** Paragraphs shown after the bullet list. */
  after?: string[];
}
interface Doc {
  title: string;
  icon: IconName;
  summary: string;
  sections: Section[];
}

const B = Brand.name;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const perGarment = moneyShort(Business.damageCapCentsPerGarment);
const perOrder = moneyShort(Business.damageCapCentsPerOrder);
const claimDays = Business.claimWindowDays;

const DOCS: Record<string, Doc> = {
  terms: {
    title: 'Terms of Service',
    icon: 'document-text-outline',
    summary: `These terms are the agreement between you and ${Brand.legalEntity} when you use the ${B} app to book laundry and dry-cleaning services.`,
    sections: [
      {
        h: `1. What ${B} is`,
        p: [
          `${B} is a marketplace. We connect customers with independent laundries and dry cleaners ("Partners") and arrange pickup and delivery. The cleaning itself is performed by the Partner you choose, who is an independent business and not an employee or agent of ${Brand.legalEntity}.`,
          `${B} handles booking, payment, order tracking and customer support, and stands behind every order with the Garment Protection policy.`,
        ],
      },
      {
        h: '2. Your account',
        bullets: [
          'You must be at least 18 years old and able to enter a binding contract.',
          'Keep your sign-in details private. You are responsible for activity on your account.',
          'Give us accurate contact and address details so drivers can reach you.',
          'You can delete your account at any time from Settings in the app.',
        ],
      },
      {
        h: '3. Bookings',
        p: [
          'An order is a request to a Partner. It becomes a confirmed booking when the Partner accepts it. A Partner may decline an order, in which case you are not charged.',
          'Pickup and delivery windows are estimates. We work hard to meet them, but traffic, weather and building access can cause delays, and we will tell you in the app when they do.',
        ],
      },
      {
        h: '4. Prices, weighing and payment',
        p: [
          'Prices are set by each Partner and shown before you book. Services priced by the pound are estimated at checkout and finalised when the Partner weighs your order. The recorded weight is shown in the app.',
          'When you place an order we place a temporary authorisation hold on your payment method for the estimated total. After weighing, we charge the final total and release any difference. If the final total is higher than the estimate, you are shown the new amount before delivery.',
          `Your total may include the Partner's delivery fee, an express fee, a service fee of ${pct(Business.serviceFeeRate)} of the subtotal (minimum ${money(Business.serviceFeeMinCents)}, maximum ${money(Business.serviceFeeMaxCents)}), and sales tax where it applies. Each Partner's minimum order applies to the weighed order.`,
        ],
      },
      {
        h: '5. Tips',
        p: ['Tips are optional. 100% of any tip you add is paid to your driver. Tips are not refundable once an order has been delivered, except where we made an error.'],
      },
      {
        h: '6. Cancellations and missed pickups',
        bullets: [
          'You can cancel free of charge until your driver is on the way.',
          `After your driver is on the way, a cancellation fee of ${money(Business.cancellationFeeCents)} applies.`,
          'Once your items have been picked up, the order cannot be cancelled.',
          'If a pickup cannot be completed because no one is available and no instructions were left, we may charge the same fee to cover the trip.',
        ],
      },
      {
        h: '7. Items we cannot accept',
        bullets: [
          'Items contaminated with bodily fluids, mould, pests or hazardous substances.',
          'Items containing cash, jewellery, electronics or other valuables. Please check pockets.',
          'Items with no care label, or labelled "do not wash" or "do not dry clean", unless you accept the risk in writing.',
          'Leather, fur, wedding gowns and antique textiles unless a Partner lists them as a service.',
        ],
        after: ['A Partner may return an item uncleaned if cleaning it would be unsafe or likely to damage it. You are not charged for returned items.'],
      },
      {
        h: '8. Damage, loss and our liability',
        p: [
          `If an item is lost or damaged while in the care of a Partner or driver, we will repair it, replace it or reimburse you under the Garment Protection policy, up to ${perGarment} per garment and ${perOrder} per order. Claims must be made in the app within ${claimDays} days of delivery.`,
          `To the fullest extent the law allows, ${Brand.legalEntity}'s total liability for any order is limited to those amounts, and we are not liable for indirect or consequential losses. Nothing in these terms limits rights you have under consumer protection laws that cannot be waived.`,
        ],
      },
      {
        h: '9. Reviews and conduct',
        p: [`Reviews you post must follow the Community Guidelines. We may remove content that breaks them and may suspend accounts used for fraud, abuse of drivers or Partners, or repeated false claims.`],
      },
      {
        h: '10. Changes and ending the agreement',
        p: ['We may update these terms and will notify you in the app before material changes take effect. You may stop using the service and delete your account at any time. Sections on payment, liability and disputes continue to apply to orders already placed.'],
      },
      {
        h: '11. Disputes and governing law',
        p: [
          `Please contact us first at ${Brand.supportEmail}; most issues are resolved within a few days. These terms are governed by the laws of the State of New York. Any dispute that we cannot resolve informally will be handled in the state or federal courts located in Kings County, New York, unless the law of your state of residence gives you the right to bring a claim locally.`,
        ],
      },
      { h: '12. Contact', p: [`${Brand.legalEntity}\n${Brand.supportEmail}\n${Brand.website}`] },
    ],
  },

  privacy: {
    title: 'Privacy Policy',
    icon: 'lock-closed-outline',
    summary: `This policy explains what personal information ${B} collects, why we collect it, who we share it with and the choices you have.`,
    sections: [
      {
        h: 'Information we collect',
        bullets: [
          'Account details: your name, email address, mobile number and a securely hashed password.',
          'Addresses: pickup and delivery addresses and any access instructions you add.',
          'Order history: the services you book, order weights, prices, tips, care preferences, reviews and issue reports.',
          'Payment details: the card brand, last four digits and expiry. Full card numbers are handled by our payment processor and are never stored by us.',
          'Device information: device model, operating system, app version, language and crash diagnostics.',
        ],
        after: ['We do not collect precise location in the background, and we do not access your contacts, photos or microphone.'],
      },
      {
        h: 'How we use it',
        bullets: [
          'To create your account and keep it secure.',
          'To arrange pickups and deliveries, process payments and send order updates.',
          'To provide customer support and handle garment protection claims.',
          'To detect fraud and abuse, and to meet tax and legal obligations.',
          'To send offers, only if you have opted in. You can opt out at any time in Settings.',
        ],
      },
      {
        h: 'Who we share it with',
        bullets: [
          'The laundry you choose: your first name, order contents, care preferences and notes.',
          'Your driver: your name, address, access instructions and phone number, only while your order is active.',
          'Service providers that work for us under contract, such as payment processing, cloud hosting, messaging and crash reporting.',
          'Authorities, where the law requires it or to protect the safety of customers, Partners and drivers.',
        ],
      },
      {
        h: 'We do not sell your data',
        p: [`${B} does not sell your personal information and does not share it for cross-context behavioural advertising. We do not use third-party advertising trackers in the app.`],
      },
      {
        h: 'How long we keep it',
        p: [
          'We keep your account information for as long as your account is open. When you delete your account, your profile, addresses, saved payment details and preferences are deleted. Order records are kept in an anonymised form for up to seven years because tax and accounting laws require it.',
        ],
      },
      {
        h: 'Deleting your account and data',
        p: [`You can delete your account in the app under Settings, then Delete account. You can also request deletion without the app at ${Brand.accountDeletionUrl}. We complete verified requests within 30 days.`],
      },
      {
        h: 'Your privacy rights',
        p: ['Depending on where you live, including under the California Consumer Privacy Act as amended by the CPRA, you have the right to:'],
        bullets: [
          'Know what personal information we hold about you and receive a copy.',
          'Correct information that is inaccurate.',
          'Delete your personal information.',
          'Opt out of the sale or sharing of personal information. We do neither.',
          'Limit the use of sensitive personal information. We do not use it beyond providing the service.',
          'Not be treated differently for exercising any of these rights.',
        ],
      },
      { h: 'Security', p: ['Data is encrypted in transit, and access is limited to staff who need it to support you. No system is perfectly secure; if a breach affects you, we will notify you as the law requires.'] },
      { h: 'Children', p: [`${B} is for adults. The service is not directed to children, and we do not knowingly collect personal information from anyone under 13. If you believe a child has given us information, contact us and we will delete it.`] },
      { h: 'Changes to this policy', p: ['If we make a material change we will tell you in the app before it takes effect.'] },
      { h: 'Contact', p: [`Privacy questions and requests: ${Brand.privacyEmail}\n${Brand.legalEntity}`] },
    ],
  },

  protection: {
    title: 'Garment Protection',
    icon: 'shield-checkmark-outline',
    summary: `Every ${B} order is covered at no extra cost. If something is lost or damaged in our care, we make it right, and you deal with us, not the laundry.`,
    sections: [
      {
        h: 'What is covered',
        bullets: [
          `Loss of or damage to an item while it is with a driver or Partner, up to ${perGarment} per garment.`,
          `A maximum of ${perOrder} per order across all items.`,
          'A free re-clean, including pickup and delivery, if an item comes back not properly cleaned and you tell us within 48 hours.',
        ],
      },
      {
        h: 'How reimbursement is worked out',
        p: [
          'We first try to repair or re-clean the item. If that is not possible we reimburse its current value, which takes into account the purchase price, age and condition of the item, in line with the industry Fair Claims Guide used by US cleaners. A receipt or product link helps us settle quickly but is not required for everyday items.',
        ],
      },
      {
        h: 'How to make a claim',
        bullets: [
          `Open the order in the app within ${claimDays} days of delivery and tap Report an issue.`,
          'Choose what went wrong and describe the item and the problem.',
          'Keep the item and its packaging until the claim is resolved; we may ask to inspect it.',
          'Our care team replies within one business day and most claims are settled within five business days.',
        ],
      },
      {
        h: 'What is not covered',
        bullets: [
          'Normal wear, fading, shrinkage or colour loss that follows from cleaning an item according to its care label.',
          'Items without a care label, or cleaned against the label at your request.',
          'Pre-existing damage, weak seams, loose buttons, beads, sequins and trims.',
          'Cash, jewellery, electronics and other valuables left in pockets or bags.',
          'Stains that cannot be removed. Partners will always tell you rather than risk damaging the fabric.',
          `Claims made more than ${claimDays} days after delivery.`,
        ],
      },
      { h: 'Higher-value items', p: [`If a garment is worth more than ${perGarment}, tell the Partner in your order notes before pickup. They may decline it or agree special handling with you.`] },
      { h: 'Questions', p: [`Write to ${Brand.supportEmail} and include your order number.`] },
    ],
  },

  community: {
    title: 'Community Guidelines',
    icon: 'chatbubbles-outline',
    summary: 'Reviews help neighbours choose a laundry and help laundries improve. These rules keep them honest, useful and respectful.',
    sections: [
      {
        h: 'Write reviews that help',
        bullets: ['Review only orders you placed and received.', 'Describe what happened: timing, cleaning quality, folding, communication.', 'Be fair. One late delivery is worth mentioning; it is rarely the whole story.'],
      },
      {
        h: 'What is not allowed',
        bullets: [
          'Harassment, threats, hate speech or slurs of any kind.',
          'Sexually explicit, violent or otherwise offensive content.',
          'Personal information about another person, such as a full name, phone number or address.',
          'Fake reviews, reviews written in exchange for payment, or reviews of your own business or a competitor.',
          'Spam, advertising, links and off-topic content.',
          'False statements of fact presented as true.',
        ],
      },
      {
        h: 'For laundries replying to reviews',
        bullets: ['Stay professional and address the issue raised.', 'Never share a customer\'s personal details in a reply.', 'Do not offer payment or discounts in exchange for changing a review.'],
      },
      {
        h: 'Reporting a review',
        p: [
          `Tap the flag on any review to report it. The review is hidden from you immediately and sent to our moderation team, who review reports within 24 hours and remove content that breaks these guidelines. You can also write to ${Brand.supportEmail}.`,
        ],
      },
      {
        h: 'Enforcement',
        p: ['We may edit visibility of, or remove, content that breaks these rules. Repeated or serious violations lead to losing the ability to post, and may lead to account suspension. We do not remove reviews simply because they are negative.'],
      },
    ],
  },

  partner: {
    title: 'Partner Agreement',
    icon: 'storefront-outline',
    summary: `A summary of the terms that apply to laundries and dry cleaners that accept orders through ${B}.`,
    sections: [
      {
        h: `Your business on ${B}`,
        p: [`You are an independent business. You set your own services, prices, hours, minimum order, delivery fee and turnaround times, and you decide which orders to accept. ${B} provides the marketplace, payments, order tools and customer support.`],
      },
      {
        h: 'Commission and fees',
        bullets: [
          `${B} keeps a commission of ${pct(Business.partnerCommissionRate)} of each completed order's service subtotal, including any express fee.`,
          'There are no listing fees, monthly fees or set-up fees.',
          'The customer service fee and tips are not part of your earnings. Tips go to the driver in full.',
        ],
      },
      {
        h: 'Payouts',
        p: ['Earnings for delivered orders are paid weekly to the bank account you provide during verification. Your Earnings tab shows each order, the commission and the net payout. Refunds and upheld claims are deducted from the next payout.'],
      },
      {
        h: 'Service standards',
        bullets: [
          'Respond to new order requests promptly and decline what you cannot fulfil.',
          'Weigh each per-pound order on a calibrated scale and record the weight before cleaning.',
          'Follow the care label and the customer\'s stated preferences, including allergy notes.',
          'Wash each customer\'s order separately and never mix loads.',
          'Meet the turnaround and delivery window you accepted.',
          'Keep your hours and availability up to date, and pause orders when you are at capacity.',
        ],
      },
      {
        h: 'Damage and claims',
        p: [`Customers are covered by Garment Protection up to ${perGarment} per garment and ${perOrder} per order. When a claim is upheld for loss or damage that occurred in your care, the reimbursed amount is your responsibility. You will always be shown the claim and can respond before it is decided.`],
      },
      {
        h: 'Licences, insurance and taxes',
        p: ['You confirm that you hold the licences and permits required to operate, carry general liability insurance, and are responsible for your own income taxes. Where the law makes the marketplace responsible for collecting sales tax, we collect and remit it.'],
      },
      {
        h: 'Customer data',
        p: ['Use customer information only to fulfil their orders. Do not market to customers outside the app or share their details with anyone else.'],
      },
      {
        h: 'Leaving the platform',
        p: [`You can pause or close your listing at any time once open orders are completed. We may suspend a listing for repeated missed orders, unresolved claims or breaches of these standards. Questions: ${Brand.partnerEmail}.`],
      },
    ],
  },
};

const RELATED: Record<string, string[]> = {
  terms: ['privacy', 'protection', 'community'],
  privacy: ['terms'],
  protection: ['terms'],
  community: ['terms'],
  partner: ['terms', 'privacy'],
};

export default function LegalDoc() {
  const { colors } = useTheme();
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const d = doc ? DOCS[doc] : undefined;

  if (!d) {
    return (
      <Screen header={<Header title="Policies" />}>
        <EmptyState icon="document-outline" title="We could not find that page" body="The document you are looking for may have moved." action="Go back" onAction={() => goBack()} />
      </Screen>
    );
  }

  return (
    <Screen header={<Header title={d.title} subtitle={`Last updated ${Brand.lastLegalUpdate}`} />}>
      <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm }}>
        <Icon name={d.icon} size={28} color="onPrimarySoft" />
      </View>
      <T v="display" accessibilityRole="header" style={{ marginTop: spacing.lg }}>
        {d.title}
      </T>
      <T v="small" c="textTertiary" style={{ marginTop: 4 }}>
        Last updated {Brand.lastLegalUpdate}
      </T>
      <T c="textSecondary" style={{ marginTop: spacing.md, fontSize: 16, lineHeight: 24 }}>
        {d.summary}
      </T>
      <View style={{ marginTop: spacing.lg }}>
        <Notice icon="alert-circle-outline" tone="warning" text="Template for launch. Have counsel review before publishing." />
      </View>

      {d.sections.map((s) => (
        <View key={s.h} style={{ marginTop: spacing.xxl, gap: spacing.sm }}>
          <T v="h2" accessibilityRole="header">
            {s.h}
          </T>
          {s.p?.map((para) => (
            <T key={para} c="textSecondary" selectable>
              {para}
            </T>
          ))}
          {s.bullets?.map((b) => (
            <Row key={b} gap={spacing.md} center={false}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.primary, marginTop: 9 }} />
              <T c="textSecondary" style={{ flex: 1 }}>
                {b}
              </T>
            </Row>
          ))}
          {s.after?.map((para) => (
            <T key={para} c="textSecondary">
              {para}
            </T>
          ))}
        </View>
      ))}

      <T v="overline" c="textTertiary" style={{ marginTop: spacing.xxxl, marginBottom: spacing.sm }} accessibilityRole="header">
        Related
      </T>
      <Card style={{ paddingVertical: spacing.xs }}>
        {(RELATED[doc] ?? []).map((key, i) => (
          <View key={key}>
            {i > 0 && <Divider />}
            <ListRow title={DOCS[key].title} icon={DOCS[key].icon} onPress={() => router.replace({ pathname: '/legal/[doc]', params: { doc: key } })} />
          </View>
        ))}
      </Card>
      <T v="caption" c="textTertiary" center style={{ marginTop: spacing.xl }}>
        {Brand.legalEntity} · {Brand.supportEmail}
      </T>
    </Screen>
  );
}
