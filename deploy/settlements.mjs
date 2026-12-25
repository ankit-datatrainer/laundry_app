// Server-only weekly settlement adapter. Each payable is an independent, idempotent USD transfer.
import { pathToFileURL } from 'node:url';

export async function settleDue(config, send = fetch) {
  const { PAYOUTS_ENABLED, PAYOUTS_URL, PAYOUTS_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = config;
  if (PAYOUTS_ENABLED !== 'yes') return { disabled: true };
  if (!PAYOUTS_TOKEN || !SUPABASE_SERVICE_ROLE_KEY || !PAYOUTS_URL || !SUPABASE_URL ||
      new URL(PAYOUTS_URL).protocol !== 'https:' || new URL(SUPABASE_URL).protocol !== 'https:') {
    throw new Error('Incomplete transfer configuration');
  }
  async function post(url, headers, data) {
    const response = await send(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error('Transfer service returned ' + response.status);
    return response.status === 204 ? null : response.json();
  }
  const rpc = (name, body) => post(SUPABASE_URL + '/rest/v1/rpc/' + name, {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    ...(SUPABASE_SERVICE_ROLE_KEY.startsWith('eyJ') ? { Authorization: 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY } : {}),
  }, body);
  const batch = await rpc('route_batch', {});
  let settled = 0;
  for (const item of batch) {
    try {
      const result = await post(PAYOUTS_URL, {
        Authorization: 'Bearer ' + PAYOUTS_TOKEN,
        'Idempotency-Key': item.id,
      }, { ...item, currency: 'USD' });
      if (result?.status !== 'paid' || result.id !== item.id || result.cents !== item.cents ||
          result.account !== item.account || result.currency !== 'USD' || typeof result.reference !== 'string') continue;
      await rpc('route_settle', { p_id: item.id, p_cents: item.cents, p_reference: result.reference });
      settled++;
    } catch {
      // An interrupted request may already have moved money. Reuse the exact same key on the next run.
      console.error('Settlement pending reconciliation', item.id);
    }
  }
  return { settled, pending: batch.length - settled };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  settleDue(process.env).then(result => console.log(result)).catch(() => {
    console.error('Settlement run failed. Check configuration and provider status.');
    process.exitCode = 1;
  });
}
