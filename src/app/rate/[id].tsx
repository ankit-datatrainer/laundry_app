import { Link, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { Monogram } from '@/components/Cover';
import { toast } from '@/components/overlays';
import { Button, Card, Chip, EmptyState, Field, Gap, Header, Row, Screen, Stars, T, Tap, goBack } from '@/components/ui';
import { money } from '@/lib/format';
import { useApp, useLaundry, useOrder } from '@/store';
import { radius, spacing, useTheme } from '@/theme';

const GOOD = ['On time', 'Neatly folded', 'Fresh scent', 'Great pressing', 'Friendly driver', 'Followed instructions', 'Fair pricing'];
const BAD = ['Late', 'Not clean enough', 'Poor folding', 'Missing item', 'Ignored instructions', 'Rude service'];
const WORDS = ['', 'Poor', 'Below average', 'Okay', 'Good', 'Excellent'];
const TIPS = [0, 200, 400, 600];

export default function Rate() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const order = useOrder(id);
  const laundry = useLaundry(order?.laundryId);
  const rateOrder = useApp((s) => s.rateOrder);
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [tip, setTip] = useState(0);
  const [error, setError] = useState('');

  if (!order || order.status !== 'delivered' || (order.pilot && !order.pilot.completedAt) || order.rated)
    return (
      <Screen header={<Header title="Rate your order" close />}>
        <EmptyState icon="star-outline" title={order?.rated ? 'Thanks, you already rated this order' : 'This order cannot be rated yet'} body="Open the delivered order and confirm receipt before rating it." action="Back" onAction={() => goBack('/orders')} />
      </Screen>
    );

  const pool = rating >= 4 ? GOOD : BAD;
  const submit = () => {
    if (!rating) return setError('Tap a star to rate your order.');
    rateOrder(order.id, rating, text, tags.filter((t) => pool.includes(t)), tip);
    toast('Thanks for your review');
    goBack('/orders');
  };

  return (
    <Screen
      keyboard
      header={<Header title="Rate your order" close />}
      footer={
        <View style={{ gap: spacing.sm }}>
          {!!error && (
            <T v="small" c="danger" center accessibilityLiveRegion="polite">
              {error}
            </T>
          )}
          <Button label={tip ? `Submit and tip ${money(tip)}` : 'Submit review'} onPress={submit} />
        </View>
      }>
      <View style={{ alignItems: 'center', gap: spacing.md, marginTop: spacing.md }}>
        {laundry && <Monogram cover={laundry.cover} size={72} />}
        <T v="h1" center accessibilityRole="header">
          How was {order.laundryName}?
        </T>
        <T c="textSecondary" center>
          Order {order.number}. Your review helps neighbors choose and helps great laundries get found.
        </T>
        <Gap h={spacing.xs} />
        <Stars rating={rating} size={42} onChange={(n) => (setRating(n), setError(''), setTags([]))} />
        <T v="title" c={rating ? 'text' : 'textTertiary'} accessibilityLiveRegion="polite">
          {rating ? WORDS[rating] : 'Tap to rate'}
        </T>
      </View>

      {rating > 0 && (
        <>
          <T v="h3" style={{ marginTop: spacing.xxl, marginBottom: spacing.md }}>
            {rating >= 4 ? 'What stood out?' : 'What went wrong?'}
          </T>
          <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
            {pool.map((t) => (
              <Chip key={t} label={t} selected={tags.includes(t)} onPress={() => setTags((p) => (p.includes(t) ? p.filter((x) => x !== t) : [...p, t]))} />
            ))}
          </Row>
          <Gap />
          <Field label="Add a public review (optional)" value={text} onChangeText={setText} placeholder="Share details that would help someone else decide." multiline maxLength={500} hint={`${text.length}/500`} />
          <T v="caption" c="textTertiary" style={{ marginTop: spacing.sm }}>
            Reviews are public and show your first name and last initial. By posting you agree to our{' '}
            <Link href={{ pathname: '/legal/[doc]', params: { doc: 'community' } }}>
              <T v="caption" c="primary" style={{ textDecorationLine: 'underline' }}>
                Community Guidelines
              </T>
            </Link>
            . No personal details, offensive language or spam.
          </T>

          {/* Cash orders: the driver has already left, so tips are given in cash. */}
          {order.paymentMode !== 'cash' && (
            <Card style={{ marginTop: spacing.xl, gap: spacing.md }}>
              <View>
                <T v="h3">Add a tip for {order.driver.name}?</T>
                <T v="small" c="textSecondary">
                  {order.pricing.tipCents ? `You already tipped ${money(order.pricing.tipCents)}. ` : ''}100% goes to your driver.{order.paymentMode === 'stripe' ? ` Charged to your ${order.paymentLabel}.` : ''}
                </T>
              </View>
              <Row gap={spacing.sm}>
                {TIPS.map((t) => (
                  <View key={t} style={{ flex: 1 }}>
                    <Tap
                      onPress={() => setTip(t)}
                      feedback="select"
                      accessibilityLabel={t ? `Tip ${money(t)}` : 'No extra tip'}
                      accessibilityState={{ selected: tip === t }}
                      style={{ height: 46, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: tip === t ? colors.primary : colors.border, backgroundColor: tip === t ? colors.primarySoft : colors.card }}>
                      <T v="smallBold" c={tip === t ? 'onPrimarySoft' : 'text'}>
                        {t ? `$${t / 100}` : 'Not now'}
                      </T>
                    </Tap>
                  </View>
                ))}
              </Row>
            </Card>
          )}
        </>
      )}
      <Gap h={spacing.xxl} />
    </Screen>
  );
}
