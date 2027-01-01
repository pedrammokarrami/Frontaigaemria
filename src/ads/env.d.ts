/**
 * Typed access to the Vite env for the Aipetros-ads integration.
 * Everything has a safe default so a missing .env never breaks the app.
 */
interface ImportMetaEnv {
  /** Base URL of the self-hosted Aipetros-ads API, e.g. http://localhost:8000 */
  readonly VITE_ADS_API_BASE_URL?: string;
  /** How many searches in the session before a post-search ad slot opens (default 2). */
  readonly VITE_AD_SEARCH_TRIGGER_THRESHOLD?: string;
  /** Cool-down between ad slots, seconds (default 180). */
  readonly VITE_AD_COOLDOWN_SECONDS?: string;
  /** Decide/impression/click timeout, ms (default 3500). */
  readonly VITE_ADS_API_TIMEOUT_MS?: string;
  /** '1' shows the debug panel (revenue summary + payout chain verify) in the ad slot. */
  readonly VITE_ADS_DEBUG?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
declare const _envGuard: never;
export {};
