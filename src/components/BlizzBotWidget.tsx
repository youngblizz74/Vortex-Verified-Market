import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useAnimationControls,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from 'framer-motion';
import { Bot } from 'lucide-react';
import type { AppEntry } from '../types/marketplace';
import { usePreferences } from '../contexts/PreferencesContext';
import { formatAppDisplayPrice, getAppPricing } from '../lib/rewards';

interface BlizzHistoryItem {
  role: 'user' | 'model';
  text: string;
}

interface BlizzBotWidgetProps {
  apps: AppEntry[];
  currentView: string;
  userName?: string;
  hidden?: boolean;
}

const BOT_IMAGE_SRC = '/assets/aistudio/blizz_bot_freebody.png';
const BOT_WIDTH = 62;
const BOT_HEIGHT = 100;
const EDGE_PAD = 10;
const BUBBLE_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
const BUBBLE_SPRING = { stiffness: 320, damping: 28, mass: 0.65 };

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
  const maxX = Math.max(EDGE_PAD, metrics.layoutWidth - BOT_WIDTH - EDGE_PAD);
  const maxY = Math.max(EDGE_PAD, effectiveBottomLimit - BOT_HEIGHT - EDGE_PAD);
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

function FreeBodyRobotVisual({
  isThinking = false,
  isResponding = false,
}: {
  isThinking?: boolean;
  isResponding?: boolean;
}) {
  const [imgError, setImgError] = useState(false);

  if (imgError) {
    return (
      <div className="w-14 h-14 rounded-full flex items-center justify-center bg-gradient-to-br from-sky-500 to-blue-700 text-white shadow-[0_10px_24px_rgba(14,165,233,0.45)]">
        <Bot className="w-7 h-7" />
      </div>
    );
  }

  return (
    <img
      src={BOT_IMAGE_SRC}
      alt="Blizz Bot"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => setImgError(true)}
      style={{
        width: BOT_WIDTH,
        height: BOT_HEIGHT,
        filter: isThinking
          ? 'drop-shadow(0 12px 18px rgba(0,0,0,0.68)) drop-shadow(0 0 18px rgba(56,189,248,0.65))'
          : isResponding
            ? 'drop-shadow(0 12px 18px rgba(0,0,0,0.65)) drop-shadow(0 0 14px rgba(14,165,233,0.5))'
            : 'drop-shadow(0 12px 18px rgba(0,0,0,0.65)) drop-shadow(0 0 10px rgba(56,189,248,0.28))',
      }}
      className="object-contain pointer-events-none select-none transition-[filter] duration-200"
    />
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
  const [history, setHistory] = useState<BlizzHistoryItem[]>([]);
  const [draft, setDraft] = useState('');
  const [activeSentPrompt, setActiveSentPrompt] = useState<string | null>(null);
  const [aiReply, setAiReply] = useState<string | null>(null);
  const [aiError, setAiError] = useState(false);
  const [sending, setSending] = useState(false);
  const [awaitingFirstToken, setAwaitingFirstToken] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [reactionBadge, setReactionBadge] = useState<string | null>(null);
  const [viewport, setViewport] = useState(getViewportMetrics);
  const [isBotOnLeft, setIsBotOnLeft] = useState(false);

  const initialMetrics = useMemo(() => getViewportMetrics(), []);
  const initX = Math.max(EDGE_PAD, initialMetrics.layoutWidth - BOT_WIDTH - 16);
  const initY = Math.max(EDGE_PAD, initialMetrics.layoutHeight - BOT_HEIGHT - 86);
  const mvX = useMotionValue(initX);
  const mvY = useMotionValue(initY);
  const mvTilt = useMotionValue(0);

  const initBubbleWidth = Math.min(256, Math.max(196, initialMetrics.layoutWidth - 32));
  const rawBubbleLeft = useMotionValue(
    clamp(
      initX + BOT_WIDTH - initBubbleWidth,
      12,
      Math.max(12, initialMetrics.layoutWidth - initBubbleWidth - 12)
    )
  );
  const initFlipBelow = initY < 240;
  const rawBubbleAnchorY = useMotionValue(
    initFlipBelow ? initY + BOT_HEIGHT + 12 : initY - 12
  );
  const bubbleShiftY = useMotionValue(initFlipBelow ? '0%' : '-100%');

  const smoothBubbleLeft = useSpring(rawBubbleLeft, BUBBLE_SPRING);
  const smoothBubbleAnchorY = useSpring(rawBubbleAnchorY, BUBBLE_SPRING);

  const bounceControls = useAnimationControls();
  const danceControls = useAnimationControls();

  const hiddenInputRef = useRef<HTMLTextAreaElement>(null);
  const userScrollRef = useRef<HTMLDivElement>(null);
  const aiScrollRef = useRef<HTMLDivElement>(null);
  const activeRequestRef = useRef<AbortController | null>(null);
  const rafPhysicsRef = useRef<number | null>(null);
  const lastBouncePulseRef = useRef<number>(0);
  const lastInteractionRef = useRef<number>(Date.now());
  const clickBurstRef = useRef<{ count: number; lastAt: number; singleTimer: number | null }>({
    count: 0,
    lastAt: 0,
    singleTimer: null,
  });
  const reactionClearTimerRef = useRef<number | null>(null);
  const bubbleOpenRef = useRef(bubbleOpen);
  bubbleOpenRef.current = bubbleOpen;
  const isDraggingRef = useRef(isDragging);
  isDraggingRef.current = isDragging;
  const sendingRef = useRef(sending);
  sendingRef.current = sending;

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

  const showReaction = useCallback((label: string, durationMs = 1150) => {
    if (reactionClearTimerRef.current !== null) {
      window.clearTimeout(reactionClearTimerRef.current);
    }
    setReactionBadge(label);
    reactionClearTimerRef.current = window.setTimeout(() => {
      reactionClearTimerRef.current = null;
      setReactionBadge(null);
    }, durationMs);
  }, []);

  const triggerEdgeBounce = useCallback(
    (edge: 'left' | 'right' | 'top' | 'bottom', speed = 6) => {
      if (prefersReducedMotion) return;
      const now = performance.now();
      if (now - lastBouncePulseRef.current < 110) return;
      lastBouncePulseRef.current = now;

      const intensity = clamp(speed / 16, 0.25, 1);
      const sx =
        edge === 'left' || edge === 'right'
          ? 1 - 0.26 * intensity
          : 1 + 0.2 * intensity;
      const sy =
        edge === 'top' || edge === 'bottom'
          ? 1 - 0.24 * intensity
          : 1 + 0.2 * intensity;
      const kickRotate =
        edge === 'left'
          ? 16 * intensity
          : edge === 'right'
            ? -16 * intensity
            : edge === 'top'
              ? 10 * intensity
              : -10 * intensity;

      void bounceControls.start({
        scaleX: [1, sx, 1.1, 0.95, 1],
        scaleY: [1, sy, 0.92, 1.06, 1],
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
    (initialVx: number, initialVy: number, frictionBase = 0.956) => {
      stopPhysics();
      let vx = clamp(initialVx, -36, 36);
      let vy = clamp(initialVy, -36, 36);
      let lastTime = performance.now();

      const step = (now: number) => {
        const dtNorm = Math.min(2.2, Math.max(0.2, (now - lastTime) / 16.667));
        lastTime = now;

        const bounds = computeBounds(getViewportMetrics());
        let nx = mvX.get() + vx * dtNorm;
        let ny = mvY.get() + vy * dtNorm;

        const friction = Math.pow(frictionBase, dtNorm);
        vx *= friction;
        vy *= friction;

        const restitution = 0.78;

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
        mvTilt.set(clamp(vx * 1.25, -22, 22));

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

  const triggerMultiClickReaction = useCallback(
    (tapCount: number) => {
      if (prefersReducedMotion) return;

      if (tapCount === 2) {
        showReaction('Hehe! ✨');
        void danceControls.start({
          rotate: [0, 360],
          y: [0, -26, 0],
          scaleX: [1, 1.15, 0.9, 1.05, 1],
          scaleY: [1, 0.88, 1.16, 0.96, 1],
          transition: { duration: 0.65, ease: [0.22, 1, 0.36, 1] },
        });
      } else if (tapCount === 3) {
        showReaction('Wheee! 🤸');
        void danceControls.start({
          rotate: [0, -22, -380, -360],
          x: [0, -14, 14, -8, 8, 0],
          y: [0, -36, -10, -20, 0],
          scale: [1, 1.18, 0.94, 1.1, 1],
          transition: { duration: 0.85, ease: [0.16, 1, 0.3, 1] },
        });
      } else if (tapCount === 4) {
        showReaction('Haha acha! 😆');
        void danceControls.start({
          rotate: [0, -26, 26, -24, 24, -14, 14, 0],
          x: [0, -12, 12, -9, 9, -4, 4, 0],
          y: [0, -16, -2, -14, 0, -8, 0],
          scaleX: [1, 1.2, 0.86, 1.14, 0.92, 1],
          scaleY: [1, 0.85, 1.18, 0.9, 1.08, 1],
          transition: { duration: 0.85, ease: 'easeInOut' },
        });
      } else {
        showReaction('Zooooom! 🚀', 1350);
        const dirX = Math.random() > 0.5 ? 1 : -1;
        const dirY = Math.random() > 0.5 ? 1 : -1;
        launchPhysics(dirX * (15 + Math.random() * 10), dirY * (14 + Math.random() * 9), 0.972);
        void danceControls.start({
          rotate: [0, dirX * 720],
          scale: [1, 1.22, 0.92, 1.1, 1],
          transition: { duration: 1.05, ease: [0.22, 1, 0.36, 1] },
        });
      }
    },
    [danceControls, launchPhysics, prefersReducedMotion, showReaction]
  );

  const syncBubbleAnchors = useCallback(
    (bx: number, by: number, metrics = viewportRef.current) => {
      const bw = Math.min(256, Math.max(196, metrics.layoutWidth - 32));
      const botCenterX = bx + BOT_WIDTH / 2;
      const onLeft = botCenterX < metrics.layoutWidth / 2;
      setIsBotOnLeft((prev) => (prev === onLeft ? prev : onLeft));

      const preferredLeft = onLeft ? bx : bx + BOT_WIDTH - bw;
      const nextLeft = clamp(
        preferredLeft,
        12,
        Math.max(12, metrics.layoutWidth - bw - 12)
      );
      rawBubbleLeft.set(nextLeft);

      const spaceAbove = by - EDGE_PAD;
      const spaceBelow = metrics.vvHeight - (by + BOT_HEIGHT) - EDGE_PAD;
      const shouldFlipBelow = spaceAbove < 210 && spaceBelow > spaceAbove;
      if (shouldFlipBelow) {
        rawBubbleAnchorY.set(by + BOT_HEIGHT + 12);
        bubbleShiftY.set('0%');
      } else {
        rawBubbleAnchorY.set(by - 12);
        bubbleShiftY.set('-100%');
      }
    },
    [bubbleShiftY, rawBubbleAnchorY, rawBubbleLeft]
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

  const bubbleMaxWidth = Math.min(256, Math.max(196, viewport.layoutWidth - 32));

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

  // Autonomous Choreography & Self-Play Engine when user hasn't clicked for a while
  useEffect(() => {
    if (prefersReducedMotion || hidden) return;

    const performAutonomousMove = () => {
      if (bubbleOpenRef.current || isDraggingRef.current || sendingRef.current) return;
      if (document.visibilityState === 'hidden') return;
      const idleMs = Date.now() - lastInteractionRef.current;
      if (idleMs < 4800) return;

      const movePick = Math.floor(Math.random() * 8);
      if (movePick === 0) {
        void danceControls.start({
          y: [0, -22, 0, -14, 0],
          scaleX: [1, 0.92, 1.14, 0.94, 1.08, 1],
          scaleY: [1, 1.1, 0.86, 1.08, 0.92, 1],
          rotate: [0, -6, 6, -3, 0],
          transition: { duration: 1.05, ease: [0.22, 1, 0.36, 1] },
        });
      } else if (movePick === 1) {
        void danceControls.start({
          rotate: [0, 360],
          y: [0, -18, 0],
          scale: [1, 1.1, 1],
          transition: { duration: 0.78, ease: [0.16, 1, 0.3, 1] },
        });
      } else if (movePick === 2) {
        void danceControls.start({
          rotate: [0, -18, -14, 18, 14, 0],
          x: [0, -10, -8, 10, 8, 0],
          y: [0, -5, -8, -4, 0],
          transition: { duration: 1.6, ease: 'easeInOut' },
        });
      } else if (movePick === 3) {
        void danceControls.start({
          x: [0, -9, 9, -9, 9, -5, 5, 0],
          rotate: [0, -12, 12, -12, 12, -6, 6, 0],
          y: [0, -6, 0, -6, 0, -4, 0],
          transition: { duration: 1.25, ease: 'easeInOut' },
        });
      } else if (movePick === 4) {
        const bounds = computeBounds(viewportRef.current);
        const curX = mvX.get();
        const curY = mvY.get();
        const goLeft = curX > bounds.layoutWidth * 0.5 ? -1 : 1;
        const goUp = curY > bounds.layoutHeight * 0.5 ? -1 : 1;
        launchPhysics(goLeft * (5.5 + Math.random() * 5), goUp * (3 + Math.random() * 4), 0.968);
        void danceControls.start({
          y: [0, -10, 0, -8, 0],
          transition: { duration: 1.0, ease: 'easeInOut' },
        });
      } else if (movePick === 5) {
        void danceControls.start({
          x: [0, 14, -14, 10, -10, 0],
          rotate: [0, 10, -10, 7, -7, 0],
          scaleY: [1, 0.93, 1.06, 0.95, 1],
          transition: { duration: 1.35, ease: 'easeInOut' },
        });
      } else if (movePick === 6) {
        void danceControls.start({
          scaleX: [1, 1.18, 0.88, 1.12, 0.94, 1],
          scaleY: [1, 0.84, 1.16, 0.9, 1.06, 1],
          y: [0, 4, -16, 2, -8, 0],
          transition: { duration: 0.9, ease: [0.22, 1, 0.36, 1] },
        });
      } else {
        void danceControls.start({
          rotate: [0, -360],
          y: [0, -22, 0],
          transition: { duration: 0.8, ease: [0.22, 1, 0.36, 1] },
        });
      }
    };

    const interval = window.setInterval(performAutonomousMove, 3600);
    return () => window.clearInterval(interval);
  }, [danceControls, hidden, launchPhysics, mvX, mvY, prefersReducedMotion]);

  const sendMessage = useCallback(
    async (textToSend: string) => {
      const clean = textToSend.trim();
      if (!clean || sendingRef.current) return;
      lastInteractionRef.current = Date.now();

      activeRequestRef.current?.abort();
      const controller = new AbortController();
      activeRequestRef.current = controller;

      const historyPayload = history.slice(-8);

      setActiveSentPrompt(clean);
      setDraft('');
      setAiReply(null);
      setAiError(false);
      setSending(true);
      setAwaitingFirstToken(true);

      let accumulated = '';
      let started = false;

      const appendBotText = (chunk: string) => {
        if (!chunk) return;
        accumulated += chunk;
        if (!started) {
          started = true;
          setAwaitingFirstToken(false);
          if (!prefersReducedMotion) {
            void bounceControls.start({
              y: [0, -9, 0],
              scale: [1, 1.09, 1],
              transition: { duration: 0.32, ease: BUBBLE_EASE },
            });
          }
        }
        setAiReply(accumulated);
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
            catalogSummary: apps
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
              .join('\n'),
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

          if (!started) {
            throw new Error('Blizz hakutoa jibu. Tafadhali jaribu tena.');
          }
        } else {
          const data = (await res.json().catch(() => ({}))) as { reply?: string; error?: string };
          if (!res.ok || !data.reply) {
            throw new Error(data.error || 'Imeshindwa kupata jibu kutoka kwa Blizz.');
          }
          appendBotText(data.reply);
        }

        if (accumulated) {
          setHistory((prev) => [
            ...prev.slice(-6),
            { role: 'user', text: clean },
            { role: 'model', text: accumulated },
          ]);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        const errText =
          err instanceof Error ? err.message : 'Kuna hitilafu kidogo. Tafadhali jaribu tena.';
        setAwaitingFirstToken(false);
        setAiError(true);
        setAiReply(errText);
      } finally {
        setAwaitingFirstToken(false);
        setSending(false);
        // Reset user bubble to empty state after reply so user can immediately type a new message
        setActiveSentPrompt(null);
        if (activeRequestRef.current === controller) {
          activeRequestRef.current = null;
        }
        window.setTimeout(() => {
          hiddenInputRef.current?.focus({ preventScroll: true });
        }, 60);
      }
    },
    [apps, bounceControls, currency, currencyInfo.name, currencyInfo.rateFromUsd, currencyInfo.symbol, currentView, formatPrice, history, prefersReducedMotion, userName]
  );

  // Desktop: allow typing anywhere immediately when bubbles are open without clicking the bubble first
  useEffect(() => {
    if (!bubbleOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBubbleOpen(false);
        return;
      }
      if (sendingRef.current) return;
      const target = e.target as HTMLElement | null;
      const isOtherEditable =
        target &&
        target !== hiddenInputRef.current &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (isOtherEditable) return;

      if (document.activeElement !== hiddenInputRef.current) {
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          lastInteractionRef.current = Date.now();
          hiddenInputRef.current?.focus({ preventScroll: true });
          setDraft((prev) => (prev.length < 1000 ? prev + e.key : prev));
        } else if (e.key === 'Backspace') {
          e.preventDefault();
          lastInteractionRef.current = Date.now();
          hiddenInputRef.current?.focus({ preventScroll: true });
          setDraft((prev) => prev.slice(0, -1));
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bubbleOpen]);

  useEffect(() => {
    if (bubbleOpen) {
      const t = window.setTimeout(() => {
        hiddenInputRef.current?.focus({ preventScroll: true });
      }, 150);
      return () => window.clearTimeout(t);
    }
  }, [bubbleOpen]);

  useEffect(() => {
    return () => {
      stopPhysics();
      activeRequestRef.current?.abort();
      if (clickBurstRef.current.singleTimer !== null) {
        window.clearTimeout(clickBurstRef.current.singleTimer);
      }
      if (reactionClearTimerRef.current !== null) {
        window.clearTimeout(reactionClearTimerRef.current);
      }
    };
  }, [stopPhysics]);

  useEffect(() => {
    if (userScrollRef.current) {
      userScrollRef.current.scrollTop = userScrollRef.current.scrollHeight;
    }
  }, [draft, activeSentPrompt, bubbleOpen]);

  useEffect(() => {
    if (aiScrollRef.current) {
      aiScrollRef.current.scrollTop = aiScrollRef.current.scrollHeight;
    }
  }, [aiReply, awaitingFirstToken, bubbleOpen]);

  if (hidden) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    lastInteractionRef.current = Date.now();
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
      if (clickBurstRef.current.singleTimer !== null) {
        window.clearTimeout(clickBurstRef.current.singleTimer);
        clickBurstRef.current.singleTimer = null;
      }
      clickBurstRef.current.count = 0;
    }
    if (!st.moved) return;

    lastInteractionRef.current = Date.now();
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
      mvTilt.set(clamp(instantVx * 0.9, -22, 22));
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
    lastInteractionRef.current = Date.now();

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    if (!st.moved && !cancelled) {
      mvTilt.set(0);
      const now = Date.now();
      const burst = clickBurstRef.current;
      if (burst.singleTimer !== null) {
        window.clearTimeout(burst.singleTimer);
        burst.singleTimer = null;
      }

      if (now - burst.lastAt <= 340) {
        burst.count += 1;
      } else {
        burst.count = 1;
      }
      burst.lastAt = now;

      if (burst.count === 1) {
        burst.singleTimer = window.setTimeout(() => {
          burst.singleTimer = null;
          burst.count = 0;
          setBubbleOpen((prev) => !prev);
          if (!prefersReducedMotion) {
            void bounceControls.start({
              scaleX: [1, 1.14, 0.92, 1.04, 1],
              scaleY: [1, 0.86, 1.14, 0.96, 1],
              y: [0, -10, 0],
              transition: { duration: 0.38, ease: BUBBLE_EASE },
            });
          }
        }, 230);
      } else {
        triggerMultiClickReaction(burst.count);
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

    const bounds = computeBounds(viewportRef.current);
    const curX = mvX.get();
    const curY = mvY.get();
    if (Math.hypot(vx, vy) < 1.2) {
      if (curX <= bounds.minX + 1) vx = 8;
      else if (curX >= bounds.maxX - 1) vx = -8;
      if (curY <= bounds.minY + 1) vy = 8;
      else if (curY >= bounds.maxY - 1) vy = -8;
    }

    if (Math.hypot(vx, vy) >= 1.2) {
      launchPhysics(vx, vy);
    } else {
      mvTilt.set(0);
    }
  };

  const focusUserBubbleInput = () => {
    lastInteractionRef.current = Date.now();
    if (sending) return;
    hiddenInputRef.current?.focus({ preventScroll: true });
  };

  const showAiBubble = awaitingFirstToken || Boolean(aiReply);
  const displayUserText = activeSentPrompt ?? draft;
  const isShowingPlaceholder = activeSentPrompt === null && draft.length === 0;
  const maxUserBubbleHeight = Math.max(
    60,
    Math.min(115, Math.floor((viewport.vvHeight - BOT_HEIGHT - 120) * 0.42))
  );
  const maxAiBubbleHeight = Math.max(
    84,
    Math.min(175, viewport.vvHeight - BOT_HEIGHT - maxUserBubbleHeight - 64)
  );

  return (
    <>
      {/* Minimal Floating Direct-Type Bubbles (User Top, AI Below, Side-Aware & Smoothly Following Bot) */}
      <AnimatePresence>
        {bubbleOpen && (
          <motion.section
            key="blizz-floating-bubbles"
            role="dialog"
            aria-label="Mazungumzo na Blizz"
            style={{
              position: 'fixed',
              left: 0,
              top: 0,
              width: bubbleMaxWidth,
              x: smoothBubbleLeft,
              y: smoothBubbleAnchorY,
              zIndex: 55,
            }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.08 : 0.18, ease: BUBBLE_EASE }}
            className="pointer-events-none"
          >
            {/* Visually hidden textarea (16px font prevents iOS Safari zoom; enterKeyHint="send" triggers mobile Send key) */}
            <textarea
              ref={hiddenInputRef}
              value={draft}
              onChange={(e) => {
                if (sending) return;
                lastInteractionRef.current = Date.now();
                setDraft(e.target.value.slice(0, 1000));
              }}
              onFocus={() => setIsInputFocused(true)}
              onBlur={() => setIsInputFocused(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage(draft);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setBubbleOpen(false);
                }
              }}
              enterKeyHint="send"
              inputMode="text"
              autoComplete="off"
              aria-label="Andika ujumbe kwa Blizz"
              style={{ fontSize: '16px' }}
              className="fixed left-0 top-0 w-px h-px opacity-0 pointer-events-none resize-none overflow-hidden"
            />

            <motion.div
              style={{ y: bubbleShiftY }}
              initial={prefersReducedMotion ? undefined : { scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={prefersReducedMotion ? undefined : { scale: 0.92, opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.08 : 0.2, ease: BUBBLE_EASE }}
              className={`flex flex-col gap-2.5 ${
                isBotOnLeft ? 'items-start' : 'items-end'
              }`}
            >
              {/* 1. USER BUBBLE (TOP): Click & Type Directly Inside with Live Typewriter + Blinking Cursor */}
              <motion.div
                ref={userScrollRef}
                role="textbox"
                tabIndex={0}
                aria-label="Bonyeza kuandika ujumbe"
                onClick={focusUserBubbleInput}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    focusUserBubbleInput();
                  }
                }}
                style={{ maxHeight: maxUserBubbleHeight }}
                animate={
                  prefersReducedMotion
                    ? undefined
                    : { y: [0, -5, 0] }
                }
                transition={
                  prefersReducedMotion
                    ? undefined
                    : { duration: 3.1, repeat: Infinity, ease: 'easeInOut' }
                }
                className={`pointer-events-auto cursor-text w-fit max-w-full min-w-[144px] min-h-[44px] overflow-y-auto no-scrollbar overscroll-contain px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap break-words backdrop-blur-xl transition-colors duration-150 ${
                  isBotOnLeft
                    ? 'rounded-[18px_18px_18px_4px]'
                    : 'rounded-[18px_18px_4px_18px]'
                } ${
                  activeSentPrompt !== null
                    ? 'bg-[#0284C7]/95 text-white font-medium border border-sky-300/45 shadow-[0_12px_30px_rgba(0,0,0,0.45)]'
                    : isInputFocused
                      ? 'bg-[#0C4A6E]/95 text-sky-50 border border-sky-300/70 shadow-[0_12px_32px_rgba(14,165,233,0.3)]'
                      : 'bg-[#0F172A]/92 text-sky-50 border border-sky-400/40 shadow-[0_12px_30px_rgba(0,0,0,0.5)]'
                }`}
              >
                {isShowingPlaceholder ? (
                  <span className="inline-flex items-center text-sky-200/75 select-none">
                    {!prefersReducedMotion && (
                      <motion.span
                        aria-hidden="true"
                        animate={{ opacity: [1, 0, 1] }}
                        transition={{ duration: 0.85, repeat: Infinity, ease: 'linear' }}
                        className="inline-block w-[2px] h-[15px] bg-sky-300 mr-1 rounded-full shrink-0"
                      />
                    )}
                    <span>Andika hapa...</span>
                  </span>
                ) : (
                  <span className="inline">
                    <span>{displayUserText}</span>
                    {activeSentPrompt === null && !prefersReducedMotion && (
                      <motion.span
                        aria-hidden="true"
                        animate={{ opacity: [1, 0, 1] }}
                        transition={{ duration: 0.8, repeat: Infinity, ease: 'linear' }}
                        className="inline-block w-[2px] h-[15px] bg-sky-300 align-middle ml-0.5 rounded-full"
                      />
                    )}
                  </span>
                )}
              </motion.div>

              {/* 2. AI RESPONSE BUBBLE (BELOW USER BUBBLE): 3-Dot Loading -> Scrollable Live Reply */}
              <AnimatePresence>
                {showAiBubble && (
                  <motion.div
                    key="blizz-ai-floating-bubble"
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: -6, scale: 0.92 }
                    }
                    animate={
                      prefersReducedMotion
                        ? { opacity: 1 }
                        : {
                            opacity: 1,
                            scale: 1,
                            y: [0, -5, 0],
                          }
                    }
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: -4, scale: 0.94 }
                    }
                    transition={
                      prefersReducedMotion
                        ? { duration: 0.1 }
                        : {
                            opacity: { duration: 0.18, ease: BUBBLE_EASE },
                            scale: { duration: 0.2, ease: BUBBLE_EASE },
                            y: {
                              duration: 3.4,
                              delay: 0.45,
                              repeat: Infinity,
                              ease: 'easeInOut',
                            },
                          }
                    }
                    className={`pointer-events-auto w-fit max-w-full shadow-[0_14px_34px_rgba(0,0,0,0.48)] ${
                      isBotOnLeft
                        ? 'rounded-[18px_18px_18px_4px]'
                        : 'rounded-[18px_18px_4px_18px]'
                    } ${
                      aiError
                        ? 'bg-[#FEF2F2] text-[#991B1B] border border-red-300'
                        : 'bg-white text-[#0F172A] border border-sky-200/90'
                    }`}
                  >
                    {awaitingFirstToken ? (
                      <div
                        aria-label="Blizz anafikiria"
                        className="px-4 py-3 flex items-center gap-1.5"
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
                    ) : (
                      <div
                        ref={aiScrollRef}
                        style={{ maxHeight: maxAiBubbleHeight }}
                        className="px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap break-words overflow-y-auto no-scrollbar overscroll-contain"
                      >
                        {aiReply}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Free-Body Transparent Floating, Multi-Reaction, Autonomous Animated Robot */}
      <motion.div
        role="button"
        tabIndex={0}
        aria-label={bubbleOpen ? 'Funga ujumbe wa Blizz' : 'Fungua ujumbe wa Blizz'}
        aria-expanded={bubbleOpen}
        title="Blizz (Gusa, gusa mara nyingi, au buruta popote)"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishDrag(e, false)}
        onPointerCancel={(e) => finishDrag(e, true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            lastInteractionRef.current = Date.now();
            setBubbleOpen((prev) => !prev);
          }
        }}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: BOT_WIDTH,
          height: BOT_HEIGHT,
          x: mvX,
          y: mvY,
          rotate: mvTilt,
          zIndex: 56,
          touchAction: 'none',
        }}
        whileHover={prefersReducedMotion ? undefined : { scale: 1.09, y: -3 }}
        className={`select-none outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-2xl ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        {/* Multi-click Reaction Callout */}
        <AnimatePresence>
          {reactionBadge && (
            <motion.div
              key={reactionBadge}
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.7 }}
              animate={{ opacity: 1, y: -10, scale: 1 }}
              exit={{ opacity: 0, y: -18, scale: 0.85 }}
              transition={{ duration: 0.22, ease: BUBBLE_EASE }}
              className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-white text-[#0F172A] text-[11px] font-bold whitespace-nowrap shadow-[0_8px_20px_rgba(0,0,0,0.45)] border border-sky-200 z-10"
            >
              {reactionBadge}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Subtle floor/hover ambient shadow underneath the free-body feet */}
        {!prefersReducedMotion && (
          <motion.span
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-1 left-1/2 -translate-x-1/2 w-10 h-2.5 rounded-full bg-sky-400/25 blur-sm"
            animate={
              awaitingFirstToken
                ? { scaleX: [0.85, 1.35, 0.85], opacity: [0.45, 0.9, 0.45] }
                : { scaleX: [0.8, 1.15, 0.8], opacity: [0.25, 0.5, 0.25] }
            }
            transition={{ duration: awaitingFirstToken ? 0.9 : 2.6, repeat: Infinity, ease: 'easeInOut' }}
          />
        )}

        {/* Bounce + Autonomous Dance + Continuous Idle Float Layers */}
        <motion.div
          animate={bounceControls}
          className="w-full h-full flex items-center justify-center"
        >
          <motion.div
            animate={danceControls}
            className="w-full h-full flex items-center justify-center"
          >
            <motion.div
              animate={
                prefersReducedMotion
                  ? undefined
                  : isDragging
                    ? { scale: 1.1, y: -4, rotate: 0 }
                    : awaitingFirstToken
                      ? {
                          y: [0, -10, 0, -6, 0],
                          rotate: [-9, 9, -7, 7, 0],
                          scale: [1, 1.07, 0.97, 1.05, 1],
                        }
                      : sending
                        ? {
                            y: [0, -7, 0],
                            rotate: [-4, 4, -2, 0],
                            scale: [1, 1.05, 1],
                          }
                        : {
                            y: [0, -8, 1, -6, 0],
                            x: [0, 3, -2, 2.5, 0],
                            rotate: [0, -6, 4, -3, 5, 0],
                            scale: [1, 1.04, 0.98, 1.03, 1],
                          }
              }
              transition={
                isDragging
                  ? { type: 'spring', stiffness: 420, damping: 24 }
                  : awaitingFirstToken
                    ? { duration: 1.0, repeat: Infinity, ease: 'easeInOut' }
                    : sending
                      ? { duration: 0.85, repeat: Infinity, ease: 'easeInOut' }
                      : { duration: 3.8, repeat: Infinity, ease: 'easeInOut' }
              }
              className="w-full h-full flex items-center justify-center"
            >
              <FreeBodyRobotVisual
                isThinking={awaitingFirstToken}
                isResponding={sending && !awaitingFirstToken}
              />
            </motion.div>
          </motion.div>
        </motion.div>
      </motion.div>
    </>
  );
}
