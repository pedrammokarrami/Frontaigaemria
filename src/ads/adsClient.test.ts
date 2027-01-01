/**
 * Unit tests for the Aipetros-ads HTTP client (node:test, run with tsx).
 * `npm run test:ads`
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ADS_API_BASE_URL,
  adsEnv,
  getAdRevenueSummary,
  getPayoutChainVerify,
  postAdDecide,
  postAdEvent,
} from './adsClient';

type FetchCall = { url: string; init: RequestInit };

function stubFetch(body: unknown, status = 200, delayMs = 0): { calls: FetchCall[]; restore: () => void } {
  const calls: FetchCall[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    calls.push({ url: String(url), init: (init ?? {}) as RequestInit });
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    return {
      ok: status < 400,
      status,
      json: async () => body,
    } as Response;
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = original; } };
}

test('adsEnv falls back safely when import.meta.env is absent (plain node/tsx)', () => {
  assert.equal(adsEnv('VITE_DEFINITELY_MISSING_KEY'), undefined);
});

test('postAdDecide posts the contract body to /v1/ad/decide', async () => {
  const decision = { decision_id: 'd1', show: true, creative: { headline: 'h', body: 'b', cta_url: 'u' } };
  const { calls, restore } = stubFetch(decision);
  try {
    const out = await postAdDecide({
      app_id: 'aigameria',
      app_type: 'player',
      placement: 'post_search_video',
      context: { search_count: 2, query_length: 12 },
      user_fatigue_score: 0,
    });
    assert.deepEqual(out, decision);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, ADS_API_BASE_URL + '/v1/ad/decide');
    assert.equal(calls[0].init.method, 'POST');
    const body = JSON.parse(String(calls[0].init.body));
    assert.equal(body.app_id, 'aigameria');
    assert.equal(body.placement, 'post_search_video');
  } finally {
    restore();
  }
});

test('HTTP error resolves null (silent), never throws', async () => {
  const { restore } = stubFetch({ detail: 'nope' }, 500);
  try {
    const out = await postAdDecide({
      app_id: 'aigameria', app_type: 'player', placement: 'x', context: {}, user_fatigue_score: 0,
    });
    assert.equal(out, null);
  } finally {
    restore();
  }
});

test('network rejection resolves null', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => { throw new TypeError('fetch failed'); }) as typeof fetch;
  try {
    assert.equal(await postAdEvent('impression', 'd1'), null);
  } finally {
    globalThis.fetch = original;
  }
});

test('timeout aborts the request and resolves null', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = ((_url: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })) as typeof fetch;
  try {
    const out = await postAdDecide(
      { app_id: 'aigameria', app_type: 'player', placement: 'x', context: {}, user_fatigue_score: 0 },
      25,
    );
    assert.equal(out, null);
  } finally {
    globalThis.fetch = original;
  }
});

test('impression and click hit the right endpoints with decision_id', async () => {
  const { calls, restore } = stubFetch({ ok: true, event_type: 'click', net_usd: 0.1 });
  try {
    const imp = await postAdEvent('impression', 'd1', { placement: 'post_search_video' });
    const clk = await postAdEvent('click', 'd1', { from: 'cta' });
    assert.ok(imp && clk);
    assert.equal(calls.length, 2);
    assert.match(calls[0].url, /\/v1\/events\/impression$/);
    assert.match(calls[1].url, /\/v1\/events\/click$/);
    assert.equal(JSON.parse(String(calls[0].init.body)).decision_id, 'd1');
    assert.equal(JSON.parse(String(calls[1].init.body)).decision_id, 'd1');
  } finally {
    restore();
  }
});

test('revenue summary and payout verify are readable for the test button', async () => {
  const { restore } = stubFetch({ totals: { impressions: 1, clicks: 1, net_usd: 0.1 } });
  try {
    const summary = await getAdRevenueSummary();
    const chain = await getPayoutChainVerify();
    assert.ok(summary);
    assert.equal((summary as { totals: { impressions: number } }).totals.impressions, 1);
    assert.ok(chain);
  } finally {
    restore();
  }
});
