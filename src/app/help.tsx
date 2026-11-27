import { router } from 'expo-router';
import React, { useState } from 'react';
import { Linking, View } from 'react-native';

import { toast } from '@/components/overlays';
import { Button, Card, Chip, Divider, EmptyState, Field, Header, Icon, ListRow, Row, Screen, T, Tap } from '@/components/ui';
import { Brand, Business } from '@/config/brand';
import { money, moneyShort } from '@/lib/format';
import { spacing, useTheme } from '@/theme';

type Topic = 'Pricing' | 'Pickup & delivery' | 'Orders' | 'Care' | 'Account';

const FAQS: { topic: Topic; q: string; a: string }[] = [
  {
    topic: 'Pricing',
    q: 'How does pricing by weight work?',
    a: `Wash & Fold is priced per pound, and the price per pound is shown on every laundry's page before you book. At checkout you estimate your load (a full kitchen-size bag is roughly ${Business.lbsPerBag} lb) and we show an estimated total. The laundry weighs your order when it arrives, records the weight in the app, and your final total is based on that weight. Dry cleaning, bedding and shoe care are priced per item, so those lines never change.`,
  },
  {
    topic: 'Pricing',
    q: 'When am I charged?',
    a: 'When you place an order we place a temporary authorisation hold on your card for the estimated total. It is not a charge. After your laundry is weighed we charge the final amount and release any difference. If your load is heavier than estimated, you see the new total in the app before it is delivered.',
  },
  {
    topic: 'Pricing',
    q: 'What fees are added to my order?',
    a: `You always see a full breakdown before you pay: the laundry's delivery fee (waived above its free-delivery threshold), a ${Math.round(Business.serviceFeeRate * 100)}% service fee capped at ${money(Business.serviceFeeMaxCents)} that keeps the platform and support running, an express fee if you choose a faster turnaround, and sales tax only where your state taxes laundry services. There are no hidden charges.`,
  },
  {
    topic: 'Pricing',
    q: 'Is there a minimum order?',
    a: 'Each laundry sets its own minimum, usually between $25 and $40, and it is shown on the laundry page and in your basket. If your weighed order comes in under the minimum, the minimum applies.',
  },
  {
    topic: 'Pricing',
    q: 'How does tipping work?',
    a: 'Tips are optional and 100% of your tip goes to your driver. You can add a tip at checkout and add to it after delivery when you rate the order.',
  },
  {
    topic: 'Pickup & delivery',
    q: 'How do pickup and delivery windows work?',
    a: 'You choose a two-hour pickup window and a two-hour delivery window when you book. Your driver appears on the tracking screen when they are on the way. You do not need to be home if you leave clear instructions on your address, such as a doorman or a safe spot for bags.',
  },
  {
    topic: 'Pickup & delivery',
    q: 'What if I miss my pickup, or the driver is late?',
    a: 'If you are not available, your driver follows your address instructions, then tries to call you. If the pickup cannot be completed you can reschedule at no cost the first time. If your driver has not arrived by the end of your window, open the order and tap Report an issue. We will rebook you and credit the delivery fee.',
  },
  {
    topic: 'Pickup & delivery',
    q: 'How fast is the turnaround?',
    a: 'Most laundries return standard orders within 24 to 48 hours of pickup. Many offer an express option, often same day or next day, for an added fee that is shown before you choose it. Bulky bedding can take a little longer.',
  },
  {
    topic: 'Orders',
    q: 'Can I cancel or change an order?',
    a: `You can cancel free of charge until your driver is on the way. After that a ${money(Business.cancellationFeeCents)} cancellation fee covers the driver's trip. Once your laundry has been picked up the order can no longer be cancelled. To change a window or add items, cancel and rebook, or contact support and we will do it for you.`,
  },
  {
    topic: 'Orders',
    q: 'Something is damaged or missing. What do I do?',
    a: `Open the order and tap Report an issue within ${Business.claimWindowDays} days of delivery, and add a short description. Every order is covered by Garment Protection: up to ${moneyShort(Business.damageCapCentsPerGarment)} per garment and ${moneyShort(Business.damageCapCentsPerOrder)} per order. Our care team replies within one business day, and you never have to negotiate with the laundry yourself.`,
  },
  {
    topic: 'Orders',
    q: 'My laundry did not come back clean. Can it be redone?',
    a: 'Yes. Report it from the order within 48 hours of delivery and the laundry will re-clean the affected items free of charge, including pickup and delivery. If a re-clean does not fix it, we refund those items.',
  },
  {
    topic: 'Care',
    q: 'I have allergies or sensitive skin. Can I choose the detergent?',
    a: 'Yes. Under Laundry preferences you can choose Hypoallergenic, Scent free or Eco plant-based detergent, set the water temperature and dryer heat, and add notes. Laundries see your preferences before they accept your order.',
  },
  {
    topic: 'Care',
    q: 'What should I not send?',
    a: 'Please do not include items soiled with bodily fluids or hazardous substances, anything infested, or items marked "do not wash" in a Wash & Fold order. Check pockets for pens, cash, keys and earbuds. Items labelled dry clean only should be booked under Dry Cleaning so they are handled correctly.',
  },
  {
    topic: 'Account',
    q: 'Which payment methods are accepted?',
    a: 'Visa, Mastercard, American Express and Discover. Card details are handled by our payment processor and are never stored by the laundry or your driver. You can add or remove cards under Payment methods.',
  },
  {
    topic: 'Account',
    q: 'How do I delete my account?',
    a: `Go to Settings, then Delete account, and follow the steps. Your profile, addresses, saved cards and preferences are removed. You can also request deletion on the web at ${Brand.accountDeletionUrl}. Orders in progress need to be completed or cancelled first.`,
  },
  {
    topic: 'Account',
    q: `How do I list my laundry on ${Brand.name}?`,
    a: `From the welcome screen choose "Become a partner" and register your business. You set your own services, prices, hours and minimum order, and ${Brand.name} keeps a ${Math.round(Business.partnerCommissionRate * 100)}% commission on completed orders. Questions? Write to ${Brand.partnerEmail}.`,
  },
];

