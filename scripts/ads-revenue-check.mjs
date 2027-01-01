#!/usr/bin/env node
/**
 * Test reader for the Aipetros-ads API:
 *   node scripts/ads-revenue-check.mjs                     # http://localhost:8000
 *   ADS_API_BASE_URL=https://aipetros-ads--preview... node scripts/ads-revenue-check.mjs
 *
 * Prints GET /v1/revenue/summary (totals + per source) and, with --verify,
 * GET /v1/payouts/verify (tamper-evidence of the append-only payout log).
 */
const BASE = (process.env.ADS_API_BASE_URL || 'http://localhost:8000').replace(/\/+$/, '');
const withVerify = process.argv.includes('--verify');

const getJson = async (path) => {
  const res = await fetch(BASE + path, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}`);
  return res.json();
};

const money = (v) => '$' + Number(v ?? 0).toFixed(4);

const main = async () => {
  const summary = await getJson('/v1/revenue/summary');
  const t = summary.totals;
  console.log(`\n== /v1/revenue/summary @ ${BASE} ==`);
  console.log(
    `TOTALS  impressions=${t.impressions}  clicks=${t.clicks}  ctr=${(t.ctr * 100).toFixed(2)}%  ` +
    `gross=${money(t.gross_usd)}  fee=${money(t.fee_usd)}  net=${money(t.net_usd)}`,
  );
  console.log('\nPER SOURCE');
  console.log(
    'source'.padEnd(22) + 'impr'.padStart(6) + 'clicks'.padStart(7) + 'ctr'.padStart(9) +
    'gross'.padStart(10) + 'fee'.padStart(10) + 'net'.padStart(10),
  );
  for (const s of summary.per_source) {
    console.log(
      s.source_id.padEnd(22) + String(s.impressions).padStart(6) + String(s.clicks).padStart(7) +
      ((s.ctr * 100).toFixed(2) + '%').padStart(9) + money(s.gross_usd).padStart(10) +
      money(s.fee_usd).padStart(10) + money(s.net_usd).padStart(10),
    );
  }
  console.log('\n' + (summary.note ?? ''));

  if (withVerify) {
    const chain = await getJson('/v1/payouts/verify');
    console.log(`\n== /v1/payouts/verify ==`);
    console.log(chain.valid ? `valid append-only log (${chain.entries} entries)` : 'CHAIN INVALID — tampering detected');
    if (!chain.valid) process.exitCode = 1;
  }
  console.log('');
};

main().catch((err) => {
  console.error(`[ads-revenue-check] ${err.message}`);
  process.exit(1);
});
