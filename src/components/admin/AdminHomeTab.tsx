import React, { useCallback, useEffect, useState } from 'react';
import {
  Wallet,
  Users,
  ShieldCheck,
  TrendingUp,
  Wifi,
  WifiOff,
  Award,
  Download,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Store,
  Package,
  ArrowUpRight,
  Sliders,
  Crown,
  RefreshCw,
  Landmark,
  Sparkles,
} from 'lucide-react';
import type {
  AppEntry,
  SellerSubscription,
  UserPrivate,
  VipMembershipPayment,
  VipOrder,
} from '../../types/marketplace';
import { CURRENCY_MAP, formatMoney, type CurrencyCode } from '../../lib/platformSettings';
import {
  convertCurrencyToUsdLive,
  convertUsdToCurrencyLive,
} from '../../lib/exchangeRates';
import { isAdminAccount } from '../../lib/vipEngine';
import {
  fetchInfinityPayWalletSummary,
  fetchNexusWalletBalance,
  fetchPaymentGatewaysStatus,
  type AllGatewaysStatus,
  type InfinityPayWalletResponse,
  type NexusWalletBalanceResponse,
} from '../../lib/api';

interface AdminHomeTabProps {
  allApps: AppEntry[];
  users: UserPrivate[];
  vipOrders?: VipOrder[];
  vipPayments?: VipMembershipPayment[];
  sellerSubscriptions?: SellerSubscription[];
  currencyCode: CurrencyCode;
  defaultCommissionPct: number;
  onNavigateTab?: (tab: any) => void;
}


