import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Image, View } from 'react-native';

import { confirm } from '@/components/overlays';
import { Statements } from '@/components/Statements';
import { Badge, Button, Card, Field, Header, Notice, Row, Screen, Segmented, T } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { money } from '@/lib/format';
import { type Applicant, type Routes, useRoutes } from '@/lib/routes';
import { useCurrentUser } from '@/store';
import { spacing } from '@/theme';

function Application({ person, routes }: { person: Applicant; routes: Routes }) {
  const info = person.details;
  const [photo, setPhoto] = useState('');
  const view = async (path: string) => {
    const response = await supabase?.storage.from('driver-docs').createSignedUrl(path, 60);
    if (!response?.data?.signedUrl) return routes.reload();
    setPhoto(response.data.signedUrl);
  };
  const review = async (state: string) => {
    const approve = state === 'approved';
    const yes = await confirm({
      title: approve ? 'Verify driver eligibility' : 'Change driver status?',
      message: approve ? 'Confirm you reviewed identity, license, vehicle registration, insurance and handoff training with ' + info.name + '.' : info.name + ' will lose access to offers.',
      confirmLabel: approve ? 'Verified, approve' : 'Confirm',
      cancelLabel: 'Cancel',
    });
    if (yes) await routes.run('review', { id: person.id, state, verified: approve });
  };
  return (
    <Card style={{ gap: spacing.sm }}>
      <Row between>
        <T v="title" style={{ flex: 1 }}>{info.name}</T>
        <Badge label={person.busy ? 'On trip' : person.online ? 'Available' : person.state} tone={person.online ? 'success' : 'neutral'} />
      </Row>
      <T>{info.vehicle} · {info.plate} · ZIP {info.zip}</T>
      <T v="small" c="textSecondary">{info.phone} · {person.email}</T>
      <T v="small">Training acknowledged · {person.state}</T>
      {(['insurance','registration'] as const).map(key => info[key] && (
        <Button key={key} label={'Review ' + key} variant="secondary" size="sm" onPress={() => view(info[key]!)} />
      ))}
      {!!photo && <>
        <Image source={{ uri: photo }} resizeMode="contain" accessibilityLabel="Driver eligibility document" style={{ height: 300 }} />
        <Button label="Close preview" variant="ghost" onPress={() => setPhoto('')} />
      </>}
      {person.state !== 'declined' && (
        <Row>
          {person.state !== 'approved' && <Button label="Review & approve" variant="secondary" size="md" style={{ flex: 1 }} disabled={routes.busy} onPress={() => review('approved')} />}
          {person.state !== 'paused' && <Button label={person.state === 'pending' ? 'Decline' : 'Pause'} size="md" variant="ghost" full={false} disabled={person.busy || routes.busy} onPress={() => review(person.state === 'pending' ? 'declined' : 'paused')} />}
        </Row>
      )}
    </Card>
  );
}

function Rates({ routes }: { routes: Routes }) {
  const [pickup, setPickup] = useState('');
  const [delivery, setDelivery] = useState('');
  const current = routes.board!.rates!;
  const cents = (s: string, fallback: number) => !s ? fallback : /^\d{1,3}([.,]\d{1,2})?$/.test(s) ? Math.round(Number(s.replace(',', '.')) * 100) : NaN;
  const a = cents(pickup, current.pickup);
  const b = cents(delivery, current.delivery);
  return (
    <Card style={{ gap: spacing.md }}>
      <T v="h3">Automatic dispatch</T>
      <T c="textSecondary">New trips go to available drivers in the customer’s ZIP code. The first to accept gets the trip. Enter $0 to use manual dispatch for that leg.</T>
      <Field label={'Pickup · currently ' + money(current.pickup)} placeholder="0.00" value={pickup} keyboardType="decimal-pad" onChangeText={setPickup} />
      <Field label={'Return · currently ' + money(current.delivery)} placeholder="0.00" value={delivery} keyboardType="decimal-pad" onChangeText={setDelivery} />
      <Button label="Save rates" loading={routes.busy} disabled={!(pickup || delivery) || !(a <= 500 && b <= 500)} onPress={async () => {
        if (await routes.run('rates', { pickup: a, delivery: b })) { setPickup(''); setDelivery(''); }
      }} />
    </Card>
  );
}

function DispatchContent() {
  const routes = useRoutes();
  const [tab, setTab] = useState<'team' | 'rates' | 'pay'>('team');
  const roster = routes.board?.drivers ?? [];
  return (
    <Screen keyboard header={<Header title="Dispatch" subtitle="Drivers & settlements" />}>
      <View style={{ gap: spacing.md }}>
        <Segmented value={tab} onChange={setTab} options={[
          { value: 'team', label: 'Drivers', count: roster.filter(d => d.state === 'pending').length },
          { value: 'rates', label: 'Rates' }, { value: 'pay', label: 'Payouts' },
        ]} />
        {!!routes.error && <Notice tone="danger" text={routes.error} />}
        {tab === 'team' && !roster.length && <Notice title="No applications yet" text="Drivers can apply from Account → Drive with Crisply." />}
        {tab === 'team' && roster.map((person) => <Application key={person.id} person={person} routes={routes} />)}
        {tab === 'rates' && routes.board?.rates && <Rates routes={routes} />}
        {tab === 'pay' && <Statements admin routes={routes} />}
        <Button label="Refresh" variant="ghost" onPress={routes.reload} />
      </View>
    </Screen>
  );
}

export default function Dispatch() {
  const user = useCurrentUser();
  return user?.role === 'admin' ? <DispatchContent /> : <Redirect href="/" />;
}