const TOPICS: Topic[] = ['Pricing', 'Pickup & delivery', 'Orders', 'Care', 'Account'];

export default function Help() {
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState<Topic | null>(null);
  const [openQ, setOpenQ] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const results = FAQS.filter((f) => (!topic || f.topic === topic) && (!q || f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q)));

  const email = async () => {
    try {
      await Linking.openURL(`mailto:${Brand.supportEmail}?subject=${encodeURIComponent(`Help with ${Brand.name}`)}`);
    } catch {
      toast(`Write to us at ${Brand.supportEmail}`, 'info');
    }
  };

  return (
    <Screen keyboard header={<Header title="Help and support" />}>
      <T v="display" accessibilityRole="header" style={{ marginTop: spacing.xs }}>
        How can we help?
      </T>
      <View style={{ marginTop: spacing.lg }}>
        <Field
          icon="search-outline"
          value={query}
          onChangeText={setQuery}
          placeholder="Search help articles"
          accessibilityLabel="Search help articles"
          returnKeyType="search"
          autoCorrect={false}
          right={
            query ? (
              <Tap onPress={() => setQuery('')} accessibilityLabel="Clear search" hitSlop={12} feedback={false}>
                <Icon name="close-circle" size={20} color="textTertiary" />
              </Tap>
            ) : undefined
          }
        />
      </View>
      <Row gap={spacing.sm} style={{ flexWrap: 'wrap', marginTop: spacing.md }}>
        <Chip small label="All" selected={!topic} onPress={() => setTopic(null)} />
        {TOPICS.map((t) => (
          <Chip small key={t} label={t} selected={topic === t} onPress={() => setTopic(topic === t ? null : t)} />
        ))}
      </Row>

      {results.length === 0 ? (
        <EmptyState icon="search-outline" title="No matching articles" body="Try a different word, or send us a message and a person will reply within one business day." action="Email support" onAction={email} />
      ) : (
        <Card padded={false} style={{ marginTop: spacing.lg }}>
          {results.map((f, i) => {
            const isOpen = openQ === f.q;
            return (
              <View key={f.q}>
                {i > 0 && <Divider />}
                <Tap
                  onPress={() => setOpenQ(isOpen ? null : f.q)}
                  feedback="select"
                  scaleTo={0.995}
                  accessibilityLabel={f.q}
                  accessibilityState={{ expanded: isOpen }}
                  accessibilityHint={isOpen ? 'Collapses the answer' : 'Expands the answer'}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, minHeight: 56 }}>
                  <T v="title" style={{ flex: 1 }}>
                    {f.q}
                  </T>
                  <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: isOpen ? colors.primarySoft : colors.muted, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={isOpen ? 'remove' : 'add'} size={16} color={isOpen ? 'onPrimarySoft' : 'text'} />
                  </View>
                </Tap>
                {isOpen && (
                  <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.lg }}>
                    <T c="textSecondary">{f.a}</T>
                  </View>
                )}
              </View>
            );
          })}
        </Card>
      )}

      <T v="h2" accessibilityRole="header" style={{ marginTop: spacing.xxl, marginBottom: spacing.md }}>
        Still need a hand?
      </T>
      <Card style={{ gap: spacing.md }}>
        <Row gap={spacing.md}>
          <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="chatbubbles-outline" size={21} color="onPrimarySoft" />
          </View>
          <View style={{ flex: 1 }}>
            <T v="title">Talk to a person</T>
            <T v="small" c="textSecondary">
              Our care team replies within one business day.
            </T>
          </View>
        </Row>
        <Button label="Email support" icon="mail-outline" size="md" onPress={email} accessibilityLabel={`Email support at ${Brand.supportEmail}`} />
        <T v="caption" c="textTertiary" center selectable>
          {Brand.supportEmail}
        </T>
      </Card>

      <Card style={{ marginTop: spacing.md, paddingVertical: spacing.xs }}>
        <ListRow icon="shield-checkmark-outline" title="Garment protection policy" subtitle={`Up to ${moneyShort(Business.damageCapCentsPerGarment)} per garment, claims within ${Business.claimWindowDays} days`} onPress={() => router.push({ pathname: '/legal/[doc]', params: { doc: 'protection' } })} />
        <Divider />
        <ListRow icon="chatbox-ellipses-outline" title="Community guidelines" subtitle="Rules for reviews and how to report one" onPress={() => router.push({ pathname: '/legal/[doc]', params: { doc: 'community' } })} />
      </Card>
      <T v="caption" c="textTertiary" center style={{ marginTop: spacing.lg }}>
        To report a problem with a specific order, open it from your Orders tab and tap Report an issue.
      </T>
    </Screen>
  );
}
