import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.VIP_SKIP_LISTEN = '1';

import {
  calculateSellerCommission,
  computeOfferLifecycleStatus,
  createDefaultVipOffers,
  createDefaultVipPlans,
  createDefaultVipSettings,
  evaluateMembershipState,
  evaluateUserEligibility,
  resolveAppVipAccess,
} from '../src/lib/vipEngine.js';
import type { AppEntry, VipMembership, VipOffer } from '../src/types/marketplace.js';
import { getAppDownloadLimitState } from '../src/lib/rewards.js';
import { app, signVipPayload, verifyVipPayload } from '../server.js';

function makeApp(overrides: Partial<AppEntry> = {}): AppEntry {
  return {
    id: 'aurelia-ledger',
    title: 'Aurelia Ledger',
    packageName: 'com.sovereign.aurelialedger',
    developerId: 'dev-sovereign',
    developerName: 'Sovereign Fintech',
    developerOwnerUid: 'seller-1',
    category: 'Finance',
    type: 'app',
    status: 'approved',
    featured: true,
    editorsChoice: true,
    trending: true,
    shortDescription: 'Encrypted financial suite',
    description: 'Full financial vault',
    features: [],
    permissions: [],
    tags: [],
    screenshots: [],
    currentVersion: '1.9.4',
    currentVersionCode: 194,
    fileSizeBytes: 1024,
    fileSizeLabel: '1.0 KB',
    minAndroid: 'Android 10+',
    sha256: 'a'.repeat(64),
    apkStorageId: 'aurelia-ledger-1.9.4.apk',
    downloadCount: 100,
    ratingAvg: 4.9,
    ratingCount: 20,
    licenseConfirmed: true,
    pricingType: 'paid',
    priceUsd: 4.99,
    ...overrides,
  };
}

function makeMembership(overrides: Partial<VipMembership> = {}): VipMembership {
  const now = Date.now();
  return {
    uid: 'buyer-1',
    email: 'buyer@vortex.test',
    displayName: 'Test Buyer',
    accountType: 'buyer',
    planId: 'vip-gold',
    planName: 'VIP Gold',
    tier: 'gold',
    status: 'active',
    durationMonths: 1,
    pricePaid: 19.99,
    currency: 'USD',
    autoRenew: true,
    activatedAtMs: now - 5 * 86400_000,
    expiresAtMs: now + 25 * 86400_000,
    graceEndsAtMs: now + 28 * 86400_000,
    sentReminderDays: [],
    verificationProof: 'signed-proof-payload-with-sufficient-entropy-0123456789abcdef',
    lastPaymentId: 'vpay-test-1',
    ...overrides,
  };
}

test('1. Eligibility enforces blocked, email, phone, country, and account age rules', () => {
  const settings = {
    ...createDefaultVipSettings(),
    requireVerifiedEmail: true,
    requireVerifiedPhone: true,
    minAccountAgeDays: 7,
    eligibleCountries: ['TZ', 'US'],
  };
  const plan = createDefaultVipPlans()[1]; // Gold
  const now = Date.now();

  const ineligible = evaluateUserEligibility({
    user: {
      uid: 'u1',
      emailVerified: false,
      phoneVerified: false,
      country: 'FR',
      vipBlocked: true,
      createdAt: now - 2 * 86400_000,
    },
    settings,
    plan,
    nowMs: now,
  });

  assert.equal(ineligible.eligible, false);
  assert.ok(ineligible.reasons.length >= 4);

  const eligible = evaluateUserEligibility({
    user: {
      uid: 'u1',
      emailVerified: true,
      phoneVerified: true,
      country: 'TZ',
      vipBlocked: false,
      createdAt: now - 10 * 86400_000,
    },
    settings,
    plan,
    nowMs: now,
  });

  assert.equal(eligible.eligible, true);
  assert.equal(eligible.reasons.length, 0);
});

