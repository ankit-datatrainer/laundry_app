import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Linking, ScrollView, Share, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BasketBar } from '@/components/BasketBar';
import { Cover, ServiceThumb } from '@/components/Cover';
import { FavoriteButton } from '@/components/domain';
import { Sheet, confirm, toast } from '@/components/overlays';
import { Avatar, Badge, Button, Card, Chip, Divider, EmptyState, Gap, Header, IconButton, IconName, Notice, RatingInline, Row, Screen, SectionTitle, Stars, Stepper, T, Tap, goBack } from '@/components/ui';
import { Brand, Business } from '@/config/brand';
import { CATEGORY_META, CATEGORY_ORDER, dayName, hour12, money, moneyShort, perUnit, timeAgo, turnaroundLabel } from '@/lib/format';
import { isOpenNow } from '@/lib/pricing';
import type { Review, ServiceCategory, ServiceItem } from '@/lib/types';
import { useApp, useCurrentUser, useLaundry } from '@/store';
import { radius, spacing, useTheme } from '@/theme';

const BAGS = [1, 2, 3, 4];

export default function LaundryDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const laundry = useLaundry(id);
  const user = useCurrentUser();
  const cart = useApp((s) => s.cart);
  const allReviews = useApp((s) => s.reviews);
  const setCartQty = useApp((s) => s.setCartQty);
  const clearCart = useApp((s) => s.clearCart);
  const reportReview = useApp((s) => s.reportReview);
  const [cat, setCat] = useState<ServiceCategory | 'all'>('all');
  const [weightFor, setWeightFor] = useState<ServiceItem | null>(null);
  const [weight, setWeight] = useState<number>(Business.lbsPerBag);
  const [hoursOpen, setHoursOpen] = useState(false);
  const [reviewsOpen, setReviewsOpen] = useState(false);

  const reviews = useMemo(
    () => allReviews.filter((r) => r.laundryId === id && !user?.hiddenReviewIds.includes(r.id)).sort((a, b) => b.at - a.at),
    [allReviews, id, user?.hiddenReviewIds],
  );

  if (!laundry)
    return (
      <Screen header={<Header title="Laundry" />}>
        <EmptyState icon="storefront-outline" title="Laundry not found" body="This laundry is no longer listed. It may have been removed by its owner." action="Browse laundries" onAction={() => router.replace('/home')} />
      </Screen>
    );

  const cats = CATEGORY_ORDER.filter((c) => laundry.services.some((s) => s.category === c));
  const qtyOf = (itemId: string) => (cart?.laundryId === laundry.id ? cart.lines.find((l) => l.itemId === itemId)?.qty ?? 0 : 0);
  const openNow = isOpenNow(laundry.hours);
  const today = laundry.hours.find((h) => h.day === new Date().getDay());

  const change = async (item: ServiceItem, qty: number) => {
    if (cart && cart.laundryId !== laundry.id && qty > 0) {
      const other = useApp.getState().laundries.find((l) => l.id === cart.laundryId);
      const yes = await confirm({
        title: 'Start a new basket?',
        message: `Your basket has items from ${other?.name ?? 'another laundry'}. Each order is handled by one laundry, so adding this will clear it.`,
        confirmLabel: 'Start new basket',
        cancelLabel: 'Keep current basket',
        icon: 'basket-outline',
      });
      if (!yes) return;
      clearCart();
    }
    setCartQty(laundry.id, item.id, qty);
  };

  const onAdd = (item: ServiceItem) => {
    if (item.unit === 'lb') {
      setWeight(qtyOf(item.id) || Business.lbsPerBag);
      setWeightFor(item);
    } else change(item, 1);
  };

  const share = async () => {
    const message = `${laundry.name} on ${Brand.name}: ${laundry.tagline}. ${Brand.website}`;
    try {
      await Share.share({ message });
    } catch {
      toast('Sharing is not available on this device', 'info');
    }
  };

  const renderReview = (r: Review) => (
    <View style={{ gap: spacing.sm, paddingVertical: spacing.md }}>
      <Row gap={spacing.md}>
        <Avatar name={r.author} size={38} />
        <View style={{ flex: 1 }}>
          <T v="title">{r.author}</T>
          <Row gap={spacing.sm}>
            <Stars rating={r.rating} size={12} />
            <T v="caption" c="textTertiary">
              {timeAgo(r.at)}
            </T>
          </Row>
        </View>
        {r.userId !== user?.id && (
          <IconButton
            name="flag-outline"
            label="Report this review"
            tone="clear"
            size={36}
            color="textTertiary"
            onPress={async () => {
              const yes = await confirm({
                title: 'Report this review?',
                message: 'We will hide it for you now and our team will check it against the Community Guidelines within 24 hours.',
                confirmLabel: 'Report and hide',
                destructive: true,
                icon: 'flag-outline',
              });
              if (yes) {
                reportReview(r.id);
                toast('Thanks. The review was reported and hidden.');
              }
            }}
          />
        )}
      </Row>
      {!!r.text && <T c="textSecondary">{r.text}</T>}
      {!!r.tags?.length && (
        <Row gap={6} style={{ flexWrap: 'wrap' }}>
          {r.tags.map((t) => (
            <Badge key={t} label={t} />
          ))}
        </Row>
      )}
      {r.reply && (
        <View style={{ backgroundColor: colors.muted, borderRadius: radius.md, padding: spacing.md, marginLeft: spacing.lg }}>
          <T v="caption" c="textTertiary">
            RESPONSE FROM {laundry.name.toUpperCase()}
          </T>
          <T v="small" c="textSecondary">
            {r.reply.text}
          </T>
        </View>
      )}
    </View>
  );

  const shown = laundry.services.filter((s) => cat === 'all' || s.category === cat);
  const grouped = cats.filter((c) => cat === 'all' || c === cat).map((c) => ({ c, items: shown.filter((s) => s.category === c) }));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 130 + insets.bottom }} stickyHeaderIndices={[2]}>
        <Cover cover={laundry.cover} height={230 + insets.top} rounded={0}>
          <Row between style={{ position: 'absolute', top: insets.top + spacing.sm, left: spacing.lg, right: spacing.lg }}>
            <IconButton name="chevron-back" label="Go back" tone="glass" onPress={() => goBack('/home')} />
            <Row gap={spacing.sm}>
              <IconButton name="share-outline" label="Share this laundry" tone="glass" onPress={share} />
              <FavoriteButton laundryId={laundry.id} />
            </Row>
          </Row>
        </Cover>

        <View style={{ backgroundColor: colors.bg, borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, marginTop: -radius.xxl, paddingHorizontal: spacing.xl, paddingTop: spacing.xl }}>
          <Row gap={6} style={{ flexWrap: 'wrap', marginBottom: spacing.sm }}>
            {laundry.isNew && <Badge label="New on Crisply" tone="accent" />}
            {laundry.eco && <Badge label="Eco friendly" tone="success" icon="leaf" />}
            {laundry.tags.slice(0, 2).map((t) => (
              <Badge key={t} label={t} tone="primary" />
            ))}
          </Row>
          <T v="display" accessibilityRole="header">
            {laundry.name}
          </T>
          <T c="textSecondary" style={{ marginTop: 4 }}>
            {laundry.tagline}
          </T>
          <Row gap={spacing.md} style={{ marginTop: spacing.md, flexWrap: 'wrap' }}>
            <Tap onPress={() => setReviewsOpen(true)} feedback={false} accessibilityLabel={`Rated ${laundry.rating} from ${laundry.reviewCount} reviews. Read reviews`} hitSlop={10}>
              <RatingInline rating={laundry.rating} count={laundry.reviewCount} size={14} />
            </Tap>
            <T v="small" c="textTertiary">
              ·
            </T>
            <T v="smallMedium" c="textSecondary">
              {laundry.neighborhood} · {laundry.distanceMi.toFixed(1)} mi
            </T>
          </Row>
          <Tap onPress={() => setHoursOpen(true)} feedback={false} hitSlop={8} accessibilityLabel="See opening hours" style={{ marginTop: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: openNow ? colors.success : colors.textTertiary }} />
            <T v="smallBold" c={openNow ? 'success' : 'textSecondary'}>
              {openNow ? 'Open now' : 'Closed now'}
            </T>
            <T v="small" c="textSecondary">
              {today && !today.closed ? `· ${hour12(today.open)} – ${hour12(today.close)}` : '· Closed today'}
            </T>
            <Ionicons name="chevron-down" size={14} color={colors.textSecondary} />
          </Tap>

          <Row gap={spacing.sm} style={{ marginTop: spacing.lg }}>
            {(
              [
                ['time-outline', turnaroundLabel(laundry.turnaroundHrs), 'Turnaround'],
                ['basket-outline', moneyShort(laundry.minOrderCents), 'Minimum'],
                ['bicycle-outline', laundry.deliveryFeeCents ? money(laundry.deliveryFeeCents) : 'Free', 'Delivery'],
              ] as [IconName, string, string][]
            ).map(([icon, value, label]) => (
              <View key={label} style={{ flex: 1, backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: 2 }} accessible accessibilityLabel={`${label}: ${value}`}>
                <Ionicons name={icon} size={18} color={colors.primary} />
                <T v="bodyBold">{value}</T>
                <T v="caption" c="textTertiary">
                  {label}
                </T>
              </View>
            ))}
          </Row>
          {laundry.freeDeliveryOverCents > 0 && laundry.deliveryFeeCents > 0 && (
            <T v="caption" c="textSecondary" style={{ marginTop: spacing.sm }}>
              Free pickup and delivery on orders over {moneyShort(laundry.freeDeliveryOverCents)}.
              {laundry.expressAvailable ? ` Express in ${laundry.expressHrs} hours for +${money(laundry.expressFeeCents)}.` : ''}
            </T>
          )}
          {!laundry.acceptingOrders && (
            <View style={{ marginTop: spacing.lg }}>
              <Notice tone="warning" icon="pause-circle-outline" title="Not taking orders right now" text="This laundry has paused new orders. Save it and check back soon." />
            </View>
          )}
          <Gap h={spacing.md} />
        </View>

        {/* Sticky category chips */}
        <View style={{ backgroundColor: colors.bg, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.xl, gap: spacing.sm, paddingVertical: spacing.md }}>
            <Chip label="All services" selected={cat === 'all'} onPress={() => setCat('all')} />
            {cats.map((c) => (
              <Chip key={c} label={CATEGORY_META[c].short} icon={CATEGORY_META[c].icon as IconName} selected={cat === c} onPress={() => setCat(c)} />
            ))}
          </ScrollView>
        </View>

        <View style={{ paddingHorizontal: spacing.xl }}>
          {grouped.map(({ c, items }) => (
            <View key={c}>
              <SectionTitle title={CATEGORY_META[c].label} style={{ marginBottom: 2 }} />
              <T v="small" c="textSecondary" style={{ marginBottom: spacing.sm }}>
                {CATEGORY_META[c].blurb}
              </T>
              <Card padded={false}>
                {items.map((s, i) => {
                  const qty = qtyOf(s.id);
                  const off = !s.available || !laundry.acceptingOrders;
                  return (
                    <View key={s.id}>
                      {i > 0 && <Divider style={{ marginHorizontal: spacing.lg }} />}
                      <Row gap={spacing.md} center={false} style={{ padding: spacing.lg, opacity: off ? 0.5 : 1 }}>
                        <ServiceThumb service={s} size={64} />
                        <View style={{ flex: 1, gap: 2 }}>
                          {s.popular && <Badge label="Popular" tone="warning" />}
                          <T v="title">{s.name}</T>
                          {!!s.description && (
                            <T v="small" c="textSecondary">
                              {s.description}
                            </T>
                          )}
                          <T v="price" c="primary" style={{ marginTop: 2 }}>
                            {perUnit(s.priceCents, s.unit)}
                          </T>
                        </View>
                        {off ? (
                          <T v="caption" c="textTertiary">
                            Unavailable
                          </T>
                        ) : qty === 0 ? (
                          <Button label="Add" size="sm" variant="secondary" icon="add" full={false} onPress={() => onAdd(s)} accessibilityLabel={`Add ${s.name}`} />
                        ) : s.unit === 'lb' ? (
                          <Button label={`${qty} lb`} size="sm" variant="primary" icon="create-outline" full={false} onPress={() => onAdd(s)} accessibilityLabel={`${s.name}, ${qty} pounds. Change weight`} />
                        ) : (
                          <Stepper value={qty} onChange={(v) => change(s, v)} compact trash />
                        )}
                      </Row>
                    </View>
                  );
                })}
              </Card>
            </View>
          ))}

          {!!laundry.serviceZips?.length && <T c="textSecondary">Pickup ZIP codes · {laundry.serviceZips.join(', ')}</T>}
          {!!laundry.serviceRules && <><SectionTitle title="Service rules" /><T c="textSecondary">{laundry.serviceRules}</T></>}
          <SectionTitle title="About" />
          <T c="textSecondary">{laundry.about}</T>
          <Row gap={spacing.sm} style={{ marginTop: spacing.md, flexWrap: 'wrap' }}>
            <Badge label={`${laundry.yearsInBusiness} years in business`} icon="ribbon-outline" />
            {laundry.ordersCompleted > 0 && <Badge label={`${laundry.ordersCompleted.toLocaleString('en-US')} orders`} icon="checkmark-done-outline" />}
            <Badge label="Garment protection" icon="shield-checkmark-outline" tone="primary" />
          </Row>
          <Card style={{ marginTop: spacing.lg, gap: spacing.xs }}>
            <Row gap={spacing.md}>
              <Ionicons name="location-outline" size={20} color={colors.textSecondary} />
              <T style={{ flex: 1 }}>
                {laundry.address}, {laundry.city}, {laundry.state} {laundry.zip}
              </T>
            </Row>
            <Divider style={{ marginVertical: spacing.sm }} />
            <Tap onPress={() => Linking.openURL(`tel:${laundry.phone.replace(/\D/g, '')}`).catch(() => toast('Calling is not available on this device', 'info'))} feedback={false} accessibilityLabel={`Call ${laundry.name}`} style={{ minHeight: 32, justifyContent: 'center' }}>
              <Row gap={spacing.md}>
                <Ionicons name="call-outline" size={20} color={colors.textSecondary} />
                <T c="primary" v="bodyBold" style={{ flex: 1 }}>
                  {laundry.phone}
                </T>
              </Row>
            </Tap>
          </Card>

          <SectionTitle title="Reviews" action={reviews.length > 3 ? `See all ${reviews.length}` : undefined} onAction={() => setReviewsOpen(true)} />
          {reviews.length === 0 ? (
            <T c="textSecondary">No reviews yet. Be the first to order and share how it went.</T>
          ) : (
            <Card style={{ paddingVertical: spacing.xs }}>
              {reviews.slice(0, 3).map((r, i) => (
                <View key={r.id}>
                  {i > 0 && <Divider />}
                  {renderReview(r)}
                </View>
              ))}
            </Card>
          )}
          <T v="caption" c="textTertiary" style={{ marginTop: spacing.md }}>
            Reviews come from customers with a completed order and follow our Community Guidelines.
          </T>
        </View>
      </ScrollView>

      <BasketBar bottom={Math.max(insets.bottom, spacing.lg)} laundryId={laundry.id} />

      {/* Weight picker */}
      <Sheet
        visible={!!weightFor}
        onClose={() => setWeightFor(null)}
        title="How much laundry?"
        subtitle={weightFor ? `${weightFor.name} · ${perUnit(weightFor.priceCents, 'lb')}` : undefined}
        footer={
          weightFor && (
            <View style={{ gap: spacing.sm }}>
              <Button
                label={`${qtyOf(weightFor.id) ? 'Update' : 'Add'} · about ${money(weightFor.priceCents * weight)}`}
                onPress={() => {
                  change(weightFor, weight);
                  setWeightFor(null);
                }}
              />
              {qtyOf(weightFor.id) > 0 && (
                <Button
                  label="Remove from basket"
                  variant="danger"
                  size="md"
                  onPress={() => {
                    change(weightFor, 0);
                    setWeightFor(null);
                  }}
                />
              )}
            </View>
          )
        }>
        <T c="textSecondary">A rough guess is fine. Your laundry is weighed at the laundry and you only pay for the actual weight.</T>
        <Row gap={spacing.sm} style={{ marginTop: spacing.lg }}>
          {BAGS.map((b) => {
            const lbs = b * Business.lbsPerBag;
            const on = weight === lbs;
            return (
              <Tap
                key={b}
                onPress={() => setWeight(lbs)}
                feedback="select"
                accessibilityLabel={`${b} ${b === 1 ? 'bag' : 'bags'}, about ${lbs} pounds`}
                accessibilityState={{ selected: on }}
                style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: spacing.md, borderRadius: radius.lg, borderWidth: 1.5, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.card }}>
                <View style={{ height: 32, justifyContent: 'flex-end' }}>
                  <Ionicons name="bag-handle" size={18 + b * 3} color={on ? colors.onPrimarySoft : colors.textSecondary} />
                </View>
                <T v="smallBold">
                  {b} {b === 1 ? 'bag' : 'bags'}
                </T>
                <T v="caption" c="textTertiary">
                  ~{lbs} lb
                </T>
              </Tap>
            );
          })}
        </Row>
        <Row between style={{ marginTop: spacing.xl, marginBottom: spacing.sm }}>
          <View>
            <T v="title">Fine tune</T>
            <T v="caption" c="textTertiary">
              One kitchen-size bag is about {Business.lbsPerBag} lb
            </T>
          </View>
          <Stepper value={weight} onChange={setWeight} min={1} max={150} unit="lb" />
        </Row>
      </Sheet>

      {/* Hours */}
      <Sheet visible={hoursOpen} onClose={() => setHoursOpen(false)} title="Opening hours" subtitle="Pickup and delivery windows follow these hours.">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => {
          const h = laundry.hours.find((x) => x.day === d);
          const isToday = d === new Date().getDay();
          return (
            <Row key={d} between style={{ paddingVertical: spacing.md, borderBottomWidth: d === 0 ? 0 : 1, borderBottomColor: colors.border }}>
              <T v={isToday ? 'bodyBold' : 'body'}>
                {dayName(d, true)}
                {isToday ? ' · Today' : ''}
              </T>
              <T v={isToday ? 'bodyBold' : 'body'} c={h && !h.closed ? 'text' : 'textTertiary'}>
                {h && !h.closed ? `${hour12(h.open)} – ${hour12(h.close)}` : 'Closed'}
              </T>
            </Row>
          );
        })}
      </Sheet>

      {/* All reviews */}
      <Sheet visible={reviewsOpen} onClose={() => setReviewsOpen(false)} title="Reviews" subtitle={`${laundry.rating ? laundry.rating.toFixed(1) : 'No rating yet'} · ${laundry.reviewCount} ratings`}>
        {reviews.length === 0 && <T c="textSecondary">No reviews yet.</T>}
        {reviews.map((r, i) => (
          <View key={r.id}>
            {i > 0 && <Divider />}
            {renderReview(r)}
          </View>
        ))}
      </Sheet>
    </View>
  );
}
