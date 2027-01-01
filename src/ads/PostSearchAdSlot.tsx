/**
 * PostSearchAdSlot — minimal glassy video-ad overlay for the post-search flow.
 *
 * Flow (matches the Aipetros--ads contract, see app/client_sim.py there):
 *   decide (off the search hot path) → video player renders →
 *   POST /v1/events/impression →
 *   onReward (video ended) / onSkip (user closed) → slot closes silently →
 *   CTA click → POST /v1/events/click (+ opens the CTA).
 *
 * Error, timeout or no-ad ⇒ the slot closes silently and the UI is NEVER locked:
 * the backdrop is click-to-close and every network call is best-effort.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ADS_API_BASE_URL,
  adsEnv,
  getAdRevenueSummary,
  getPayoutChainVerify,
  postAdEvent,
  type AdsRevenueSummary,
} from './adsClient';
import {
  AD_COOLDOWN_SECONDS,
  AD_SEARCH_TRIGGER_THRESHOLD,
  currentSearchCount,
  type PostSearchAdDecision,
} from './postSearchAd';

/** Bundled fallback creative (an existing repo asset); overridable per decision. */
const DEFAULT_AD_VIDEO = encodeURI(
  '/aigameria/assets/aistudio/Generated_Video_November_19__2026_-_7_15PM_3cc65f72.mp4',
);

const AD_SLOT_MAX_MS = 45_000; // hard cap: a stuck video can never hold the UI

export interface PostSearchAdSlotState {
  decision: PostSearchAdDecision;
  videoUrl?: string;
}

interface PostSearchAdSlotProps {
  state: PostSearchAdSlotState | null;
  onClose: () => void;
}

const isDebug = (): boolean => adsEnv('VITE_ADS_DEBUG') === '1' ||
  (typeof window !== 'undefined' && window.location.search.includes('adsDebug=1'));

