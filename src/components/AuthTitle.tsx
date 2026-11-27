import React, { useState } from 'react';
import { Text, View } from 'react-native';

import { spacing, typography, useTheme } from '@/theme';

import { Scribble } from './Illustrations';
import { T } from './ui';

/** Two-tone title with the hand-drawn circle, shared by the auth screens. */
export function AuthTitle({ lead, title, body }: { lead: string; title: string; body?: string }) {
  const { colors } = useTheme();
  const [box, setBox] = useState({ w: 0, h: 0 });
  return (
    <View style={{ marginTop: spacing.md }}>
      <View accessible accessibilityRole="header" accessibilityLabel={`${lead} ${title}`}>
        <View style={{ alignSelf: 'flex-start', marginLeft: 6 }} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          <Scribble width={box.w} height={box.h} color={colors.sky} />
          <Text maxFontSizeMultiplier={1.2} style={[typography.hero, { color: colors.sky, fontSize: 34, lineHeight: 40 }]}>
            {lead}
          </Text>
        </View>
        <Text maxFontSizeMultiplier={1.2} style={[typography.hero, { color: colors.text, fontSize: 34, lineHeight: 40, marginTop: 4 }]}>
          {title}
        </Text>
      </View>
      {!!body && (
        <T c="textSecondary" style={{ marginTop: spacing.md, fontSize: 15.5, lineHeight: 23 }}>
          {body}
        </T>
      )}
    </View>
  );
}
