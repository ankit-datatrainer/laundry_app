import { useState } from 'react';
import { Share, View } from 'react-native';

import { toast } from '@/components/overlays';
import { Button, Card, Field, Row, T } from '@/components/ui';
import { money, shortDate } from '@/lib/format';
import type { Earning, Routes } from '@/lib/routes';
import { spacing } from '@/theme';

const names = { pickup: 'Pickup', return: 'Return', tip: 'Tip', partner: 'Laundry' };

export function Statements({ routes, admin = false }: { routes: Routes; admin?: boolean }) {
  const [selected, select] = useState('');
  const [reference, setReference] = useState('');
  const [paid, setPaid] = useState(false);
  const rows = (admin ? routes.board?.ledger : routes.board?.earnings) ?? [];
  const filtered = rows.filter((e) => !!e.reference === paid);
  const total = filtered.reduce((sum, e) => sum + e.cents, 0);
  const record = async (e: Earning) => {
    if (await routes.run('paid', { id: e.id, cents: e.cents, reference })) {
      select('');
      setReference('');
      toast('Transfer recorded');
    }
  };
  const statement = filtered.map((e) => [shortDate(e.at), e.number, names[e.kind], money(e.cents), e.reference ?? 'Due'].join(' · '));
  return (
    <View style={{ gap: spacing.md }}>
      <Card style={{ gap: spacing.sm }}>
        <T v="overline" c="textSecondary">{paid ? 'RECORDED PAYMENTS' : 'AWAITING PAYMENT'}</T>
        <T v="display">{money(total)}</T>
        <Row gap={spacing.sm}>
          <Button size="sm" full={false} variant={!paid ? 'primary' : 'secondary'} label="Due" onPress={() => setPaid(false)} />
          <Button size="sm" full={false} variant={paid ? 'primary' : 'secondary'} label="Paid" onPress={() => setPaid(true)} />
        </Row>
        {!admin && !!filtered.length && <Button label="Share statement" variant="ghost" onPress={() => Share.share({ message: statement.join('\n') }).catch(() => toast('Sharing unavailable', 'error'))} />}
        {admin && !paid && <T v="small" c="textSecondary">Record only transfers already sent. Confirm cash collection and any outstanding claims before settling.</T>}
      </Card>
      {filtered.map((e) => (
        <Card key={e.id} style={{ gap: spacing.sm }}>
          <Row between>
            <T v="bodyBold">{names[e.kind]} · {e.number}</T>
            <T v="title">{money(e.cents)}</T>
          </Row>
          {admin && <T>{e.name} · {e.email}</T>}
          <T v="small" c="textSecondary">{shortDate(e.at)} · {e.reference || (e.queued ? 'Processing' : 'Due')}</T>
          {admin && !paid && !e.queued && (selected === e.id ? (
            <>
              <Field label="External transfer reference" value={reference} onChangeText={setReference} maxLength={80} />
              <Button label="Confirm payment sent" disabled={reference.trim().length < 3} loading={routes.busy} onPress={() => record(e)} />
              <Button label="Cancel" variant="ghost" onPress={() => select('')} />
            </>
          ) : <Button label="Record transfer" variant="secondary" size="md" onPress={() => { select(e.id); setReference(''); }} />)}
        </Card>
      ))}
    </View>
  );
}
