import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Crown,
  Loader2,
  PauseCircle,
  PlayCircle,
  Power,
  RefreshCw,
  Search,
  ShieldAlert,
  Store,
  TimerOff,
  Users,
} from 'lucide-react';
import type {
  SellerPlan,
  SellerSubscription,
  UserPrivate,
  VipMembership,
  VipMembershipPayment,
  VipPlan,
} from '../../types/marketplace';
import {
  CURRENCY_MAP,
  formatLocalMoney,
  formatMoney,
  type PlatformSettings,
} from '../../lib/platformSettings';
import {
  adminSaveSellerPlan,
  adminUpdateSellerSubscription,
  fetchSellerPlans,
} from '../../lib/sellerService';
import {
  adminFetchAllVipData,
  adminManageMembership,
  adminSaveVipPlan,
} from '../../lib/vipService';
import { formatDate } from '../../lib/format';

interface AdminSubscriptionsTabProps {
  adminUser: UserPrivate | null;
  settings: PlatformSettings;
  sellerSubscriptions: SellerSubscription[];
  vipPayments: VipMembershipPayment[];
  onSaveSettings: (nextSettings: PlatformSettings) => Promise<void>;
  onRefresh: () => Promise<void> | void;
  onBack: () => void;
}

type SubscriberFilter = 'all' | 'seller' | 'vip';

function formatPaidAmount(
  amount: number | undefined,
  currencyRaw: string | undefined,
  displayCurrency: PlatformSettings['currencyCode']
): string {
  const numeric = Number(amount ?? 0);
  if (!Number.isFinite(numeric) || numeric <= 0) return 'Free / $0.00';
  const code = String(currencyRaw || 'USD').toUpperCase();
  if (code in CURRENCY_MAP) {
    return formatLocalMoney(numeric, code as PlatformSettings['currencyCode']);
  }
  return formatMoney(numeric, displayCurrency);
}

