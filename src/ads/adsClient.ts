/**
 * Client for the self-hosted Aipetros-ads API (repo: Aipetros--ads).
 * Contract (server side, app/api.py):
 *   POST /v1/ad/decide           {app_id, app_type, placement, context, user_fatigue_score}
 *   POST /v1/events/impression   {decision_id, meta?}
 *   POST /v1/events/click        {decision_id, meta?}
 *   GET  /v1/revenue/summary
 *   GET  /v1/payouts/verify
 * Every call is time-boxed and resolves null on any failure — the ad flow
 * must never block, throw into, or lock the surrounding UI.
 */
/** Safe Vite env access (undefined under plain tsx/node, fine in vite builds). */
export function adsEnv(name: string): string | undefined {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return env?.[name];
}

export const ADS_API_BASE_URL: string = (adsEnv('VITE_ADS_API_BASE_URL') ?? '').replace(/\/+$/, '');
export const ADS_API_TIMEOUT_MS = Number(adsEnv('VITE_ADS_API_TIMEOUT_MS') ?? 3500);

export interface AdCreative {
  headline: string;
  body: string;
  cta_url: string;
}

export interface AdDecideResponse {
  decision_id: string;
  show: boolean;
  reason?: string;
  source?: {
    id: string;
    name?: string;
    kyc_required?: boolean;
    fee?: number;
    currency?: string;
    min_payout?: { amount: number; currency: string };
  };
  format?: string;
  creative?: AdCreative;
  estimated_net_per_impression?: number;
  estimated_net_per_click?: number;
  rates_are_estimates?: boolean;
}

export interface AdDecideInput {
  app_id: string;
  app_type: 'player' | 'utility' | 'telegram';
  placement: string;
  context: Record<string, unknown>;
  user_fatigue_score: number;
}

export interface AdEventResponse {
  ok: boolean;
  event_type: string;
  decision_id: string;
  source_id: string;
  gross_usd: number;
  fee_usd: number;
  net_usd: number;
  currency: string;
  net_crypto: number;
}

async function adsFetch<T>(path: string, init: RequestInit, timeoutMs: number): Promise<T | null> {
  if (typeof fetch !== 'function') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(ADS_API_BASE_URL + path, { ...init, signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null; // error / timeout / no-ad → the slot closes silently
  } finally {
    clearTimeout(timer);
  }
}

export function postAdDecide(input: AdDecideInput, timeoutMs: number = ADS_API_TIMEOUT_MS): Promise<AdDecideResponse | null> {
  return adsFetch<AdDecideResponse>(
    '/v1/ad/decide',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    timeoutMs,
  );
}

export function postAdEvent(
  kind: 'impression' | 'click',
  decisionId: string,
  meta: Record<string, unknown> = {},
): Promise<AdEventResponse | null> {
  return adsFetch<AdEventResponse>(
    kind === 'impression' ? '/v1/events/impression' : '/v1/events/click',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision_id: decisionId, meta }),
    },
    ADS_API_TIMEOUT_MS,
  );
}

export interface AdsRevenueSummary {
  totals: {
    impressions: number;
    clicks: number;
    ctr: number;
    gross_usd: number;
    fee_usd: number;
    net_usd: number;
  };
  per_source: Array<{
    source_id: string;
    impressions: number;
    clicks: number;
    ctr: number;
    gross_usd: number;
    fee_usd: number;
    net_usd: number;
  }>;
  breakdown_by_source_and_app: Array<Record<string, unknown>>;
  note?: string;
}

export function getAdRevenueSummary(): Promise<AdsRevenueSummary | null> {
  return adsFetch<AdsRevenueSummary>('/v1/revenue/summary', { method: 'GET' }, ADS_API_TIMEOUT_MS);
}

export function getPayoutChainVerify(): Promise<{ valid: boolean; entries: number } | null> {
  return adsFetch<{ valid: boolean; entries: number }>('/v1/payouts/verify', { method: 'GET' }, ADS_API_TIMEOUT_MS);
}