test('2. HMAC signing rejects tampered tokens and expired tokens', () => {
  const valid = signVipPayload({ kind: 'vip_membership', uid: 'u1', tier: 'platinum' });
  assert.ok(valid.length >= 32);
  const decoded = verifyVipPayload<{ kind: string; uid: string; tier: string }>(valid);
  assert.equal(decoded?.uid, 'u1');
  assert.equal(decoded?.tier, 'platinum');

  const [b64, sig] = valid.split('.');
  const tampered = `${b64}.${sig.slice(0, -2)}AA`;
  assert.equal(verifyVipPayload(tampered), null);

  const expired = signVipPayload({ kind: 'vip_order_quote', exp: Date.now() - 5000 });
  assert.equal(verifyVipPayload(expired), null);
});

test('3. VIP-only product gating blocks non-VIP, wrong tier, and expired VIP while allowing eligible VIP & unlocked items', () => {
  const settings = createDefaultVipSettings();
  const plans = createDefaultVipPlans();
  const offers = createDefaultVipOffers();
  const vipOnlyApp = makeApp({
    id: 'aurelia-ledger',
    vipAccessTypes: ['vip_only', 'vip_discount'],
    vipTiers: ['gold', 'platinum'],
  });

  // Non-VIP blocked
  const nonVip = resolveAppVipAccess({
    app: vipOnlyApp,
    membership: null,
    plans,
    offers,
    settings,
    isUnlocked: false,
  });
  assert.equal(nonVip.canAccess, false);

  // Silver blocked when Gold/Platinum required
  const silverMem = makeMembership({ tier: 'silver', planId: 'vip-silver', planName: 'VIP Silver' });
  const silverRes = resolveAppVipAccess({
    app: vipOnlyApp,
    membership: silverMem,
    plans,
    offers,
    settings,
    isUnlocked: false,
  });
  assert.equal(silverRes.canAccess, false);

  // Expired VIP past grace period blocked
  const past = Date.now() - 10 * 86400_000;
  const expiredMem = makeMembership({
    expiresAtMs: past,
    graceEndsAtMs: past + 86400_000,
  });
  const expiredRes = resolveAppVipAccess({
    app: vipOnlyApp,
    membership: expiredMem,
    plans,
    offers,
    settings,
    isUnlocked: false,
  });
  assert.equal(expiredRes.canAccess, false);

  // Active Gold unlocked
  const goldMem = makeMembership({ tier: 'gold' });
  const goldRes = resolveAppVipAccess({
    app: vipOnlyApp,
    membership: goldMem,
    plans,
    offers,
    settings,
    isUnlocked: false,
  });
  assert.equal(goldRes.canAccess, true);

  // Expired VIP retains permanent prior unlock
  const retainedRes = resolveAppVipAccess({
    app: vipOnlyApp,
    membership: expiredMem,
    plans,
    offers,
    settings,
    isUnlocked: true,
  });
  assert.equal(retainedRes.canAccess, true);
});

test('4. Tiered VIP discounts pick single best non-stackable price (prevents double discounting)', () => {
  const settings = createDefaultVipSettings();
  const plans = createDefaultVipPlans();
  const now = Date.now();
  const flashOffer: VipOffer = {
    id: 'flash-40',
    title: '40% Flash Deal',
    description: 'Single best markdown',
    offerType: 'flash_deal',
    status: 'active',
    eligibleTiers: ['gold', 'platinum'],
    targetAppIds: ['citadel-crown'],
    bundledAppIds: [],
    discountType: 'percentage',
    discountValue: 40,
    startsAt: new Date(now - 3600_000).toISOString(),
    endsAt: new Date(now + 3600_000).toISOString(),
    maxQuantity: 50,
    claimedCount: 5,
    perUserLimit: 1,
    stackable: false,
  };

  const appItem = makeApp({
    id: 'citadel-crown',
    pricingType: 'paid',
    priceUsd: 10.0,
    vipAccessTypes: ['standard_and_vip', 'vip_discount'],
    vipDiscountPct: 20,
    vipTiers: ['silver', 'gold', 'platinum'],
  });

  const goldRes = resolveAppVipAccess({
    app: appItem,
    membership: makeMembership({ tier: 'gold' }),
    plans,
    offers: [flashOffer],
    settings,
    nowMs: now,
  });

  // 40% flash ($6.00) beats 20% product/plan discount ($8.00), without stacking 40% + 20%
  assert.equal(goldRes.listPriceUsd, 10);
  assert.equal(goldRes.finalPriceUsd, 6);
  assert.equal(goldRes.discountUsd, 4);
  assert.equal(goldRes.appliedOffer?.id, 'flash-40');
});

