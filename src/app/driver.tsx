import { Redirect, router, useFocusEffect } from 'expo-router';
import * as Location from 'expo-location';
import { useCallback, useState } from 'react';
import { AppState, Linking, View } from 'react-native';

import { Checkbox } from '@/components/forms';
import { HandoffCamera } from '@/components/HandoffCamera';
import { toast } from '@/components/overlays';
import { Statements } from '@/components/Statements';
import { Badge, Button, Card, Field, Header, Notice, Row, Screen, Segmented, T } from '@/components/ui';
import { friendlyError } from '@/lib/cloud';
import { addressFull, clock, digits, money, shortDate, slotLabel } from '@/lib/format';
import { routeAction, type Routes, type Trip, useRoutes } from '@/lib/routes';
import { supabase } from '@/lib/supabase';
import { useApp, useCurrentUser } from '@/store';
import { spacing } from '@/theme';

function Apply({ routes }: { routes: Routes }) {
  const user = useCurrentUser();
  const info = routes.board?.details;
  const [name, setName] = useState(info?.name ?? user?.name ?? '');
  const [phone, setPhone] = useState(info?.phone ?? user?.phone ?? '');
  const [vehicle, setVehicle] = useState(info?.vehicle ?? '');
  const [plate, setPlate] = useState(info?.plate ?? '');
  const [zip, setZip] = useState(info?.zip ?? '');
  const [insurance, setInsurance] = useState('');
  const [registration, setRegistration] = useState('');
  const [trained, setTrained] = useState(false);
  return (
    <View style={{ gap: spacing.md }}>
      <T v="display">Drive with Crisply</T>
      <T c="textSecondary">Choose your hours and see trip pay before accepting. Our team will check your license, insurance and registration in person before approval.</T>
      <Card style={{ gap: spacing.md }}>
        <Field label="Full name" value={name} onChangeText={setName} maxLength={60} />
        <Field label="Mobile number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} />
        <Field label="Service ZIP code" hint="Where you can pick up and deliver" value={zip} onChangeText={setZip} keyboardType="number-pad" maxLength={5} />
        <Field label="Vehicle and color" value={vehicle} onChangeText={setVehicle} maxLength={60} placeholder="Blue Honda Civic" />
        <Field label="License plate" value={plate} onChangeText={setPlate} maxLength={15} autoCapitalize="characters" />
      </Card>
      <Card style={{ gap: spacing.sm }}>
        <T v="h3">Handoff training</T>
        <T>Check the order tag and count sealed bags at each stop. Keep orders separate and dry. If a bag is missing, pause the trip and call the laundry.</T>
        <T>Use addresses only for the assigned trip. Photograph the bags at delivery. Keep faces and personal details out of view.</T>
        <Checkbox checked={trained} onChange={setTrained} label="I understand the driver procedures">
          <T v="small">I agree to these procedures and to sharing my contact and vehicle details with assigned customers.</T>
        </Checkbox>
      </Card>
      <Card style={{ gap: spacing.sm }}>
        <T v="title">Vehicle documents</T>
        <T v="small" c="textSecondary">Share proof of insurance and registration for admin review or bring both in person. Cover unrelated personal information.</T>
        {insurance ? <T>Insurance uploaded</T> : <HandoffCamera id="insurance" documentLabel="Add insurance photo" onProof={setInsurance} />}
        {registration ? <T>Registration uploaded</T> : <HandoffCamera id="registration" documentLabel="Add registration photo" onProof={setRegistration} />}
      </Card>
      <Button label="Submit application" disabled={!trained} loading={routes.busy} onPress={() => routes.run('apply', { name, phone: digits(phone), vehicle, plate, zip, trained, insurance, registration })} />
    </View>
  );
}

function Sharing({ trip }: { trip: Trip }) {
  const [sharing, share] = useState(false);
  const [message, setMessage] = useState('');
  const { id, leg } = trip;
  useFocusEffect(useCallback(() => {
    if (!sharing) return;
    let ended = false;
    let subscription: Location.LocationSubscription | undefined;
    let last = 0;
    let sending = false;
    const stop = () => {
      ended = true;
      subscription?.remove();
      void routeAction('stop', { id, leg }).catch(() => undefined);
    };
    const watch = async () => {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (ended) return;
      if (!permission.granted) throw new Error('Allow location access while using Crisply.');
      const active = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, timeInterval: 10000, distanceInterval: 10 }, async ({ coords }) => {
        if (ended || sending || Date.now() - last < 8000) return;
        sending = true;
        try {
          await routeAction('gps', { id, leg, lat: coords.latitude, lng: coords.longitude });
          last = Date.now();
          if (!ended) setMessage('Last shared at ' + clock(last));
          else await routeAction('stop', { id, leg });
        } catch (e) {
          if (!ended) { setMessage(friendlyError(e)); share(false); }
        } finally { sending = false; }
      });
      if (ended) active.remove();
      else subscription = active;
    };
    void watch().catch(e => { if (!ended) { setMessage(friendlyError(e)); share(false); } });
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') { stop(); share(false); setMessage('Location paused.'); }
    });
    return () => { stop(); listener.remove(); };
  }, [id, leg, sharing]));
  return (
    <View style={{ gap: spacing.sm }}>
      <T v="small" c="textSecondary">Your customer and dispatch team can see your latest position while you share on this screen. The pin expires after 90 seconds.</T>
      {!!message && <T v="caption">{message}</T>}
      <Button variant="secondary" icon="locate-outline" label={sharing ? 'Stop location sharing' : 'Share trip location'} onPress={() => { setMessage(''); share(!sharing); }} />
    </View>
  );
}

