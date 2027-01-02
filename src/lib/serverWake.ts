export type ServerWakeState = 'idle' | 'waking' | 'awake' | 'offline' | 'static' | 'error';

export interface ServerHealthSnapshot {
  state: ServerWakeState;
  ok: boolean;
  statusCode: number | null;
  latencyMs: number | null;
  attempts: number;
  persistenceMode: string | null;
  checkedAt: string;
  error: string | null;
}

export interface ServerWakeOptions {
  url?: string;
  timeoutMs?: number;
  maxAttempts?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
  isOnline?: () => boolean;
  hostname?: string;
  onAttempt?: (snapshot: ServerHealthSnapshot) => void;
}

export interface ServerKeepAliveOptions extends ServerWakeOptions {
  intervalMs?: number;
  isVisible?: () => boolean;
  onUpdate?: (snapshot: ServerHealthSnapshot) => void;
}

export function isStaticHostingWithoutApi(hostname?: string): boolean {
  const raw =
    typeof hostname === 'string'
      ? hostname
      : typeof window !== 'undefined'
        ? window.location.hostname
        : '';
  const host = raw.trim().toLowerCase();
  if (!host) return false;
  return (
    host.endsWith('.github.io') ||
    host.endsWith('.pages.dev') ||
    host.endsWith('.netlify.app')
  );
}

export function getHealthCheckEndpoint(baseUrl?: string): string {
  const trimmed = (baseUrl || '').trim().replace(/\/+$/, '');
  return trimmed ? `${trimmed}/api/health` : '/api/health';
}

function defaultIsOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function defaultIsVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState === 'visible';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function checkServerHealthOnce(
  options: ServerWakeOptions = {},
  attempt = 1
): Promise<ServerHealthSnapshot> {
  const checkedAt = new Date().toISOString();
  const isOnline = options.isOnline ?? defaultIsOnline;

  if (isStaticHostingWithoutApi(options.hostname) && !options.url?.startsWith('http')) {
    return {
      state: 'static',
      ok: false,
      statusCode: null,
      latencyMs: null,
      attempts: attempt,
      persistenceMode: null,
      checkedAt,
      error: 'Static hosting does not expose /api/health.',
    };
  }

  if (!isOnline()) {
    return {
      state: 'offline',
      ok: false,
      statusCode: null,
      latencyMs: null,
      attempts: attempt,
      persistenceMode: null,
      checkedAt,
      error: 'No internet connection.',
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const endpoint = options.url || '/api/health';
  const timeoutMs = options.timeoutMs ?? 12_000;
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(endpoint, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const latencyMs = Math.max(0, Date.now() - startedAt);

    if (!response.ok) {
      return {
        state: 'error',
        ok: false,
        statusCode: response.status,
        latencyMs,
        attempts: attempt,
        persistenceMode: null,
        checkedAt,
        error: `HTTP ${response.status}`,
      };
    }

    let payload: { status?: unknown; persistenceMode?: unknown } | null = null;
    try {
      payload = (await response.json()) as { status?: unknown; persistenceMode?: unknown };
    } catch {
      payload = null;
    }

    const isHealthyPayload =
      payload !== null && typeof payload.status === 'string' && payload.status.toLowerCase() === 'ok';

    if (!isHealthyPayload) {
      return {
        state: 'error',
        ok: false,
        statusCode: response.status,
        latencyMs,
        attempts: attempt,
        persistenceMode: null,
        checkedAt,
        error: 'Unexpected /api/health response body.',
      };
    }

    return {
      state: 'awake',
      ok: true,
      statusCode: response.status,
      latencyMs,
      attempts: attempt,
      persistenceMode:
        typeof payload?.persistenceMode === 'string' ? payload.persistenceMode : null,
      checkedAt,
      error: null,
    };
  } catch (err) {
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const isAbort =
      (err instanceof DOMException && err.name === 'AbortError') ||
      (err instanceof Error && err.name === 'AbortError');
    return {
      state: 'error',
      ok: false,
      statusCode: null,
      latencyMs,
      attempts: attempt,
      persistenceMode: null,
      checkedAt,
      error: isAbort
        ? `Request timed out after ${Math.round(timeoutMs / 1000)}s`
        : err instanceof Error
          ? err.message
          : 'Network error',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function wakeServerWithRetry(
  options: ServerWakeOptions = {}
): Promise<ServerHealthSnapshot> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 4);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 2_500);
  let lastSnapshot: ServerHealthSnapshot | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const snapshot = await checkServerHealthOnce(options, attempt);
    lastSnapshot = snapshot;
    options.onAttempt?.(snapshot);

    if (snapshot.ok || snapshot.state === 'static' || snapshot.state === 'offline') {
      return snapshot;
    }

    if (attempt < maxAttempts) {
      const delay = retryDelayMs * Math.min(attempt, 3);
      if (delay > 0) {
        await sleep(delay);
      }
    }
  }

  return (
    lastSnapshot ?? {
      state: 'error',
      ok: false,
      statusCode: null,
      latencyMs: null,
      attempts: maxAttempts,
      persistenceMode: null,
      checkedAt: new Date().toISOString(),
      error: 'Server did not respond.',
    }
  );
}

export function startServerKeepAlive(options: ServerKeepAliveOptions = {}): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  if (isStaticHostingWithoutApi(options.hostname) && !options.url?.startsWith('http')) {
    options.onUpdate?.({
      state: 'static',
      ok: false,
      statusCode: null,
      latencyMs: null,
      attempts: 0,
      persistenceMode: null,
      checkedAt: new Date().toISOString(),
      error: 'Static hosting does not expose /api/health.',
    });
    return () => {};
  }

  const intervalMs = Math.max(30_000, options.intervalMs ?? 90_000);
  const isVisible = options.isVisible ?? defaultIsVisible;
  let disposed = false;
  let inFlight: Promise<void> | null = null;

  const triggerPing = (force = false) => {
    if (disposed || inFlight) return;
    if (!force && !isVisible()) return;

    options.onUpdate?.({
      state: 'waking',
      ok: false,
      statusCode: null,
      latencyMs: null,
      attempts: 0,
      persistenceMode: null,
      checkedAt: new Date().toISOString(),
      error: null,
    });

    inFlight = wakeServerWithRetry({
      ...options,
      maxAttempts: options.maxAttempts ?? 3,
      retryDelayMs: options.retryDelayMs ?? 3_000,
    })
      .then((snapshot) => {
        if (!disposed) {
          options.onUpdate?.(snapshot);
        }
      })
      .finally(() => {
        inFlight = null;
      });
  };

  const handleVisibilityOrFocus = () => {
    if (isVisible()) {
      triggerPing(true);
    }
  };

  const handleOnline = () => {
    triggerPing(true);
  };

  // Initial wake ping immediately on mount
  triggerPing(true);

  const intervalId = window.setInterval(() => triggerPing(false), intervalMs);
  document.addEventListener('visibilitychange', handleVisibilityOrFocus);
  window.addEventListener('focus', handleVisibilityOrFocus);
  window.addEventListener('online', handleOnline);

  return () => {
    disposed = true;
    window.clearInterval(intervalId);
    document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    window.removeEventListener('focus', handleVisibilityOrFocus);
    window.removeEventListener('online', handleOnline);
  };
}
