import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState, Image, Linking, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { Button, Card, Notice, Row, T } from '@/components/ui';
import { clock } from '@/lib/format';
import { track, type Tracking } from '@/lib/routes';
import { supabase } from '@/lib/supabase';
import type { Order, Role } from '@/lib/types';
import { radius, spacing } from '@/theme';

function DeliveryPhoto({ path }: { path: string }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState(false);
  const open = async () => {
    const result = await supabase?.storage.from('route-proof').createSignedUrl(path, 90);
    if (!result?.data?.signedUrl) return setError(true);
    setUrl(result.data.signedUrl);
    setError(false);
  };
  return (
    <>
      {!!url && <Image accessibilityLabel="Photo of returned bags" source={{ uri: url }} onError={() => { setUrl(''); setError(true); }} style={{ height: 240, borderRadius: radius.lg }} />}
      {error && <T c="danger">Could not open this photo. Please retry.</T>}
      <Button variant="secondary" size="md" icon="image-outline" label={url ? 'Hide photo' : 'View delivery photo'} onPress={url ? () => setUrl('') : open} />
    </>
  );
}

export function RouteTracking({ order, role }: { order: Order; role: Role }) {
  const [trip, setTrip] = useState<Tracking | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [tag, showTag] = useState(false);
  const { id, status } = order;
  const active = ['confirmed','driver_to_pickup','picked_up','ready','out_for_delivery'].includes(status);
  useFocusEffect(useCallback(() => {
    if (!supabase || !order.pilot || (!active && status !== 'delivered')) return;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    let visible = true;
    let loading = false;
    const update = async () => {
      if (loading || AppState.currentState !== 'active') return;
      loading = true;
      try {
        const result = await track(id);
        if (visible) {
          clearTimeout(expiry);
          setTrip(result);
          setUnavailable(false);
          if (result?.position) {
            const remaining = Math.max(0, 90000 - (result.at - result.position.at));
            expiry = setTimeout(() => setTrip(previous => previous && { ...previous, position: undefined }), remaining);
          }
        }
      } catch {
        if (visible) { setTrip(null); setUnavailable(true); }
      } finally { loading = false; }
    };
    void update();
    const timer = active ? setInterval(update, 15000) : undefined;
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void update();
      else setTrip(null);
    });
    return () => {
      visible = false;
      clearInterval(timer);
      clearTimeout(expiry);
      listener.remove();
    };
  }, [active, id, order.pilot, status]));
  if (!order.pilot || (!active && status !== 'delivered')) return null;
  const gps = active ? trip?.position : undefined;
  const problem = order.pilot.delay;
  if (!active && !trip?.proof && !unavailable) return null;
  return (
    <Card style={{ gap: spacing.sm, marginTop: spacing.md }}>
      {active && (
        <>
          <Row between>
            <T v="h3">Bag tag</T>
            <T v="title">{order.number}</T>
          </Row>
          <Button label={tag ? 'Hide QR code' : 'Show handoff QR'} size="md" variant="secondary" icon="qr-code-outline" onPress={() => showTag(!tag)} />
          {tag && <View style={{ alignSelf: 'center', padding: 16, backgroundColor: '#fff', borderRadius: radius.md }}>
            <QRCode value={'crisply/' + id} size={176} />
          </View>}
          {tag && <T v="small" c="textSecondary">Show the driver this code and label every bag with {order.number}.</T>}
        </>
      )}
      {active && problem && <Notice tone="warning" title={'Delay reported · ' + clock(problem.at)} text={role === 'customer' ? 'The driver has contacted the laundry.' : problem.note} />}
      {unavailable && <Notice text="Trip updates are temporarily unavailable." />}
      {trip?.state === 'open' && <Notice title={trip.leg === 'pickup' ? 'Finding a pickup driver' : 'Finding a return driver'} text="Waiting for a local driver to accept." />}
      {active && trip?.state === 'active' && (
        <>
          <T v="title">{order.driver.name} · {order.driver.plate}</T>
          <T c="textSecondary">{order.driver.vehicle} · {order.driver.phone}</T>
          {gps ? (
            <Button icon="map-outline" label={'View location · ' + clock(gps.at)} variant="secondary"
              onPress={() => Linking.openURL('https://www.google.com/maps/search/?api=1&query=' + gps.lat + ',' + gps.lng)} />
          ) : <T v="small" c="textSecondary">Waiting for a recent location update.</T>}
        </>
      )}
      {!!trip?.proof && <DeliveryPhoto path={trip.proof} />}
    </Card>
  );
}
