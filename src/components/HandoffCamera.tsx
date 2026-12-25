import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRef, useState } from 'react';
import { Image, Platform, View } from 'react-native';

import { Button, Notice, T } from '@/components/ui';
import { friendlyError } from '@/lib/cloud';
import { uid } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { radius, spacing } from '@/theme';

// Expo Camera returns a data URL in browsers. Decode locally, even on browsers without BarcodeDetector.
async function readTag(uri: string) {
  const { default: jsQR } = await import('jsqr');
  const image = document.createElement('img');
  image.src = uri;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = Math.round(800 * image.height / image.width);
  const context = canvas.getContext('2d');
  if (!context) return;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(frame.data, frame.width, frame.height)?.data;
}

export function HandoffCamera({ id, onCode, onProof, documentLabel }: {
  id: string; documentLabel?: string; onCode?: (code: string) => void; onProof?: (path: string) => void;
}) {
  const camera = useRef<CameraView>(null);
  const [permission, request] = useCameraPermissions();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState('');
  const start = async () => {
    setError('');
    try {
      if (!permission?.granted && !(await request()).granted) throw new Error('Allow camera access in device settings and try again.');
      setOpen(true);
      setReady(false);
    } catch (e) { setError(friendlyError(e)); }
  };
  const scan = (value?: string) => {
    if (value !== 'crisply/' + id) return setError('This tag does not match. Center the correct QR code or enter the order number.');
    onCode?.(value);
    setOpen(false);
    setError('');
  };
  const capture = async () => {
    setBusy(true);
    try {
      const picture = await camera.current?.takePictureAsync({ quality: 0.45, imageType: 'jpg', exif: false });
      if (!picture) throw new Error('Camera unavailable. Try again.');
      if (onCode) return scan(await readTag(picture.uri));
      setPreview(picture.uri);
      setOpen(false);
    } catch (e) { setError(friendlyError(e)); }
    finally { setBusy(false); }
  };
  const upload = async () => {
    if (!supabase || !preview) return;
    setBusy(true);
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) throw new Error('Please sign in again.');
      const bytes = await (await fetch(preview)).arrayBuffer();
      if (bytes.byteLength > 4194304) throw new Error('Photo is over 4 MB. Retake at a smaller resolution.');
      const file = data.user.id + '/' + id + '/' + uid('proof') + '.jpg';
      const { error: problem } = await supabase.storage.from(documentLabel ? 'driver-docs' : 'route-proof').upload(file, bytes, { contentType: 'image/jpeg' });
      if (problem) throw problem;
      onProof?.(file);
      setError('');
      setPreview('');
    } catch (e) { setError(friendlyError(e)); }
    finally { setBusy(false); }
  };
  return (
    <View style={{ gap: spacing.sm }}>
      {!!error && <Notice tone="danger" text={error} />}
      {open ? (
        <>
          <View style={{ borderRadius: radius.lg, height: 270, overflow: 'hidden' }}>
            <CameraView ref={camera} facing="back" style={{ flex: 1 }} onCameraReady={() => setReady(true)}
              onMountError={() => { setOpen(false); setError('Camera unavailable. Check camera access.'); }}
              barcodeScannerSettings={onCode ? { barcodeTypes: ['qr'] } : undefined}
              onBarcodeScanned={onCode && Platform.OS !== 'web' ? ({ data }) => scan(data) : undefined} />
          </View>
          {(!onCode || Platform.OS === 'web') && <Button label={onCode ? 'Read QR code' : 'Take photo'} disabled={!ready} loading={busy} onPress={capture} />}
          <Button label="Close camera" variant="ghost" onPress={() => setOpen(false)} />
        </>
      ) : preview ? (
        <>
          <Image source={{ uri: preview }} accessibilityLabel={documentLabel ?? "Delivery proof preview"} style={{ height: 220, borderRadius: radius.lg }} />
          <Button label="Use this photo" onPress={upload} loading={busy} />
          <Button variant="ghost" label="Retake" disabled={busy} onPress={() => { setPreview(''); void start(); }} />
        </>
      ) : (
        <>
          {!!onProof && !documentLabel && <T v="small" c="textSecondary">Photograph the sealed bags only. Keep people, labels, door numbers and personal items out of frame.</T>}
          <Button label={onCode ? 'Scan bag QR' : documentLabel ?? 'Photograph delivery'} icon={onCode ? 'qr-code-outline' : 'camera-outline'} variant="secondary" onPress={start} />
        </>
      )}
    </View>
  );
}
