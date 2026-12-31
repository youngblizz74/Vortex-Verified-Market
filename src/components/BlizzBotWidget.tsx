import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useAnimationControls,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from 'framer-motion';
import { MessageSquarePlus, RotateCcw } from 'lucide-react';
import type { AppEntry } from '../types/marketplace';
import { usePreferences } from '../contexts/PreferencesContext';
import { formatAppDisplayPrice, getAppPricing } from '../lib/rewards';
import {
  ArticulatedBlizzBot,
  detectBotEmotion,
  type BotEmotion,
} from './blizz/ArticulatedBlizzBot';

interface BlizzHistoryItem {
  role: 'user' | 'model';
  text: string;
}

interface ChatTurn {
  id: string;
  userText: string;
  aiText: string;
  status: 'thinking' | 'streaming' | 'done' | 'error';
}

interface BlizzBotWidgetProps {
  apps: AppEntry[];
  currentView: string;
  userName?: string;
  hidden?: boolean;
}

type RoamMove =
  | 'roamLeftRight'
  | 'hopBounce'
  | 'twirlRight'
  | 'twirlLeft'
  | 'sideGlide'
  | 'happySquish'
  | 'gentleWander';

const ROAM_MOVES: RoamMove[] = [
  'roamLeftRight',
  'hopBounce',
  'twirlRight',
  'twirlLeft',
  'sideGlide',
  'happySquish',
  'gentleWander',
];

function createShuffledRoamDeck(lastMove?: RoamMove): RoamMove[] {
  const arr = [...ROAM_MOVES];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (lastMove && arr[0] === lastMove && arr.length > 1) {
    const swapIdx = 1 + Math.floor(Math.random() * (arr.length - 1));
    [arr[0], arr[swapIdx]] = [arr[swapIdx], arr[0]];
  }
  return arr;
}

const BOT_WIDTH = 66;
const BOT_HEIGHT = 104;
const EDGE_PAD = 10;
const BUBBLE_GAP = 14;
const BUBBLE_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
const BUBBLE_SPRING = { stiffness: 310, damping: 28, mass: 0.68 };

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

