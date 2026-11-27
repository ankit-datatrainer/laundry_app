import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { LaundryCard } from '@/components/domain';
import { EmptyState, Gap, Screen, T } from '@/components/ui';
import { useApp, useCurrentUser } from '@/store';
import { spacing } from '@/theme';

export default function Saved() {
  const user = useCurrentUser();
  const laundries = useApp((s) => s.laundries);
  const saved = laundries.filter((l) => user?.favorites.includes(l.id));
  return (
    <Screen>
      <T v="display" accessibilityRole="header" style={{ marginTop: spacing.sm }}>
        Saved
      </T>
      <T c="textSecondary" style={{ marginTop: 4 }}>
        Your go-to laundries, one tap away.
      </T>
      <Gap />
      {saved.length === 0 ? (
        <EmptyState icon="heart-outline" title="No saved laundries yet" body="Tap the heart on any laundry to keep it here for next time." action="Browse laundries" onAction={() => router.push('/home')} />
      ) : (
        <View style={{ gap: spacing.lg }}>
          {saved.map((l) => (
            <LaundryCard key={l.id} laundry={l} />
          ))}
        </View>
      )}
      <Gap h={spacing.huge} />
    </Screen>
  );
}
