import { useState } from 'react';

import { admin, runAdmin, useAdminQuery } from '@/lib/admin';
import { clock, money, shortDate } from '@/lib/format';
import type { Order } from '@/lib/types';
import { spacing } from '@/theme';

import { AdminState } from './admin-ui';
import { toast } from './overlays';
import { Button, Card, Field, PriceRow, SectionTitle, T } from './ui';

function cents(input: string) {
  const value = input.trim().replace(',', '.');
  return /^\d{1,7}(\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : NaN;
}

export function RouteCosts({ order, payout }: { order: Order; payout: number }) {
  const { data, refresh, error, loading } = useAdminQuery(() => admin.routeCosts(order.id));
  const [pickup, setPickup] = useState('');
  const [delivery, setDelivery] = useState('');
  const [saving, setSaving] = useState(false);
  const current = data?.[0];
  const p = order.pricing;
  const driver = (leg: 'assign_pickup' | 'assign_return') => order.pilot?.events.find((e) => e.action === leg)?.driver;
  const save = async () => {
    const a = cents(pickup);
    const b = cents(delivery);
    if (!Number.isFinite(a + b)) return toast('Enter both amounts in dollars with up to two decimals.', 'error');
    setSaving(true);
    const message = await runAdmin(() => admin.saveCosts(order.id, a, b));
    if (message) toast(message, 'error');
    else {
      setPickup('');
      setDelivery('');
      await refresh();
      toast('Driver pay recorded');
    }
    setSaving(false);
  };
  return (
    <>
      <SectionTitle title="Driver pay" />
      {!data ? <AdminState loading={loading} error={error} onRetry={refresh} /> : (
        <Card style={{ gap: spacing.sm }}>
          <T v="small" c="textSecondary">Admin only. Enter base pay for both trips, excluding tips. This records the amounts without sending a payment.</T>
          {current && (
            <>
              <PriceRow label="Driver pay" value={money(current.pickup_cents + current.return_cents)} />
              <PriceRow label="Estimated contribution" bold
                value={money(p.totalCents - p.taxCents - p.tipCents - payout - current.pickup_cents - current.return_cents)}
                hint="Order total less tax, tips, laundry share and driver pay. Excludes refunds, processing fees and other costs." />
            </>
          )}
          {!order.pilot?.events.some(e => e.by === 'Driver') && <><Field label={'Pickup · ' + driver('assign_pickup')} value={pickup} keyboardType="decimal-pad" placeholder="0.00" onChangeText={setPickup} />
          <Field label={'Return · ' + driver('assign_return')} value={delivery} keyboardType="decimal-pad" placeholder="0.00" onChangeText={setDelivery} />
          <Button label={current ? 'Record corrected amounts' : 'Record driver pay'} onPress={save} loading={saving} />
          </>}
          {data.map((row, i) => {
            const at = Date.parse(row.recorded_at);
            return (
              <T key={row.recorded_at} v="caption" c="textSecondary">
                {i === 0 ? 'Current' : 'Previous'} · {shortDate(at)} {clock(at)} · {money(row.pickup_cents)} pickup · {money(row.return_cents)} return
              </T>
            );
          })}
        </Card>
      )}
    </>
  );
}