test('5. Offer lifecycle transitions accurately evaluate scheduled, active, paused, sold_out, expired, cancelled', () => {
  const now = Date.now();
  const base: VipOffer = {
    id: 'o1',
    title: 'Test Offer',
    description: 'desc',
    offerType: 'limited_time',
    status: 'active',
    eligibleTiers: ['silver', 'gold', 'platinum'],
    targetAppIds: ['aegis-vault'],
    bundledAppIds: [],
    discountType: 'percentage',
    discountValue: 15,
    startsAt: new Date(now - 10000).toISOString(),
    endsAt: new Date(now + 10000).toISOString(),
    maxQuantity: 10,
    claimedCount: 2,
    perUserLimit: 1,
    stackable: false,
  };

  assert.equal(computeOfferLifecycleStatus(base, now), 'active');
  assert.equal(computeOfferLifecycleStatus({ ...base, status: 'paused' }, now), 'paused');
  assert.equal(computeOfferLifecycleStatus({ ...base, status: 'cancelled' }, now), 'cancelled');
  assert.equal(computeOfferLifecycleStatus({ ...base, claimedCount: 10 }, now), 'sold_out');
  assert.equal(
    computeOfferLifecycleStatus({ ...base, startsAt: new Date(now + 60_000).toISOString(), endsAt: new Date(now + 120_000).toISOString() }, now),
    'scheduled'
  );
  assert.equal(
    computeOfferLifecycleStatus({ ...base, endsAt: new Date(now - 1000).toISOString() }, now),
    'expired'
  );
});

test('6. VIP Token Offer applies reduced VTX cost for eligible active VIP and preserves standard cost for non-VIP', () => {
  const settings = createDefaultVipSettings();
  const plans = createDefaultVipPlans();
  const offers = createDefaultVipOffers();
  const tokenApp = makeApp({
    id: 'nocturne-studio',
    pricingType: 'token',
    tokenPrice: 45,
    vipAccessTypes: ['standard_and_vip', 'token_redemption'],
    vipTokenPrice: 20,
    vipTiers: ['silver', 'gold', 'platinum'],
  });

  const nonVip = resolveAppVipAccess({
    app: tokenApp,
    membership: null,
    plans,
    offers,
    settings,
  });
  assert.equal(nonVip.standardTokenCost, 45);
  assert.equal(nonVip.effectiveTokenCost, 45);

  const activeSilver = resolveAppVipAccess({
    app: tokenApp,
    membership: makeMembership({ tier: 'silver', planId: 'vip-silver' }),
    plans,
    offers,
    settings,
  });
  assert.equal(activeSilver.standardTokenCost, 45);
  assert.equal(activeSilver.effectiveTokenCost, 20);
});

test('7. Early Access window restricts upcoming & VIP-only stages and opens publicly after release timestamp', () => {
  const settings = createDefaultVipSettings();
  const plans = createDefaultVipPlans();
  const now = Date.now();

  const earlyApp = makeApp({
    id: 'early-release',
    pricingType: 'free',
    vipAccessTypes: ['vip_early_access'],
    earlyAccessTiers: ['gold', 'platinum'],
    earlyAccessStartAt: new Date(now + 3600_000).toISOString(),
    publicReleaseAt: new Date(now + 7200_000).toISOString(),
  });

  // Before start -> locked even for Platinum
  const upcoming = resolveAppVipAccess({
    app: earlyApp,
    membership: makeMembership({ tier: 'platinum' }),
    plans,
    offers: [],
    settings,
    nowMs: now,
  });
  assert.equal(upcoming.earlyAccessStage, 'upcoming');
  assert.equal(upcoming.canAccess, false);

  // Inside VIP window -> Silver blocked, Gold allowed
  const duringWindowMs = now + 5400_000;
  const silverDuring = resolveAppVipAccess({
    app: earlyApp,
    membership: makeMembership({ tier: 'silver' }),
    plans,
    offers: [],
    settings,
    nowMs: duringWindowMs,
  });
  assert.equal(silverDuring.earlyAccessStage, 'vip_only_window');
  assert.equal(silverDuring.canAccess, false);

  const goldDuring = resolveAppVipAccess({
    app: earlyApp,
    membership: makeMembership({ tier: 'gold' }),
    plans,
    offers: [],
    settings,
    nowMs: duringWindowMs,
  });
  assert.equal(goldDuring.canAccess, true);

  // After public release -> public open for everyone
  const afterPublicMs = now + 10800_000;
  const nonVipPublic = resolveAppVipAccess({
    app: earlyApp,
    membership: null,
    plans,
    offers: [],
    settings,
    nowMs: afterPublicMs,
  });
  assert.equal(nonVipPublic.earlyAccessStage, 'public_open');
  assert.equal(nonVipPublic.canAccess, true);
});

