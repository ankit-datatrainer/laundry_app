import { useState } from 'react';
import { View } from 'react-native';

import { cloud, friendlyError } from '@/lib/cloud';
import { clock, isActive, money, shortDate } from '@/lib/format';
import type { Order, PilotAction, Role } from '@/lib/types';
import { useApp } from '@/store';
import { spacing } from '@/theme';

import { HandoffCamera } from './HandoffCamera';
import { RouteTracking } from './RouteTracking';
import { confirm, toast } from './overlays';
import { Badge, Button, Card, Divider, Field, Row, T } from './ui';

const labels: Record<PilotAction, string> = {
  assign_pickup: 'Pickup driver assigned',
  collect: 'Collected from customer',
  receive: 'Received at laundry',
  approve: 'Price approved',
  assign_return: 'Return driver assigned',
  release: 'Collected from laundry',
  deliver: 'Delivered to customer',
  complete: 'Receipt confirmed',
};

function nextAction(o: Order, role: Role): PilotAction | undefined {
  if (!o.pilot) return;
  if (role === 'customer') {
    if (o.status === 'picked_up' && o.pilot.proposal) return 'approve';
    if (o.status === 'delivered' && !o.pilot.completedAt) return 'complete';
    return;
  }
  if (o.pilot.assignedLeg && ['driver_to_pickup', 'ready', 'out_for_delivery'].includes(o.status)) return;
  switch (o.status) {
    case 'confirmed': return 'assign_pickup';
    case 'driver_to_pickup': return 'collect';
    case 'picked_up': return role === 'partner' && !o.pilot.receivedAt ? 'receive' : undefined;
    case 'ready': return o.pilot.returnAssigned ? 'release' : 'assign_return';
    case 'out_for_delivery': return 'deliver';
  }
}

type Props = { order: Order; role: Role; refresh?: () => void };

export function PilotPanel(props: Props) {
  const { order, role } = props;
  const record = order.pilot;
  if (!record) return null;
  const action = nextAction(order, role);
  const quote = order.status === 'picked_up' ? record.proposal : undefined;
  const total = quote?.pricing.totalCents;
  const waiting = order.status === 'delivered' && !record.completedAt;
  const tracking = <RouteTracking key={order.id} order={order} role={role} />;
  if (!action && !record.events.length && !quote) return tracking;
  return (
    <>
      {tracking}
      <Card style={{ marginTop: spacing.md, gap: spacing.md }}>
      <Row between style={{ flexWrap: 'wrap', gap: spacing.xs }}>
        <T v="h3">{quote ? 'Review weigh-in' : record.completedAt ? 'Order complete' : waiting ? (role === 'customer' ? 'Confirm delivery' : 'Awaiting receipt') : 'Bag tracking'}</T>
        {!!record.bags && <Badge icon="bag-handle-outline" label={record.bags + (record.bags === 1 ? ' bag' : ' bags')} tone="info" />}
      </Row>
      {quote && total !== undefined && (
        <View style={{ gap: spacing.xs }}>
          <T v="title">{quote.weight} lb · {money(total)}</T>
          <T c="textSecondary">{money(total - record.estimate)} above the original {money(record.estimate)} estimate. Cleaning is paused until {role === 'customer' ? 'you approve' : 'the customer approves'}.</T>
          {role === 'customer' && <T v="small" c="textSecondary">{order.paymentMode === 'stripe' ? 'Approval authorizes the full total on your payment method. ' : ''}If the weight looks wrong, report an issue below.</T>}
        </View>
      )}
      {waiting && <T c="textSecondary">{role === 'customer' ? 'Check that all your bags are back before confirming. Contact support if anything is missing.' : 'Waiting for the customer to confirm receipt.'}</T>}
      {action && <ActionForm key={order.id + action} {...props} action={action} />}
      {!!record.events.length && (
        <>
          <Divider />
          {record.events.slice().reverse().map((event) => (
            <View key={event.action} style={{ gap: 2 }}>
              <T v="bodyBold">{labels[event.action]}{event.total !== undefined ? ' · ' + money(event.total) : ''}</T>
              {!!event.driver && <T v="small">{event.driver} · {event.plate}</T>}
              <T v="caption" c="textSecondary">{shortDate(event.at)} · {clock(event.at)} · {event.by}{event.bags ? ' · ' + event.bags + (event.bags === 1 ? ' bag' : ' bags') : ''}</T>
            </View>
          ))}
        </>
      )}
      {!isActive(order.status) && !waiting && !record.completedAt && <T v="small" c="textSecondary">Order closed</T>}
      </Card>
    </>
  );
}

function ActionForm({ order, action, refresh }: Props & { action: PilotAction }) {
  const sync = useApp((s) => s.sync);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [vehicle, setVehicle] = useState('');
  const [plate, setPlate] = useState('');
  const [phone, setPhone] = useState('');
  const [bags, setBags] = useState('');
  const [code, setCode] = useState('');
  const dispatch = action === 'assign_return' || action === 'assign_pickup';
  const cash = action === 'deliver' && order.paymentMode === 'cash' ? order.pricing.totalCents : undefined;
  const total = order.pilot?.proposal?.pricing.totalCents;
  const buttons = {
    assign_pickup: 'Send pickup driver',
    assign_return: 'Assign return driver',
    collect: 'Confirm pickup',
    receive: 'Confirm laundry receipt',
    release: 'Send out for delivery',
    deliver: 'Confirm delivery',
    approve: 'Approve ' + money(total ?? 0),
    complete: 'I received my laundry',
  };
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (cash !== undefined || action === 'approve') {
        const yes = await confirm({
          title: cash !== undefined ? 'Cash collected?' : 'Approve new total?',
          message: cash !== undefined ? 'Confirm the driver collected ' + money(cash) + ' from the customer.' : 'Your new total is ' + money(total!) + '. The laundry can start cleaning once you approve.',
          confirmLabel: cash !== undefined ? 'Cash received' : buttons.approve,
          cancelLabel: 'Go back',
        });
        if (!yes) return;
      }
      const data = dispatch ? { name, vehicle, plate, phone } : action === 'approve' ? { total } : action === 'complete' ? {} : { code, bags: Number(bags), cash };
      await cloud.pilotStep(order.id, action, data);
      toast(labels[action]);
      await (refresh ? refresh() : sync());
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: spacing.sm }}>
      {dispatch ? (
        <>
          <T c="textSecondary">{action === 'assign_return' ? 'Assign a driver for the trip home.' : 'Assign a driver for pickup.'} Confirm availability directly. Customers can see these contact details.</T>
          <Field label="Driver name" value={name} onChangeText={setName} maxLength={60} />
          <Field label="Driver phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} />
          <Field label="Vehicle and color" value={vehicle} onChangeText={setVehicle} maxLength={60} />
          <Field label="License plate" value={plate} onChangeText={setPlate} autoCapitalize="characters" maxLength={15} />
        </>
      ) : action !== 'approve' && action !== 'complete' && (
        <>
          <T c="textSecondary">Check the tags with {order.driver.name} and count every bag before recording this handoff.</T>
          <HandoffCamera id={order.id} onCode={setCode} />
          <Field label="Order code on tag" placeholder="CR-12345" value={code.startsWith('crisply/') ? order.number : code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} maxLength={12} />
          <Field label="Bag count" value={bags} onChangeText={(v) => setBags(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={2} />
        </>
      )}
      {!!error && <T c="danger" accessibilityLiveRegion="assertive">{error}</T>}
      <Button label={buttons[action]} loading={busy} onPress={submit} />
    </View>
  );
}
