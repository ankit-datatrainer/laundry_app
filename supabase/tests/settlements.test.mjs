import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settleDue } from '../../deploy/settlements.mjs';

test('no transfers by default', async () => {
  assert.deepEqual(await settleDue({}, () => assert.fail()), { disabled: true });
});

test('only acknowledge a matched, completed transfer and retry the same key after a timeout', async () => {
  const env = { PAYOUTS_ENABLED: 'yes', PAYOUTS_URL: 'https://provider.test', PAYOUTS_TOKEN: 'test',
    SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'mock' };
  const job = { id: 'pay-id', cents: 850, account: 'test-account' };
  const keys = [];
  let recorded = 0;
  const send = async (url, options) => {
    if (url.endsWith('route_batch')) return Response.json([job]);
    if (url.endsWith('route_settle')) {
      assert.deepEqual(JSON.parse(options.body), { p_id: job.id, p_cents: 850, p_reference: 'payment-1' });
      recorded++;
      return new Response(null, { status: 204 });
    }
    assert.equal(options.headers.apikey, undefined);
    keys.push(options.headers['Idempotency-Key']);
    if (keys.length === 1) throw new Error('Timeout');
    const result = { ...job, currency: 'USD', reference: 'payment-1', status: 'paid' };
    if (keys.length === 2) result.status = 'waiting';
    if (keys.length === 3) result.cents++;
    return Response.json(result);
  };
  for (const settled of [0, 0, 0, 1]) assert.equal((await settleDue(env, send)).settled, settled);
  assert.deepEqual(keys, Array(4).fill(job.id));
  assert.equal(recorded, 1);
});