export function AdminHomeTab({
  allApps,
  users,
  vipOrders = [],
  vipPayments = [],
  sellerSubscriptions = [],
  currencyCode,
  defaultCommissionPct,
  onNavigateTab,
}: AdminHomeTabProps) {
  const currency = CURRENCY_MAP[currencyCode] || CURRENCY_MAP.USD;
  const [infinityWallet, setInfinityWallet] = useState<InfinityPayWalletResponse | null>(null);
  const [nexusWallet, setNexusWallet] = useState<NexusWalletBalanceResponse | null>(null);
  const [gatewayStatus, setGatewayStatus] = useState<AllGatewaysStatus | null>(null);
  const [checkedAt, setCheckedAt] = useState<string>('');
  const [loadingWallet, setLoadingWallet] = useState(true);

  const loadGatewayAndWallet = useCallback(async (forceRefresh = false) => {
    setLoadingWallet(true);
    try {
      const gw = await fetchPaymentGatewaysStatus().catch(() => null);
      if (gw) {
        setGatewayStatus(gw);
        setCheckedAt(new Date().toISOString());
      }
      if (gw?.gateways?.infinitypay?.live) {
        const ipData = await fetchInfinityPayWalletSummary(forceRefresh).catch(() => null);
        setInfinityWallet(ipData);
        setNexusWallet(null);
      } else if (gw?.gateways?.nexus?.live) {
        setInfinityWallet(null);
        const data = await fetchNexusWalletBalance();
        setNexusWallet(data);
      } else {
        setInfinityWallet(null);
        setNexusWallet(null);
      }
    } finally {
      setLoadingWallet(false);
    }
  }, []);

  useEffect(() => {
    void loadGatewayAndWallet(false);
    const interval = window.setInterval(() => {
      void loadGatewayAndWallet(false);
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [loadGatewayAndWallet]);

  const infinityLive = Boolean(gatewayStatus?.gateways?.infinitypay?.live);
  const infinityWebhookOk = Boolean(gatewayStatus?.gateways?.infinitypay?.webhookConfigured);
  const infinityMode = gatewayStatus?.gateways?.infinitypay?.mode || 'not_configured';
  const nexusLive = Boolean(gatewayStatus?.gateways?.nexus?.live);

  const isMobileMoneyProvider = (provider?: string): boolean => {
    const p = String(provider || '').toLowerCase();
    return (
      !p ||
      p.includes('infinity') ||
      p.includes('m-pesa') ||
      p.includes('mpesa') ||
      p.includes('airtel') ||
      p.includes('mixx') ||
      p.includes('yas') ||
      p.includes('tigo') ||
      p.includes('halo') ||
      p.includes('t-pesa') ||
      p.includes('tpesa') ||
      p.includes('mobile')
    );
  };

  const toUsd = (amount: number, cur?: string): number => {
    const safe = Math.max(0, Number(amount || 0));
    if (safe === 0) return 0;
    const code = String(cur || 'USD').trim().toUpperCase();
    return code === 'USD' ? safe : convertCurrencyToUsdLive(safe, code);
  };

  const toTzsExact = (amount: number, cur?: string): number => {
    const safe = Math.max(0, Number(amount || 0));
    if (safe === 0) return 0;
    const code = String(cur || 'USD').trim().toUpperCase();
    if (code === 'TZS') return Math.round(safe);
    return Math.round(convertUsdToCurrencyLive(toUsd(safe, code), 'TZS'));
  };

  const completedOrders = vipOrders.filter(
    (o) => o.status === 'completed' && Math.max(0, Number(o.finalPaidUsd || 0)) > 0
  );
  const succeededVipPayments = vipPayments.filter(
    (p) => p.status === 'succeeded' && Math.max(0, Number(p.totalAmount ?? p.amount ?? 0)) > 0
  );
  const activePaidSellerSubs = sellerSubscriptions.filter(
    (s) => s.status !== 'suspended' && Number(s.pricePaid || 0) > 0
  );

  const ordersRevenueUsd = completedOrders.reduce(
    (sum, o) => sum + Math.max(0, Number(o.finalPaidUsd || 0)),
    0
  );
  const ordersPlatformFeeUsd = completedOrders.reduce(
    (sum, o) => sum + Math.max(0, Number(o.platformFeeUsd || 0)),
    0
  );
  const vipPaymentsRevenueUsd = succeededVipPayments.reduce(
    (sum, p) => sum + toUsd(Number(p.totalAmount ?? p.amount ?? 0), p.currency),
    0
  );
  const sellerLicensesRevenueUsd = activePaidSellerSubs.reduce(
    (sum, s) => sum + toUsd(Number(s.pricePaid || 0), s.currency),
    0
  );

  // Real InfinityPay-paid records from authenticated client Firestore SDK
  // (works reliably even on Starter Tier where firebase-admin lacks Firestore IAM)
  const firestoreInfinitySubs = activePaidSellerSubs.filter((s) =>
    isMobileMoneyProvider(s.provider)
  );
  const firestoreInfinityVip = succeededVipPayments.filter((p) =>
    isMobileMoneyProvider(p.provider)
  );
  const firestoreInfinityTzs =
    firestoreInfinitySubs.reduce((sum, s) => sum + toTzsExact(s.pricePaid, s.currency), 0) +
    firestoreInfinityVip.reduce(
      (sum, p) => sum + toTzsExact(Number(p.totalAmount ?? p.amount ?? 0), p.currency),
      0
    ) +
    completedOrders.reduce((sum, o) => sum + toTzsExact(o.finalPaidUsd, 'USD'), 0);
  const firestoreInfinityUsd =
    firestoreInfinitySubs.reduce((sum, s) => sum + toUsd(s.pricePaid, s.currency), 0) +
    firestoreInfinityVip.reduce(
      (sum, p) => sum + toUsd(Number(p.totalAmount ?? p.amount ?? 0), p.currency),
      0
    ) +
    ordersRevenueUsd;
  const firestoreInfinityCount =
    firestoreInfinitySubs.length + firestoreInfinityVip.length + completedOrders.length;

  const formatStoredAmount = (rawAmount: number, rawCurrency?: string): string => {
    const code = String(rawCurrency || 'USD').trim().toUpperCase();
    if (code === 'TZS') return `TZS ${Math.round(rawAmount).toLocaleString()}`;
    return `${code} ${rawAmount < 1 ? rawAmount.toFixed(4) : rawAmount.toFixed(2)}`;
  };

  const firestoreRecentActivity = [
    ...firestoreInfinitySubs.map((s) => {
      const tzsVal = toTzsExact(s.pricePaid, s.currency);
      const cur = String(s.currency || 'USD').trim().toUpperCase();
      return {
        txId: `sub-${s.uid}`,
        sourceLabel: 'Seller',
        itemTitle: s.planName || 'Seller License',
        carrierName: s.provider || 'InfinityPay',
        amountTzs: tzsVal,
        rawHint: cur !== 'TZS' ? formatStoredAmount(Number(s.pricePaid || 0), cur) : '',
        status: 'succeeded',
        createdAtMs: Number(s.activatedAtMs || 0),
      };
    }),
    ...firestoreInfinityVip.map((p) => {
      const rawVal = Number(p.totalAmount ?? p.amount ?? 0);
      const tzsVal = toTzsExact(rawVal, p.currency);
      const cur = String(p.currency || 'USD').trim().toUpperCase();
      return {
        txId: `vip-${p.id}`,
        sourceLabel: 'VIP',
        itemTitle: p.planName || 'VIP Membership',
        carrierName: p.provider || 'InfinityPay',
        amountTzs: tzsVal,
        rawHint: cur !== 'TZS' ? formatStoredAmount(rawVal, cur) : '',
        status: 'succeeded',
        createdAtMs: 0,
      };
    }),
    ...completedOrders.map((o) => {
      const rawVal = Number(o.finalPaidUsd || 0);
      return {
        txId: `ord-${o.id}`,
        sourceLabel: 'Order',
        itemTitle: o.appTitle || 'App Order',
        carrierName: 'Order',
        amountTzs: toTzsExact(rawVal, 'USD'),
        rawHint: formatStoredAmount(rawVal, 'USD'),
        status: 'succeeded',
        createdAtMs: 0,
      };
    }),
  ].sort((a, b) => b.createdAtMs - a.createdAtMs);

  const serverTrackedTzs = infinityWallet?.trackedCollectedTzs ?? 0;
  const serverPendingTzs = infinityWallet?.pendingCollectedTzs ?? 0;
  const serverConfirmedCount = infinityWallet?.confirmedCount ?? 0;
  const serverPendingCount = infinityWallet?.pendingCount ?? 0;

  const usingFirestoreAsPrimary = firestoreInfinityTzs >= serverTrackedTzs && firestoreInfinityCount > 0;
  const displayInfinityConfirmedTzs = Math.max(serverTrackedTzs, firestoreInfinityTzs);
  const displayInfinityConfirmedUsd = usingFirestoreAsPrimary
    ? firestoreInfinityUsd
    : (infinityWallet?.trackedCollectedUsd ?? 0) > 0
      ? infinityWallet!.trackedCollectedUsd
      : firestoreInfinityUsd;
  const displayInfinityConfirmedCount = usingFirestoreAsPrimary
    ? firestoreInfinityCount
    : Math.max(serverConfirmedCount, firestoreInfinityCount);

  const recentDisplayList =
    usingFirestoreAsPrimary || !(infinityWallet?.recentTransactions && infinityWallet.recentTransactions.length > 0)
      ? firestoreRecentActivity.slice(0, 5).map((tx) => ({
          txId: tx.txId,
          itemTitle: `${tx.sourceLabel} · ${tx.itemTitle}`,
          carrierName: tx.carrierName,
          amountLabel: tx.rawHint
            ? `${tx.rawHint} → TZS ${tx.amountTzs.toLocaleString()}`
            : `TZS ${tx.amountTzs.toLocaleString()}`,
          status: tx.status,
        }))
      : infinityWallet.recentTransactions.slice(0, 5).map((tx) => ({
          txId: tx.txId,
          itemTitle: tx.itemTitle || 'Payment',
          carrierName: tx.carrierName,
          amountLabel: `TZS ${tx.amountTzs.toLocaleString()}`,
          status: tx.status,
        }));

  // Total Marketplace Revenue strictly uses REAL confirmed Firestore records (never download*price estimates)
  const effectiveLicensesUsd = sellerLicensesRevenueUsd;
  const effectiveVipUsd = vipPaymentsRevenueUsd;
  const effectiveOrdersUsd = ordersRevenueUsd;
  const licensesTzsExact = activePaidSellerSubs.reduce(
    (sum, s) => sum + toTzsExact(s.pricePaid, s.currency),
    0
  );
  const vipTzsExact = succeededVipPayments.reduce(
    (sum, p) => sum + toTzsExact(Number(p.totalAmount ?? p.amount ?? 0), p.currency),
    0
  );
  const ordersTzsExact = completedOrders.reduce(
    (sum, o) => sum + toTzsExact(o.finalPaidUsd, 'USD'),
    0
  );
  const ordersPlatformFeeTzsExact = completedOrders.reduce(
    (sum, o) => sum + toTzsExact(o.platformFeeUsd, 'USD'),
    0
  );
  const recordedGrossUsd = effectiveLicensesUsd + effectiveVipUsd + effectiveOrdersUsd;
  const serverTrackedUsd = infinityWallet?.trackedCollectedUsd ?? 0;
  const totalIncomeUsd = recordedGrossUsd > 0 ? recordedGrossUsd : serverTrackedUsd;
  const totalIncomeTzsExact =
    recordedGrossUsd > 0
      ? licensesTzsExact + vipTzsExact + ordersTzsExact
      : serverTrackedTzs;
  const platformFeeUsd =
    recordedGrossUsd > 0
      ? ordersPlatformFeeUsd + effectiveLicensesUsd + effectiveVipUsd
      : totalIncomeUsd;
  const platformFeeTzsExact =
    recordedGrossUsd > 0
      ? ordersPlatformFeeTzsExact + licensesTzsExact + vipTzsExact
      : totalIncomeTzsExact;
  const adminUsers = users.filter((u) => isAdminAccount(u));
  const regularUsers = users.filter((u) => !isAdminAccount(u));

  const nowMs = Date.now();
  const loggedInUsers = regularUsers.length;
  const onlineUsers = regularUsers.filter((u) => {
    const ts = Number(u.lastActiveAt || 0);
    return ts > 0 && nowMs - ts <= 10 * 60_000;
  }).length;
  const offlineUsers = Math.max(0, loggedInUsers - onlineUsers);
  const vipUsers = regularUsers.filter((u) => Boolean(u.vipExpiresAt && u.vipExpiresAt > nowMs)).length;

  const approvedCount = allApps.filter((a) => a.status === 'approved').length;
  const pendingCount = allApps.filter((a) => a.status === 'pending').length;
  const suspendedCount = allApps.filter((a) => a.status === 'suspended').length;
  const paidAppsCount = allApps.filter((a) => (a.priceUsd || 0) > 0).length;
  const freeAppsCount = allApps.length - paidAppsCount;
  const totalDownloads = allApps.reduce((sum, a) => sum + (a.downloadCount || 0), 0);
  const totalSellers = new Set(allApps.map((a) => a.developerId).filter(Boolean)).size;
  const avgPriceUsd =
    paidAppsCount > 0
      ? allApps.reduce((sum, a) => sum + ((a.priceUsd || 0) > 0 ? a.priceUsd || 0 : 0), 0) /
        paidAppsCount
      : 0;

  const topApps = [...allApps]
    .sort((a, b) => (b.downloadCount || 0) - (a.downloadCount || 0))
    .slice(0, 4);

  const recentUsers = [...regularUsers].slice(0, 5);

  return (
    <div className="space-y-6">
      {/* AI Sentinel Quick Launch Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-violet-950/70 via-[#181528] to-[#12161E] border border-violet-500/35 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-xl">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-violet-500/20 border border-violet-500/35 flex items-center justify-center text-violet-400 shrink-0">
            <Sparkles className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm sm:text-base font-bold text-white">
                Vortex Sentinel AI • Msimamizi Mkuu wa Kiakili
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold">
                Online & Protecting
              </span>
            </div>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Akili mnemba ya Gemini inasimamia usalama wa APKs zote, malware scan, mapato, na udhibiti wa soko.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab?.('ai-supervisor')}
          className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs shadow-lg shadow-violet-600/25 transition-all flex items-center gap-2 shrink-0"
        >
          <span>Fungua AI Supervisor</span>
          <ArrowUpRight className="w-4 h-4" />
        </button>
      </div>

      {/* Executive Wallet & Revenue Hero Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-5">
        {/* Live InfinityPay Wallet Card */}
        <div className="rounded-2xl bg-gradient-to-br from-[#0F241E] via-[#131922] to-[#12161E] border border-emerald-400/35 p-5 sm:p-6 shadow-xl relative overflow-hidden flex flex-col justify-between gap-4">
          <div className="absolute top-0 right-0 w-56 h-56 bg-emerald-400/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-emerald-400 uppercase tracking-widest flex items-center gap-1.5">
                <Landmark className="w-4 h-4 shrink-0" />
                InfinityPay Wallet · api.infinitypay.me
              </p>
              <div className="flex flex-wrap items-baseline gap-2.5 mt-1.5">
                <h2 className="text-2xl sm:text-4xl font-extrabold text-white font-mono-nums break-words">
                  {loadingWallet && !gatewayStatus
                    ? 'Loading…'
                    : infinityLive
                      ? infinityWallet?.directBalanceAvailable && infinityWallet.walletBalanceTzs !== null
                        ? `TZS ${infinityWallet.walletBalanceTzs.toLocaleString()}`
                        : displayInfinityConfirmedTzs > 0
                          ? `TZS ${displayInfinityConfirmedTzs.toLocaleString()}`
                          : serverPendingTzs > 0
                            ? `TZS ${serverPendingTzs.toLocaleString()}`
                            : loadingWallet && !infinityWallet
                              ? 'Loading…'
                              : 'TZS 0'
                      : nexusWallet?.success
                        ? `TZS ${(nexusWallet.walletBalanceTzs ?? 0).toLocaleString()}`
                        : 'OFFLINE'}
                </h2>
                {infinityLive && (() => {
                  const usdVal =
                    infinityWallet?.directBalanceAvailable && infinityWallet.walletBalanceUsd !== null
                      ? infinityWallet.walletBalanceUsd
                      : displayInfinityConfirmedTzs > 0
                        ? displayInfinityConfirmedUsd
                        : null;
                  if (usdVal === null) return null;
                  return (
                    <span className="text-xs font-mono font-semibold text-emerald-300/90">
                      ({currencyCode === 'TZS'
                        ? `$${usdVal.toFixed(2)} USD`
                        : formatMoney(usdVal, currencyCode)})
                    </span>
                  );
                })()}
                {!infinityLive && nexusWallet?.success && (
                  <span className="text-xs font-mono font-semibold text-emerald-300/90">
                    ({currencyCode === 'TZS'
                      ? `$${nexusWallet.walletBalanceUsd.toFixed(2)} USD`
                      : formatMoney(nexusWallet.walletBalanceUsd, currencyCode)})
                  </span>
                )}
              </div>
              <p className="text-xs text-[#9CA3AF] mt-1">
                {infinityLive ? (
                  infinityWallet?.directBalanceAvailable ? (
                    <>
                      Live InfinityPay balance
                      {infinityWallet.pendingBalanceTzs !== null && infinityWallet.pendingBalanceTzs > 0 && (
                        <> · Pending clearance: <span className="text-amber-300 font-mono font-semibold">TZS {infinityWallet.pendingBalanceTzs.toLocaleString()}</span></>
                      )}{' '}
                      · Webhook:{' '}
                      <span className={infinityWebhookOk ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'}>
                        {infinityWebhookOk ? 'Verified' : 'Secret optional'}
                      </span>
                    </>
                  ) : (
                    <>
                      {infinityWallet && !infinityWallet.success && infinityWallet.error ? (
                        <span className="text-amber-300">
                          {infinityWallet.error} (Sign in with verified Google Admin account or click Refresh.)
                        </span>
                      ) : displayInfinityConfirmedTzs > 0 ? (
                        <>
                          Recorded total (before InfinityPay fees):{' '}
                          <span className="text-emerald-300 font-semibold font-mono">
                            {displayInfinityConfirmedCount} record{displayInfinityConfirmedCount === 1 ? '' : 's'}
                          </span>
                        </>
                      ) : serverPendingTzs > 0 ? (
                        <>Awaiting confirmation: <span className="text-amber-300 font-semibold font-mono">{serverPendingCount} pending</span> — press Refresh to re-check live</>
                      ) : (
                        <>No confirmed InfinityPay payments recorded yet</>
                      )}
                      {displayInfinityConfirmedTzs > 0 && serverPendingCount > 0 && (
                        <> · <span className="text-amber-300 font-mono">{serverPendingCount} pending</span></>
                      )}
                      {' '}· Exact after-fee Available Balance is only in{' '}
                      <a
                        href="https://infinitypay.me/dashboard"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emerald-300 hover:text-emerald-200 underline underline-offset-2 font-semibold"
                      >
                        InfinityPay Dashboard
                      </a>.
                    </>
                  )
                ) : nexusWallet?.success ? (
                  <>
                    Total earned:{' '}
                    <span className="text-white font-mono font-semibold">
                      TZS {nexusWallet.totalEarnedTzs.toLocaleString()}
                    </span>{' '}
                    · Min payout TZS {nexusWallet.minPayoutTzs.toLocaleString()} · Fee TZS{' '}
                    {nexusWallet.payoutFeeTzs.toLocaleString()}
                  </>
                ) : nexusLive && nexusWallet?.error ? (
                  <span className="text-rose-300">{nexusWallet.error}</span>
                ) : (
                  <span className="text-amber-300">
                    Set INFINITYPAY_API_KEY in Environment Variables / Secrets to enable live mobile money collections.
                  </span>
                )}
              </p>

              {infinityLive && recentDisplayList.length > 0 && (
                <div className="mt-3 space-y-1.5 max-w-md">
                  {recentDisplayList.map((tx) => (
                    <div
                      key={tx.txId}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 text-[11px]"
                    >
                      <span className="text-[#D1D5DB] truncate">
                        {tx.itemTitle} · {tx.carrierName}
                      </span>
                      <span className="flex items-center gap-2 shrink-0 font-mono">
                        <span className="text-white font-semibold">{tx.amountLabel}</span>
                        <span
                          className={`uppercase text-[9px] font-bold px-1.5 py-0.5 rounded ${
                            tx.status === 'succeeded'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : tx.status === 'pending_pin'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {tx.status === 'succeeded' ? 'paid' : tx.status === 'pending_pin' ? 'pending' : tx.status}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`px-2.5 py-1 rounded-lg border text-[10px] font-bold uppercase tracking-wider ${
                  infinityLive && displayInfinityConfirmedTzs === 0 && serverPendingTzs > 0
                    ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                    : infinityLive || nexusWallet?.success
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                      : !infinityLive && !nexusLive && !loadingWallet
                        ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                        : 'bg-white/5 border-white/10 text-[#9CA3AF]'
                }`}
              >
                {infinityLive
                  ? infinityMode === 'sandbox'
                    ? 'InfinityPay Sandbox'
                    : infinityWallet?.directBalanceAvailable
                      ? 'Live API Balance'
                      : displayInfinityConfirmedTzs > 0
                        ? 'Confirmed Paid'
                        : serverPendingTzs > 0
                          ? 'Pending Clearance'
                          : 'Live · Connected'
                  : nexusWallet?.success
                    ? 'Backup Gateway Live'
                    : loadingWallet
                      ? 'Checking'
                      : 'Key Needed'}
              </span>
              <button
                type="button"
                onClick={() => void loadGatewayAndWallet(true)}
                disabled={loadingWallet}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-semibold text-emerald-200 transition-colors disabled:opacity-50"
                title="Refresh InfinityPay Balance & Status"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingWallet ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          </div>

          <div className="relative pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
            <span>
              Provider:{' '}
              <strong className="text-white">
                {infinityLive
                  ? 'InfinityPay Tanzania'
                  : nexusWallet?.success
                    ? nexusWallet.provider
                    : 'InfinityPay Tanzania'}
              </strong>
              {infinityLive && (
                <>
                  {' '}·{' '}
                  <a
                    href="https://infinitypay.me/dashboard"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-emerald-300 hover:text-emerald-200 font-semibold inline-flex items-center gap-0.5"
                  >
                    Open Dashboard <ArrowUpRight className="w-3 h-3" />
                  </a>
                </>
              )}
            </span>
            <span>
              {infinityLive ? (
                <>
                  Webhook:{' '}
                  <strong className={infinityWebhookOk ? 'text-emerald-300' : 'text-amber-300'}>
                    {infinityWebhookOk ? 'Protected' : 'Unset'}
                  </strong>
                  {infinityWallet?.success && (
                    <>
                      {' '}· Source:{' '}
                      <strong className="text-white">
                        {infinityWallet.directBalanceAvailable ? 'InfinityPay API' : 'Vortex + Firestore'}
                      </strong>
                    </>
                  )}
                </>
              ) : (
                <>
                  Payouts recorded:{' '}
                  <strong className="text-emerald-300 font-mono">{nexusWallet?.payoutsCount ?? 0}</strong>
                </>
              )}
              {(infinityWallet?.checkedAt || checkedAt || nexusWallet?.checkedAt) && (
                <> · Updated {new Date(infinityWallet?.checkedAt || checkedAt || nexusWallet?.checkedAt || '').toLocaleTimeString()}</>
              )}
            </span>
          </div>
        </div>

        {/* Big Income Card */}
        <div className="rounded-2xl bg-gradient-to-br from-[#1C2029] via-[#161B22] to-[#1F1B12] border border-amber-400/30 p-5 sm:p-6 shadow-xl relative overflow-hidden flex flex-col justify-between gap-4">
          <div className="absolute top-0 right-0 w-64 h-64 bg-amber-400/5 rounded-full blur-3xl pointer-events-none" />
          <div className="relative flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-bold text-amber-400 uppercase tracking-widest flex items-center gap-1.5">
                <Wallet className="w-4 h-4 shrink-0" />
                Total Marketplace Revenue ({currency.code})
              </p>
              <h2 className="text-2xl sm:text-4xl font-extrabold text-white font-mono-nums mt-1 break-words">
                {currencyCode === 'TZS'
                  ? `TZS ${totalIncomeTzsExact.toLocaleString()}`
                  : formatMoney(totalIncomeUsd, currencyCode)}
              </h2>
              <p className="text-xs text-[#9CA3AF] mt-1">
                {recordedGrossUsd > 0 ? (
                  <>
                    Platform net:{' '}
                    <span className="text-emerald-400 font-mono font-semibold">
                      {currencyCode === 'TZS'
                        ? `TZS ${platformFeeTzsExact.toLocaleString()}`
                        : formatMoney(platformFeeUsd, currencyCode)}
                    </span>{' '}
                    · Licenses ({activePaidSellerSubs.length}):{' '}
                    <span className="text-white font-mono">
                      {currencyCode === 'TZS'
                        ? `TZS ${licensesTzsExact.toLocaleString()}`
                        : formatMoney(effectiveLicensesUsd, currencyCode)}
                    </span>{' '}
                    · VIP ({succeededVipPayments.length}):{' '}
                    <span className="text-white font-mono">
                      {currencyCode === 'TZS'
                        ? `TZS ${vipTzsExact.toLocaleString()}`
                        : formatMoney(effectiveVipUsd, currencyCode)}
                    </span>{' '}
                    · Orders ({completedOrders.length}):{' '}
                    <span className="text-white font-mono">
                      {currencyCode === 'TZS'
                        ? `TZS ${ordersTzsExact.toLocaleString()}`
                        : formatMoney(effectiveOrdersUsd, currencyCode)}
                    </span>
                  </>
                ) : (
                  <>No confirmed paid licenses, VIP plans, or orders recorded yet.</>
                )}
              </p>
            </div>
            <div className="flex items-center gap-2 bg-amber-400/10 border border-amber-400/30 px-4 py-2.5 rounded-xl shrink-0">
              <TrendingUp className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <p className="text-[10px] text-[#9CA3AF]">Active Currency</p>
                <p className="text-xs font-bold text-amber-300">
                  {currency.name} ({currency.symbol})
                </p>
              </div>
            </div>
          </div>
          <div className="relative pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
            <span>All other gateways disconnected · Exclusive to InfinityPay</span>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('settings')}
                className="text-amber-300 hover:text-amber-200 font-semibold inline-flex items-center gap-1"
              >
                Gateway Settings <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* User Stats Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-xl bg-[#13161D] border border-white/10 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#9CA3AF] font-medium truncate">Registered Users</span>
            <Users className="w-4 h-4 text-emerald-400 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-white font-mono-nums">{loggedInUsers}</p>
          <p className="text-[10px] text-emerald-400 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            Active accounts
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[#13161D] border border-white/10 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#9CA3AF] font-medium truncate">Online Members</span>
            <Wifi className="w-4 h-4 text-blue-400 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-white font-mono-nums">{onlineUsers}</p>
          <p className="text-[10px] text-blue-400">Active sessions</p>
        </div>

        <div className="p-4 rounded-xl bg-[#13161D] border border-white/10 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#9CA3AF] font-medium truncate">Offline Members</span>
            <WifiOff className="w-4 h-4 text-[#9CA3AF] shrink-0" />
          </div>
          <p className="text-2xl font-bold text-white font-mono-nums">{offlineUsers}</p>
          <p className="text-[10px] text-[#9CA3AF]">Inactive past 24h</p>
        </div>

        <div className="p-4 rounded-xl bg-[#13161D] border border-white/10 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#9CA3AF] font-medium truncate">VIP Subscribers</span>
            <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-white font-mono-nums">{vipUsers}</p>
          <p className="text-[10px] text-amber-400">Active VIP tier status</p>
        </div>
      </div>

      {/* Catalog & Revenue Breakdown Cards (Replaces Graph) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-xl bg-[#13161D] border border-white/10 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#9CA3AF] truncate">Total Downloads</span>
            <Download className="w-4 h-4 text-emerald-400 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-white font-mono-nums">
            {totalDownloads.toLocaleString()}
          </p>
          <p className="text-[10px] text-[#9CA3AF]">Across {allApps.length} listed APKs</p>
        </div>

        <div className="p-4 rounded-xl bg-[#13161D] border border-white/10 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#9CA3AF] truncate">Paid vs Free APKs</span>
            <Package className="w-4 h-4 text-blue-400 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-white font-mono-nums">
            {paidAppsCount} <span className="text-sm text-[#9CA3AF] font-normal">/ {freeAppsCount}</span>
          </p>
          <p className="text-[10px] text-blue-400">
            Avg paid price: {formatMoney(avgPriceUsd, currencyCode)}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[#13161D] border border-white/10 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#9CA3AF] truncate">Moderation Queue</span>
            <Clock className="w-4 h-4 text-amber-400 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-white font-mono-nums">{pendingCount}</p>
          <div className="flex flex-wrap items-center gap-2 text-[10px]">
            <span className="text-emerald-400 inline-flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" /> {approvedCount} live
            </span>
            <span className="text-red-400 inline-flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" /> {suspendedCount} suspended
            </span>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#13161D] border border-white/10 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#9CA3AF] truncate">Active Sellers</span>
            <Store className="w-4 h-4 text-purple-400 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-white font-mono-nums">{totalSellers}</p>
          <p className="text-[10px] text-purple-300">
            Seller cut: {defaultCommissionPct}% platform
          </p>
        </div>
      </div>

      {/* Lower Related Content Cards Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        {/* Top Performing Products Card */}
        <div className="p-5 rounded-2xl bg-[#13161D] border border-white/10 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Award className="w-4 h-4 text-amber-400 shrink-0" />
              <h3 className="text-sm font-bold text-white truncate">Top Performing Products</h3>
            </div>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('upload')}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 whitespace-nowrap shrink-0"
              >
                Manage APKs
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {topApps.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#9CA3AF]">No products published yet.</p>
          ) : (
            <div className="space-y-2.5">
              {topApps.map((app, index) => (
                <div
                  key={app.id}
                  className="p-3 rounded-xl bg-[#1A1F2B] border border-white/5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-xs font-bold text-amber-300 shrink-0">
                      #{index + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{app.title}</p>
                      <p className="text-[10px] text-[#9CA3AF] truncate">
                        {(app.downloadCount || 0).toLocaleString()} downloads · {app.category}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-mono font-bold text-emerald-400">
                      {app.priceUsd && app.priceUsd > 0
                        ? formatMoney(app.priceUsd * (app.downloadCount || 0), currencyCode)
                        : 'FREE'}
                    </p>
                    <p className="text-[10px] text-[#9CA3AF] font-mono">
                      {app.priceUsd && app.priceUsd > 0
                        ? `${formatMoney(app.priceUsd, currencyCode)} ea`
                        : 'No charge'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Accounts & Quick Settings Card */}
        <div className="p-5 rounded-2xl bg-[#13161D] border border-white/10 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Users className="w-4 h-4 text-emerald-400 shrink-0" />
                <h3 className="text-sm font-bold text-white truncate">Recent Registered Accounts</h3>
              </div>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('users')}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 whitespace-nowrap shrink-0"
                >
                  View All
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {adminUsers.length > 0 && (
              <div className="space-y-2 pb-2 border-b border-white/10">
                {adminUsers.map((admin) => (
                  <div
                    key={admin.uid}
                    className="p-3 rounded-xl bg-gradient-to-r from-[#241E0F] to-[#1A1F2B] border border-amber-400/40 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Crown className="w-4 h-4 text-amber-300 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">
                          {admin.displayName || admin.username || 'Administrator'}
                        </p>
                        <p className="text-[10px] text-amber-200/80 truncate">{admin.email || admin.uid}</p>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-amber-400/20 border border-amber-400/35 text-[10px] font-bold text-amber-200 uppercase tracking-wider shrink-0">
                      Admin · Platinum VIP
                    </span>
                  </div>
                ))}
              </div>
            )}

            {recentUsers.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#9CA3AF]">No regular accounts yet.</p>
            ) : (
              <div className="space-y-2">
                {recentUsers.map((u) => {
                  const isSuspended = (u as unknown as { status?: string }).status === 'suspended';
                  return (
                    <div
                      key={u.uid}
                      className="p-3 rounded-xl bg-[#1A1F2B] border border-white/5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {u.displayName || u.username || 'Member'}
                        </p>
                        <p className="text-[10px] text-[#9CA3AF] truncate">{u.email || u.uid}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="px-2 py-0.5 rounded-md bg-white/5 text-[10px] text-[#D1D5DB] capitalize font-medium">
                          {u.role || 'user'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                            isSuspended
                              ? 'bg-red-500/15 text-red-400'
                              : 'bg-emerald-500/15 text-emerald-400'
                          }`}
                        >
                          {isSuspended ? 'Suspended' : 'Active'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('settings')}
              className="w-full py-2.5 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-white transition-colors flex items-center justify-center gap-2"
            >
              <Sliders className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Open Full Platform Settings ({currency.code} · {defaultCommissionPct}% Cut)</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