export function BlizzBotWidget({
  apps,
  currentView,
  userName,
  hidden = false,
}: BlizzBotWidgetProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const { currency, currencyInfo, formatPrice } = usePreferences();

  const [bubbleOpen, setBubbleOpen] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [typingPulse, setTypingPulse] = useState(0);
  const [speakingHold, setSpeakingHold] = useState(false);
  const [botEmotion, setBotEmotion] = useState<BotEmotion>('neutral');
  const [isDragging, setIsDragging] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [reactionBadge, setReactionBadge] = useState<string | null>(null);
  const [viewport, setViewport] = useState(getViewportMetrics);
  const [isBotOnLeft, setIsBotOnLeft] = useState(false);
  const [hasTopFade, setHasTopFade] = useState(false);

  const initialMetrics = useMemo(() => getViewportMetrics(), []);
  const initX = Math.max(EDGE_PAD, initialMetrics.layoutWidth - BOT_WIDTH - 16);
  const initY = Math.max(EDGE_PAD, initialMetrics.layoutHeight - BOT_HEIGHT - 86);
  const mvX = useMotionValue(initX);
  const mvY = useMotionValue(initY);
  const mvTilt = useMotionValue(0);

  const initBubbleWidth = Math.min(272, Math.max(204, initialMetrics.layoutWidth - 32));
  const rawBubbleLeft = useMotionValue(
    clamp(
      initX + BOT_WIDTH - initBubbleWidth,
      12,
      Math.max(12, initialMetrics.layoutWidth - initBubbleWidth - 12)
    )
  );
  const initFlipBelow = initY < 230;
  const rawBubbleAnchorY = useMotionValue(
    initFlipBelow ? initY + BOT_HEIGHT + BUBBLE_GAP : initY - BUBBLE_GAP
  );
  const bubbleShiftY = useMotionValue(initFlipBelow ? '0%' : '-100%');
  const mvStageMaxHeight = useMotionValue(
    Math.min(
      350,
      Math.max(
        84,
        initFlipBelow
          ? initialMetrics.vvHeight - (initY + BOT_HEIGHT + BUBBLE_GAP) - EDGE_PAD
          : initY - BUBBLE_GAP - EDGE_PAD
      )
    )
  );

  const smoothBubbleLeft = useSpring(rawBubbleLeft, BUBBLE_SPRING);
  const smoothBubbleAnchorY = useSpring(rawBubbleAnchorY, BUBBLE_SPRING);

  const bounceControls = useAnimationControls();
  const danceControls = useAnimationControls();

  const hiddenInputRef = useRef<HTMLTextAreaElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const userComposerScrollRef = useRef<HTMLDivElement>(null);
  const activeRequestRef = useRef<AbortController | null>(null);
  const rafPhysicsRef = useRef<number | null>(null);
  const velocityRef = useRef({ vx: 0, vy: 0 });
  const lastBouncePulseRef = useRef<number>(0);
  const lastInteractionRef = useRef<number>(Date.now());
  const speakingTimerRef = useRef<number | null>(null);
  const emotionResetTimerRef = useRef<number | null>(null);
  const shiftHeldRef = useRef(false);
  const userScrolledUpRef = useRef(false);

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
  const turnsRef = useRef(turns);
  turnsRef.current = turns;

  const isBusy = turns.some((t) => t.status === 'thinking' || t.status === 'streaming');
  const isThinking = turns.some((t) => t.status === 'thinking');
  const isStreaming = turns.some((t) => t.status === 'streaming');
  const isBusyRef = useRef(isBusy);
  isBusyRef.current = isBusy;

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
          ? 1 - 0.24 * intensity
          : 1 + 0.18 * intensity;
      const sy =
        edge === 'top' || edge === 'bottom'
          ? 1 - 0.22 * intensity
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
        scaleY: [1, sy, 0.93, 1.05, 1],
        rotate: [0, kickRotate, -kickRotate * 0.4, 0],
        transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] },
      });
    },
    [bounceControls, prefersReducedMotion]
  );

  const stopPhysics = useCallback(() => {
    if (rafPhysicsRef.current !== null) {
      window.cancelAnimationFrame(rafPhysicsRef.current);
      rafPhysicsRef.current = null;
    }
    velocityRef.current.vx = 0;
    velocityRef.current.vy = 0;
  }, []);

  const launchPhysics = useCallback(
    (initialVx: number, initialVy: number, frictionBase = 0.958) => {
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

        velocityRef.current.vx = vx;
        velocityRef.current.vy = vy;
        mvX.set(nx);
        mvY.set(ny);
        mvTilt.set(clamp(vx * 0.9, -16, 16));

        if (Math.hypot(vx, vy) > 0.25) {
          rafPhysicsRef.current = window.requestAnimationFrame(step);
        } else {
          rafPhysicsRef.current = null;
          velocityRef.current.vx = 0;
          velocityRef.current.vy = 0;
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
        setBotEmotion('happy');
        void danceControls.start({
          rotate: [0, 360],
          y: [0, -24, 0],
          scaleX: [1, 1.14, 0.92, 1.04, 1],
          scaleY: [1, 0.9, 1.14, 0.96, 1],
          transition: { duration: 0.65, ease: [0.22, 1, 0.36, 1] },
        });
      } else if (tapCount === 3) {
        showReaction('Wheee! 🤸');
        setBotEmotion('surprised');
        void danceControls.start({
          rotate: [0, -20, -380, -360],
          x: [0, -12, 12, -6, 6, 0],
          y: [0, -32, -8, -16, 0],
          scale: [1, 1.15, 0.95, 1.08, 1],
          transition: { duration: 0.85, ease: [0.16, 1, 0.3, 1] },
        });
      } else if (tapCount === 4) {
        showReaction('Haha acha! 😆');
        setBotEmotion('happy');
        void danceControls.start({
          rotate: [0, -22, 22, -20, 20, -12, 12, 0],
          x: [0, -10, 10, -8, 8, -4, 4, 0],
          y: [0, -14, -2, -12, 0, -6, 0],
          scaleX: [1, 1.16, 0.88, 1.12, 0.94, 1],
          scaleY: [1, 0.88, 1.14, 0.92, 1.06, 1],
          transition: { duration: 0.85, ease: 'easeInOut' },
        });
      } else {
        showReaction('Zooooom! 🚀', 1350);
        setBotEmotion('surprised');
        const dirX = Math.random() > 0.5 ? 1 : -1;
        const dirY = Math.random() > 0.5 ? 1 : -1;
        launchPhysics(
          dirX * (15 + Math.random() * 10),
          dirY * (14 + Math.random() * 9),
          0.972
        );
        void danceControls.start({
          rotate: [0, dirX * 720],
          scale: [1, 1.18, 0.94, 1.08, 1],
          transition: { duration: 1.05, ease: [0.22, 1, 0.36, 1] },
        });
      }
    },
    [danceControls, launchPhysics, prefersReducedMotion, showReaction]
  );

  const syncBubbleAnchors = useCallback(
    (bx: number, by: number, metrics = viewportRef.current) => {
      const bw = Math.min(272, Math.max(204, metrics.layoutWidth - 32));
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
      const shouldFlipBelow = spaceAbove < 215 && spaceBelow > spaceAbove;

      if (shouldFlipBelow) {
        rawBubbleAnchorY.set(by + BOT_HEIGHT + BUBBLE_GAP);
        bubbleShiftY.set('0%');
        mvStageMaxHeight.set(
          Math.min(
            350,
            Math.max(84, metrics.vvHeight - (by + BOT_HEIGHT + BUBBLE_GAP) - EDGE_PAD)
          )
        );
      } else {
        rawBubbleAnchorY.set(by - BUBBLE_GAP);
        bubbleShiftY.set('-100%');
        mvStageMaxHeight.set(
          Math.min(350, Math.max(84, by - BUBBLE_GAP - EDGE_PAD))
        );
      }
    },
    [bubbleShiftY, mvStageMaxHeight, rawBubbleAnchorY, rawBubbleLeft]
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

  const bubbleMaxWidth = Math.min(272, Math.max(204, viewport.layoutWidth - 32));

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

  // Shuffled Non-Repeating Autonomous Roaming & Movement Engine
  useEffect(() => {
    if (prefersReducedMotion || hidden) return;

    let roamDeck = createShuffledRoamDeck();
    let lastRoamMove: RoamMove | undefined;

    const performAutonomousMove = () => {
      if (bubbleOpenRef.current || isDraggingRef.current || isBusyRef.current) return;
      if (document.visibilityState === 'hidden') return;
      const idleMs = Date.now() - lastInteractionRef.current;
      if (idleMs < 4600) return;

      if (roamDeck.length === 0) {
        roamDeck = createShuffledRoamDeck(lastRoamMove);
      }
      const pick = roamDeck.shift() || 'roamLeftRight';
      lastRoamMove = pick;

      if (pick === 'roamLeftRight') {
        const bounds = computeBounds(viewportRef.current);
        const curX = mvX.get();
        const curY = mvY.get();
        const goLeft = curX > bounds.layoutWidth * 0.5 ? -1 : 1;
        const goUp = curY > bounds.layoutHeight * 0.5 ? -1 : 1;
        launchPhysics(
          goLeft * (4.5 + Math.random() * 4.5),
          goUp * (2.5 + Math.random() * 3.5),
          0.968
        );
      } else if (pick === 'hopBounce') {
        void danceControls.start({
          y: [0, -20, 0, -12, 0],
          scaleX: [1, 0.94, 1.1, 0.95, 1.06, 1],
          scaleY: [1, 1.08, 0.88, 1.06, 0.94, 1],
          transition: { duration: 1.05, ease: [0.22, 1, 0.36, 1] },
        });
      } else if (pick === 'twirlRight') {
        void danceControls.start({
          rotate: [0, 360],
          y: [0, -16, 0],
          transition: { duration: 0.85, ease: [0.16, 1, 0.3, 1] },
        });
      } else if (pick === 'twirlLeft') {
        void danceControls.start({
          rotate: [0, -360],
          y: [0, -18, 0],
          transition: { duration: 0.85, ease: [0.22, 1, 0.36, 1] },
        });
      } else if (pick === 'sideGlide') {
        const bounds = computeBounds(viewportRef.current);
        const dir = mvX.get() > bounds.layoutWidth * 0.5 ? -1 : 1;
        launchPhysics(dir * (6 + Math.random() * 4), -1.5, 0.962);
      } else if (pick === 'happySquish') {
        void danceControls.start({
          scaleX: [1, 1.14, 0.9, 1.08, 1],
          scaleY: [1, 0.88, 1.12, 0.94, 1],
          y: [0, 3, -12, 0],
          transition: { duration: 0.9, ease: [0.22, 1, 0.36, 1] },
        });
      } else {
        const bounds = computeBounds(viewportRef.current);
        const dirX = mvX.get() > bounds.layoutWidth * 0.5 ? -1 : 1;
        const dirY = mvY.get() > bounds.effectiveBottomLimit * 0.55 ? -1 : 1;
        launchPhysics(dirX * 3.8, dirY * 3.4, 0.97);
      }
    };

    const interval = window.setInterval(performAutonomousMove, 3800);
    return () => window.clearInterval(interval);
  }, [danceControls, hidden, launchPhysics, mvX, mvY, prefersReducedMotion]);

  const scheduleEmotionFade = useCallback((emotion: BotEmotion) => {
    if (emotionResetTimerRef.current !== null) {
      window.clearTimeout(emotionResetTimerRef.current);
    }
    setBotEmotion(emotion);
    emotionResetTimerRef.current = window.setTimeout(() => {
      emotionResetTimerRef.current = null;
      setBotEmotion('neutral');
    }, 5200);
  }, []);

  const updateScrollMask = useCallback(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    userScrolledUpRef.current = distFromBottom > 28;
    const shouldFadeTop = el.scrollTop > 4 && el.scrollHeight > el.clientHeight + 6;
    setHasTopFade((prev) => (prev === shouldFadeTop ? prev : shouldFadeTop));
  }, []);

  const scrollToBottomIfFollowing = useCallback((force = false) => {
    const el = chatScrollRef.current;
    if (!el) return;
    if (!force && userScrolledUpRef.current) return;
    el.scrollTop = el.scrollHeight;
    const shouldFadeTop = el.scrollTop > 4 && el.scrollHeight > el.clientHeight + 6;
    setHasTopFade((prev) => (prev === shouldFadeTop ? prev : shouldFadeTop));
  }, []);

  const executePromptForTurn = useCallback(
    async (turnId: string, clean: string, historyPayload: BlizzHistoryItem[]) => {
      lastInteractionRef.current = Date.now();
      activeRequestRef.current?.abort();
      const controller = new AbortController();
      activeRequestRef.current = controller;

      if (speakingTimerRef.current !== null) {
        window.clearTimeout(speakingTimerRef.current);
        speakingTimerRef.current = null;
      }
      setSpeakingHold(false);
      setBotEmotion('neutral');

      let accumulated = '';
      let started = false;

      const appendBotText = (chunk: string) => {
        if (!chunk) return;
        accumulated += chunk;
        if (!started) {
          started = true;
          if (!prefersReducedMotion) {
            void bounceControls.start({
              y: [0, -8, 0],
              scale: [1, 1.07, 1],
              transition: { duration: 0.3, ease: BUBBLE_EASE },
            });
          }
        }
        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId
              ? { ...t, aiText: accumulated, status: 'streaming' }
              : t
          )
        );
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
                    ? formatAppDisplayPrice(a, currency, formatPrice, {
                        overrideUsd: pricing.priceUsd,
                      })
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
                payload = JSON.parse(jsonText) as {
                  delta?: string;
                  done?: boolean;
                  error?: string;
                };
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
          const data = (await res.json().catch(() => ({}))) as {
            reply?: string;
            error?: string;
          };
          if (!res.ok || !data.reply) {
            throw new Error(
              data.error || 'Imeshindwa kupata jibu kutoka kwa Blizz.'
            );
          }
          appendBotText(data.reply);
        }

        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId
              ? { ...t, aiText: accumulated, status: 'done' }
              : t
          )
        );
        // Keep speaking mouth/hands moving briefly after fast replies, then show detected emotion
        setSpeakingHold(true);
        speakingTimerRef.current = window.setTimeout(() => {
          speakingTimerRef.current = null;
          setSpeakingHold(false);
        }, 1250);
        scheduleEmotionFade(detectBotEmotion(accumulated, false));
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        const errText =
          err instanceof Error
            ? err.message
            : 'Kuna hitilafu kidogo. Tafadhali jaribu tena.';
        setSpeakingHold(false);
        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId ? { ...t, aiText: errText, status: 'error' } : t
          )
        );
        scheduleEmotionFade('sad');
      } finally {
        if (activeRequestRef.current === controller) {
          activeRequestRef.current = null;
        }
        window.setTimeout(() => {
          hiddenInputRef.current?.focus({ preventScroll: true });
        }, 70);
      }
    },
    [
      apps,
      bounceControls,
      currency,
      currencyInfo.name,
      currencyInfo.rateFromUsd,
      currencyInfo.symbol,
      currentView,
      formatPrice,
      prefersReducedMotion,
      scheduleEmotionFade,
      userName,
    ]
  );

  const sendMessage = useCallback(
    (textToSend: string) => {
      const clean = textToSend.trim();
      if (!clean || isBusyRef.current) return;
      isBusyRef.current = true;

      const historyPayload: BlizzHistoryItem[] = [];
      for (const t of turnsRef.current.slice(-4)) {
        if (t.status === 'done' && t.aiText) {
          historyPayload.push({ role: 'user', text: t.userText });
          historyPayload.push({ role: 'model', text: t.aiText });
        }
      }

      const turnId = `turn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      userScrolledUpRef.current = false;
      setDraft('');
      setTurns((prev) => [
        ...prev,
        { id: turnId, userText: clean, aiText: '', status: 'thinking' },
      ]);
      void executePromptForTurn(turnId, clean, historyPayload);
    },
    [executePromptForTurn]
  );

  const retryTurn = useCallback(
    (turnId: string) => {
      if (isBusyRef.current) return;
      const targetIndex = turnsRef.current.findIndex((t) => t.id === turnId);
      if (targetIndex === -1) return;
      const targetTurn = turnsRef.current[targetIndex];
      isBusyRef.current = true;

      const historyPayload: BlizzHistoryItem[] = [];
      for (const t of turnsRef.current.slice(Math.max(0, targetIndex - 4), targetIndex)) {
        if (t.status === 'done' && t.aiText) {
          historyPayload.push({ role: 'user', text: t.userText });
          historyPayload.push({ role: 'model', text: t.aiText });
        }
      }

      userScrolledUpRef.current = false;
      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId ? { ...t, aiText: '', status: 'thinking' } : t
        )
      );
      void executePromptForTurn(turnId, targetTurn.userText, historyPayload);
    },
    [executePromptForTurn]
  );

  const startNewChat = useCallback(() => {
    lastInteractionRef.current = Date.now();
    activeRequestRef.current?.abort();
    activeRequestRef.current = null;
    if (speakingTimerRef.current !== null) {
      window.clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    if (emotionResetTimerRef.current !== null) {
      window.clearTimeout(emotionResetTimerRef.current);
      emotionResetTimerRef.current = null;
    }
    isBusyRef.current = false;
    userScrolledUpRef.current = false;
    setHasTopFade(false);
    setSpeakingHold(false);
    setBotEmotion('happy');
    setTurns([]);
    setDraft('');
    showReaction('Chat mpya! ✨', 1000);
    if (!prefersReducedMotion) {
      void bounceControls.start({
        scaleX: [1, 1.14, 0.92, 1.04, 1],
        scaleY: [1, 0.88, 1.12, 0.96, 1],
        y: [0, -10, 0],
        transition: { duration: 0.42, ease: BUBBLE_EASE },
      });
    }
    emotionResetTimerRef.current = window.setTimeout(() => {
      emotionResetTimerRef.current = null;
      setBotEmotion('neutral');
    }, 1600);
    window.setTimeout(() => {
      hiddenInputRef.current?.focus({ preventScroll: true });
    }, 60);
  }, [bounceControls, prefersReducedMotion, showReaction]);

  // Desktop: type anywhere immediately when chat bubbles are open
  useEffect(() => {
    if (!bubbleOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftHeldRef.current = true;
      if (e.key === 'Escape') {
        setBubbleOpen(false);
        return;
      }
      if (isBusyRef.current) return;
      const target = e.target as HTMLElement | null;
      const isOtherEditable =
        target &&
        target !== hiddenInputRef.current &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isOtherEditable) return;

      if (document.activeElement !== hiddenInputRef.current) {
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          lastInteractionRef.current = Date.now();
          hiddenInputRef.current?.focus({ preventScroll: true });
          setTypingPulse((n) => n + 1);
          setDraft((prev) => (prev.length < 1000 ? prev + e.key : prev));
        } else if (e.key === 'Backspace') {
          e.preventDefault();
          lastInteractionRef.current = Date.now();
          hiddenInputRef.current?.focus({ preventScroll: true });
          setTypingPulse((n) => n + 1);
          setDraft((prev) => prev.slice(0, -1));
        } else if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          setDraft((current) => {
            if (current.trim()) {
              window.setTimeout(() => sendMessage(current), 0);
            }
            return current;
          });
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftHeldRef.current = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [bubbleOpen, sendMessage]);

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
      if (speakingTimerRef.current !== null) {
        window.clearTimeout(speakingTimerRef.current);
      }
      if (emotionResetTimerRef.current !== null) {
        window.clearTimeout(emotionResetTimerRef.current);
      }
    };
  }, [stopPhysics]);

  // Respect user scroll position (B.4): only scroll to bottom if user is already at bottom
  useEffect(() => {
    if (!bubbleOpen) return;
    scrollToBottomIfFollowing(false);
  }, [turns, draft, bubbleOpen, scrollToBottomIfFollowing]);

  useEffect(() => {
    if (userComposerScrollRef.current) {
      userComposerScrollRef.current.scrollTop = userComposerScrollRef.current.scrollHeight;
    }
  }, [draft]);

  if (hidden) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    lastInteractionRef.current = Date.now();
    stopPhysics();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors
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
      const instantVy = ((e.clientY - prevSample.y) / dt) * 16.667;
      velocityRef.current.vx = instantVx;
      velocityRef.current.vy = instantVy;
      mvTilt.set(clamp(instantVx * 0.75, -16, 16));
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
      velocityRef.current.vx = 0;
      velocityRef.current.vy = 0;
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
              scaleX: [1, 1.12, 0.93, 1.04, 1],
              scaleY: [1, 0.88, 1.12, 0.96, 1],
              y: [0, -8, 0],
              transition: { duration: 0.36, ease: BUBBLE_EASE },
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
      velocityRef.current.vx = 0;
      velocityRef.current.vy = 0;
      mvTilt.set(0);
    }
  };

  const focusUserBubbleInput = () => {
    lastInteractionRef.current = Date.now();
    if (isBusy) return;
    hiddenInputRef.current?.focus({ preventScroll: true });
  };

  const isListening =
    bubbleOpen && (isInputFocused || draft.length > 0) && !isBusy;
  const isResponding = isStreaming || speakingHold;

  return (
    <>
      {/* Floating Side-Aware Chat Stack (User Top, AI Below, Top Gradient Fade, Free Scroll) */}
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
            {/* Invisible mobile-keyboard-compatible textarea (16px font prevents iOS zoom) */}
            <textarea
              ref={hiddenInputRef}
              value={draft}
              onChange={(e) => {
                if (isBusy) return;
                lastInteractionRef.current = Date.now();
                setTypingPulse((n) => n + 1);
                setDraft(e.target.value.slice(0, 1000));
              }}
              onFocus={() => setIsInputFocused(true)}
              onBlur={() => setIsInputFocused(false)}
              onBeforeInput={(e) => {
                const inputType = (e.nativeEvent as InputEvent | undefined)?.inputType;
                if (inputType === 'insertLineBreak' && !shiftHeldRef.current) {
                  e.preventDefault();
                  sendMessage(draft);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Shift') shiftHeldRef.current = true;
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage(draft);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setBubbleOpen(false);
                }
              }}
              onKeyUp={(e) => {
                if (e.key === 'Shift') shiftHeldRef.current = false;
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
              initial={prefersReducedMotion ? undefined : { scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={prefersReducedMotion ? undefined : { scale: 0.92, opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.08 : 0.2, ease: BUBBLE_EASE }}
            >
              {/* Scrollable Floating Bubble Column with Soft Top Gradient Mask (No Box Border) */}
              <motion.div
                ref={chatScrollRef}
                onScroll={updateScrollMask}
                style={{
                  maxHeight: mvStageMaxHeight,
                  ...(hasTopFade
                    ? {
                        maskImage:
                          'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.45) 16px, #000 42px, #000 100%)',
                        WebkitMaskImage:
                          'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.45) 16px, #000 42px, #000 100%)',
                      }
                    : {}),
                }}
                className={`pointer-events-auto overflow-y-auto no-scrollbar overscroll-contain pt-2 pb-1 flex flex-col gap-2.5 ${
                  isBotOnLeft ? 'items-start' : 'items-end'
                }`}
              >
                {/* Past & Active Conversation Turns (User Bubble TOP -> AI Bubble BELOW) */}
                {turns.map((turn) => (
                  <div
                    key={turn.id}
                    className={`w-full flex flex-col gap-2 ${
                      isBotOnLeft ? 'items-start' : 'items-end'
                    }`}
                  >
                    {/* User Message Bubble (TOP) */}
                    <motion.div
                      initial={prefersReducedMotion ? undefined : { opacity: 0, y: 6, scale: 0.96 }}
                      animate={
                        prefersReducedMotion
                          ? undefined
                          : { opacity: 1, scale: 1, y: [0, -4, 0] }
                      }
                      transition={
                        prefersReducedMotion
                          ? { duration: 0.1 }
                          : {
                              opacity: { duration: 0.18, ease: BUBBLE_EASE },
                              scale: { duration: 0.18, ease: BUBBLE_EASE },
                              y: { duration: 3.2, repeat: Infinity, ease: 'easeInOut' },
                            }
                      }
                      className={`w-fit max-w-full px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap break-words bg-[#0284C7]/95 text-white font-medium border border-sky-300/45 shadow-[0_12px_28px_rgba(0,0,0,0.45)] ${
                        isBotOnLeft
                          ? 'rounded-[18px_18px_18px_4px]'
                          : 'rounded-[18px_18px_4px_18px]'
                      }`}
                    >
                      {turn.userText}
                    </motion.div>

                    {/* AI Bubble (BELOW User Bubble) */}
                    <motion.div
                      initial={prefersReducedMotion ? undefined : { opacity: 0, y: 4, scale: 0.95 }}
                      animate={
                        prefersReducedMotion
                          ? { opacity: 1 }
                          : { opacity: 1, scale: 1, y: [0, -4, 0] }
                      }
                      transition={
                        prefersReducedMotion
                          ? { duration: 0.1 }
                          : {
                              opacity: { duration: 0.18, ease: BUBBLE_EASE },
                              scale: { duration: 0.18, ease: BUBBLE_EASE },
                              y: {
                                duration: 3.4,
                                delay: 0.35,
                                repeat: Infinity,
                                ease: 'easeInOut',
                              },
                            }
                      }
                      className={`w-fit max-w-full shadow-[0_14px_32px_rgba(0,0,0,0.48)] ${
                        isBotOnLeft
                          ? 'rounded-[18px_18px_18px_4px]'
                          : 'rounded-[18px_18px_4px_18px]'
                      } ${
                        turn.status === 'error'
                          ? 'bg-[#FEF2F2] text-[#991B1B] border border-red-300'
                          : 'bg-white text-[#0F172A] border border-sky-200/90'
                      }`}
                    >
                      {turn.status === 'thinking' ? (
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
                      ) : turn.status === 'error' ? (
                        <div className="px-3.5 py-2.5 space-y-2">
                          <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words">
                            {turn.aiText}
                          </p>
                          <button
                            type="button"
                            onClick={() => retryTurn(turn.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#991B1B] hover:bg-[#7F1D1D] text-white text-[11.5px] font-semibold transition-colors active:scale-95"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Jaribu tena</span>
                          </button>
                        </div>
                      ) : (
                        <div className="px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap break-words">
                          {turn.aiText}
                        </div>
                      )}
                    </motion.div>
                  </div>
                ))}

                {/* Active Direct-Type User Composer Bubble (appears when ready for new input) */}
                {!isBusy && (
                  <motion.div
                    ref={userComposerScrollRef}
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
                    animate={prefersReducedMotion ? undefined : { y: [0, -4, 0] }}
                    transition={
                      prefersReducedMotion
                        ? undefined
                        : { duration: 3.1, repeat: Infinity, ease: 'easeInOut' }
                    }
                    className={`cursor-text w-fit max-w-full min-w-[144px] min-h-[42px] max-h-[115px] overflow-y-auto no-scrollbar overscroll-contain px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap break-words backdrop-blur-xl transition-colors duration-150 ${
                      isBotOnLeft
                        ? 'rounded-[18px_18px_18px_4px]'
                        : 'rounded-[18px_18px_4px_18px]'
                    } ${
                      isInputFocused
                        ? 'bg-[#0C4A6E]/95 text-sky-50 border border-sky-300/75 shadow-[0_12px_30px_rgba(14,165,233,0.3)]'
                        : 'bg-[#0F172A]/92 text-sky-50 border border-sky-400/45 shadow-[0_12px_28px_rgba(0,0,0,0.48)]'
                    }`}
                  >
                    {draft.length === 0 ? (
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
                        <span>{draft.slice(0, -1)}</span>
                        <motion.span
                          key={draft.length}
                          initial={
                            prefersReducedMotion
                              ? undefined
                              : { opacity: 0.35, scale: 1.15 }
                          }
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ duration: 0.11, ease: 'easeOut' }}
                          className="inline-block whitespace-pre"
                        >
                          {draft.slice(-1)}
                        </motion.span>
                        {!prefersReducedMotion && (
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
                )}
              </motion.div>
            </motion.div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Articulated Multi-Part Free-Body Blizz Robot + Foot-Side New Chat Pulse Button */}
      <motion.div
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: BOT_WIDTH,
          height: BOT_HEIGHT,
          x: mvX,
          y: mvY,
          zIndex: 56,
        }}
        className="pointer-events-none select-none"
      >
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
            rotate: mvTilt,
            touchAction: 'none',
          }}
          whileHover={prefersReducedMotion ? undefined : { scale: 1.08, y: -3 }}
          className={`pointer-events-auto relative w-full h-full outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-2xl ${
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

          {/* Ambient Hover Shadow Beneath Boots */}
          {!prefersReducedMotion && (
            <motion.span
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-1 left-1/2 -translate-x-1/2 w-10 h-2.5 rounded-full bg-sky-400/25 blur-sm"
              animate={
                isThinking
                  ? { scaleX: [0.85, 1.35, 0.85], opacity: [0.45, 0.9, 0.45] }
                  : { scaleX: [0.8, 1.15, 0.8], opacity: [0.25, 0.5, 0.25] }
              }
              transition={{
                duration: isThinking ? 0.9 : 2.6,
                repeat: Infinity,
                ease: 'easeInOut',
              }}
            />
          )}

          {/* Physics Bounce + Multi-Click Dance Container Wrapping Articulated Robot */}
          <motion.div
            animate={bounceControls}
            className="w-full h-full flex items-center justify-center"
          >
            <motion.div
              animate={danceControls}
              className="w-full h-full flex items-center justify-center"
            >
              <ArticulatedBlizzBot
                width={BOT_WIDTH}
                height={BOT_HEIGHT}
                isListening={isListening}
                bubbleOnLeft={isBotOnLeft}
                typingPulse={typingPulse}
                isThinking={isThinking}
                isResponding={isResponding}
                isDragging={isDragging}
                velocityRef={velocityRef}
                emotion={botEmotion}
                reducedMotion={prefersReducedMotion}
              />
            </motion.div>
          </motion.div>
        </motion.div>

        {/* Animated Pulse New-Chat Button Beside Blizz's Feet When Chat Is Open */}
        <AnimatePresence>
          {bubbleOpen && (
            <motion.div
              key="blizz-new-chat-foot-btn"
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.55, x: isBotOnLeft ? -8 : 8 }
              }
              animate={{ opacity: 1, scale: 1, x: 0 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.6, x: isBotOnLeft ? -6 : 6 }
              }
              transition={{ duration: 0.22, ease: BUBBLE_EASE }}
              style={{ touchAction: 'manipulation' }}
              className={`pointer-events-auto absolute bottom-1 z-20 ${
                isBotOnLeft ? 'left-[calc(100%+4px)]' : 'right-[calc(100%+4px)]'
              }`}
            >
              <div className="relative flex items-center justify-center">
                {!prefersReducedMotion && (
                  <>
                    <motion.span
                      aria-hidden="true"
                      animate={{ scale: [1, 1.65, 1.85], opacity: [0.65, 0.2, 0] }}
                      transition={{ duration: 1.6, repeat: Infinity, ease: 'easeOut' }}
                      className="pointer-events-none absolute inset-0 rounded-full bg-sky-400/60"
                    />
                    <motion.span
                      aria-hidden="true"
                      animate={{ scale: [1, 1.45, 1.6], opacity: [0.55, 0.2, 0] }}
                      transition={{
                        duration: 1.6,
                        delay: 0.55,
                        repeat: Infinity,
                        ease: 'easeOut',
                      }}
                      className="pointer-events-none absolute inset-0 rounded-full border border-cyan-300/80"
                    />
                  </>
                )}
                <motion.button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    startNewChat();
                  }}
                  whileHover={prefersReducedMotion ? undefined : { scale: 1.12 }}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
                  animate={
                    prefersReducedMotion
                      ? undefined
                      : {
                          scale: [1, 1.07, 1],
                          boxShadow: [
                            '0 4px 14px rgba(14,165,233,0.45)',
                            '0 6px 22px rgba(56,189,248,0.8)',
                            '0 4px 14px rgba(14,165,233,0.45)',
                          ],
                        }
                  }
                  transition={
                    prefersReducedMotion
                      ? undefined
                      : { duration: 1.6, repeat: Infinity, ease: 'easeInOut' }
                  }
                  aria-label="Anza chat mpya"
                  title="Anza chat mpya"
                  className="relative flex items-center justify-center w-8 h-8 rounded-full bg-gradient-to-br from-sky-400 via-sky-500 to-cyan-500 text-slate-950 border border-sky-100/80 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                >
                  <MessageSquarePlus className="w-4 h-4" strokeWidth={2.3} />
                </motion.button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </>
  );
}
