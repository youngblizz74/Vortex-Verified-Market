import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useAnimationControls,
  useMotionValue,
  useReducedMotion,
} from 'framer-motion';
import { Send, RotateCcw, X, Bot } from 'lucide-react';
import type { AppEntry } from '../types/marketplace';
import { usePreferences } from '../contexts/PreferencesContext';
import { formatAppDisplayPrice, getAppPricing } from '../lib/rewards';

interface BlizzMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  isError?: boolean;
}

interface BlizzBotWidgetProps {
  apps: AppEntry[];
  currentView: string;
  userName?: string;
  hidden?: boolean;
}

const BOT_IMAGE_SRC = '/assets/aistudio/a43ac0b9b7da2a00f2fe4c7107fea61f_a6d171b0.jpg';
const BOT_SIZE = 62;
const EDGE_PAD = 10;
const BUBBLE_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

function clamp(val: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, val));
}

function getViewportMetrics() {
  if (typeof window === 'undefined') {
    return {
      layoutWidth: 390,
      layoutHeight: 844,
      vvHeight: 844,
      insetBottom: 0,
      keyboardOpen: false,
    };
  }
  const vv = window.visualViewport;
  const layoutWidth = window.innerWidth || document.documentElement.clientWidth || 390;
  const layoutHeight = window.innerHeight || document.documentElement.clientHeight || 844;
  const vvHeight = vv ? vv.height : layoutHeight;
  const vvOffsetTop = vv ? vv.offsetTop : 0;
  const insetBottom = Math.max(0, Math.round(layoutHeight - (vvOffsetTop + vvHeight)));
  const keyboardOpen = insetBottom > 90 || layoutHeight - vvHeight > 90;
  return {
    layoutWidth,
    layoutHeight,
    vvHeight: Math.round(vvHeight),
    insetBottom,
    keyboardOpen,
  };
}

function computeBounds(metrics: ReturnType<typeof getViewportMetrics>) {
  const effectiveBottomLimit = metrics.keyboardOpen
    ? metrics.vvHeight
    : metrics.layoutHeight;
  const maxX = Math.max(EDGE_PAD, metrics.layoutWidth - BOT_SIZE - EDGE_PAD);
  const maxY = Math.max(EDGE_PAD, effectiveBottomLimit - BOT_SIZE - EDGE_PAD);
  return {
    minX: EDGE_PAD,
    maxX,
    minY: EDGE_PAD,
    maxY,
    layoutWidth: metrics.layoutWidth,
    layoutHeight: metrics.layoutHeight,
    effectiveBottomLimit,
  };
}

function BotRobotAvatar({
  size = 62,
  isThinking = false,
  isResponding = false,
  isDragging = false,
  reducedMotion = false,
}: {
  size?: number;
  isThinking?: boolean;
  isResponding?: boolean;
  isDragging?: boolean;
  reducedMotion?: boolean;
}) {
  const [imgError, setImgError] = useState(false);

  return (
    <div
      style={{ width: size, height: size }}
      className="relative rounded-full overflow-hidden bg-gradient-to-b from-[#F8FAFC] to-[#E2E8F0] ring-2 ring-sky-400/75 shadow-[0_12px_30px_rgba(0,0,0,0.55),0_0_22px_rgba(56,189,248,0.45)] select-none"
    >
      {!imgError ? (
        <img
          src={BOT_IMAGE_SRC}
          alt="Blizz Bot"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setImgError(true)}
          className="w-full h-full object-cover object-[50%_46%] scale-[1.32] pointer-events-none select-none"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-sky-500 to-blue-700 text-white">
          <Bot className="w-7 h-7" />
        </div>
      )}

      {/* Subtle glass sheen sweep */}
      {!reducedMotion && (
        <motion.span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-transparent via-white/30 to-transparent"
          animate={
            isThinking
              ? { opacity: [0.15, 0.55, 0.15], rotate: [0, 180, 360] }
              : isResponding
                ? { opacity: [0.2, 0.45, 0.2] }
                : isDragging
                  ? { opacity: 0.35 }
                  : { x: ['-120%', '140%'] }
          }
          transition={
            isThinking
              ? { duration: 1.4, repeat: Infinity, ease: 'linear' }
              : isResponding
                ? { duration: 0.9, repeat: Infinity, ease: 'easeInOut' }
                : { duration: 3.4, repeat: Infinity, repeatDelay: 2.2, ease: 'easeInOut' }
          }
        />
      )}
    </div>
  );
}

