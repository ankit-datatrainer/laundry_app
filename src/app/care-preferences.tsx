import React, { useState } from 'react';
import { View } from 'react-native';

import { CarePrefsEditor } from '@/components/CarePrefsEditor';
import { toast } from '@/components/overlays';
import { Button, Header, Notice, Screen, T, goBack } from '@/components/ui';
import { defaultCarePrefs } from '@/data/seed';
import type { CarePreferences } from '@/lib/types';
import { useApp, useCurrentUser } from '@/store';
import { spacing } from '@/theme';

export default function CarePreferencesScreen() {
  const user = useCurrentUser();
  const setCarePrefs = useApp((s) => s.setCarePrefs);
  const [prefs, setPrefs] = useState<CarePreferences>(user?.carePrefs ?? defaultCarePrefs);
  if (!user) return null;

  const dirty = JSON.stringify(prefs) !== JSON.stringify(user.carePrefs);
  const save = () => {
    setCarePrefs({ ...prefs, notes: prefs.notes.trim() });
    toast('Preferences saved');
    goBack('/account');
  };

  return (
    <Screen keyboard header={<Header title="Laundry preferences" />} footer={<Button label="Save preferences" onPress={save} disabled={!dirty} />}>
      <T c="textSecondary" style={{ marginTop: spacing.xs, marginBottom: spacing.lg }}>
        Set these once and every laundry you book will follow them. You can still change them for a single order at checkout.
      </T>
      <CarePrefsEditor value={prefs} onChange={setPrefs} />
      <View style={{ marginTop: spacing.lg }}>
        <Notice icon="medkit-outline" tone="neutral" title="Allergies or sensitive skin?" text="Choose Hypoallergenic or Scent free and add a note. Laundries see your preferences before they accept the order." />
      </View>
    </Screen>
  );
}
