/**
 * Post-search video ad flow (session-scoped, no ad SDK):
 *
 * - `searchCountInSession` lives in sessionStorage and counts COMMITTED searches.
 * - The slot only arms from `AD_SEARCH_TRIGGER_THRESHOLD` searches onward
 *   (default 2 → "پس از ۱ تا ۲ بار جستجو").
 * - `AD_COOLDOWN_SECONDS` (default 180) prevents back-to-back spam.
 * - A decide call to the Aipetros-ads API runs off the hot path; on error,
 *   timeout or show=false the caller gets null and the UI stays untouched.
 *
 * Framework-free so node:test (tsx --test) can unit-test it directly.
 */
import {
  adsEnv,
  postAdDecide,
  type AdDecideResponse,
} from './adsClient';

export const AD_SEARCH_TRIGGER_THRESHOLD = Number(adsEnv('VITE_AD_SEARCH_TRIGGER_THRESHOLD') ?? 2);
export const AD_COOLDOWN_SECONDS = Number(adsEnv('VITE_AD_COOLDOWN_SECONDS') ?? 180);
export const AD_FATIGUE_PER_IMPRESSION = 0.15; // each shown ad nudges fatigue up (cap below the API's skip threshold)

const COUNT_KEY = 'searchCountInSession';
const SHOWN_KEY = 'adsShownInSession';
const LAST_SHOWN_KEY = 'lastAdShownAtInSession';

export interface PostSearchAdDecision extends AdDecideResponse {
  show: true;
  decision_id: string;
  search_count: number;
}

export interface AdsSessionStore {
  getCount(): number;
  setCount(value: number): void;
  getAdsShown(): number;
  setAdsShown(value: number): void;
  getLastShownAt(): number;
  setLastShownAt(value: number): void;
}

function sessionStorageStore(): AdsSessionStore {
  const num = (key: string): number => {
    try {
      return Number(sessionStorage.getItem(key) ?? 0) || 0;
    } catch {
      return 0;
    }
  };
  const setNum = (key: string, value: number): void => {
    try {
      sessionStorage.setItem(key, String(Math.max(0, Math.round(value))));
    } catch {
      // private mode etc. — the ad flow degrades to per-navigation state
    }
  };
  return {
    getCount: () => num(COUNT_KEY),
    setCount: (v) => setNum(COUNT_KEY, v),
    getAdsShown: () => num(SHOWN_KEY),
    setAdsShown: (v) => setNum(SHOWN_KEY, v),
    getLastShownAt: () => num(LAST_SHOWN_KEY),
    setLastShownAt: (v) => setNum(LAST_SHOWN_KEY, v),
  };
}

export interface MaybeShowOptions {
  store?: AdsSessionStore;
  now?: number;
  decide?: typeof postAdDecide;
  query?: string;
}

export function currentSearchCount(store: AdsSessionStore = sessionStorageStore()): number {
  return store.getCount();
}

/**
 * Call once per COMMITTED search. Increments the session counter and, once the
 * threshold + cooldown gates pass, asks the Aipetros-ads API for a decision.
 * Returns the decision (show=true) or null — null is normal, not an error.
 */
export async function maybeShowPostSearchAd(
  options: MaybeShowOptions = {},
): Promise<PostSearchAdDecision | null> {
  const store = options.store ?? sessionStorageStore();
  const now = options.now ?? Date.now();
  const decide = options.decide ?? postAdDecide;
  const query = (options.query ?? '').trim();

  const searchCount = store.getCount() + 1;
  store.setCount(searchCount);

  if (searchCount < AD_SEARCH_TRIGGER_THRESHOLD) return null;

  const lastShownAt = store.getLastShownAt();
  if (lastShownAt && now - lastShownAt < AD_COOLDOWN_SECONDS * 1000) return null;

  const adsShown = store.getAdsShown();
  let decision: AdDecideResponse | null = null;
  try {
    // Error or timeout inside decide ⇒ silent close, never disturbs the search.
    decision = await decide({
      app_id: 'aigameria',
      app_type: 'player',
      placement: 'post_search_video',
      context: { search_count: searchCount, query_length: query.length },
      user_fatigue_score: Math.min(Math.round(AD_FATIGUE_PER_IMPRESSION * adsShown * 100) / 100, 0.75),
    });
  } catch {
    return null;
  }

  if (!decision || decision.show !== true || !decision.decision_id) return null;

  store.setAdsShown(adsShown + 1);
  store.setLastShownAt(now);
  return { ...decision, show: true, decision_id: decision.decision_id, search_count: searchCount };
}

/** Test hook: wipe the session gates. */
export function resetAdSession(store: AdsSessionStore = sessionStorageStore()): void {
  store.setCount(0);
  store.setAdsShown(0);
  store.setLastShownAt(0);
}
