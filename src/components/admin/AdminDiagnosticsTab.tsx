import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ShieldCheck,
  AlertCircle,
  RefreshCw,
  Send,
  HardDrive,
  CheckCircle2,
  BellRing,
  Loader2,
  Globe,
  Save,
  Zap,
  Copy,
  Check,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { readCachedPlatformSettings, savePlatformSettings } from '../../lib/platformSettings';
import {
  fetchEmailProviderStatus,
  fetchPaymentGatewaysStatus,
  fetchStorageStatus,
} from '../../lib/api';
import {
  wakeServerWithRetry,
  type ServerHealthSnapshot,
} from '../../lib/serverWake';
import {
  adminFetchUsers,
  fetchAllAppsForAdmin,
  fetchCategories,
} from '../../lib/marketplaceService';
import type { UserPrivate } from '../../types/marketplace';

interface AdminDiagnosticsTabProps {
  adminUser: UserPrivate | null;
  onRefresh: () => void;
}

interface DiagnosticCheckItem {
  id: string;
  timestamp: string;
  level: 'ok' | 'warning' | 'error';
  label: string;
  message: string;
}

export function AdminDiagnosticsTab({ adminUser, onRefresh }: AdminDiagnosticsTabProps) {
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [sendingBroadcast, setSendingBroadcast] = useState(false);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [checks, setChecks] = useState<DiagnosticCheckItem[]>([]);
  const [globalAppUrlInput, setGlobalAppUrlInput] = useState('');
  const [savingAppUrl, setSavingAppUrl] = useState(false);
  const [wakingServer, setWakingServer] = useState(false);
  const [wakeResult, setWakeResult] = useState<ServerHealthSnapshot | null>(null);
  const [wakeAttempt, setWakeAttempt] = useState(0);
  const [copiedHealthUrl, setCopiedHealthUrl] = useState(false);

  const healthCheckUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/health` : '/api/health';

  const handleWakeServer = useCallback(async () => {
    setWakingServer(true);
    setWakeAttempt(0);
    setError('');
    setNotice('');
    try {
      const snap = await wakeServerWithRetry({
        maxAttempts: 5,
        retryDelayMs: 2_500,
        timeoutMs: 12_000,
        onAttempt: (attemptSnap) => {
          setWakeAttempt(attemptSnap.attempts);
          setWakeResult(attemptSnap);
        },
      });
      setWakeResult(snap);
      if (snap.ok) {
        setNotice(
          `Server iko hewani (${snap.latencyMs ?? 0}ms, jaribio #${snap.attempts}${
            snap.persistenceMode ? ` • ${snap.persistenceMode}` : ''
          }).`
        );
        window.setTimeout(() => setNotice(''), 5000);
      } else if (snap.state === 'static') {
        setError(
          'Hii ni static hosting (kama GitHub Pages) ambayo haina backend server ya kuamsha. Tumia link ya live server (mfano Render).'
        );
      } else if (snap.state === 'offline') {
        setError('Hakuna mtandao wa intaneti. Angalia connection yako kisha jaribu tena.');
      } else {
        setError(`Server haijajibu baada ya majaribio ${snap.attempts}: ${snap.error || 'Unknown error'}`);
      }
    } finally {
      setWakingServer(false);
    }
  }, []);

  const handleCopyHealthUrl = useCallback(async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(healthCheckUrl);
      } else {
        const el = document.createElement('textarea');
        el.value = healthCheckUrl;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedHealthUrl(true);
      window.setTimeout(() => setCopiedHealthUrl(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  }, [healthCheckUrl]);

  const runLiveDiagnostics = useCallback(async () => {
    setCheckingHealth(true);
    setError('');
    const nowIso = new Date().toISOString();
    const results: DiagnosticCheckItem[] = [];

    try {
      const [healthRes, storageRes, gatewaysRes, emailRes] = await Promise.allSettled([
        fetch('/api/health', { cache: 'no-store' }).then((r) =>
          r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))
        ),
        fetchStorageStatus(),
        fetchPaymentGatewaysStatus(),
        fetchEmailProviderStatus(),
      ]);

      if (healthRes.status === 'fulfilled') {
        const h = healthRes.value as {
          status?: string;
          packagesAvailable?: number;
          uploadedPackagesCount?: number;
          uploadedAssetsCount?: number;
          persistenceMode?: string;
        };
        const mode = h.persistenceMode || 'unknown';
        const storage = storageRes.status === 'fulfilled' ? storageRes.value : null;
        const apkCount = storage?.apkCount ?? h.uploadedPackagesCount ?? h.packagesAvailable ?? 0;
        const assetCount = storage?.assetCount ?? h.uploadedAssetsCount ?? 0;
        results.push({
          id: 'api-health',
          timestamp: nowIso,
          level: h.status === 'ok' ? (mode === 'memory' ? 'warning' : 'ok') : 'error',
          label: 'Backend Server (/api/health)',
          message: `Status: ${h.status || 'unknown'} • Persistence: ${mode} • APKs: ${apkCount} • Images: ${assetCount}.`,
        });
      } else {
        results.push({
          id: 'api-health',
          timestamp: nowIso,
          level: 'error',
          label: 'Backend Server (/api/health)',
          message: `Unreachable: ${healthRes.reason instanceof Error ? healthRes.reason.message : 'Network error'}`,
        });
      }

      if (storageRes.status === 'fulfilled') {
        const s = storageRes.value;
        const pool = s.pool;
        const poolConfigured = Boolean(pool?.configured);
        const healthyNodeCount = pool?.healthyNodeCount ?? 0;
        const nodeCount = pool?.nodeCount ?? 0;
        const allPoolNodesHealthy =
          poolConfigured && nodeCount > 0 && healthyNodeCount === nodeCount;
        const hasPoolIssues =
          (poolConfigured && !allPoolNodesHealthy) || Boolean(pool?.configWarnings?.length);
        const nodeSummary =
          pool?.nodes && pool.nodes.length > 0
            ? ` [${pool.nodes.map((n) => `${n.label} (${n.bucket}): ${n.healthy ? 'ACTIVE' : `INACTIVE${n.error ? ` - ${n.error}` : ''}`}`).join(', ')}]`
            : '';
        const warnSummary =
          pool?.configWarnings && pool.configWarnings.length > 0
            ? ` Warnings: ${pool.configWarnings.join(' ')}`
            : '';
        const storageLevel: DiagnosticCheckItem['level'] = poolConfigured
          ? healthyNodeCount === 0
            ? 'error'
            : hasPoolIssues
              ? 'warning'
              : 'ok'
          : pool?.configWarnings?.length
            ? 'error'
            : 'warning';
        const poolStatus = poolConfigured
          ? ` — ${healthyNodeCount}/${nodeCount} R2 buckets active.${nodeSummary}${warnSummary}`
          : s.backend === 'gcs'
            ? ` — GCS bucket configured; this check does not verify its credentials.${warnSummary}`
            : ` — No active cloud storage bucket; files are on local server disk.${warnSummary}`;
        results.push({
          id: 'storage-vault',
          timestamp: s.checkedAt || nowIso,
          level: storageLevel,
          label: `Storage Vault (${
            s.backend === 'multi_pool'
              ? 'Multi-Project Pool'
              : hasPoolIssues
                ? 'R2 Pool (Check Nodes)'
                : s.backend === 'gcs'
                  ? 'Cloud Bucket'
                  : 'Local Server Disk'
          })`,
          message: `${s.apkCount} APK(s) (${s.apkTotalLabel}) • ${s.assetCount} image asset(s) (${s.assetTotalLabel})${poolStatus}${
            poolConfigured
              ? ` Capacity: ${pool?.combinedFreeLabel ?? '0 B'} free of ${pool?.combinedCapacityLabel ?? '0 B'}.`
              : s.backend === 'local_vault'
                ? ' Configure STORAGE_NODE_* (or STORAGE_POOL_JSON) for persistent multi-project storage.'
                : ''
          }`,
        });
      } else {
        results.push({
          id: 'storage-vault',
          timestamp: nowIso,
          level: 'warning',
          label: 'Storage Vault (/api/storage/status)',
          message: `Check failed: ${storageRes.reason instanceof Error ? storageRes.reason.message : 'Auth required'}`,
        });
      }

      if (gatewaysRes.status === 'fulfilled') {
        const g = gatewaysRes.value.gateways;
        const mainGateway = gatewaysRes.value.mainGateway;
        const primaryGateway =
          mainGateway === 'nexus'
            ? g.nexus
            : mainGateway === 'infinitypay'
              ? g.infinitypay
              : undefined;
        const primaryLive = Boolean(primaryGateway?.live);
        const sandboxMode = primaryGateway?.mode === 'sandbox';
        const webhookConfigured = Boolean(gatewaysRes.value.webhookConfigured);
        const paymentLevel: DiagnosticCheckItem['level'] = !primaryLive
          ? 'error'
          : sandboxMode || !webhookConfigured
            ? 'warning'
            : 'ok';
        results.push({
          id: 'payments-infinitypay',
          timestamp: nowIso,
          level: paymentLevel,
          label: 'Payments & Alerts',
          message: `${primaryGateway?.label || mainGateway || 'Main gateway'}: ${
            !primaryLive ? 'OFF' : sandboxMode ? 'SANDBOX' : 'LIVE'
          } • Webhook: ${webhookConfigured ? 'Verified' : 'Not configured'} • WhatsApp: ${
            g.whatsapp?.live ? `LIVE (${g.whatsapp.mode})` : 'OFF'
          }.`,
        });
      } else {
        results.push({
          id: 'payments-nexus',
          timestamp: nowIso,
          level: 'warning',
          label: 'Payments & Alerts',
          message: 'Could not read payment gateway status.',
        });
      }

      if (emailRes.status === 'fulfilled') {
        results.push({
          id: 'email-otp',
          timestamp: nowIso,
          level: emailRes.value.emailProviderConfigured ? 'ok' : 'warning',
          label: 'Admin OTP Email Service',
          message: emailRes.value.emailProviderConfigured
            ? `Configured via ${emailRes.value.provider.toUpperCase()}.`
            : 'No email provider configured.',
        });
      } else {
        results.push({
          id: 'email-otp',
          timestamp: nowIso,
          level: 'warning',
          label: 'Admin OTP Email Service',
          message: 'Could not verify email provider status.',
        });
      }

      setChecks(results);
    } finally {
      setCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    void runLiveDiagnostics();
  }, [runLiveDiagnostics]);

  const handleSendVipBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminUser) return;
    setSendingBroadcast(true);
    setError('');
    setNotice('');

    try {
      const notifId = `ntf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientUid: 'broadcast',
        type: 'vip_offer',
        title: broadcastTitle.trim().slice(0, 100),
        message: broadcastMessage.trim().slice(0, 500),
        linkAppId: '',
        read: false,
        createdAt: serverTimestamp(),
      });

      setNotice('VIP Broadcast notification dispatched successfully to all users!');
      setBroadcastTitle('');
      setBroadcastMessage('');
      window.setTimeout(() => setNotice(''), 4000);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send VIP broadcast.');
    } finally {
      setSendingBroadcast(false);
    }
  };

  const handleTriggerAutoBackup = async () => {
    setBackingUp(true);
    setError('');
    try {
      const [apps, users, categories] = await Promise.all([
        fetchAllAppsForAdmin(),
        adminFetchUsers(),
        fetchCategories(),
      ]);
      const backupReport = {
        system: 'Vortex Premium Market',
        version: '2.5.0',
        exportedAt: new Date().toISOString(),
        counts: {
          apps: apps.length,
          users: users.length,
          categories: categories.length,
        },
        apps,
        categories,
        users: users.map((u) => ({
          uid: u.uid,
          email: u.email,
          role: u.role,
          displayName: u.displayName,
        })),
      };
      const dataStr =
        'data:text/json;charset=utf-8,' +
        encodeURIComponent(JSON.stringify(backupReport, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute('href', dataStr);
      downloadAnchor.setAttribute(
        'download',
        `vortex_backup_${new Date().toISOString().slice(0, 10)}.json`
      );
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      setNotice(
        `Backup downloaded (${apps.length} apps, ${users.length} users, ${categories.length} categories).`
      );
      window.setTimeout(() => setNotice(''), 4500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup export failed.');
    } finally {
      setBackingUp(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header card */}
      <div className="p-6 rounded-2xl bg-[#13161D] border border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/35 flex items-center justify-center text-indigo-400">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              System Diagnostics &amp; VIP Broadcasts
            </h2>
            <p className="text-xs text-[#9CA3AF]">
              Live server health, storage counts, Firestore backups, and VIP broadcast notifications.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={wakingServer}
            onClick={() => {
              void handleWakeServer();
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-semibold transition-colors disabled:opacity-60"
          >
            {wakingServer ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
            <span>{wakingServer ? `Inaamsha... (${wakeAttempt || 1}/5)` : 'Amsha Server'}</span>
          </button>
          <button
            type="button"
            disabled={backingUp}
            onClick={() => void handleTriggerAutoBackup()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-indigo-300 text-xs font-semibold transition-colors disabled:opacity-60"
          >
            {backingUp ? <Loader2 className="w-4 h-4 animate-spin" /> : <HardDrive className="w-4 h-4" />}
            <span>{backingUp ? 'Exporting...' : 'Export Database Backup'}</span>
          </button>
        </div>
      </div>

      {/* Wake Server & External Keep-Alive Setup */}
      <div className="p-6 rounded-2xl bg-[#13161D] border border-white/10 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <Zap className="w-5 h-5 text-emerald-400" />
            <h3 className="font-display text-sm font-semibold text-white">
              Kuamsha Server &amp; 24/7 Keep-Alive
            </h3>
          </div>
          {wakeResult && (
            <span
              className={`text-[11px] font-mono font-bold uppercase ${
                wakeResult.ok
                  ? 'text-emerald-400'
                  : wakeResult.state === 'waking'
                    ? 'text-amber-300'
                    : 'text-red-400'
              }`}
            >
              {wakeResult.ok
                ? `AWAKE · ${wakeResult.latencyMs ?? 0}ms`
                : wakeResult.state === 'static'
                  ? 'STATIC HOST (NO API)'
                  : wakeResult.state === 'offline'
                    ? 'OFFLINE'
                    : `RETRY #${wakeResult.attempts} · ${wakeResult.error || 'ERROR'}`}
            </span>
          )}
        </div>
        <p className="text-xs text-[#9CA3AF] leading-relaxed">
          App sasa inaiamsha server kiotomatiki ukiifungua. Kuzuia server ya <strong className="text-white">Render Free</strong> isilale hata hakuna mtu aliyeingia, copy link hii na uiweke kwenye <strong className="text-white">cron-job.org</strong> au <strong className="text-white">UptimeRobot</strong> ipige kila dakika 10:
        </p>
        <div className="flex flex-col sm:flex-row items-center gap-3">
          <input
            type="text"
            readOnly
            value={healthCheckUrl}
            className="w-full flex-1 px-4 py-2.5 bg-[#0D0F13] border border-white/10 rounded-xl text-xs font-mono text-emerald-300 outline-none"
          />
          <button
            type="button"
            onClick={() => void handleCopyHealthUrl()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-semibold transition-colors shrink-0"
          >
            {copiedHealthUrl ? (
              <>
                <Check className="w-4 h-4 text-emerald-400" />
                <span>Imenakiliwa</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                <span>Copy Health URL</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={wakingServer}
            onClick={() => void handleWakeServer()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#0D0F13] text-xs font-bold transition-colors disabled:opacity-60 shrink-0"
          >
            {wakingServer ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
            <span>{wakingServer ? 'Inajaribu...' : 'Jaribu Kuamsha'}</span>
          </button>
        </div>
      </div>

      {/* Global App Preview Link Setup Section */}
      <div className="p-6 rounded-2xl bg-[#13161D] border border-white/10 space-y-4">
        <div className="flex items-center gap-2.5 border-b border-white/10 pb-3">
          <Globe className="w-5 h-5 text-cyan-400" />
          <h3 className="font-display text-sm font-semibold text-white">Global App Preview Link Setup</h3>
        </div>
        <p className="text-xs text-[#9CA3AF] leading-relaxed">
          Weka link ya jumla ya app yako (mfano <span className="font-mono text-cyan-300">https://app.com/movie</span>) ili itumike kwenye mifumo na preview za sokoni.
        </p>
        <div className="flex flex-col sm:flex-row items-center gap-3">
          <input
            type="url"
            value={globalAppUrlInput}
            onChange={(e) => setGlobalAppUrlInput(e.target.value)}
            placeholder="https://yourdomain.com/movie/..."
            className="w-full flex-1 px-4 py-2.5 bg-[#0D0F13] border border-white/10 focus:border-cyan-400 rounded-xl text-xs text-white outline-none"
          />
          <button
            type="button"
            disabled={savingAppUrl}
            onClick={async () => {
              setSavingAppUrl(true);
              setError('');
              setNotice('');
              try {
                const settings = readCachedPlatformSettings();
                settings.customAppBaseUrl = globalAppUrlInput.trim();
                await savePlatformSettings(settings);
                setNotice('Global App Link imehifadhiwa kikamilifu!');
                window.setTimeout(() => setNotice(''), 3500);
                onRefresh();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Imeshindwa kuhifadhi link.');
              } finally {
                setSavingAppUrl(false);
              }
            }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-[#0D0F13] text-xs font-bold transition-colors disabled:opacity-60 shadow-lg shrink-0"
          >
            {savingAppUrl ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>Hifadhi App Link</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-4 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-300 font-medium flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-500/15 border border-red-500/35 text-xs text-red-300 font-medium flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* VIP Push Broadcast Form */}
        <div className="bg-[#13161D] border border-white/10 rounded-2xl p-6 shadow-xl space-y-4">
          <div className="flex items-center gap-2.5 border-b border-white/10 pb-3">
            <BellRing className="w-5 h-5 text-amber-400" />
            <h3 className="font-display text-sm font-semibold text-white">Send VIP Push Broadcast</h3>
          </div>

          <form onSubmit={handleSendVipBroadcast} className="space-y-3.5">
            <label className="block">
              <span className="text-xs text-[#9CA3AF]">Notification Title</span>
              <input
                type="text"
                required
                value={broadcastTitle}
                onChange={(e) => setBroadcastTitle(e.target.value)}
                placeholder="e.g. Exclusive VIP APK Drop"
                className="w-full mt-1 px-3.5 py-2.5 bg-[#0D0F13] border border-white/10 focus:border-amber-400 rounded-xl text-xs text-white outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs text-[#9CA3AF]">Message Content</span>
              <textarea
                required
                rows={3}
                value={broadcastMessage}
                onChange={(e) => setBroadcastMessage(e.target.value)}
                placeholder="Write announcement details for all VIP members..."
                className="w-full mt-1 px-3.5 py-2.5 bg-[#0D0F13] border border-white/10 focus:border-amber-400 rounded-xl text-xs text-white outline-none resize-none"
              />
            </label>

            <button
              type="submit"
              disabled={sendingBroadcast}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0D0F13] text-xs font-bold transition-colors disabled:opacity-60 shadow-lg"
            >
              <Send className="w-4 h-4" />
              <span>Broadcast to All VIP Members</span>
            </button>
          </form>
        </div>

        {/* Live Server & Storage Checks */}
        <div className="bg-[#13161D] border border-white/10 rounded-2xl p-6 shadow-xl space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              <h3 className="font-display text-sm font-semibold text-white">
                Live Server &amp; Storage Checks
              </h3>
            </div>
            <button
              type="button"
              disabled={checkingHealth}
              onClick={() => {
                void runLiveDiagnostics();
                onRefresh();
              }}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[#9CA3AF] hover:text-white disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${checkingHealth ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="space-y-2.5 max-h-[280px] overflow-y-auto no-scrollbar">
            {checkingHealth && checks.length === 0 ? (
              <div className="p-4 rounded-xl bg-white/[0.02] border border-white/5 text-xs text-[#9CA3AF] flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                <span>Checking live endpoints...</span>
              </div>
            ) : (
              checks.map((item) => {
                const badgeColor =
                  item.level === 'ok'
                    ? 'text-emerald-400'
                    : item.level === 'warning'
                    ? 'text-amber-300'
                    : 'text-red-400';
                return (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl bg-white/[0.02] border border-white/5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-[#9CA3AF]">
                      <span className={`${badgeColor} uppercase font-bold`}>{item.level}</span>
                      <span>{new Date(item.timestamp).toLocaleTimeString()}</span>
                    </div>
                    <p className="text-xs font-semibold text-white">{item.label}</p>
                    <p className="text-[11px] text-[#9CA3AF] font-mono break-words">{item.message}</p>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
