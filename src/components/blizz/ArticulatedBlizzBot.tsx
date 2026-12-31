import { useEffect, useId, useRef } from 'react';

export type BotEmotion = 'neutral' | 'happy' | 'surprised' | 'sad';

export interface ArticulatedBlizzBotProps {
  width?: number;
  height?: number;
  isListening?: boolean;
  bubbleOnLeft?: boolean;
  typingPulse?: number;
  isThinking?: boolean;
  isResponding?: boolean;
  isDragging?: boolean;
  velocityRef?: { current: { vx: number; vy: number } };
  emotion?: BotEmotion;
  reducedMotion?: boolean;
}

type IdleMove =
  | 'breathe'
  | 'lookLeft'
  | 'lookRight'
  | 'lookSweep'
  | 'waveHello'
  | 'curiousTilt'
  | 'playfulBounce';

const IDLE_MOVES: IdleMove[] = [
  'breathe',
  'lookLeft',
  'lookRight',
  'lookSweep',
  'waveHello',
  'curiousTilt',
  'playfulBounce',
];

function createShuffledDeck(lastItem?: IdleMove): IdleMove[] {
  const arr = [...IDLE_MOVES];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (lastItem && arr[0] === lastItem && arr.length > 1) {
    const swapIdx = 1 + Math.floor(Math.random() * (arr.length - 1));
    [arr[0], arr[swapIdx]] = [arr[swapIdx], arr[0]];
  }
  return arr;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function detectBotEmotion(text: string | null | undefined, isError: boolean): BotEmotion {
  if (isError) return 'sad';
  const clean = (text || '').trim().toLowerCase();
  if (!clean) return 'neutral';

  if (
    /\b(samahani|pole|imeshindwa|tatizo|haiwezekani|haipo|hakuna|sorry|unfortunately|failed|error|unable)\b/.test(
      clean
    ) ||
    clean.includes('😔') ||
    clean.includes('😢')
  ) {
    return 'sad';
  }

  if (
    clean.includes('?!') ||
    clean.includes('! ') ||
    clean.endsWith('!') ||
    /\b(wow|ajabu|hongera|hatari|duuh|ooh|amazing|incredible|kweli|bila shaka)\b/.test(clean) ||
    clean.includes('😮') ||
    clean.includes('🤯')
  ) {
    return 'surprised';
  }

  if (
    /\b(karibu|asante|furaha|nzuri|vizuri|bora|sawa|mambo|habari|hello|great|happy|awesome|enjoy)\b/.test(
      clean
    ) ||
    clean.includes('😊') ||
    clean.includes('😄') ||
    clean.includes('✨') ||
    clean.includes('🎉')
  ) {
    return 'happy';
  }

  return 'happy';
}

interface BotPose {
  bodyY: number;
  bodyTilt: number;
  torsoY: number;
  headRotate: number;
  headY: number;
  lookX: number;
  lookY: number;
  eyeScaleY: number;
  eyeScaleX: number;
  mouthOpen: number;
  mouthMood: number; // -1 sad, 0 neutral/smile, +1 happy, +2 surprised
  leftArmRot: number;
  leftForearmRot: number;
  rightArmRot: number;
  rightForearmRot: number;
  leftLegRot: number;
  rightLegRot: number;
  ledOpacity: number;
  cheekOpacity: number;
  browLift: number;
  browTilt: number;
}

const DEFAULT_POSE: BotPose = {
  bodyY: 0,
  bodyTilt: 0,
  torsoY: 0,
  headRotate: 0,
  headY: 0,
  lookX: 0,
  lookY: 0,
  eyeScaleY: 1,
  eyeScaleX: 1,
  mouthOpen: 0,
  mouthMood: 0,
  leftArmRot: 4,
  leftForearmRot: 2,
  rightArmRot: -4,
  rightForearmRot: -2,
  leftLegRot: 0,
  rightLegRot: 0,
  ledOpacity: 0.9,
  cheekOpacity: 0.55,
  browLift: 0,
  browTilt: 0,
};

export function ArticulatedBlizzBot({
  width = 68,
  height = 104,
  isListening = false,
  bubbleOnLeft = false,
  typingPulse = 0,
  isThinking = false,
  isResponding = false,
  isDragging = false,
  velocityRef,
  emotion = 'neutral',
  reducedMotion = false,
}: ArticulatedBlizzBotProps) {
  const uid = useId().replace(/:/g, '');

  const stateRef = useRef({
    isListening,
    bubbleOnLeft,
    typingPulse,
    isThinking,
    isResponding,
    isDragging,
    velocityRef,
    emotion,
    reducedMotion,
  });

  const lastTypingPulseRef = useRef(typingPulse);
  const nodBurstUntilRef = useRef(0);

  if (typingPulse !== lastTypingPulseRef.current) {
    lastTypingPulseRef.current = typingPulse;
    nodBurstUntilRef.current = performance.now() + 260;
  }

  stateRef.current = {
    isListening,
    bubbleOnLeft,
    typingPulse,
    isThinking,
    isResponding,
    isDragging,
    velocityRef,
    emotion,
    reducedMotion,
  };

  const bodyGroupRef = useRef<SVGGElement>(null);
  const torsoGroupRef = useRef<SVGGElement>(null);
  const headGroupRef = useRef<SVGGElement>(null);
  const leftEyeGroupRef = useRef<SVGGElement>(null);
  const rightEyeGroupRef = useRef<SVGGElement>(null);
  const leftPupilRef = useRef<SVGGElement>(null);
  const rightPupilRef = useRef<SVGGElement>(null);
  const leftBrowRef = useRef<SVGPathElement>(null);
  const rightBrowRef = useRef<SVGPathElement>(null);
  const leftCheekRef = useRef<SVGEllipseElement>(null);
  const rightCheekRef = useRef<SVGEllipseElement>(null);
  const mouthStrokeRef = useRef<SVGPathElement>(null);
  const mouthFillRef = useRef<SVGPathElement>(null);
  const leftArmGroupRef = useRef<SVGGElement>(null);
  const leftForearmGroupRef = useRef<SVGGElement>(null);
  const rightArmGroupRef = useRef<SVGGElement>(null);
  const rightForearmGroupRef = useRef<SVGGElement>(null);
  const leftLegGroupRef = useRef<SVGGElement>(null);
  const rightLegGroupRef = useRef<SVGGElement>(null);
  const topLedRef = useRef<SVGRectElement>(null);
  const earGlowLeftRef = useRef<SVGEllipseElement>(null);
  const earGlowRightRef = useRef<SVGEllipseElement>(null);
  const coreGlowRef = useRef<SVGCircleElement>(null);

  useEffect(() => {
    const pose: BotPose = { ...DEFAULT_POSE };
    let deck = createShuffledDeck();
    let currentIdleMove: IdleMove = deck.shift() || 'breathe';
    let lastIdleMove: IdleMove = currentIdleMove;
    let idleMoveStart = performance.now();
    let idleMoveDuration = 2600 + Math.random() * 1400;

    let nextBlinkAt = performance.now() + 1800 + Math.random() * 2400;
    let blinkPhase = 0; // 0 = open, >0 = blinking
    let blinkQueuedDouble = false;

    let prevTime = performance.now();
    let rafId = 0;

    const pickNextIdleMove = (now: number) => {
      if (deck.length === 0) {
        deck = createShuffledDeck(lastIdleMove);
      }
      currentIdleMove = deck.shift() || 'breathe';
      lastIdleMove = currentIdleMove;
      idleMoveStart = now;
      idleMoveDuration =
        currentIdleMove === 'waveHello'
          ? 2200
          : currentIdleMove === 'lookSweep'
            ? 2900
            : currentIdleMove === 'playfulBounce'
              ? 1800
              : 2300 + Math.random() * 1500;
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      const tSec = now / 1000;
      const st = stateRef.current;

      if (st.reducedMotion) {
        // Static clean pose when user prefers reduced motion
        Object.assign(pose, DEFAULT_POSE);
        if (st.emotion === 'sad') pose.mouthMood = -1;
        else if (st.emotion === 'happy') pose.mouthMood = 1;
        else if (st.emotion === 'surprised') pose.mouthMood = 2;
      } else {
        // Advance idle choreography bag when idle
        if (!st.isThinking && !st.isResponding && !st.isListening && !st.isDragging) {
          if (now - idleMoveStart >= idleMoveDuration) {
            pickNextIdleMove(now);
          }
        }

        // Natural random blink scheduler
        if (now >= nextBlinkAt && blinkPhase === 0) {
          blinkPhase = 0.001;
          blinkQueuedDouble = !st.isThinking && Math.random() < 0.24;
        }
        let blinkClose = 0;
        if (blinkPhase > 0) {
          blinkPhase += dt * 7.2; // ~140ms blink cycle
          if (blinkPhase >= 1) {
            blinkPhase = 0;
            if (blinkQueuedDouble) {
              blinkQueuedDouble = false;
              nextBlinkAt = now + 110;
            } else {
              nextBlinkAt = now + 2200 + Math.random() * 2800;
            }
          } else {
            blinkClose = Math.sin(blinkPhase * Math.PI);
          }
        }

        // Compute smooth target pose for current state
        const target: BotPose = { ...DEFAULT_POSE };
        const breath = Math.sin(tSec * 2.1);
        const curVx = st.velocityRef?.current.vx ?? 0;
        const curVy = st.velocityRef?.current.vy ?? 0;
        const speed = Math.hypot(curVx, curVy);
        const isMoving = speed > 0.65 || st.isDragging;

        // Base breathing
        target.bodyY = breath * 2.2;
        target.torsoY = breath * 0.9;
        target.headY = breath * 1.1;
        target.ledOpacity = 0.72 + 0.25 * (0.5 + 0.5 * breath);

        // 1. IDLE CHOREOGRAPHY
        if (!st.isThinking && !st.isResponding && !st.isListening && !isMoving) {
          const moveElapsed = (now - idleMoveStart) / 1000;
          if (currentIdleMove === 'lookLeft') {
            target.lookX = -3.4;
            target.lookY = -0.3;
            target.headRotate = -6;
          } else if (currentIdleMove === 'lookRight') {
            target.lookX = 3.4;
            target.lookY = -0.3;
            target.headRotate = 6;
          } else if (currentIdleMove === 'lookSweep') {
            const sweep = Math.sin(moveElapsed * 2.2);
            target.lookX = sweep * 3.8;
            target.lookY = -1.4 + Math.cos(moveElapsed * 2.2) * 0.9;
            target.headRotate = sweep * 7;
          } else if (currentIdleMove === 'waveHello') {
            const waveOsc = Math.sin(moveElapsed * 10.5);
            target.rightArmRot = -118 + waveOsc * 14;
            target.rightForearmRot = -26 + waveOsc * 20;
            target.leftArmRot = 8;
            target.headRotate = -7;
            target.mouthMood = 1;
            target.cheekOpacity = 0.85;
            target.browLift = 1.4;
          } else if (currentIdleMove === 'curiousTilt') {
            target.headRotate = 11;
            target.lookX = 1.8;
            target.lookY = -2.2;
            target.browLift = 1.2;
          } else if (currentIdleMove === 'playfulBounce') {
            const hop = Math.abs(Math.sin(moveElapsed * 5.2));
            target.bodyY = -hop * 7;
            target.leftLegRot = Math.sin(moveElapsed * 5.2) * 10;
            target.rightLegRot = -Math.sin(moveElapsed * 5.2) * 10;
            target.leftArmRot = 18 + hop * 12;
            target.rightArmRot = -18 - hop * 12;
            target.mouthMood = 1;
          }
        }

        // 2. LISTENING TO USER TYPING (turns smoothly toward user bubble!)
        if (st.isListening && !st.isThinking && !st.isResponding) {
          const dir = st.bubbleOnLeft ? -1 : 1;
          const nodActive = now < nodBurstUntilRef.current ? Math.sin(tSec * 22) * 2.5 : 0;
          target.headRotate = dir * 9 + nodActive * 0.5;
          target.headY = Math.abs(nodActive) * 0.7;
          target.lookX = dir * 3.5;
          target.lookY = -2.1;
          target.leftArmRot = dir < 0 ? 12 : 5;
          target.rightArmRot = dir > 0 ? -14 : -5;
          target.browLift = 1.2;
          target.ledOpacity = 0.85 + 0.15 * Math.sin(tSec * 6);
          target.cheekOpacity = 0.7;
        }

        // 3. THINKING (tilted head + flashing lights on/off)
        if (st.isThinking) {
          const flash = 0.5 + 0.5 * Math.sin(tSec * 6.8);
          target.headRotate = 12 + Math.sin(tSec * 2.3) * 3;
          target.lookX = 2.4 * Math.sin(tSec * 1.4);
          target.lookY = -3.0;
          target.rightArmRot = -76;
          target.rightForearmRot = -54 + Math.sin(tSec * 3.5) * 6;
          target.leftArmRot = 10;
          target.ledOpacity = 0.2 + flash * 0.8;
          target.browLift = 1.5;
          target.browTilt = 2;
          target.bodyY = Math.sin(tSec * 3.2) * 3.2;
          target.mouthOpen = 0;
        }

        // 4. RESPONDING / SPEAKING (animated mouth + gesturing arms)
        if (st.isResponding) {
          const talkWave =
            Math.abs(Math.sin(tSec * 13.5)) * 0.65 +
            Math.abs(Math.sin(tSec * 7.8 + 1.1)) * 0.35;
          target.mouthOpen = clamp(talkWave, 0.12, 1);
          target.headRotate = Math.sin(tSec * 4.2) * 6.5;
          target.headY = Math.sin(tSec * 8.4) * 1.4;
          target.leftArmRot = 16 + Math.sin(tSec * 5.6) * 20;
          target.leftForearmRot = 10 + Math.cos(tSec * 6.2) * 16;
          target.rightArmRot = -20 - Math.cos(tSec * 5.6) * 22;
          target.rightForearmRot = -12 - Math.sin(tSec * 6.4) * 16;
          target.ledOpacity = 0.85 + 0.15 * Math.sin(tSec * 10);
          target.lookX = (st.bubbleOnLeft ? -1.4 : 1.4) + Math.sin(tSec * 2.5) * 0.8;
          target.lookY = -1.0;
        }

        // 5. EMOTION LAYER (happy / surprised / sad from response)
        if (!st.isThinking) {
          if (st.emotion === 'happy') {
            target.mouthMood = 1;
            target.cheekOpacity = 0.92;
            target.browLift = Math.max(target.browLift, 1.4);
            if (!st.isListening && !st.isResponding) {
              target.bodyY += Math.sin(tSec * 4.5) * 1.8;
            }
          } else if (st.emotion === 'surprised') {
            target.mouthMood = 2;
            target.eyeScaleX = 1.14;
            target.eyeScaleY = 1.16;
            target.browLift = 3.2;
            if (!st.isResponding) {
              target.mouthOpen = 0.72;
              target.leftArmRot = 28;
              target.rightArmRot = -28;
            }
          } else if (st.emotion === 'sad') {
            target.mouthMood = -1;
            target.headRotate = st.isListening ? target.headRotate * 0.5 : -6;
            target.headY += 2.6;
            target.lookY = Math.max(target.lookY, 1.6);
            target.browTilt = -3.5;
            target.browLift = -0.8;
            target.cheekOpacity = 0.25;
            target.ledOpacity *= 0.45;
            if (!st.isResponding) {
              target.leftArmRot = -4;
              target.rightArmRot = 4;
            }
          }
        }

        // 6. MOVING / ROAMING / DRAGGING (walking legs + opposing arms + lean)
        if (isMoving) {
          const walkStride = Math.sin(tSec * (st.isDragging ? 13 : 10.5));
          const strideAmp = st.isDragging ? 22 : clamp(speed * 2.4, 8, 22);
          target.leftLegRot = walkStride * strideAmp;
          target.rightLegRot = -walkStride * strideAmp;
          if (!st.isResponding && !st.isThinking) {
            target.leftArmRot = -walkStride * strideAmp * 0.75 + 12;
            target.rightArmRot = walkStride * strideAmp * 0.75 - 12;
          }
          target.bodyTilt = clamp(curVx * 1.1, -14, 14);
          target.bodyY += Math.abs(walkStride) * -3.5;
        }

        // Apply blink cleanly onto eyeScaleY
        target.eyeScaleY = Math.max(0.06, target.eyeScaleY * (1 - blinkClose * 0.94));

        // Exponential smooth blending (zero jump on state change!)
        const kBody = 1 - Math.exp(-8.5 * dt);
        const kEyes = 1 - Math.exp(-26 * dt);
        const kLimbs = 1 - Math.exp(-11 * dt);
        const kMouth = 1 - Math.exp(-22 * dt);

        pose.bodyY = lerp(pose.bodyY, target.bodyY, kBody);
        pose.bodyTilt = lerp(pose.bodyTilt, target.bodyTilt, kBody);
        pose.torsoY = lerp(pose.torsoY, target.torsoY, kBody);
        pose.headRotate = lerp(pose.headRotate, target.headRotate, kBody);
        pose.headY = lerp(pose.headY, target.headY, kBody);

        pose.lookX = lerp(pose.lookX, target.lookX, kEyes * 0.55);
        pose.lookY = lerp(pose.lookY, target.lookY, kEyes * 0.55);
        pose.eyeScaleY = lerp(pose.eyeScaleY, target.eyeScaleY, kEyes);
        pose.eyeScaleX = lerp(pose.eyeScaleX, target.eyeScaleX, kBody);

        pose.mouthOpen = lerp(pose.mouthOpen, target.mouthOpen, kMouth);
        pose.mouthMood = lerp(pose.mouthMood, target.mouthMood, kBody);

        pose.leftArmRot = lerp(pose.leftArmRot, target.leftArmRot, kLimbs);
        pose.leftForearmRot = lerp(pose.leftForearmRot, target.leftForearmRot, kLimbs);
        pose.rightArmRot = lerp(pose.rightArmRot, target.rightArmRot, kLimbs);
        pose.rightForearmRot = lerp(pose.rightForearmRot, target.rightForearmRot, kLimbs);
        pose.leftLegRot = lerp(pose.leftLegRot, target.leftLegRot, kLimbs);
        pose.rightLegRot = lerp(pose.rightLegRot, target.rightLegRot, kLimbs);

        pose.ledOpacity = lerp(pose.ledOpacity, target.ledOpacity, kLimbs);
        pose.cheekOpacity = lerp(pose.cheekOpacity, target.cheekOpacity, kBody);
        pose.browLift = lerp(pose.browLift, target.browLift, kBody);
        pose.browTilt = lerp(pose.browTilt, target.browTilt, kBody);
      }

      // Commit interpolated pose to SVG DOM nodes directly (60fps, 0 React re-renders)
      bodyGroupRef.current?.setAttribute(
        'transform',
        `translate(0 ${pose.bodyY.toFixed(2)}) rotate(${pose.bodyTilt.toFixed(2)} 80 140)`
      );
      torsoGroupRef.current?.setAttribute(
        'transform',
        `translate(0 ${pose.torsoY.toFixed(2)})`
      );
      headGroupRef.current?.setAttribute(
        'transform',
        `translate(0 ${pose.headY.toFixed(2)}) rotate(${pose.headRotate.toFixed(2)} 80 105)`
      );

      leftEyeGroupRef.current?.setAttribute(
        'transform',
        `translate(59 61) scale(${pose.eyeScaleX.toFixed(3)} ${pose.eyeScaleY.toFixed(3)}) translate(-59 -61)`
      );
      rightEyeGroupRef.current?.setAttribute(
        'transform',
        `translate(101 61) scale(${pose.eyeScaleX.toFixed(3)} ${pose.eyeScaleY.toFixed(3)}) translate(-101 -61)`
      );
      leftPupilRef.current?.setAttribute(
        'transform',
        `translate(${pose.lookX.toFixed(2)} ${pose.lookY.toFixed(2)})`
      );
      rightPupilRef.current?.setAttribute(
        'transform',
        `translate(${pose.lookX.toFixed(2)} ${pose.lookY.toFixed(2)})`
      );

      leftBrowRef.current?.setAttribute(
        'transform',
        `translate(0 ${(-pose.browLift).toFixed(2)}) rotate(${pose.browTilt.toFixed(2)} 59 42)`
      );
      rightBrowRef.current?.setAttribute(
        'transform',
        `translate(0 ${(-pose.browLift).toFixed(2)}) rotate(${(-pose.browTilt).toFixed(2)} 101 42)`
      );
      if (leftCheekRef.current) leftCheekRef.current.style.opacity = pose.cheekOpacity.toFixed(2);
      if (rightCheekRef.current) rightCheekRef.current.style.opacity = pose.cheekOpacity.toFixed(2);

      // Dynamic expressive mouth geometry
      if (mouthStrokeRef.current && mouthFillRef.current) {
        if (pose.mouthMood > 1.45 && pose.mouthOpen > 0.3) {
          // Surprised 'O' mouth
          const rx = 4.2 + pose.mouthOpen * 1.4;
          const ry = 4.6 + pose.mouthOpen * 2.2;
          const d = `M ${80 - rx} 80 A ${rx} ${ry} 0 1 0 ${80 + rx} 80 A ${rx} ${ry} 0 1 0 ${80 - rx} 80 Z`;
          mouthStrokeRef.current.setAttribute('d', d);
          mouthFillRef.current.setAttribute('d', d);
          mouthFillRef.current.style.opacity = '0.55';
        } else if (pose.mouthOpen > 0.14) {
          // Talking open mouth (cyan glowing rim + dark interior)
          const halfW = 6.5 + pose.mouthMood * 1.4;
          const depth = 3 + pose.mouthOpen * 7.5;
          const d = `M ${(80 - halfW).toFixed(2)} 78.5 Q 80 79 ${(80 + halfW).toFixed(2)} 78.5 Q 80 ${(79 + depth).toFixed(2)} ${(80 - halfW).toFixed(2)} 78.5 Z`;
          mouthStrokeRef.current.setAttribute('d', d);
          mouthFillRef.current.setAttribute('d', d);
          mouthFillRef.current.style.opacity = clamp(pose.mouthOpen, 0, 0.85).toFixed(2);
        } else {
          // Closed curved expression: sad (-1), neutral/smile (0), happy (+1)
          const curve = 4.5 + pose.mouthMood * 3.8; // sad ~ 0.7.. -2, neutral ~ 4.5, happy ~ 8.3
          const yOff = pose.mouthMood < -0.2 ? 81.5 : 78.5;
          const cy = yOff + (pose.mouthMood < -0.2 ? -4.5 : curve);
          const halfW = pose.mouthMood > 0.3 ? 8.2 : 6.2;
          const d = `M ${(80 - halfW).toFixed(2)} ${yOff} Q 80 ${cy.toFixed(2)} ${(80 + halfW).toFixed(2)} ${yOff}`;
          mouthStrokeRef.current.setAttribute('d', d);
          mouthFillRef.current.style.opacity = '0';
        }
      }

      leftArmGroupRef.current?.setAttribute(
        'transform',
        `rotate(${pose.leftArmRot.toFixed(2)} 42 124)`
      );
      leftForearmGroupRef.current?.setAttribute(
        'transform',
        `rotate(${pose.leftForearmRot.toFixed(2)} 31 151)`
      );
      rightArmGroupRef.current?.setAttribute(
        'transform',
        `rotate(${pose.rightArmRot.toFixed(2)} 118 124)`
      );
      rightForearmGroupRef.current?.setAttribute(
        'transform',
        `rotate(${pose.rightForearmRot.toFixed(2)} 129 151)`
      );
      leftLegGroupRef.current?.setAttribute(
        'transform',
        `rotate(${pose.leftLegRot.toFixed(2)} 61 180)`
      );
      rightLegGroupRef.current?.setAttribute(
        'transform',
        `rotate(${pose.rightLegRot.toFixed(2)} 99 180)`
      );

      const ledOp = pose.ledOpacity.toFixed(2);
      if (topLedRef.current) topLedRef.current.style.opacity = ledOp;
      if (earGlowLeftRef.current) earGlowLeftRef.current.style.opacity = ledOp;
      if (earGlowRightRef.current) earGlowRightRef.current.style.opacity = ledOp;
      if (coreGlowRef.current) coreGlowRef.current.style.opacity = ledOp;

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <svg
      width={width}
      height={height}
      viewBox="-8 -6 176 268"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="select-none pointer-events-none overflow-visible"
      style={{
        filter: isThinking
          ? 'drop-shadow(0 12px 18px rgba(0,0,0,0.68)) drop-shadow(0 0 18px rgba(56,189,248,0.65))'
          : isResponding
            ? 'drop-shadow(0 12px 18px rgba(0,0,0,0.65)) drop-shadow(0 0 14px rgba(14,165,233,0.5))'
            : 'drop-shadow(0 12px 18px rgba(0,0,0,0.65)) drop-shadow(0 0 10px rgba(56,189,248,0.28))',
      }}
    >
      <defs>
        <radialGradient id={`${uid}-helmet`} cx="38%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="58%" stopColor="#EEF2F8" />
          <stop offset="88%" stopColor="#CBD5E1" />
          <stop offset="100%" stopColor="#94A3B8" />
        </radialGradient>
        <radialGradient id={`${uid}-torso`} cx="38%" cy="25%" r="75%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#E9EFF7" />
          <stop offset="100%" stopColor="#AEB9CB" />
        </radialGradient>
        <linearGradient id={`${uid}-limb`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#E2E8F0" />
          <stop offset="100%" stopColor="#94A3B8" />
        </linearGradient>
        <linearGradient id={`${uid}-joint`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#475569" />
          <stop offset="55%" stopColor="#1E293B" />
          <stop offset="100%" stopColor="#090D16" />
        </linearGradient>
        <linearGradient id={`${uid}-visor`} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor="#0B0F19" />
          <stop offset="60%" stopColor="#05070B" />
          <stop offset="100%" stopColor="#020305" />
        </linearGradient>
        <linearGradient id={`${uid}-ear`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#CBD5E1" />
          <stop offset="50%" stopColor="#F8FAFC" />
          <stop offset="100%" stopColor="#94A3B8" />
        </linearGradient>
        <filter id={`${uid}-glow`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <g ref={bodyGroupRef}>
        {/* LEGS & BOOTS (Behind Lower Pelvis) */}
        <g ref={leftLegGroupRef}>
          {/* Dark Hip & Knee Joint */}
          <rect x="49" y="176" width="24" height="22" rx="10" fill={`url(#${uid}-joint)`} />
          <ellipse cx="61" cy="193" rx="10" ry="7" fill="#0F172A" />
          {/* Chunky White Lower Boot */}
          <path
            d="M 46 196 C 45 212 42 225 40 236 C 40 242 78 242 78 236 C 78 223 76 208 75 196 Z"
            fill={`url(#${uid}-limb)`}
          />
          {/* Boot Seam & Cyan Toe Light */}
          <path d="M 43 226 Q 60 220 77 226" stroke="#94A3B8" strokeWidth="1.5" fill="none" />
          <rect
            x="51"
            y="214"
            width="18"
            height="4"
            rx="2"
            fill="#38BDF8"
            filter={`url(#${uid}-glow)`}
          />
          {/* Dark Boot Sole */}
          <rect x="39" y="236" width="40" height="10" rx="5" fill={`url(#${uid}-joint)`} />
          <rect x="43" y="242" width="32" height="3.5" rx="1.75" fill="#020617" />
        </g>

        <g ref={rightLegGroupRef}>
          <rect x="87" y="176" width="24" height="22" rx="10" fill={`url(#${uid}-joint)`} />
          <ellipse cx="99" cy="193" rx="10" ry="7" fill="#0F172A" />
          <path
            d="M 85 196 C 84 208 82 223 82 236 C 82 242 120 242 120 236 C 118 225 115 212 114 196 Z"
            fill={`url(#${uid}-limb)`}
          />
          <path d="M 83 226 Q 100 220 117 226" stroke="#94A3B8" strokeWidth="1.5" fill="none" />
          <rect
            x="91"
            y="214"
            width="18"
            height="4"
            rx="2"
            fill="#38BDF8"
            filter={`url(#${uid}-glow)`}
          />
          <rect x="81" y="236" width="40" height="10" rx="5" fill={`url(#${uid}-joint)`} />
          <rect x="85" y="242" width="32" height="3.5" rx="1.75" fill="#020617" />
        </g>

        {/* LEFT ARM + ELBOW + HAND */}
        <g ref={leftArmGroupRef}>
          {/* Shoulder Ball */}
          <circle cx="42" cy="126" r="10" fill={`url(#${uid}-joint)`} />
          {/* White Upper Arm */}
          <rect
            x="29"
            y="124"
            width="17"
            height="26"
            rx="8.5"
            transform="rotate(14 38 135)"
            fill={`url(#${uid}-limb)`}
          />
          {/* Forearm & Hand */}
          <g ref={leftForearmGroupRef}>
            <circle cx="31" cy="150" r="7.5" fill={`url(#${uid}-joint)`} />
            <rect
              x="18"
              y="148"
              width="19"
              height="27"
              rx="9"
              transform="rotate(12 28 160)"
              fill={`url(#${uid}-limb)`}
            />
            {/* Dark Mechanical Hand */}
            <circle cx="24" cy="178" r="7" fill={`url(#${uid}-joint)`} />
            <path
              d="M 18 179 Q 15 187 19 191 M 22 181 Q 21 190 24 193 M 27 181 Q 28 189 29 191 M 30 176 Q 35 181 33 186"
              stroke="#1E293B"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
          </g>
        </g>

        {/* TORSO & CHEST CORE */}
        <g ref={torsoGroupRef}>
          {/* Dark Neck Collar */}
          <rect x="65" y="102" width="30" height="16" rx="7" fill={`url(#${uid}-joint)`} />
          <path d="M 67 109 H 93" stroke="#020617" strokeWidth="2" />

          {/* Dark Pelvis Base */}
          <path d="M 52 164 H 108 L 101 186 Q 80 192 59 186 Z" fill={`url(#${uid}-joint)`} />

          {/* White Rounded Chest Shell */}
          <path
            d="M 44 121 C 44 113 56 111 80 111 C 104 111 116 113 116 121 L 112 165 C 110 176 96 181 80 181 C 64 181 50 176 48 165 Z"
            fill={`url(#${uid}-torso)`}
          />
          {/* Glossy Top Chest Specular Highlight */}
          <ellipse cx="64" cy="126" rx="11" ry="6" fill="#FFFFFF" opacity="0.65" />

          {/* Two Subtle Chest Screw/Sensor Dots */}
          <circle cx="58" cy="131" r="2.6" fill="#475569" />
          <circle cx="102" cy="131" r="2.6" fill="#475569" />

          {/* Glowing Cyan Chest Core Ring */}
          <circle cx="80" cy="147" r="11.5" fill="#0F172A" />
          <circle
            ref={coreGlowRef}
            cx="80"
            cy="147"
            r="8.6"
            stroke="#38BDF8"
            strokeWidth="3.2"
            fill="#0284C7"
            fillOpacity="0.28"
            filter={`url(#${uid}-glow)`}
          />
          <circle cx="80" cy="147" r="3.4" fill="#E0F2FE" />
        </g>

        {/* RIGHT ARM + ELBOW + HAND */}
        <g ref={rightArmGroupRef}>
          <circle cx="118" cy="126" r="10" fill={`url(#${uid}-joint)`} />
          <rect
            x="114"
            y="124"
            width="17"
            height="26"
            rx="8.5"
            transform="rotate(-14 122 135)"
            fill={`url(#${uid}-limb)`}
          />
          <g ref={rightForearmGroupRef}>
            <circle cx="129" cy="150" r="7.5" fill={`url(#${uid}-joint)`} />
            <rect
              x="123"
              y="148"
              width="19"
              height="27"
              rx="9"
              transform="rotate(-12 132 160)"
              fill={`url(#${uid}-limb)`}
            />
            <circle cx="136" cy="178" r="7" fill={`url(#${uid}-joint)`} />
            <path
              d="M 142 179 Q 145 187 141 191 M 138 181 Q 139 190 136 193 M 133 181 Q 132 189 131 191 M 130 176 Q 125 181 127 186"
              stroke="#1E293B"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
          </g>
        </g>

        {/* ARTICULATED HEAD / HELMET / FACE */}
        <g ref={headGroupRef}>
          {/* Left Side Ear Pod */}
          <ellipse cx="14" cy="61" rx="9" ry="20" fill={`url(#${uid}-ear)`} />
          <ellipse cx="11" cy="61" rx="5.5" ry="15" fill="#0F172A" />
          <ellipse
            ref={earGlowLeftRef}
            cx="14"
            cy="61"
            rx="3.2"
            ry="13"
            stroke="#38BDF8"
            strokeWidth="2.4"
            fill="none"
            filter={`url(#${uid}-glow)`}
          />

          {/* Right Side Ear Pod */}
          <ellipse cx="146" cy="61" rx="9" ry="20" fill={`url(#${uid}-ear)`} />
          <ellipse cx="149" cy="61" rx="5.5" ry="15" fill="#0F172A" />
          <ellipse
            ref={earGlowRightRef}
            cx="146"
            cy="61"
            rx="3.2"
            ry="13"
            stroke="#38BDF8"
            strokeWidth="2.4"
            fill="none"
            filter={`url(#${uid}-glow)`}
          />

          {/* Round 3D White Helmet */}
          <rect x="16" y="4" width="128" height="104" rx="52" fill={`url(#${uid}-helmet)`} />

          {/* Helmet Specular Highlight Arc */}
          <path
            d="M 38 22 Q 62 9 96 13"
            stroke="#FFFFFF"
            strokeWidth="5"
            strokeLinecap="round"
            opacity="0.7"
          />

          {/* Top Head Slot & Glowing Cyan Light Bar */}
          <rect x="65" y="13" width="30" height="7" rx="3.5" fill="#CBD5E1" />
          <rect
            ref={topLedRef}
            x="67.5"
            y="14.5"
            width="25"
            height="4.2"
            rx="2.1"
            fill="#38BDF8"
            filter={`url(#${uid}-glow)`}
          />

          {/* Glossy Obsidian Face Visor */}
          <rect
            x="30"
            y="29"
            width="100"
            height="68"
            rx="27"
            fill={`url(#${uid}-visor)`}
            stroke="#1E293B"
            strokeWidth="2"
          />
          {/* Subtle Top Visor Glass Glare */}
          <path
            d="M 46 33 H 112 C 120 33 125 39 125 47 C 102 42 74 40 42 42 C 42 36 44 33 46 33 Z"
            fill="#FFFFFF"
            opacity="0.08"
          />

          {/* Eyebrows */}
          <path
            ref={leftBrowRef}
            d="M 52 44 Q 59 39.5 66 43.5"
            stroke="#7DD3FC"
            strokeWidth="2.1"
            strokeLinecap="round"
            opacity="0.85"
          />
          <path
            ref={rightBrowRef}
            d="M 94 43.5 Q 101 39.5 108 44"
            stroke="#7DD3FC"
            strokeWidth="2.1"
            strokeLinecap="round"
            opacity="0.85"
          />

          {/* LEFT EYE (Blinks & Looks Around) */}
          <g ref={leftEyeGroupRef}>
            <circle cx="59" cy="61" r="13.5" fill="#030712" />
            <g ref={leftPupilRef}>
              <circle
                cx="59"
                cy="61"
                r="10.2"
                stroke="#38BDF8"
                strokeWidth="3.2"
                fill="#07182E"
                filter={`url(#${uid}-glow)`}
              />
              <circle cx="59" cy="61" r="6.2" fill="#020617" />
              {/* White Specular Eye Catchlight */}
              <circle cx="55.5" cy="57.2" r="2.6" fill="#E0F2FE" />
              <circle cx="62.2" cy="64.2" r="1.1" fill="#7DD3FC" opacity="0.85" />
            </g>
          </g>

          {/* RIGHT EYE (Blinks & Looks Around) */}
          <g ref={rightEyeGroupRef}>
            <circle cx="101" cy="61" r="13.5" fill="#030712" />
            <g ref={rightPupilRef}>
              <circle
                cx="101"
                cy="61"
                r="10.2"
                stroke="#38BDF8"
                strokeWidth="3.2"
                fill="#07182E"
                filter={`url(#${uid}-glow)`}
              />
              <circle cx="101" cy="61" r="6.2" fill="#020617" />
              <circle cx="97.5" cy="57.2" r="2.6" fill="#E0F2FE" />
              <circle cx="104.2" cy="64.2" r="1.1" fill="#7DD3FC" opacity="0.85" />
            </g>
          </g>

          {/* Soft Rosy Blush Cheeks */}
          <ellipse
            ref={leftCheekRef}
            cx="47"
            cy="77"
            rx="6.2"
            ry="3.4"
            fill="#FB7185"
            opacity="0.55"
          />
          <ellipse
            ref={rightCheekRef}
            cx="113"
            cy="77"
            rx="6.2"
            ry="3.4"
            fill="#FB7185"
            opacity="0.55"
          />

          {/* Articulated Glowing Cyan Mouth */}
          <path
            ref={mouthFillRef}
            d="M 73.5 78.5 Q 80 83 86.5 78.5"
            fill="#021426"
            opacity="0"
          />
          <path
            ref={mouthStrokeRef}
            d="M 73.8 78.5 Q 80 83 86.2 78.5"
            stroke="#38BDF8"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            filter={`url(#${uid}-glow)`}
          />
        </g>
      </g>
    </svg>
  );
}