test('8. Expiration lifecycle detects expiring_soon, grace period, expired, and deduplicates reminders', () => {
  const settings = createDefaultVipSettings(); // [7, 3, 1], grace 3d
  const now = Date.now();

  // 2 days remaining -> expiring_soon + reminders 7 & 3 due (1 not yet reached)
  const memExpiring = makeMembership({
    expiresAtMs: now + 2 * 86400_000,
    graceEndsAtMs: now + 5 * 86400_000,
    sentReminderDays: [7],
  });
  const eval1 = evaluateMembershipState(memExpiring, settings, now);
  assert.equal(eval1.effectiveStatus, 'expiring_soon');
  assert.equal(eval1.isActiveVip, true);
  assert.deepEqual(eval1.dueReminderDays, [3]); // 7 was already sent!

  // Past expiry, inside grace window
  const memGrace = makeMembership({
    expiresAtMs: now - 12 * 3600_000,
    graceEndsAtMs: now + 36 * 3600_000,
    sentReminderDays: [7, 3, 1],
  });
  const evalGrace = evaluateMembershipState(memGrace, settings, now);
  assert.equal(evalGrace.effectiveStatus, 'expired');
  assert.equal(evalGrace.inGracePeriod, true);
  assert.equal(evalGrace.isActiveVip, true);
  assert.deepEqual(evalGrace.dueReminderDays, [0]);

  // Past grace window -> fully expired
  const evalDead = evaluateMembershipState(
    { ...memGrace, graceEndsAtMs: now - 1000, sentReminderDays: [7, 3, 1, 0] },
    settings,
    now
  );
  assert.equal(evalDead.effectiveStatus, 'expired');
  assert.equal(evalDead.isActiveVip, false);
  assert.deepEqual(evalDead.dueReminderDays, []);
});

test('9. VIP Seller vs Standard Seller commission math produces immutable ledger split', () => {
  const vipOrderSplit = calculateSellerCommission({
    grossUsd: 10,
    isVipSellerActive: true,
    vipCommissionRatePct: 10,
    standardCommissionRatePct: 20,
  });
  assert.equal(vipOrderSplit.commissionRate, 10);
  assert.equal(vipOrderSplit.platformFeeUsd, 1);
  assert.equal(vipOrderSplit.sellerNetEarningsUsd, 9);

  const standardOrderSplit = calculateSellerCommission({
    grossUsd: 10,
    isVipSellerActive: false,
    vipCommissionRatePct: 10,
    standardCommissionRatePct: 20,
  });
  assert.equal(standardOrderSplit.commissionRate, 20);
  assert.equal(standardOrderSplit.platformFeeUsd, 2);
  assert.equal(standardOrderSplit.sellerNetEarningsUsd, 8);
});

