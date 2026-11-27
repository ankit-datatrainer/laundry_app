import React, { useState } from 'react';
import { View } from 'react-native';

import { AdminState } from '@/components/admin-ui';
import { confirm, toast } from '@/components/overlays';
import { Avatar, Badge, Button, Card, EmptyState, Gap, Header, Row, Screen, Stars, T } from '@/components/ui';
import { admin, runAdmin, useAdminQuery } from '@/lib/admin';
import { timeAgo } from '@/lib/format';
import { radius, spacing, useTheme } from '@/theme';

export default function AdminModeration() {
  const { colors } = useTheme();
  const { data, error, loading, refresh } = useAdminQuery(admin.reportedReviews);
  const laundries = useAdminQuery(admin.laundries);
  const [busy, setBusy] = useState<string | null>(null);
  const nameOf = (id: string) => laundries.data?.find((l) => l.id === id)?.name ?? 'Laundry';

  const decide = async (reviewId: string, remove: boolean) => {
    if (remove) {
      const yes = await confirm({
        title: 'Remove this review?',
        message: 'It is deleted for everyone and taken out of the laundry’s rating. The author is told it broke the Community Guidelines.',
        confirmLabel: 'Remove review',
        destructive: true,
        icon: 'trash-outline',
      });
      if (!yes) return;
    }
    setBusy(reviewId);
    const err = await runAdmin(() => admin.moderateReview(reviewId, remove));
    setBusy(null);
    if (err) return toast(err, 'error');
    toast(remove ? 'Review removed' : 'Review kept, reports closed');
    void refresh();
  };

  return (
    <Screen header={<Header title="Review moderation" subtitle="Reported reviews, oldest first" />}>
      <T c="textSecondary">Customers can report reviews from any laundry page. Decide on each within 24 hours to meet App Store and Google Play rules.</T>
      <Gap h={spacing.lg} />
      {!data ? (
        <AdminState loading={loading} error={error} onRetry={refresh} />
      ) : data.length === 0 ? (
        <EmptyState icon="shield-checkmark-outline" title="All clear" body="There are no reported reviews right now." />
      ) : (
        <View style={{ gap: spacing.md }}>
          {data.map(({ review: r, reports, firstReportedAt }) => (
            <Card key={r.id} style={{ gap: spacing.md }}>
              <Row gap={spacing.md}>
                <Avatar name={r.author} size={40} />
                <View style={{ flex: 1 }}>
                  <T v="title">{r.author}</T>
                  <Row gap={spacing.sm}>
                    <Stars rating={r.rating} size={12} />
                    <T v="caption" c="textTertiary">
                      {nameOf(r.laundryId)} · {timeAgo(r.at)}
                    </T>
                  </Row>
                </View>
                <Badge label={`${reports} ${reports === 1 ? 'report' : 'reports'}`} tone="warning" icon="flag" />
              </Row>
              <View style={{ backgroundColor: colors.muted, borderRadius: radius.md, padding: spacing.md }}>
                <T c={r.text ? 'text' : 'textTertiary'}>{r.text || 'Star rating only, no written review.'}</T>
              </View>
              <T v="caption" c="textTertiary">
                First reported {timeAgo(firstReportedAt)}
              </T>
              <Row gap={spacing.sm}>
                <Button label="Keep" variant="secondary" size="md" full={false} style={{ flex: 1 }} loading={busy === r.id} onPress={() => decide(r.id, false)} />
                <Button label="Remove" variant="danger" size="md" icon="trash-outline" full={false} style={{ flex: 1 }} disabled={busy === r.id} onPress={() => decide(r.id, true)} />
              </Row>
            </Card>
          ))}
        </View>
      )}
      <Gap h={spacing.huge} />
    </Screen>
  );
}
