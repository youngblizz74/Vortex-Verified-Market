const RELOAD_COOLDOWN_MS = 10_000;
const VERSION_CHECK_INTERVAL_MS = 60_000;

const LEGACY_CACHE_PREFIX = 'vortex-shell-';

export interface PwaAutoUpdaterOptions {
  appMode: 'user' | 'admin';
  scope: '/app/' | '/admin/';
  swUrl: '/app/sw.js' | '/admin/sw.js';
}

let initialized = false;

function getBuildStorageKey(appMode: 'user' | 'admin'): string {
  return appMode === 'admin' ? 'vortex_admin_build_id' : 'vortex_user_build_id';
}

function getReloadCooldownKey(appMode: 'user' | 'admin'): string {
  return appMode === 'admin' ? 'vortex_admin_sw_reloaded_at' : 'vortex_user_sw_reloaded_at';
}

function getCachePrefix(appMode: 'user' | 'admin'): string {
  return appMode === 'admin' ? 'vortex-admin-pwa-' : 'vortex-user-pwa-';
}

function canSafelyReload(appMode: 'user' | 'admin'): boolean {
  try {
    const key = getReloadCooldownKey(appMode);
    const last = Number(window.sessionStorage.getItem(key) || 0);
    if (last > 0 && Date.now() - last < RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(key, String(Date.now()));
  } catch {
    // Ignore storage restriction errors
  }
  return true;
}

async function clearScopedAndLegacyCaches(appMode: 'user' | 'admin'): Promise<void> {
  if (typeof caches === 'undefined') return;
  const ownPrefix = getCachePrefix(appMode);
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith(ownPrefix) || k.startsWith(LEGACY_CACHE_PREFIX))
        .map((k) => caches.delete(k))
    );
  } catch {
    // Ignore cache clear failures
  }
}

async function cleanupLegacyServiceWorkers(
  appMode: 'user' | 'admin',
  ownScope: string
): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    const stale = regs.filter((r) => {
      try {
        const regScope = new URL(r.scope).pathname;
        // Never touch the sibling PWA scope (/app/ vs /admin/), ONLY clean up legacy scopes (like /, /vortex-ops-..., /vortex-market-premium/)
        // or a wrong script registered under our own scope.
        if (regScope !== '/app/' && regScope !== '/admin/') {
          return true;
        }
        if (regScope === ownScope && r.active?.scriptURL) {
          const activePath = new URL(r.active.scriptURL).pathname;
          const expectedPath = appMode === 'admin' ? '/admin/sw.js' : '/app/sw.js';
          return activePath !== expectedPath;
        }
        return false;
      } catch {
        return false;
      }
    });
    if (stale.length > 0) {
      await Promise.all(stale.map((r) => r.unregister().catch(() => false)));
      await clearScopedAndLegacyCaches(appMode);
    } else {
      // Still sweep legacy root cache names if any remain from older `/` sessions
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys().catch(() => [] as string[]);
        const legacyKeys = keys.filter((k) => k.startsWith(LEGACY_CACHE_PREFIX));
        if (legacyKeys.length > 0) {
          await Promise.all(legacyKeys.map((k) => caches.delete(k).catch(() => false)));
        }
      }
    }
  } catch {
    // Ignore registration sweep errors
  }
}

export function initPwaAutoUpdater(
  logPrefix = 'Vortex',
  options?: Partial<PwaAutoUpdaterOptions>
): void {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;

  const isAdminPath = /^\/admin(?:\/.*)?$/i.test(window.location.pathname);
  const appMode: 'user' | 'admin' = options?.appMode ?? (isAdminPath ? 'admin' : 'user');
  const swScope: '/app/' | '/admin/' = options?.scope ?? (appMode === 'admin' ? '/admin/' : '/app/');
  const swUrl: '/app/sw.js' | '/admin/sw.js' =
    options?.swUrl ?? (appMode === 'admin' ? '/admin/sw.js' : '/app/sw.js');

  const buildStorageKey = getBuildStorageKey(appMode);
  let reloading = false;
  let lastVersionCheckAt = 0;

  const triggerReloadOnce = (nextBuildId?: string) => {
    if (reloading) return;
    if (nextBuildId) {
      try {
        window.localStorage.setItem(buildStorageKey, nextBuildId);
      } catch {
        // Ignore storage errors
      }
    }
    if (!canSafelyReload(appMode)) return;
    reloading = true;
    window.location.reload();
  };

  const checkServerBuildVersion = async (
    reg?: ServiceWorkerRegistration | null
  ): Promise<void> => {
    const now = Date.now();
    if (now - lastVersionCheckAt < 15_000) return;
    lastVersionCheckAt = now;

    try {
      const res = await fetch('/api/app-version', { cache: 'no-store' });
      if (!res.ok) return;
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json')) return;
      const data = (await res.json()) as { buildId?: string };
      const remoteBuildId = String(data?.buildId || '').trim();
      if (!remoteBuildId) return;

      let prevBuildId = '';
      try {
        prevBuildId = window.localStorage.getItem(buildStorageKey) || '';
      } catch {
        prevBuildId = '';
      }

      if (!prevBuildId) {
        try {
          window.localStorage.setItem(buildStorageKey, remoteBuildId);
        } catch {
          // Ignore storage errors
        }
        return;
      }

      if (prevBuildId !== remoteBuildId) {
        await clearScopedAndLegacyCaches(appMode);
        if (reg) {
          await reg.update().catch(() => {});
        }
        triggerReloadOnce(remoteBuildId);
      }
    } catch {
      // Offline or transient network issue; check again next cycle
    }
  };

  if (!('serviceWorker' in navigator)) {
    window.addEventListener('load', () => {
      void checkServerBuildVersion(null);
    });
    return;
  }

  let hadController = Boolean(navigator.serviceWorker.controller);

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    triggerReloadOnce();
  });

  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data as
      | { type?: string; appMode?: 'user' | 'admin'; buildId?: string }
      | undefined;
    if (
      data?.type === 'VORTEX_SW_ACTIVATED' &&
      (!data.appMode || data.appMode === appMode) &&
      data.buildId &&
      data.buildId !== '__VORTEX_BUILD_ID__'
    ) {
      try {
        const prev = window.localStorage.getItem(buildStorageKey) || '';
        if (prev && prev !== data.buildId) {
          triggerReloadOnce(data.buildId);
        } else if (!prev) {
          window.localStorage.setItem(buildStorageKey, data.buildId);
        }
      } catch {
        // Ignore storage errors
      }
    }
  });

  const promoteWaitingWorker = (reg: ServiceWorkerRegistration) => {
    if (reg.waiting) {
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
  };

  const registerAndMonitor = async () => {
    await cleanupLegacyServiceWorkers(appMode, swScope);

    navigator.serviceWorker
      .register(swUrl, { scope: swScope, updateViaCache: 'none' })
      .then((reg) => {
        promoteWaitingWorker(reg);

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              promoteWaitingWorker(reg);
            }
          });
        });

        const checkNow = () => {
          if (document.visibilityState === 'hidden') return;
          reg.update().catch(() => {});
          void checkServerBuildVersion(reg);
        };

        void reg.update().catch(() => {});
        void checkServerBuildVersion(reg);

        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            checkNow();
          }
        });
        window.addEventListener('focus', checkNow);
        window.addEventListener('online', checkNow);
        window.setInterval(checkNow, VERSION_CHECK_INTERVAL_MS);
      })
      .catch((error) => {
        console.warn(`${logPrefix} service worker registration skipped:`, error);
        void checkServerBuildVersion(null);
      });
  };

  void registerAndMonitor();
}