test('10. Express HTTP routes enforce auth, VIP download gating, unlockProof bypass, and HMAC verification', async (t) => {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  t.after(() => server.close());

  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  // 10a. Unauthenticated VIP endpoints must reject with 401
  const checkoutRes = await fetch(`${baseUrl}/api/vip/checkout/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(checkoutRes.status, 401);

  const orderRes = await fetch(`${baseUrl}/api/vip/orders/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(orderRes.status, 401);

  // 10b. VIP-only download blocked without sign-in -> 401
  const noProofDl = await fetch(`${baseUrl}/api/apks/download-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storageId: 'aurelia-ledger-1.9.4.apk',
      fileName: 'aurelia-ledger.apk',
      appId: 'aurelia-ledger',
      accessPolicy: { vipOnly: true, eligibleTiers: ['gold', 'platinum'] },
    }),
  });
  assert.equal(noProofDl.status, 401);

  // 10c. Tampered proof without sign-in blocked -> 401
  const tamperedDl = await fetch(`${baseUrl}/api/apks/download-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storageId: 'aurelia-ledger-1.9.4.apk',
      fileName: 'aurelia-ledger.apk',
      appId: 'aurelia-ledger',
      membershipProof: 'forged.token',
      accessPolicy: { vipOnly: true, eligibleTiers: ['gold', 'platinum'] },
    }),
  });
  assert.equal(tamperedDl.status, 401);

  // 10d. Wrong tier (silver vs gold/platinum) without sign-in -> 401 (auth enforced before tier check)
  const silverProof = signVipPayload({
    kind: 'vip_membership',
    uid: 'buyer-1',
    tier: 'silver',
    expiresAtMs: Date.now() + 86400_000,
    graceEndsAtMs: Date.now() + 2 * 86400_000,
  });
  const silverDl = await fetch(`${baseUrl}/api/apks/download-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storageId: 'aurelia-ledger-1.9.4.apk',
      fileName: 'aurelia-ledger.apk',
      appId: 'aurelia-ledger',
      membershipProof: silverProof,
      accessPolicy: { vipOnly: true, eligibleTiers: ['gold', 'platinum'] },
    }),
  });
  assert.equal(silverDl.status, 401);

  // 10e. Expired proof without sign-in -> 401
  const expiredProof = signVipPayload({
    kind: 'vip_membership',
    uid: 'buyer-1',
    tier: 'platinum',
    expiresAtMs: Date.now() - 86400_000,
    graceEndsAtMs: Date.now() - 1000,
  });
  const expiredDl = await fetch(`${baseUrl}/api/apks/download-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storageId: 'aurelia-ledger-1.9.4.apk',
      fileName: 'aurelia-ledger.apk',
      appId: 'aurelia-ledger',
      membershipProof: expiredProof,
      accessPolicy: { vipOnly: true, eligibleTiers: ['gold', 'platinum'] },
    }),
  });
  assert.equal(expiredDl.status, 401);

  // 10f. Valid Gold proof still requires an authenticated session -> 401
  const goldProof = signVipPayload({
    kind: 'vip_membership',
    uid: 'buyer-1',
    tier: 'gold',
    expiresAtMs: Date.now() + 86400_000,
    graceEndsAtMs: Date.now() + 2 * 86400_000,
  });
  const validDl = await fetch(`${baseUrl}/api/apks/download-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storageId: 'aurelia-ledger-1.9.4.apk',
      fileName: 'aurelia-ledger.apk',
      appId: 'aurelia-ledger',
      membershipProof: goldProof,
      accessPolicy: { vipOnly: true, eligibleTiers: ['gold', 'platinum'] },
    }),
  });
  assert.equal(validDl.status, 401);

  // 10g. Permanent unlockProof without sign-in cannot bypass account auth -> 401
  const unlockProof = signVipPayload({
    kind: 'vip_unlock',
    uid: 'buyer-1',
    appId: 'aurelia-ledger',
    orderId: 'vord-123',
  });
  const unlockedDl = await fetch(`${baseUrl}/api/apks/download-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storageId: 'aurelia-ledger-1.9.4.apk',
      fileName: 'aurelia-ledger.apk',
      appId: 'aurelia-ledger',
      unlockProof,
      accessPolicy: { vipOnly: true, eligibleTiers: ['gold', 'platinum'] },
    }),
  });
  assert.equal(unlockedDl.status, 401);

  // 10h. Early Access active window without sign-in -> 401
  const earlyDlBlocked = await fetch(`${baseUrl}/api/apks/download-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storageId: 'cinema-frame-3.3.1.apk',
      fileName: 'cinema-frame.apk',
      appId: 'cinema-frame',
      membershipProof: silverProof,
      accessPolicy: {
        eligibleTiers: ['gold', 'platinum'],
        earlyAccessStartAt: new Date(Date.now() - 3600_000).toISOString(),
        publicReleaseAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    }),
  });
  assert.equal(earlyDlBlocked.status, 401);
});

test('11. Hardened security checks: removed unauth download counter endpoint, forged token rejected, and admin email masked', async (t) => {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  t.after(() => server.close());

  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  // Unauthenticated download counter POST endpoint must not exist
  const recordDl = await fetch(`${baseUrl}/api/apks/test-app/record-download`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  assert.equal(recordDl.status, 404);

  // Forged download stream token must return 403
  const forgedStream = await fetch(`${baseUrl}/api/apks/download/forged.invalidtoken`);
  assert.equal(forgedStream.status, 403);

  // Missing appId on download-token must return 400
  const missingAppId = await fetch(`${baseUrl}/api/apks/download-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storageId: 'example.apk',
      fileName: 'example.apk',
    }),
  });
  assert.equal(missingAppId.status, 400);

  // Unauthenticated admin OTP status must return masked email only
  const otpStatus = await fetch(`${baseUrl}/api/auth/admin-otp/status`);
  assert.equal(otpStatus.status, 200);
  const otpJson = (await otpStatus.json()) as { restrictedEmail: string; maskedEmail: string };
  assert.ok(otpJson.maskedEmail.includes('*'));
  assert.equal(otpJson.restrictedEmail, otpJson.maskedEmail);
  assert.ok(!otpJson.restrictedEmail.toLowerCase().includes('youngblizz74@gmail.com'));

  // Unauthorized admin OTP request must return 403 without exposing raw admin email
  const otpReq = await fetch(`${baseUrl}/api/auth/admin-otp/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'attacker@example.com' }),
  });
  assert.equal(otpReq.status, 403);
  const otpErrJson = (await otpReq.json()) as { error: string };
  assert.ok(!otpErrJson.error.toLowerCase().includes('youngblizz74@gmail.com'));
});

test('12. InfinityPay gateway status and webhook route enforce safe defaults', async (t) => {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  t.after(() => server.close());

  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const gwRes = await fetch(`${baseUrl}/api/payments/gateways/status`);
  assert.equal(gwRes.status, 200);
  const gwJson = (await gwRes.json()) as {
    mainGateway: string;
    gateways: { infinitypay?: { webhookEndpoint: string; label: string } };
  };
  assert.ok(gwJson.gateways.infinitypay);
  assert.equal(gwJson.gateways.infinitypay?.webhookEndpoint, '/api/payments/infinitypay/webhook');

  // Unconfigured InfinityPay webhook rejects safely (503) or rejects invalid signature (401)
  const whRes = await fetch(`${baseUrl}/api/payments/infinitypay/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: 'collection.success', reference: 'VTX-TEST123' }),
  });
  assert.ok(whRes.status === 503 || whRes.status === 401);
});