const AdsDebugPanel: React.FC = () => {
  const [summary, setSummary] = useState<AdsRevenueSummary | null>(null);
  const [chain, setChain] = useState<{ valid: boolean; entries: number } | null>(null);
  const [raw, setRaw] = useState<string>('');

  const refresh = useCallback(async () => {
    const [s, v] = await Promise.all([getAdRevenueSummary(), getPayoutChainVerify()]);
    setSummary(s);
    setChain(v);
    setRaw(JSON.stringify({ summary: s, payout_chain: v }, null, 2));
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  return (
    <div
      data-testid="ads-debug-panel"
      style={{
        marginTop: 10,
        maxHeight: 180,
        overflow: 'auto',
        fontSize: 10,
        lineHeight: 1.4,
        color: 'rgba(220,235,255,0.85)',
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'pre-wrap',
      }}
    >
      <button
        type="button"
        onClick={() => { void refresh(); }}
        data-testid="ads-debug-refresh"
        style={{
          marginBottom: 6, padding: '3px 10px', borderRadius: 999,
          border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(255,255,255,0.08)',
          color: '#fff', cursor: 'pointer', fontSize: 10, fontWeight: 700,
        }}
      >
        Refresh /v1/revenue/summary
      </button>
      <div data-testid="ads-debug-chain">
        payout chain: {chain ? (chain.valid ? `valid (${chain.entries} entries)` : 'INVALID') : 'unreachable'}
      </div>
      <div>
        {summary
          ? `totals: ${summary.totals.impressions} impressions · ${summary.totals.clicks} clicks · net $${summary.totals.net_usd}`
          : 'revenue summary: unreachable'}
      </div>
      {raw ? <pre style={{ margin: 0 }}>{raw}</pre> : null}
    </div>
  );
};

export const PostSearchAdSlot: React.FC<PostSearchAdSlotProps> = ({ state, onClose }) => {
  const [impressionSent, setImpressionSent] = useState(false);
  const [clicked, setClicked] = useState(false);
  const [closing, setClosing] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const decision = state?.decision ?? null;

  const closeSilently = useCallback(() => {
    setClosing(true);
    onClose();
  }, [onClose]);

  // Reset per decision.
  useEffect(() => {
    setImpressionSent(false);
    setClicked(false);
    setClosing(false);
  }, [decision?.decision_id]);

  // Hard cap: never hold the UI longer than AD_SLOT_MAX_MS.
  useEffect(() => {
    if (!decision) return;
    const timer = setTimeout(closeSilently, AD_SLOT_MAX_MS);
    return () => clearTimeout(timer);
  }, [decision, closeSilently]);

  // Impression: once the video player has actually rendered/started.
  useEffect(() => {
    if (!decision || impressionSent || closing) return;
    setImpressionSent(true);
    void postAdEvent('impression', decision.decision_id, {
      placement: 'post_search_video',
      app: 'aigameria',
      search_count: decision.search_count,
    });
  }, [decision, impressionSent, closing]);

  const handleReward = useCallback(() => {
    // onReward (video watched to the end) — contract: impression already counted,
    // no click unless the user taps the CTA. Close quietly.
    closeSilently();
  }, [closeSilently]);

  const handleSkip = useCallback(() => {
    // onSkip (user closed early) — no click event, silent close.
    closeSilently();
  }, [closeSilently]);

  const handleCtaClick = useCallback(() => {
    if (!decision || clicked) return;
    setClicked(true);
    void postAdEvent('click', decision.decision_id, { placement: 'post_search_video', app: 'aigameria' });
    const url = decision.creative?.cta_url;
    if (url) {
      try { window.open(url, '_blank', 'noopener'); } catch { /* blocked popups are fine */ }
    }
  }, [decision, clicked]);

  if (!state || !decision) return null;

  const creative = decision.creative;
  const videoUrl = state.videoUrl ?? DEFAULT_AD_VIDEO;

  return (
    <div
      data-testid="post-search-ad-slot"
      role="dialog"
      aria-label="Sponsored video"
      onClick={handleSkip}
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 1500,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: 'rgba(4,6,11,0.55)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          width: 'min(520px, 94vw)',
          borderRadius: 20,
          overflow: 'hidden',
          border: '1px solid rgba(255,255,255,0.16)',
          background: 'linear-gradient(160deg, rgba(16,20,32,0.82), rgba(10,13,22,0.88))',
          boxShadow: '0 28px 80px rgba(0,0,0,0.55)',
        }}
      >
        {/* Logical skip — always visible, never locks the UI */}
        <button
          type="button"
          onClick={handleSkip}
          data-testid="post-search-ad-skip"
          aria-label="رد کردن تبلیغ"
          style={{
            position: 'absolute', top: 10, right: 10, zIndex: 3,
            width: 30, height: 30, borderRadius: 999,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: '1px solid rgba(255,255,255,0.3)', background: 'rgba(8,10,16,0.65)',
            color: '#fff', cursor: 'pointer', fontSize: 14, fontWeight: 700,
            backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)',
          }}
        >
          ✕
        </button>

        <video
          ref={videoRef}
          src={videoUrl}
          autoPlay
          muted
          playsInline
          onEnded={handleReward}
          onError={closeSilently}
          data-testid="post-search-ad-video"
          style={{ display: 'block', width: '100%', maxHeight: '46vh', objectFit: 'cover', background: '#05070c' }}
        />

        <div style={{ padding: '12px 14px 14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 10, letterSpacing: 2, color: 'rgba(160,200,255,0.65)', fontWeight: 700 }}>
                SPONSORED{creative ? ` · ${decision.source?.name ?? ''}` : ''}
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#F4F7FF', marginTop: 2 }}>
                {creative?.headline ?? 'Sponsored'}
              </div>
              {creative?.body ? (
                <div style={{ fontSize: 11.5, color: 'rgba(225,232,245,0.75)', marginTop: 2 }}>{creative.body}</div>
              ) : null}
            </div>
            {creative?.cta_url ? (
              <button
                type="button"
                onClick={handleCtaClick}
                data-testid="post-search-ad-cta"
                style={{
                  flexShrink: 0, padding: '8px 14px', borderRadius: 12,
                  border: '1px solid rgba(120,220,255,0.5)', cursor: 'pointer',
                  background: 'linear-gradient(140deg, rgba(56,232,255,0.22), rgba(56,232,255,0.08))',
                  color: '#BFF4FF', fontSize: 12, fontWeight: 800, letterSpacing: 0.4,
                }}
              >
                Learn more
              </button>
            ) : null}
          </div>
          {isDebug() ? (
            <div style={{ marginTop: 8, borderTop: '1px solid rgba(255,255,255,0.12)', paddingTop: 6 }}>
              <div style={{ fontSize: 9.5, color: 'rgba(180,200,230,0.6)', fontFamily: 'monospace' }}>
                api={ADS_API_BASE_URL || '(same-origin)'} · threshold={AD_SEARCH_TRIGGER_THRESHOLD} ·
                cooldown={AD_COOLDOWN_SECONDS}s · searches={currentSearchCount()}
              </div>
              <AdsDebugPanel />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default PostSearchAdSlot;