export function BlizzBotWidget({
  apps,
  currentView,
  userName,
  hidden = false,
}: BlizzBotWidgetProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const { currency, currencyInfo, formatPrice } = usePreferences();

  const [bubbleOpen, setBubbleOpen] = useState(false);
  const [messages, setMessages] = useState<BlizzMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [awaitingFirstToken, setAwaitingFirstToken] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [viewport, setViewport] = useState(getViewportMetrics);

  const initialMetrics = useMemo(() => getViewportMetrics(), []);
  const initX = Math.max(EDGE_PAD, initialMetrics.layoutWidth - BOT_SIZE - 18);
  const initY = Math.max(EDGE_PAD, initialMetrics.layoutHeight - BOT_SIZE - 90);
  const mvX = useMotionValue(initX);
  const mvY = useMotionValue(initY);
  const mvTilt = useMotionValue(0);

  const initBubbleWidth = Math.min(344, Math.max(240, initialMetrics.layoutWidth - 24));
  const bubbleLeft = useMotionValue(
    clamp(
      initX + BOT_SIZE / 2 - initBubbleWidth / 2,
      12,
      Math.max(12, initialMetrics.layoutWidth - initBubbleWidth - 12)
    )
  );
  const initFlipBelow = initY < 210;
  const bubbleAnchorY = useMotionValue(
    initFlipBelow ? initY + BOT_SIZE + 12 : initY - 12
  );
  const bubbleShiftY = useMotionValue(initFlipBelow ? '0%' : '-100%');

  const bounceControls = useAnimationControls();

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRequestRef = useRef<AbortController | null>(null);
  const rafPhysicsRef = useRef<number | null>(null);
  const lastBouncePulseRef = useRef<number>(0);

  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
    samples: Array<{ x: number; y: number; t: number }>;
  } | null>(null);

  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const triggerEdgeBounce = useCallback(
    (edge: 'left' | 'right' | 'top' | 'bottom', speed = 6) => {
      if (prefersReducedMotion) return;
      const now = performance.now();
      if (now - lastBouncePulseRef.current < 110) return;
      lastBouncePulseRef.current = now;

      const intensity = clamp(speed / 16, 0.25, 1);
      const sx =
        edge === 'left' || edge === 'right'
          ? 1 - 0.24 * intensity
          : 1 + 0.18 * intensity;
      const sy =
        edge === 'top' || edge === 'bottom'
          ? 1 - 0.24 * intensity
          : 1 + 0.18 * intensity;
      const kickRotate =
        edge === 'left'
          ? 14 * intensity
          : edge === 'right'
            ? -14 * intensity
            : edge === 'top'
              ? 8 * intensity
              : -8 * intensity;

      void bounceControls.start({
        scaleX: [1, sx, 1.08, 0.96, 1],
        scaleY: [1, sy, 0.94, 1.05, 1],
        rotate: [0, kickRotate, -kickRotate * 0.45, 0],
        transition: { duration: 0.42, ease: [0.22, 1, 0.36, 1] },
      });
    },
    [bounceControls, prefersReducedMotion]
  );

  const stopPhysics = useCallback(() => {
    if (rafPhysicsRef.current !== null) {
      window.cancelAnimationFrame(rafPhysicsRef.current);
      rafPhysicsRef.current = null;
    }
  }, []);

  const launchPhysics = useCallback(
    (initialVx: number, initialVy: number) => {
      stopPhysics();
      let vx = clamp(initialVx, -34, 34);
      let vy = clamp(initialVy, -34, 34);
      let lastTime = performance.now();

      const step = (now: number) => {
        const dtNorm = Math.min(2.2, Math.max(0.2, (now - lastTime) / 16.667));
        lastTime = now;

        const bounds = computeBounds(getViewportMetrics());
        let nx = mvX.get() + vx * dtNorm;
        let ny = mvY.get() + vy * dtNorm;

        const friction = Math.pow(0.955, dtNorm);
        vx *= friction;
        vy *= friction;

        const restitution = 0.76;

        if (nx <= bounds.minX) {
          nx = bounds.minX;
          if (vx < 0) {
            vx = Math.abs(vx) * restitution;
            triggerEdgeBounce('left', Math.abs(vx));
          }
        } else if (nx >= bounds.maxX) {
          nx = bounds.maxX;
          if (vx > 0) {
            vx = -Math.abs(vx) * restitution;
            triggerEdgeBounce('right', Math.abs(vx));
          }
        }

        if (ny <= bounds.minY) {
          ny = bounds.minY;
          if (vy < 0) {
            vy = Math.abs(vy) * restitution;
            triggerEdgeBounce('top', Math.abs(vy));
          }
        } else if (ny >= bounds.maxY) {
          ny = bounds.maxY;
          if (vy > 0) {
            vy = -Math.abs(vy) * restitution;
            triggerEdgeBounce('bottom', Math.abs(vy));
          }
        }

        mvX.set(nx);
        mvY.set(ny);
        mvTilt.set(clamp(vx * 1.15, -18, 18));

        if (Math.hypot(vx, vy) > 0.25) {
          rafPhysicsRef.current = window.requestAnimationFrame(step);
        } else {
          rafPhysicsRef.current = null;
          mvTilt.set(0);
        }
      };

      rafPhysicsRef.current = window.requestAnimationFrame(step);
    },
    [mvTilt, mvX, mvY, stopPhysics, triggerEdgeBounce]
  );

  const syncBubbleAnchors = useCallback(
    (bx: number, by: number, metrics = viewportRef.current) => {
      const bw = Math.min(344, Math.max(240, metrics.layoutWidth - 24));
      const nextLeft = clamp(
        bx + BOT_SIZE / 2 - bw / 2,
        12,
        Math.max(12, metrics.layoutWidth - bw - 12)
      );
      bubbleLeft.set(nextLeft);
      const shouldFlipBelow = by < 210;
      if (shouldFlipBelow) {
        bubbleAnchorY.set(by + BOT_SIZE + 12);
        bubbleShiftY.set('0%');
      } else {
        bubbleAnchorY.set(by - 12);
        bubbleShiftY.set('-100%');
      }
    },
    [bubbleAnchorY, bubbleLeft, bubbleShiftY]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const clampAndSync = (updateViewportState: boolean) => {
      const next = getViewportMetrics();
      viewportRef.current = next;
      if (updateViewportState) {
        setViewport((prev) =>
          prev.layoutWidth === next.layoutWidth &&
          prev.layoutHeight === next.layoutHeight &&
          prev.vvHeight === next.vvHeight &&
          prev.insetBottom === next.insetBottom &&
          prev.keyboardOpen === next.keyboardOpen
            ? prev
            : next
        );
      }
      const bounds = computeBounds(next);
      const cx = clamp(mvX.get(), bounds.minX, bounds.maxX);
      const cy = clamp(mvY.get(), bounds.minY, bounds.maxY);
      mvX.set(cx);
      mvY.set(cy);
      syncBubbleAnchors(cx, cy, next);
    };

    clampAndSync(false);
    const onResize = () => clampAndSync(true);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', onResize);
    vv?.addEventListener('scroll', onResize);
    window.addEventListener('resize', onResize);

    return () => {
      vv?.removeEventListener('resize', onResize);
      vv?.removeEventListener('scroll', onResize);
      window.removeEventListener('resize', onResize);
    };
  }, [mvX, mvY, syncBubbleAnchors]);

  const bubbleWidth = Math.min(344, Math.max(240, viewport.layoutWidth - 24));

  useEffect(() => {
    syncBubbleAnchors(mvX.get(), mvY.get(), viewportRef.current);
    const unsubX = mvX.on('change', (latestX) => {
      syncBubbleAnchors(latestX, mvY.get(), viewportRef.current);
    });
    const unsubY = mvY.on('change', (latestY) => {
      syncBubbleAnchors(mvX.get(), latestY, viewportRef.current);
    });
    return () => {
      unsubX();
      unsubY();
    };
  }, [mvX, mvY, syncBubbleAnchors]);

  useEffect(() => {
    if (bubbleOpen) {
      const t = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 180);
      return () => window.clearTimeout(t);
    }
  }, [bubbleOpen]);

  useEffect(() => {
    if (!bubbleOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBubbleOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bubbleOpen]);

  useEffect(() => {
    return () => {
      stopPhysics();
      activeRequestRef.current?.abort();
    };
  }, [stopPhysics]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, awaitingFirstToken, draft, bubbleOpen]);

  const catalogSummary = useMemo(() => {
    if (!apps.length) return '';
    return apps
      .slice(0, 10)
      .map((a) => {
        const pricing = getAppPricing(a);
        const priceLabel =
          pricing.type === 'paid'
            ? formatAppDisplayPrice(a, currency, formatPrice, { overrideUsd: pricing.priceUsd })
            : pricing.type === 'token'
              ? `${pricing.tokenPrice} VTX Tokens`
              : 'Free';
        return `- ${a.title} (${a.category}, ${priceLabel})`;
      })
      .join('\n');
  }, [apps, currency, formatPrice]);

  if (hidden) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    stopPhysics();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: mvX.get(),
      origY: mvY.get(),
      moved: false,
      samples: [{ x: e.clientX, y: e.clientY, t: performance.now() }],
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;

    const dx = e.clientX - st.startClientX;
    const dy = e.clientY - st.startClientY;
    if (!st.moved && Math.hypot(dx, dy) > 6) {
      st.moved = true;
    }
    if (!st.moved) return;

    const bounds = computeBounds(viewportRef.current);
    const rawX = st.origX + dx;
    const rawY = st.origY + dy;

    const clampedX = clamp(rawX, bounds.minX, bounds.maxX);
    const clampedY = clamp(rawY, bounds.minY, bounds.maxY);

    if (rawX < bounds.minX - 2) triggerEdgeBounce('left', 7);
    else if (rawX > bounds.maxX + 2) triggerEdgeBounce('right', 7);
    else if (rawY < bounds.minY - 2) triggerEdgeBounce('top', 7);
    else if (rawY > bounds.maxY + 2) triggerEdgeBounce('bottom', 7);

    const now = performance.now();
    const prevSample = st.samples[st.samples.length - 1];
    if (prevSample) {
      const dt = Math.max(4, now - prevSample.t);
      const instantVx = ((e.clientX - prevSample.x) / dt) * 16.667;
      mvTilt.set(clamp(instantVx * 0.9, -20, 20));
    }

    st.samples.push({ x: e.clientX, y: e.clientY, t: now });
    if (st.samples.length > 6) st.samples.shift();

    mvX.set(clampedX);
    mvY.set(clampedY);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    setIsDragging(false);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    if (!st.moved && !cancelled) {
      mvTilt.set(0);
      setBubbleOpen((prev) => !prev);
      if (!prefersReducedMotion) {
        void bounceControls.start({
          scaleX: [1, 1.12, 0.93, 1.04, 1],
          scaleY: [1, 0.88, 1.12, 0.97, 1],
          y: [0, -8, 0],
          transition: { duration: 0.36, ease: BUBBLE_EASE },
        });
      }
      return;
    }

    const now = performance.now();
    const recent = st.samples.filter((s) => now - s.t <= 110);
    let vx = 0;
    let vy = 0;
    if (recent.length >= 2) {
      const first = recent[0];
      const last = recent[recent.length - 1];
      const dt = Math.max(8, last.t - first.t);
      vx = ((last.x - first.x) / dt) * 16.667;
      vy = ((last.y - first.y) / dt) * 16.667;
    }

    // Playful edge rebound if released right on an edge
    const bounds = computeBounds(viewportRef.current);
    const curX = mvX.get();
    const curY = mvY.get();
    if (Math.hypot(vx, vy) < 1.2) {
      if (curX <= bounds.minX + 1) vx = 7.5;
      else if (curX >= bounds.maxX - 1) vx = -7.5;
      if (curY <= bounds.minY + 1) vy = 7.5;
      else if (curY >= bounds.maxY - 1) vy = -7.5;
    }

    if (Math.hypot(vx, vy) >= 1.2) {
      launchPhysics(vx, vy);
    } else {
      mvTilt.set(0);
    }
  };

  const sendMessage = async (textOverride?: string) => {
    const clean = (textOverride ?? draft).trim();
    if (!clean || sending) return;

    activeRequestRef.current?.abort();
    const controller = new AbortController();
    activeRequestRef.current = controller;

    const userMsg: BlizzMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
    };
    const botMsgId = `b-${Date.now()}`;

    const historyPayload = messages
      .filter((m) => !m.isError)
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    if (!textOverride) setDraft('');
    setSending(true);
    setAwaitingFirstToken(true);

    let botBubbleCreated = false;
    const appendBotText = (chunk: string) => {
      if (!chunk) return;
      if (!botBubbleCreated) {
        botBubbleCreated = true;
        setAwaitingFirstToken(false);
        setMessages((prev) => [...prev, { id: botMsgId, role: 'model', text: chunk }]);
        if (!prefersReducedMotion) {
          void bounceControls.start({
            y: [0, -7, 0],
            scale: [1, 1.08, 1],
            transition: { duration: 0.32, ease: BUBBLE_EASE },
          });
        }
      } else {
        setMessages((prev) =>
          prev.map((m) => (m.id === botMsgId ? { ...m, text: m.text + chunk } : m))
        );
      }
    };

    try {
      const res = await fetch('/api/blizz/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          message: clean,
          history: historyPayload,
          currentView,
          userName,
          catalogSummary,
          currencyCode: currency,
          currencySymbol: currencyInfo.symbol,
          currencyName: currencyInfo.name,
          currencyRateFromUsd: currencyInfo.rateFromUsd,
          stream: true,
        }),
      });

      const contentType = res.headers.get('content-type') || '';

      if (res.ok && contentType.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const events = buffer.split('\n\n');
          buffer = events.pop() || '';

          for (const rawEvent of events) {
            const line = rawEvent
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (!line) continue;
            const jsonText = line.slice(5).trim();
            if (!jsonText) continue;
            let payload: { delta?: string; done?: boolean; error?: string };
            try {
              payload = JSON.parse(jsonText) as { delta?: string; done?: boolean; error?: string };
            } catch {
              continue;
            }
            if (payload.error) {
              throw new Error(payload.error);
            }
            if (payload.delta) {
              appendBotText(payload.delta);
            }
          }
        }

        if (!botBubbleCreated) {
          throw new Error('Blizz hakutoa jibu. Tafadhali jaribu tena.');
        }
      } else {
        const data = (await res.json().catch(() => ({}))) as { reply?: string; error?: string };
        if (!res.ok || !data.reply) {
          throw new Error(data.error || 'Imeshindwa kupata jibu kutoka kwa Blizz.');
        }
        appendBotText(data.reply);
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      const errText =
        err instanceof Error ? err.message : 'Kuna hitilafu kidogo. Tafadhali jaribu tena.';
      setAwaitingFirstToken(false);
      setMessages((prev) => {
        if (botBubbleCreated) {
          return prev.map((m) => (m.id === botMsgId ? { ...m, text: errText, isError: true } : m));
        }
        return [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'model',
            text: errText,
            isError: true,
          },
        ];
      });
    } finally {
      setAwaitingFirstToken(false);
      setSending(false);
      if (activeRequestRef.current === controller) {
        activeRequestRef.current = null;
      }
    }
  };

  const handleReset = () => {
    activeRequestRef.current?.abort();
    setSending(false);
    setAwaitingFirstToken(false);
    setMessages([]);
    setDraft('');
    inputRef.current?.focus();
  };

  const hasTypedLive = draft.length > 0;
  const maxBubbleStageHeight = Math.max(170, Math.min(300, viewport.vvHeight - BOT_SIZE - 48));

  return (
    <>
      {/* Floating Inline Message Bubble Cluster Above (or Below if near top) the Bot */}
      <AnimatePresence>
        {bubbleOpen && (
          <motion.section
            key="blizz-inline-bubbles"
            role="dialog"
            aria-label="Mazungumzo ya haraka na Blizz"
            style={{
              position: 'fixed',
              left: 0,
              top: 0,
              width: bubbleWidth,
              x: bubbleLeft,
              y: bubbleAnchorY,
              zIndex: 55,
            }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.08 : 0.18, ease: BUBBLE_EASE }}
            className="pointer-events-none"
          >
            <motion.div
              style={{ y: bubbleShiftY }}
              initial={prefersReducedMotion ? undefined : { scale: 0.92 }}
              animate={{ scale: 1 }}
              exit={prefersReducedMotion ? undefined : { scale: 0.94 }}
              transition={{ duration: prefersReducedMotion ? 0.08 : 0.18, ease: BUBBLE_EASE }}
              className="flex flex-col gap-2 pointer-events-auto"
            >
            {/* Message Bubbles Stage: User on LEFT, Bot on RIGHT */}
            <div
              ref={scrollRef}
              style={{ maxHeight: maxBubbleStageHeight }}
              className="w-full overflow-y-auto no-scrollbar px-1 py-1 flex flex-col gap-2 scroll-smooth"
            >
              {/* Initial friendly greeting on the RIGHT if no messages and user hasn't typed yet */}
              {messages.length === 0 && !hasTypedLive && !awaitingFirstToken && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, ease: BUBBLE_EASE }}
                  className="flex justify-end"
                >
                  <div className="max-w-[84%] px-3.5 py-2.5 rounded-[18px_18px_4px_18px] bg-white text-[#0F172A] text-[13px] font-medium leading-snug shadow-[0_10px_28px_rgba(0,0,0,0.45)] border border-sky-200/80">
                    Mambo{userName ? `, ${userName.split(' ')[0]}` : ''}! Andika swali lako hapa chini, nitakujibu papo hapo.
                  </div>
                </motion.div>
              )}

              {/* Conversation History: User messages LEFT (justify-start), Bot responses RIGHT (justify-end) */}
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <motion.div
                    key={msg.id}
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.18, ease: BUBBLE_EASE }}
                    className={`flex ${isUser ? 'justify-start' : 'justify-end'}`}
                  >
                    <div
                      className={`max-w-[84%] px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap break-words shadow-[0_10px_26px_rgba(0,0,0,0.42)] ${
                        isUser
                          ? 'rounded-[18px_18px_18px_4px] bg-[#0284C7] text-white font-medium border border-sky-300/35'
                          : msg.isError
                            ? 'rounded-[18px_18px_4px_18px] bg-[#FEF2F2] text-[#991B1B] border border-red-300'
                            : 'rounded-[18px_18px_4px_18px] bg-white text-[#0F172A] font-normal border border-sky-200/80'
                      }`}
                    >
                      {msg.text}
                    </div>
                  </motion.div>
                );
              })}

              {/* Live Typing Bubble on LEFT while user is typing */}
              <AnimatePresence>
                {hasTypedLive && (
                  <motion.div
                    key="live-user-draft-bubble"
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -8, scale: 0.95 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    transition={{ duration: 0.14, ease: BUBBLE_EASE }}
                    className="flex justify-start"
                  >
                    <div className="max-w-[84%] px-3.5 py-2.5 rounded-[18px_18px_18px_4px] bg-[#0C4A6E]/95 text-sky-50 text-[13px] leading-relaxed whitespace-pre-wrap break-words border border-sky-400/55 shadow-[0_10px_26px_rgba(0,0,0,0.42)] backdrop-blur-md">
                      <span>{draft}</span>
                      {!prefersReducedMotion && (
                        <motion.span
                          aria-hidden="true"
                          animate={{ opacity: [1, 0, 1] }}
                          transition={{ duration: 0.85, repeat: Infinity, ease: 'linear' }}
                          className="inline-block w-[2px] h-[14px] bg-sky-300 align-middle ml-0.5 rounded-full"
                        />
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Thinking Dot Animation Bubble on RIGHT while bot is thinking */}
              <AnimatePresence>
                {awaitingFirstToken && (
                  <motion.div
                    key="bot-thinking-bubble"
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 8, scale: 0.94 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.94 }}
                    transition={{ duration: 0.16, ease: BUBBLE_EASE }}
                    className="flex justify-end"
                  >
                    <div
                      aria-label="Blizz anafikiria"
                      className="px-4 py-3 rounded-[18px_18px_4px_18px] bg-white border border-sky-200/85 shadow-[0_10px_26px_rgba(0,0,0,0.42)] flex items-center gap-1.5"
                    >
                      {[0, 1, 2].map((idx) => (
                        <motion.span
                          key={idx}
                          className="w-2 h-2 rounded-full bg-sky-500"
                          animate={
                            prefersReducedMotion
                              ? undefined
                              : {
                                  y: [0, -5, 0],
                                  scale: [0.85, 1.18, 0.85],
                                  opacity: [0.4, 1, 0.4],
                                }
                          }
                          transition={{
                            duration: 0.72,
                            repeat: Infinity,
                            delay: idx * 0.15,
                            ease: 'easeInOut',
                          }}
                        />
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Compact Floating Input Capsule */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
              className="flex items-center gap-1 p-1.5 rounded-2xl bg-[#13161D]/95 backdrop-blur-xl border border-white/15 shadow-[0_16px_38px_rgba(0,0,0,0.62)]"
            >
              <input
                ref={inputRef}
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Andika ujumbe..."
                maxLength={1000}
                disabled={sending}
                aria-label="Andika ujumbe kwa Blizz"
                className="flex-1 min-w-0 h-11 px-3 bg-transparent text-[13.5px] text-white placeholder:text-[#9CA3AF] outline-none disabled:opacity-60"
              />

              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleReset}
                  aria-label="Futa mazungumzo"
                  title="Anza upya"
                  className="w-11 h-11 rounded-xl flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-white/10 transition-colors shrink-0"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setBubbleOpen(false)}
                aria-label="Funga ujumbe wa Blizz"
                title="Funga"
                className="w-11 h-11 rounded-xl flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-white/10 transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>

              <button
                type="submit"
                disabled={sending || !draft.trim()}
                aria-label="Tuma ujumbe"
                className="w-11 h-11 rounded-xl bg-sky-500 hover:bg-sky-400 text-white flex items-center justify-center shrink-0 transition-transform active:scale-95 disabled:opacity-40 shadow-[0_4px_14px_rgba(14,165,233,0.45)]"
              >
                <Send className="w-4 h-4 -translate-x-[0.5px]" />
              </button>
            </form>
            </motion.div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Smooth Draggable & Edge-Bouncing Animated Bot Orb */}
      <motion.div
        role="button"
        tabIndex={0}
        aria-label={bubbleOpen ? 'Funga ujumbe wa Blizz' : 'Fungua ujumbe wa Blizz'}
        aria-expanded={bubbleOpen}
        title="Blizz (Gusa au buruta popote)"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishDrag(e, false)}
        onPointerCancel={(e) => finishDrag(e, true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setBubbleOpen((prev) => !prev);
          }
        }}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: BOT_SIZE,
          height: BOT_SIZE,
          x: mvX,
          y: mvY,
          rotate: mvTilt,
          zIndex: 56,
          touchAction: 'none',
        }}
        whileHover={prefersReducedMotion ? undefined : { scale: 1.07 }}
        className={`select-none outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-full ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        {/* Outer reactive aura glow */}
        {!prefersReducedMotion && (
          <motion.span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-1.5 rounded-full bg-sky-400/25 blur-md"
            animate={
              awaitingFirstToken
                ? { scale: [1, 1.32, 1], opacity: [0.45, 0.9, 0.45] }
                : sending
                  ? { scale: [1, 1.2, 1], opacity: [0.35, 0.7, 0.35] }
                  : { scale: [0.96, 1.14, 0.96], opacity: [0.25, 0.55, 0.25] }
            }
            transition={{
              duration: awaitingFirstToken ? 0.9 : 2.6,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
          />
        )}

        {/* Multi-layered lively robot movement wrapper */}
        <motion.div
          animate={bounceControls}
          className="w-full h-full flex items-center justify-center"
        >
          <motion.div
            animate={
              prefersReducedMotion
                ? undefined
                : isDragging
                  ? { scale: 1.09, y: -2, rotate: 0 }
                  : awaitingFirstToken
                    ? {
                        y: [0, -7, 0, -4, 0],
                        rotate: [-7, 7, -6, 6, 0],
                        scale: [1, 1.06, 0.98, 1.04, 1],
                      }
                    : sending
                      ? {
                          y: [0, -5, 0],
                          rotate: [-3, 3, -2, 0],
                          scale: [1, 1.04, 1],
                        }
                      : {
                          y: [0, -6, 1, -4, 0],
                          x: [0, 1.8, 0, -1.8, 0],
                          rotate: [0, -5, 3, -2, 4, 0],
                          scale: [1, 1.03, 0.99, 1.02, 1],
                        }
            }
            transition={
              isDragging
                ? { type: 'spring', stiffness: 420, damping: 26 }
                : awaitingFirstToken
                  ? { duration: 1.1, repeat: Infinity, ease: 'easeInOut' }
                  : sending
                    ? { duration: 0.9, repeat: Infinity, ease: 'easeInOut' }
                    : { duration: 4.2, repeat: Infinity, ease: 'easeInOut' }
            }
            className="w-full h-full flex items-center justify-center"
          >
            <BotRobotAvatar
              size={BOT_SIZE}
              isThinking={awaitingFirstToken}
              isResponding={sending && !awaitingFirstToken}
              isDragging={isDragging}
              reducedMotion={prefersReducedMotion}
            />
          </motion.div>
        </motion.div>
      </motion.div>
    </>
  );
}