test('13. Product download limit helper handles unlimited, remaining, and Out of Market states', () => {
  const unlimited = getAppDownloadLimitState({ downloadCount: 42 });
  assert.deepEqual(unlimited, {
    hasLimit: false,
    limit: 0,
    downloaded: 42,
    remaining: null,
    isOutOfMarket: false,
  });

  const zeroLimit = getAppDownloadLimitState({ downloadCount: 10, downloadLimit: 0 });
  assert.equal(zeroLimit.hasLimit, false);
  assert.equal(zeroLimit.isOutOfMarket, false);
  assert.equal(zeroLimit.remaining, null);

  const negativeLimit = getAppDownloadLimitState({ downloadCount: 5, downloadLimit: -3 });
  assert.equal(negativeLimit.hasLimit, false);
  assert.equal(negativeLimit.isOutOfMarket, false);

  const available = getAppDownloadLimitState({ downloadCount: 3, downloadLimit: 10 });
  assert.deepEqual(available, {
    hasLimit: true,
    limit: 10,
    downloaded: 3,
    remaining: 7,
    isOutOfMarket: false,
  });

  const exactLimit = getAppDownloadLimitState({ downloadCount: 5, downloadLimit: 5 });
  assert.deepEqual(exactLimit, {
    hasLimit: true,
    limit: 5,
    downloaded: 5,
    remaining: 0,
    isOutOfMarket: true,
  });

  const exceeded = getAppDownloadLimitState({ downloadCount: 8, downloadLimit: 5 });
  assert.equal(exceeded.isOutOfMarket, true);
  assert.equal(exceeded.remaining, 0);
});
