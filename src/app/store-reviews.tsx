import React, { useState } from 'react';
import { View } from 'react-native';

import { Sheet, toast } from '@/components/overlays';
import { Avatar, Badge, Button, Card, EmptyState, Field, Header, Row, Screen, SectionTitle, Segmented, Stars, T } from '@/components/ui';
import { timeAgo } from '@/lib/format';
import type { Review } from '@/lib/types';
import { useApp, useCurrentUser, useLaundry } from '@/store';
import { radius, spacing, useTheme } from '@/theme';

type Filter = 'all' | 'unanswered';

export default function StoreReviews() {
  const { colors } = useTheme();
  const user = useCurrentUser();
  const laundry = useLaundry(user?.laundryId);
  const allReviews = useApp((s) => s.reviews);
  const replyToReview = useApp((s) => s.replyToReview);
  const [filter, setFilter] = useState<Filter>('all');
  const [target, setTarget] = useState<Review | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  if (!laundry) {
    return (
      <Screen header={<Header title="Reviews" />}>
        <EmptyState icon="star-outline" title="No laundry on this account" body="We could not find a laundry linked to this account." />
      </Screen>
    );
  }

  const reviews = allReviews.filter((r) => r.laundryId === laundry.id).sort((a, b) => b.at - a.at);
  const unanswered = reviews.filter((r) => !r.reply);
  const list = filter === 'all' ? reviews : unanswered;
  const recentAvg = reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0;
  const average = laundry.rating || recentAvg;
  const total = Math.max(laundry.reviewCount, reviews.length);
  const dist = [5, 4, 3, 2, 1].map((n) => ({ n, count: reviews.filter((r) => Math.round(r.rating) === n).length }));

  const openReply = (r: Review) => {
    setTarget(r);
    setText(r.reply?.text ?? '');
    setError('');
  };
  const send = () => {
    if (!target) return;
    if (text.trim().length < 10) return setError('Write at least a sentence so the customer knows you read their review.');
    replyToReview(target.id, text);
    setTarget(null);
    toast(target.reply ? 'Reply updated' : 'Reply posted');
  };

  return (
    <Screen header={<Header title="Reviews" subtitle={laundry.name} />}>
      <Card style={{ marginTop: spacing.sm }}>
        <Row gap={spacing.xl} center={false}>
          <View style={{ alignItems: 'center', justifyContent: 'center', gap: 6, minWidth: 96 }} accessible accessibilityLabel={`Average rating ${average ? average.toFixed(1) : 'not rated yet'}, ${total} reviews`}>
            <T v="hero">{average ? average.toFixed(1) : '–'}</T>
            <Stars rating={average} size={15} />
            <T v="caption" c="textSecondary">
              {total.toLocaleString('en-US')} review{total === 1 ? '' : 's'}
            </T>
          </View>
          <View style={{ flex: 1, gap: 7, justifyContent: 'center' }}>
            {dist.map((d) => {
              const pct = reviews.length ? (d.count / reviews.length) * 100 : 0;
              return (
                <Row key={d.n} gap={spacing.sm} style={{ minHeight: 16 }}>
                  <T v="caption" c="textSecondary" style={{ width: 12, textAlign: 'center' }} accessibilityLabel={`${d.n} stars: ${d.count} of your recent reviews`}>
                    {d.n}
                  </T>
                  <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.muted, overflow: 'hidden' }}>
                    <View style={{ width: `${pct}%`, height: 8, borderRadius: 4, backgroundColor: colors.star }} />
                  </View>
                  <T v="caption" c="textTertiary" style={{ width: 20, textAlign: 'right' }}>
                    {d.count}
                  </T>
                </Row>
              );
            })}
          </View>
        </Row>
        {reviews.length > 0 && (
          <T v="caption" c="textTertiary" style={{ marginTop: spacing.md }}>
            The breakdown covers your {reviews.length} most recent review{reviews.length === 1 ? '' : 's'}.
          </T>
        )}
      </Card>

      <SectionTitle title="What customers said" />
      <Segmented
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All' },
          { value: 'unanswered', label: 'Needs reply', count: unanswered.length },
        ]}
      />

      {list.length ? (
        <View style={{ gap: spacing.md, marginTop: spacing.lg }}>
          {list.map((r) => (
            <Card key={r.id} style={{ gap: spacing.md }}>
              <Row gap={spacing.md}>
                <Avatar name={r.author} size={40} />
                <View style={{ flex: 1 }}>
                  <T v="title" numberOfLines={1}>
                    {r.author}
                  </T>
                  <Row gap={spacing.sm}>
                    <Stars rating={r.rating} size={13} />
                    <T v="caption" c="textTertiary">
                      {timeAgo(r.at)}
                    </T>
                  </Row>
                </View>
                {r.rating <= 3 && !r.reply && <Badge label="Needs care" tone="warning" icon="alert-circle-outline" />}
              </Row>
              {!!r.text && <T>{r.text}</T>}
              {!!r.tags?.length && (
                <Row gap={6} style={{ flexWrap: 'wrap' }}>
                  {r.tags.map((t) => (
                    <Badge key={t} label={t} tone="neutral" />
                  ))}
                </Row>
              )}
              {r.reply ? (
                <View style={{ backgroundColor: colors.muted, borderRadius: radius.lg, padding: spacing.md, gap: 4 }}>
                  <Row between>
                    <T v="smallBold">Your reply</T>
                    <T v="caption" c="textTertiary">
                      {timeAgo(r.reply.at)}
                    </T>
                  </Row>
                  <T v="small" c="textSecondary">
                    {r.reply.text}
                  </T>
                  <Button label="Edit reply" variant="ghost" size="sm" full={false} icon="create-outline" onPress={() => openReply(r)} accessibilityLabel={`Edit your reply to ${r.author}`} style={{ paddingHorizontal: 0, minHeight: 44 }} />
                </View>
              ) : (
                <Button label="Reply" variant="secondary" size="md" icon="chatbubble-outline" onPress={() => openReply(r)} accessibilityLabel={`Reply to ${r.author}`} />
              )}
            </Card>
          ))}
        </View>
      ) : (
        <EmptyState
          icon={filter === 'all' ? 'star-outline' : 'checkmark-done-outline'}
          title={filter === 'all' ? 'No reviews yet' : 'Every review has a reply'}
          body={filter === 'all' ? 'Customers are asked to rate you after each delivery. Their reviews will show up here.' : 'Nice work. Replying to reviews, especially the tough ones, builds trust with new customers.'}
        />
      )}

      <Sheet
        visible={!!target}
        onClose={() => setTarget(null)}
        title={target?.reply ? 'Edit your reply' : `Reply to ${target?.author ?? ''}`}
        subtitle="Your reply is public and appears under the review."
        footer={<Button label={target?.reply ? 'Update reply' : 'Post reply'} onPress={send} />}>
        {target && (
          <View style={{ gap: spacing.md }}>
            <View style={{ backgroundColor: colors.muted, borderRadius: radius.lg, padding: spacing.md, gap: 6 }}>
              <Stars rating={target.rating} size={13} />
              <T v="small" c="textSecondary" numberOfLines={4}>
                {target.text || 'No written review.'}
              </T>
            </View>
            <Field label="Your reply" value={text} onChangeText={(t) => (setText(t), setError(''))} placeholder="Thank them, and if something went wrong, say how you will put it right." multiline maxLength={400} error={error} hint={`${text.length}/400. Keep it polite and never share personal details.`} autoFocus />
          </View>
        )}
      </Sheet>
    </Screen>
  );
}