export function AdminSubscriptionsTab({
  adminUser,
  settings,
  sellerSubscriptions,
  vipPayments,
  onSaveSettings,
  onRefresh,
  onBack,
}: AdminSubscriptionsTabProps) {
  const [sellerPlans, setSellerPlans] = useState<SellerPlan[]>([]);
  const [vipPlans, setVipPlans] = useState<VipPlan[]>([]);
  const [vipMemberships, setVipMemberships] = useState<VipMembership[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<SubscriberFilter>('all');
  const [search, setSearch] = useState('');

  const loadSubscriptionCatalog = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [sPlans, vipData] = await Promise.all([
        fetchSellerPlans(),
        adminFetchAllVipData().catch(() => null),
      ]);
      setSellerPlans(sPlans);
      if (vipData) {
        setVipPlans(vipData.plans);
        setVipMemberships(vipData.memberships);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load subscription plans.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSubscriptionCatalog();
  }, [loadSubscriptionCatalog]);

  const showSuccess = (msg: string) => {
    setError('');
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 4500);
  };

  const handleToggleGlobalFlag = async (
    key: 'enableSellerSubscriptions' | 'enableVipSubscriptions' | 'autoEndExpiredSubscriptions'
  ) => {
    if (busyKey) return;
    setBusyKey(`global:${key}`);
    setError('');
    try {
      const nextVal = !Boolean(settings[key]);
      await onSaveSettings({
        ...settings,
        [key]: nextVal,
      });
      const label =
        key === 'enableSellerSubscriptions'
          ? 'Seller Subscriptions'
          : key === 'enableVipSubscriptions'
          ? 'VIP Subscriptions'
          : 'Auto Subscription Ender';
      showSuccess(`${label} ${nextVal ? 'activated' : 'deactivated'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update subscription setting.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleSellerPlan = async (plan: SellerPlan) => {
    if (!adminUser || busyKey) return;
    setBusyKey(`seller-plan:${plan.id}`);
    setError('');
    try {
      const nextActive = !(plan.active !== false);
      await adminSaveSellerPlan(adminUser, {
        ...plan,
        active: nextActive,
      });
      setSellerPlans((prev) =>
        prev.map((p) => (p.id === plan.id ? { ...p, active: nextActive } : p))
      );
      showSuccess(`${plan.name} ${nextActive ? 'activated' : 'deactivated'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update Seller plan.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleVipPlan = async (plan: VipPlan) => {
    if (!adminUser || busyKey) return;
    setBusyKey(`vip-plan:${plan.id}`);
    setError('');
    try {
      const nextStatus: VipPlan['status'] = plan.status === 'active' ? 'inactive' : 'active';
      await adminSaveVipPlan(adminUser, {
        ...plan,
        status: nextStatus,
      });
      setVipPlans((prev) =>
        prev.map((p) => (p.id === plan.id ? { ...p, status: nextStatus } : p))
      );
      showSuccess(`${plan.name} ${nextStatus === 'active' ? 'activated' : 'deactivated'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update VIP plan.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSellerSubAction = async (
    sub: SellerSubscription,
    action: 'suspend' | 'restore' | 'extend_30d'
  ) => {
    if (!adminUser || busyKey) return;
    setBusyKey(`seller-sub:${sub.uid}:${action}`);
    setError('');
    try {
      await adminUpdateSellerSubscription({ admin: adminUser, sub, action });
      await onRefresh();
      showSuccess(
        `Seller subscription for ${sub.displayName || sub.email} updated (${action.replace('_', ' ')}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update seller subscription.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleVipSubAction = async (
    membership: VipMembership,
    action: 'suspend' | 'restore' | 'extend_30d'
  ) => {
    if (!adminUser || busyKey) return;
    setBusyKey(`vip-sub:${membership.uid}:${action}`);
    setError('');
    try {
      await adminManageMembership({ admin: adminUser, targetMembership: membership, action });
      await Promise.all([loadSubscriptionCatalog(), onRefresh()]);
      showSuccess(
        `VIP membership for ${membership.displayName || membership.email} updated (${action.replace('_', ' ')}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update VIP membership.');
    } finally {
      setBusyKey(null);
    }
  };

  const nowMs = Date.now();
  const activeSellerSubsCount = sellerSubscriptions.filter(
    (s) => s.status === 'active' && Number(s.expiresAtMs || 0) > nowMs
  ).length;
  const activeVipSubsCount = vipMemberships.filter(
    (m) => (m.status === 'active' || m.status === 'expiring_soon') && Number(m.expiresAtMs || 0) > nowMs
  ).length;

  const combinedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sellerRows = sellerSubscriptions.map((sub) => ({
      kind: 'seller' as const,
      id: `seller-${sub.uid}`,
      uid: sub.uid,
      name: sub.displayName || 'Seller Account',
      email: sub.email,
      planName: sub.planName,
      status: sub.status,
      amountLabel: formatPaidAmount(sub.pricePaid, sub.currency, settings.currencyCode),
      provider: sub.provider || 'direct',
      expiresAtMs: Number(sub.expiresAtMs || 0),
      rawSeller: sub,
      rawVip: null as VipMembership | null,
    }));

    const vipRows = vipMemberships.map((mem) => ({
      kind: 'vip' as const,
      id: `vip-${mem.uid}`,
      uid: mem.uid,
      name: mem.displayName || 'VIP Member',
      email: mem.email,
      planName: `${mem.planName} (${mem.tier.toUpperCase()})`,
      status: mem.status,
      amountLabel: formatPaidAmount(mem.pricePaid, mem.currency, settings.currencyCode),
      provider: 'vip_checkout',
      expiresAtMs: Number(mem.expiresAtMs || 0),
      rawSeller: null as SellerSubscription | null,
      rawVip: mem,
    }));

    const all = [...sellerRows, ...vipRows].sort((a, b) => b.expiresAtMs - a.expiresAtMs);
    return all.filter((row) => {
      if (filter === 'seller' && row.kind !== 'seller') return false;
      if (filter === 'vip' && row.kind !== 'vip') return false;
      if (!q) return true;
      return `${row.name} ${row.email} ${row.planName} ${row.status} ${row.uid}`
        .toLowerCase()
        .includes(q);
    });
  }, [sellerSubscriptions, vipMemberships, filter, search, settings.currencyCode]);

  const sellerEnabled = settings.enableSellerSubscriptions !== false;
  const vipEnabled = settings.enableVipSubscriptions !== false;

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onBack}
            className="mt-0.5 p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[#9CA3AF] hover:text-white transition-colors shrink-0"
            aria-label="Back to admin home"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-emerald-400">
              SUBSCRIPTION CONTROL CENTER
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-0.5">
              All Subscriptions (Seller &amp; VIP)
            </h1>
            <p className="text-xs text-[#9CA3AF] mt-1">
              Activate or deactivate Seller &amp; VIP subscriptions globally or per plan, and manage all active subscribers.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadSubscriptionCatalog();
            void onRefresh();
          }}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#181C26] hover:bg-white/10 border border-white/10 text-xs font-semibold text-white transition-colors self-start sm:self-auto shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-emerald-400' : ''}`} />
          <span>Refresh Subscriptions</span>
        </button>
      </div>

      {/* Notices */}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 1. Master Global Subscription Controls */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Seller Subscriptions Switch */}
        <div
          className={`p-5 rounded-2xl border transition-colors flex flex-col justify-between gap-4 ${
            sellerEnabled
              ? 'bg-[#131A17] border-emerald-500/35'
              : 'bg-[#1E1418] border-rose-500/40'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                  sellerEnabled
                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                    : 'bg-rose-500/15 border-rose-500/35 text-rose-400'
                }`}
              >
                <Store className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">Seller Subscriptions</h2>
                <p className="text-[11px] text-[#9CA3AF]">
                  {activeSellerSubsCount} active seller license{activeSellerSubsCount === 1 ? '' : 's'}
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                sellerEnabled
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              {sellerEnabled ? 'Active' : 'Deactivated'}
            </span>
          </div>

          <p className="text-xs text-[#D1D5DB] leading-relaxed">
            {sellerEnabled
              ? 'Creators and developers can subscribe or renew Seller Plans normally.'
              : 'Paused: users cannot purchase or renew any Seller Subscription.'}
          </p>

          <button
            type="button"
            disabled={busyKey === 'global:enableSellerSubscriptions'}
            onClick={() => void handleToggleGlobalFlag('enableSellerSubscriptions')}
            className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 ${
              sellerEnabled
                ? 'bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200'
                : 'bg-emerald-500 hover:bg-emerald-400 text-[#0D0F13]'
            }`}
          >
            {busyKey === 'global:enableSellerSubscriptions' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : sellerEnabled ? (
              <PauseCircle className="w-4 h-4" />
            ) : (
              <PlayCircle className="w-4 h-4" />
            )}
            <span>{sellerEnabled ? 'Deactivate Seller Subscriptions' : 'Activate Seller Subscriptions'}</span>
          </button>
        </div>

        {/* VIP Subscriptions Switch */}
        <div
          className={`p-5 rounded-2xl border transition-colors flex flex-col justify-between gap-4 ${
            vipEnabled
              ? 'bg-[#171612] border-amber-400/35'
              : 'bg-[#1E1418] border-rose-500/40'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                  vipEnabled
                    ? 'bg-amber-400/15 border-amber-400/35 text-amber-300'
                    : 'bg-rose-500/15 border-rose-500/35 text-rose-400'
                }`}
              >
                <Crown className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">VIP Subscriptions</h2>
                <p className="text-[11px] text-[#9CA3AF]">
                  {activeVipSubsCount} active VIP member{activeVipSubsCount === 1 ? '' : 's'}
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                vipEnabled
                  ? 'bg-amber-400/20 text-amber-200'
                  : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              {vipEnabled ? 'Active' : 'Deactivated'}
            </span>
          </div>

          <p className="text-xs text-[#D1D5DB] leading-relaxed">
            {vipEnabled
              ? 'Users can subscribe to Silver, Gold, and Platinum VIP tiers.'
              : 'Paused: users cannot start or renew any VIP Membership.'}
          </p>

          <button
            type="button"
            disabled={busyKey === 'global:enableVipSubscriptions'}
            onClick={() => void handleToggleGlobalFlag('enableVipSubscriptions')}
            className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 ${
              vipEnabled
                ? 'bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200'
                : 'bg-amber-400 hover:bg-amber-300 text-[#0D0F13]'
            }`}
          >
            {busyKey === 'global:enableVipSubscriptions' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : vipEnabled ? (
              <PauseCircle className="w-4 h-4" />
            ) : (
              <PlayCircle className="w-4 h-4" />
            )}
            <span>{vipEnabled ? 'Deactivate VIP Subscriptions' : 'Activate VIP Subscriptions'}</span>
          </button>
        </div>

        {/* Auto-Ender Switch */}
        <div className="p-5 rounded-2xl bg-[#13161D] border border-white/10 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/35 flex items-center justify-center text-sky-400 shrink-0">
                <TimerOff className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">Auto-End Expired</h2>
                <p className="text-[11px] text-[#9CA3AF]">Automatic expiration sweep</p>
              </div>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                settings.autoEndExpiredSubscriptions
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-white/10 text-[#9CA3AF]'
              }`}
            >
              {settings.autoEndExpiredSubscriptions ? 'ON' : 'OFF'}
            </span>
          </div>

          <p className="text-xs text-[#9CA3AF] leading-relaxed">
            Automatically transitions expired Seller and VIP memberships to expired and sends expiry reminders.
          </p>

          <button
            type="button"
            disabled={busyKey === 'global:autoEndExpiredSubscriptions'}
            onClick={() => void handleToggleGlobalFlag('autoEndExpiredSubscriptions')}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 bg-white/10 hover:bg-white/15 border border-white/15 text-white transition-colors disabled:opacity-60"
          >
            {busyKey === 'global:autoEndExpiredSubscriptions' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Power className="w-4 h-4" />
            )}
            <span>
              {settings.autoEndExpiredSubscriptions ? 'Turn OFF Auto-Ender' : 'Turn ON Auto-Ender'}
            </span>
          </button>
        </div>
      </section>

      {/* 2. Individual Plans (Seller Plans & VIP Plans) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Seller Plans */}
        <section className="p-5 sm:p-6 rounded-2xl bg-[#13161D] border border-white/10 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <Store className="w-4 h-4 text-emerald-400" />
              <h2 className="text-base font-bold text-white">Seller Plans ({sellerPlans.length})</h2>
            </div>
            <span className="text-[11px] font-mono text-[#9CA3AF]">
              {sellerPlans.filter((p) => p.active !== false).length} active
            </span>
          </div>

          {loading && sellerPlans.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#9CA3AF]">Loading seller plans...</div>
          ) : (
            <div className="space-y-3">
              {sellerPlans.map((plan) => {
                const isActive = plan.active !== false;
                const busy = busyKey === `seller-plan:${plan.id}`;
                return (
                  <div
                    key={plan.id}
                    className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isActive
                        ? 'bg-[#171C24] border-white/10'
                        : 'bg-[#1A1317] border-rose-500/30 opacity-85'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-white">{plan.name}</h3>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            isActive
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {isActive ? 'Active' : 'Deactivated'}
                        </span>
                      </div>
                      <p className="text-xs font-mono-nums text-[#D1D5DB]">
                        {formatMoney(plan.priceUsd, settings.currencyCode)} · {plan.billingMonths}{' '}
                        {plan.billingMonths === 1 ? 'month' : 'months'}
                        {settings.currencyCode !== 'USD' && (
                          <span className="text-[#9CA3AF]"> (${plan.priceUsd.toFixed(2)} USD)</span>
                        )}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={busy || !adminUser}
                      onClick={() => void handleToggleSellerPlan(plan)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors shrink-0 disabled:opacity-50 ${
                        isActive
                          ? 'bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/35 text-rose-200'
                          : 'bg-emerald-500 hover:bg-emerald-400 text-[#0D0F13]'
                      }`}
                    >
                      {busy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isActive ? (
                        <PauseCircle className="w-3.5 h-3.5" />
                      ) : (
                        <PlayCircle className="w-3.5 h-3.5" />
                      )}
                      <span>{isActive ? 'Deactivate' : 'Activate'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* VIP Plans */}
        <section className="p-5 sm:p-6 rounded-2xl bg-[#13161D] border border-white/10 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <Crown className="w-4 h-4 text-amber-300" />
              <h2 className="text-base font-bold text-white">VIP Plans ({vipPlans.length})</h2>
            </div>
            <span className="text-[11px] font-mono text-[#9CA3AF]">
              {vipPlans.filter((p) => p.status === 'active').length} active
            </span>
          </div>

          {loading && vipPlans.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#9CA3AF]">Loading VIP plans...</div>
          ) : (
            <div className="space-y-3">
              {vipPlans.map((plan) => {
                const isActive = plan.status === 'active';
                const busy = busyKey === `vip-plan:${plan.id}`;
                const baseDuration =
                  plan.durations.find((d) => d.enabled) || plan.durations[0];
                return (
                  <div
                    key={plan.id}
                    className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isActive
                        ? 'bg-[#171C24] border-white/10'
                        : 'bg-[#1A1317] border-rose-500/30 opacity-85'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-white">{plan.name}</h3>
                        <span className="px-2 py-0.5 rounded bg-amber-400/15 text-amber-200 text-[10px] font-bold uppercase">
                          {plan.tier}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            isActive
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {isActive ? 'Active' : 'Deactivated'}
                        </span>
                      </div>
                      <p className="text-xs font-mono-nums text-[#D1D5DB]">
                        From{' '}
                        {baseDuration
                          ? formatMoney(baseDuration.price, settings.currencyCode)
                          : formatMoney(0, settings.currencyCode)}{' '}
                        · {plan.productDiscountPct}% product discount
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={busy || !adminUser}
                      onClick={() => void handleToggleVipPlan(plan)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors shrink-0 disabled:opacity-50 ${
                        isActive
                          ? 'bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/35 text-rose-200'
                          : 'bg-amber-400 hover:bg-amber-300 text-[#0D0F13]'
                      }`}
                    >
                      {busy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isActive ? (
                        <PauseCircle className="w-3.5 h-3.5" />
                      ) : (
                        <PlayCircle className="w-3.5 h-3.5" />
                      )}
                      <span>{isActive ? 'Deactivate' : 'Activate'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 3. All Subscribers & Payments Table */}
      <section className="p-5 sm:p-6 rounded-2xl bg-[#13161D] border border-white/10 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-400" />
            <div>
              <h2 className="text-base font-bold text-white">
                All Subscribers ({combinedRows.length})
              </h2>
              <p className="text-[11px] text-[#9CA3AF]">
                Manage active, expired, and suspended Seller &amp; VIP subscribers.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'seller', 'vip'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                  filter === key
                    ? 'bg-emerald-500 text-[#0D0F13]'
                    : 'bg-[#181C26] text-[#9CA3AF] hover:text-white border border-white/10'
                }`}
              >
                {key === 'all' ? 'All' : key === 'seller' ? 'Seller' : 'VIP'}
              </button>
            ))}

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search user or plan..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-[#0D0F13] border border-white/10 text-xs text-white placeholder-[#6B7280] focus:outline-none focus:border-emerald-500/50"
              />
            </div>
          </div>
        </div>

        {combinedRows.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#9CA3AF]">
            No subscription records found for this filter.
          </div>
        ) : (
          <div className="space-y-2.5">
            {combinedRows.map((row) => {
              const isSuspended = row.status === 'suspended';
              const isActive =
                (row.status === 'active' || row.status === 'expiring_soon') &&
                row.expiresAtMs > nowMs;
              return (
                <div
                  key={row.id}
                  className="p-4 rounded-xl bg-[#171B24] border border-white/[0.08] flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          row.kind === 'seller'
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-amber-400/15 text-amber-200 border border-amber-400/30'
                        }`}
                      >
                        {row.kind === 'seller' ? 'Seller' : 'VIP'}
                      </span>
                      <p className="text-sm font-bold text-white truncate">{row.name}</p>
                      <span className="text-xs text-[#9CA3AF] truncate">{row.email}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#D1D5DB]">
                      <span className="font-medium">{row.planName}</span>
                      <span className="font-mono-nums text-emerald-300">{row.amountLabel}</span>
                      <span
                        className={`font-semibold uppercase text-[10px] ${
                          isSuspended
                            ? 'text-rose-400'
                            : isActive
                            ? 'text-emerald-400'
                            : 'text-amber-300'
                        }`}
                      >
                        {row.status.replace('_', ' ')}
                      </span>
                      <span className="text-[#9CA3AF] font-mono-nums">
                        Expires: {row.expiresAtMs > 0 ? new Date(row.expiresAtMs).toLocaleDateString() : '—'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {row.rawSeller && (
                      <>
                        {isSuspended ? (
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            onClick={() => void handleSellerSubAction(row.rawSeller!, 'restore')}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/35 text-xs font-semibold text-emerald-200"
                          >
                            Reactivate
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            onClick={() => void handleSellerSubAction(row.rawSeller!, 'suspend')}
                            className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-semibold text-rose-200"
                          >
                            Deactivate
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={Boolean(busyKey)}
                          onClick={() => void handleSellerSubAction(row.rawSeller!, 'extend_30d')}
                          className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-[#D1D5DB]"
                        >
                          +30 Days
                        </button>
                      </>
                    )}

                    {row.rawVip && (
                      <>
                        {isSuspended ? (
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            onClick={() => void handleVipSubAction(row.rawVip!, 'restore')}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/35 text-xs font-semibold text-emerald-200"
                          >
                            Reactivate
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            onClick={() => void handleVipSubAction(row.rawVip!, 'suspend')}
                            className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-semibold text-rose-200"
                          >
                            Deactivate
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={Boolean(busyKey)}
                          onClick={() => void handleVipSubAction(row.rawVip!, 'extend_30d')}
                          className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-[#D1D5DB]"
                        >
                          +30 Days
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Recent VIP Subscription Payments Snapshot */}
        {vipPayments.length > 0 && (filter === 'all' || filter === 'vip') && (
          <div className="pt-4 border-t border-white/10 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">
              Recent VIP Subscription Payments ({vipPayments.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {vipPayments.slice(0, 8).map((pay) => (
                <div
                  key={pay.id}
                  className="p-3 rounded-xl bg-[#0D0F13]/80 border border-white/[0.07] flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">
                      {pay.planName} · {pay.durationMonths}mo
                    </p>
                    <p className="text-[11px] text-[#9CA3AF] truncate">
                      {pay.provider} · {pay.status} · {formatDate(pay.createdAt)}
                    </p>
                  </div>
                  <span className="font-mono-nums font-bold text-amber-300 shrink-0">
                    {formatPaidAmount(pay.totalAmount, pay.currency, settings.currencyCode)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