function ActiveTrip({ trip, routes }: { trip: Trip; routes: Routes }) {
  const [code, setCode] = useState('');
  const [bags, setBags] = useState('');
  const [proof, setProof] = useState('');
  const [note, setNote] = useState('');
  const [cash, setCash] = useState(false);
  const pickup = trip.leg === 'pickup';
  const outbound = trip.status === 'out_for_delivery';
  const waiting = trip.status === 'picked_up';
  const destination = waiting || trip.status === 'ready' ? trip.store : addressFull(trip.address);
  const data = { id: trip.id, leg: trip.leg };
  const action = pickup ? 'collect' : outbound ? 'deliver' : 'release';
  const route = [addressFull(trip.address), trip.store];
  if (!pickup) route.reverse();
  const directions = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(route[1]) + '&waypoints=' + encodeURIComponent(route[0]);
  const navigate = () => Linking.openURL('https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(destination)).catch(() => toast('Could not open directions', 'error'));
  return (
    <View style={{ gap: spacing.md }}>
      <Card style={{ gap: spacing.md }}>
        <Row between><Badge label={trip.number} tone="info" /><T v="bodyBold">{money(trip.fee)} base</T></Row>
        <T v="h2">{waiting ? 'Bring bags to laundry' : pickup ? 'Pick up laundry' : outbound ? 'Deliver to customer' : 'Collect clean bags'}</T>
        <T c="textSecondary">{slotLabel(trip.slot)}</T>
        <T v="title">{waiting || trip.status === 'ready' ? trip.laundry : trip.customer}</T>
        <T>{destination}</T>
        {!waiting && trip.status !== 'ready' && !!trip.address.instructions && <T c="textSecondary">{trip.address.instructions}</T>}
        <Button label="Get directions" icon="navigate-outline" onPress={navigate} />
        {!waiting && !outbound && (
          <Button label="Plan both stops" variant="secondary" onPress={() => Linking.openURL(directions).catch(() => toast('Could not open maps', 'error'))} />
        )}
        <Row between>
          {[[trip.contact, 'Call customer'], [trip.phone, 'Call laundry']].map(([tel, label]) => (
            <Button key={label} size="sm" variant="secondary" full={false} label={label} disabled={!tel} onPress={() => Linking.openURL('tel:' + digits(tel)).catch(() => toast('Calling unavailable', 'error'))} />
          ))}
        </Row>
        <Sharing trip={trip} />
        {!waiting && !outbound && <Button variant="ghost" label="Return offer to dispatch" disabled={routes.busy} onPress={() => routes.run('withdraw', data)} />}
      </Card>
      {waiting ? <Notice title="Waiting for check-in" text={'Have the laundry verify all ' + trip.bags + ' bags in their job screen. Your pickup earnings will post when they confirm.'} /> : (
        <Card style={{ gap: spacing.md }}>
          <T v="h3">Verify handoff</T>
          <HandoffCamera id={trip.id} onCode={setCode} />
          <Field label="Order code" placeholder="CR-12345" value={code.startsWith('crisply/') ? trip.number : code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} />
          <Field label="Sealed bag count" value={bags} keyboardType="number-pad" onChangeText={s => setBags(digits(s))} maxLength={2} />
          {outbound && (proof ? <Notice title="Photo uploaded" text="Confirm delivery to attach the photo to this order." /> : <HandoffCamera id={trip.id} onProof={setProof} />)}
          {outbound && typeof trip.cash === 'number' && <Checkbox checked={cash} onChange={setCash} label="Cash received"><T>I collected {money(trip.cash)} in cash.</T></Checkbox>}
          <Button label={pickup ? 'Confirm pickup' : outbound ? 'Confirm delivery' : 'Start return trip'} loading={routes.busy}
            disabled={!code || !Number(bags) || (outbound && (!proof || (typeof trip.cash === 'number' && !cash)))}
            onPress={() => routes.run(action, { ...data, bags: Number(bags), code, proof, cash: cash ? trip.cash : undefined })} />
        </Card>
      )}
      <Card style={{ gap: spacing.sm }}>
        <T v="title">Report a delay or problem</T>
        {trip.delay && <T v="small">{clock(trip.delay.at)} · {trip.delay.note}</T>}
        <Field label="Message for laundry staff" value={note} maxLength={400} multiline onChangeText={setNote} />
        <Button label="Alert laundry and notify customer of delay" variant="secondary" size="md" disabled={routes.busy || note.trim().length < 5} onPress={async () => {
          if (await routes.run('incident', { ...data, note })) { setNote(''); toast('Delay reported'); }
        }} />
      </Card>
    </View>
  );
}

function DriverBoard({ routes }: { routes: Routes }) {
  const [tab, setTab] = useState<'jobs' | 'pay' | 'history'>('jobs');
  const board = routes.board!;
  const jobs = board.jobs ?? [];
  const current = jobs.find(job => job.active);
  return (
    <>
      <Row between>
        <View style={{ flex: 1 }}>
          <T v="overline" c="textSecondary">SERVICE AREA · {board.details.zip}</T>
          <T v="display">{current ? 'On a trip' : board.online ? 'Available' : 'Off duty'}</T>
        </View>
        <Button variant={board.online ? 'secondary' : 'primary'} full={false} label={board.online ? 'Go offline' : 'Go online'} size="md" disabled={routes.busy} onPress={() => routes.run('availability', { online: !board.online })} />
      </Row>
      <Segmented value={tab} onChange={setTab} options={[
        { value: 'jobs', label: 'Trips', count: jobs.length }, { value: 'pay', label: 'Earnings' }, { value: 'history', label: 'History' },
      ]} />
      {tab === 'jobs' && (current ? <ActiveTrip key={current.id + current.leg + current.status + String(current.cash)} trip={current} routes={routes} /> : (
        <>
          <Notice title={board.online ? 'Looking for local trips' : 'Ready for a shift?'} text={board.online ? 'Offers refresh every 15 seconds. Check the window before accepting. Only one trip can be active at a time.' : 'Go online for up to four hours. You can finish an accepted trip after going offline.'} />
          {jobs.map(job => (
            <Card key={job.id + job.leg} style={{ gap: spacing.sm }}>
              <Row between><Badge tone="info" label={job.leg === 'pickup' ? 'Pickup' : 'Return'} /><T v="h2">{money(job.fee)}</T></Row>
              <T v="title">{slotLabel(job.slot)}</T>
              <T>{job.leg === 'pickup' ? job.zip + ' → ' + job.laundry : job.laundry + ' → ' + job.zip}</T>
              <T c="textSecondary">{job.area} · Base pay before tips</T>
              <Button label="Accept trip" disabled={routes.busy} onPress={() => routes.run('accept', { id: job.id, leg: job.leg })} />
              <Button variant="ghost" label="Pass" disabled={routes.busy} onPress={() => routes.run('skip', { id: job.id, leg: job.leg })} />
            </Card>
          ))}
        </>
      ))}
      {tab === 'pay' && <Statements routes={routes} />}
      {tab === 'history' && (!board.history.length ? <Notice text="Completed trips will appear here." /> : board.history.map(h => (
        <Card key={h.id + h.leg}><T v="title">{h.laundry} · {h.number}</T><T c="textSecondary">{shortDate(h.at)} · {clock(h.at)} · {h.leg}</T></Card>
      )))}
    </>
  );
}

function Workspace() {
  const routes = useRoutes(true);
  const state = routes.board?.state;
  return (
    <Screen keyboard header={<Header title="Driver" subtitle="Crisply routes" right={<Button label="Refresh" size="sm" variant="ghost" full={false} onPress={routes.reload} />} />}>
      <View style={{ gap: spacing.md, paddingBottom: spacing.xxl }}>
        {!routes.board && !routes.error && <T>Loading trips…</T>}
        {routes.board && (state === 'approved' ? <DriverBoard routes={routes} /> :
          state === 'pending' || state === 'paused' ? <Notice title={state === 'pending' ? 'Under review' : 'Account paused'} text="Contact the dispatch team to review your driver status. Check back here for updates." /> :
            <Apply routes={routes} />)}
        {!!routes.error && <Notice tone="danger" title="Could not update" text={routes.error} />}
        <Button label="Back to account" variant="ghost" onPress={() => router.replace('/account')} />
      </View>
    </Screen>
  );
}

export default function Driver() {
  const user = useCurrentUser();
  const ready = useApp((s) => s._ready);
  if (!ready) return null;
  if (!user) return <Redirect href="/sign-in" />;
  if (!supabase) return <Screen header={<Header title="Drive with Crisply" />}><Notice text="Sign in with a cloud account to apply for delivery work." /></Screen>;
  return user.role === 'customer' ? <Workspace key={user.id} /> : <Redirect href="/" />;
}
