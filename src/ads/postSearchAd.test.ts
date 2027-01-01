/**
 * Unit tests for the post-search ad gating (node:test, run with tsx).
 * `npm run test:ads`
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AD_COOLDOWN_SECONDS,
  AD_SEARCH_TRIGGER_THRESHOLD,
  currentSearchCount,
  maybeShowPostSearchAd,
  resetAdSession,
  type AdsSessionStore,
} from './postSearchAd';
import type { AdDecideResponse } from './adsClient';

function makeStore(initial: Partial<Record<'count' | 'shown' | 'last', number>> = {}): AdsSessionStore & { state: Record<string, number> } {
  const state: Record<string, number> = {
    count: initial.count ?? 0,
    shown: initial.shown ?? 0,
    last: initial.last ?? 0,
  };
  return {
    state,
    getCount: () => state.count,
    setCount: (v) => { state.count = v; },
    getAdsShown: () => state.shown,
    setAdsShown: (v) => { state.shown = v; },
    getLastShownAt: () => state.last,
    setLastShownAt: (v) => { state.last = v; },
  };
}

const SHOW: AdDecideResponse = {
  decision_id: 'dec_1',
  show: true,
  source: { id: 'adsgram_video', name: 'AdsGram', currency: 'TON', fee: 0.25 },
  creative: { headline: 'Watch & earn', body: 'TON rewards', cta_url: 'https://example.com/x' },
  estimated_net_per_impression: 0.0024,
};

test('threshold: no decide call until AD_SEARCH_TRIGGER_THRESHOLD searches', async () => {
  const store = makeStore();
  const calls: unknown[] = [];
  for (let i = 0; i < AD_SEARCH_TRIGGER_THRESHOLD - 1; i++) {
    const decision = await maybeShowPostSearchAd({
      store, decide: async (input) => { calls.push(input); return SHOW; }, query: `q${i}`,
    });
    assert.equal(decision, null);
  }
  assert.equal(store.state.count, AD_SEARCH_TRIGGER_THRESHOLD - 1);
  assert.equal(calls.length, 0);
  assert.equal(currentSearchCount(store), AD_SEARCH_TRIGGER_THRESHOLD - 1);
});

test('at threshold: decide is called with the agreed contract', async () => {
  const store = makeStore({ count: AD_SEARCH_TRIGGER_THRESHOLD - 1 }); // this search crosses the threshold
  const inputs: Parameters<typeof import('./adsClient').postAdDecide>[0][] = [];
  const decision = await maybeShowPostSearchAd({
    store,
    decide: async (input) => { inputs.push(input); return { ...SHOW, decision_id: 'dec_a' }; },
    query: 'cs2 smoke lineup',
    now: 1_000,
  });
  assert.ok(decision);
  assert.equal(decision.decision_id, 'dec_a');
  assert.equal(decision.search_count, AD_SEARCH_TRIGGER_THRESHOLD);
  assert.equal(inputs.length, 1);
  const input = inputs[0]!;
  assert.equal(input.app_id, 'aigameria');
  assert.equal(input.app_type, 'player');
  assert.equal(input.placement, 'post_search_video');
  assert.deepEqual(input.context, { search_count: AD_SEARCH_TRIGGER_THRESHOLD, query_length: 'cs2 smoke lineup'.length });
  assert.equal(input.user_fatigue_score, 0);
});

test('no-ad (show=false) is silent and still counts the search', async () => {
  const store = makeStore({ count: AD_SEARCH_TRIGGER_THRESHOLD - 1 });
  const decision = await maybeShowPostSearchAd({
    store,
    decide: async () => ({ decision_id: 'dec_2', show: false, reason: 'user_fatigue' }),
    query: 'q',
    now: 1_000,
  });
  assert.equal(decision, null);
  assert.equal(store.state.count, AD_SEARCH_TRIGGER_THRESHOLD);
  assert.equal(store.state.shown, 0);
  assert.equal(store.state.last, 0); // no cooldown started on a no-ad
});

test('decide error/timeout (throw or null) closes the slot silently', async () => {
  const store = makeStore();
  assert.equal(await maybeShowPostSearchAd({ store, decide: async () => null, query: 'q', now: 1 }), null);
  store.setCount(AD_SEARCH_TRIGGER_THRESHOLD - 1);
  assert.equal(await maybeShowPostSearchAd({ store, decide: async () => { throw new Error('boom'); }, query: 'q', now: 2 }), null);
  assert.equal(store.state.shown, 0);
});

test('cooldownSeconds blocks back-to-back slots', async () => {
  const store = makeStore({ count: AD_SEARCH_TRIGGER_THRESHOLD - 1 }); // next search crosses the threshold
  const now = 10_000;
  const first = await maybeShowPostSearchAd({ store, decide: async () => SHOW, query: 'q', now });
  assert.ok(first, 'first armed search shows the ad');

  // Within the cooldown: no decide call at all.
  let decideCalled = false;
  const withinCooldown = await maybeShowPostSearchAd({
    store,
    decide: async () => { decideCalled = true; return SHOW; },
    query: 'q2',
    now: now + (AD_COOLDOWN_SECONDS * 1000) - 1,
  });
  assert.equal(withinCooldown, null);
  assert.equal(decideCalled, false);

  // After the cooldown: the slot arms again.
  const afterCooldown = await maybeShowPostSearchAd({
    store,
    decide: async () => ({ ...SHOW, decision_id: 'dec_3' }),
    query: 'q3',
    now: now + AD_COOLDOWN_SECONDS * 1000,
  });
  assert.ok(afterCooldown);
  assert.equal(afterCooldown.decision_id, 'dec_3');
});

test('fatigue grows with each shown ad and stays below the API skip threshold', async () => {
  const store = makeStore({ count: AD_SEARCH_TRIGGER_THRESHOLD - 1 }); // armed from search #1
  const seen: number[] = [];
  let now = 0;
  for (let i = 0; i < 5; i++) {
    await maybeShowPostSearchAd({
      store,
      decide: async (input) => { seen.push(input.user_fatigue_score); return { ...SHOW, decision_id: `d${i}` }; },
      query: 'q',
      now,
    });
    now += AD_COOLDOWN_SECONDS * 1000 + 1;
  }
  assert.deepEqual(seen, [0, 0.15, 0.3, 0.45, 0.6]);
  assert.ok(seen.every((f) => f < 0.8));
});

test('resetAdSession clears the gates', async () => {
  const store = makeStore({ count: 9, shown: 3, last: 555 });
  resetAdSession(store);
  assert.deepEqual(store.state, { count: 0, shown: 0, last: 0 });
});
