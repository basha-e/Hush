import { useEffect, useRef } from 'react';
import { RegulationEngine, RenderFrameState } from '../engine/regulationEngine';

interface LiquidOrbCanvasProps {
  engine: RegulationEngine;
}

function drawOrganicPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  baseRadius: number,
  time: number,
  amplitude: number,
  phaseOffset: number,
  reducedMotion: boolean,
  lobes = 3,
): void {
  const segments = 96;
  ctx.beginPath();

  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    let wobble = 0;
    if (!reducedMotion && amplitude > 0.001) {
      wobble =
        Math.sin(theta * lobes + time * 0.7 + phaseOffset) * amplitude +
        Math.sin(theta * (lobes + 2) - time * 0.45 + phaseOffset * 1.4) * (amplitude * 0.48) +
        Math.cos(theta * 2 + time * 0.32 - phaseOffset) * (amplitude * 0.32);
    }

    const r = baseRadius + wobble;
    const x = cx + Math.cos(theta) * r;
    const y = cy + Math.sin(theta) * r;

    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }

  ctx.closePath();
}

function renderOrb(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: RenderFrameState,
  reducedMotion: boolean,
): void {
  // True OLED black canvas — pixels stay genuinely off in a dark room
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  const minDim = Math.min(width, height);
  const dim = state.dimness; // 0.46 in Drift, ~0.88–0.92 otherwise
  const exp = state.expansion;

  // Base orb center gently pulled toward thumb touch
  const pullRange = Math.min(width, height) * 0.14;
  const cx = width * 0.5 + state.pointerOffsetX * pullRange;
  const cy = height * 0.47 + state.pointerOffsetY * pullRange;

  // Responsive orb sizing across 375px mobile to 1440px+ desktop
  const restRadius = Math.max(58, Math.min(118, minDim * 0.175));
  const maxRadius = Math.max(122, Math.min(256, minDim * 0.365));
  const radius = restRadius + (maxRadius - restRadius) * exp;

  const wobbleAmp = reducedMotion
    ? 0
    : (2.6 + exp * 6.5 + Math.abs(state.velocity) * 14) * (state.phase === 'hold' ? 0.55 : 1);

  // 1. Deep outer moonlit halo (subtle cool slate falloff into pure black)
  const haloRadius = radius * (2.25 + exp * 0.45);
  const halo = ctx.createRadialGradient(cx, cy, radius * 0.18, cx, cy, haloRadius);
  halo.addColorStop(0, `rgba(226, 232, 240, ${(0.08 + exp * 0.12) * dim})`);
  halo.addColorStop(0.32, `rgba(100, 116, 139, ${(0.07 + exp * 0.085) * dim})`);
  halo.addColorStop(0.66, `rgba(30, 41, 59, ${(0.04 + exp * 0.04) * dim})`);
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
  ctx.fill();

  // 2. Synchronized haptic / visual echo ripples
  for (let i = 0; i < state.ripples.length; i++) {
    const r = state.ripples[i];
    const age = (state.time - r.bornAt) / r.duration;
    if (age < 0 || age > 1) continue;

    const easeOut = 1 - Math.pow(1 - age, 2.4);
    const rx = width * 0.5 + r.xOffset * pullRange;
    const ry = height * 0.47 + r.yOffset * pullRange;
    const rippleRadius =
      radius * (r.kind === 'exhale' ? 1.15 - easeOut * 0.25 : 0.92 + easeOut * 0.95);
    const alpha = (1 - age) * (1 - age) * r.strength * (r.kind === 'chime' ? 0.34 : 0.2) * dim;

    ctx.beginPath();
    ctx.arc(rx, ry, Math.max(12, rippleRadius), 0, Math.PI * 2);
    ctx.strokeStyle =
      r.kind === 'chime'
        ? `rgba(238, 242, 246, ${alpha})`
        : `rgba(148, 163, 184, ${alpha})`;
    ctx.lineWidth = r.kind === 'chime' ? 1.35 : 0.95;
    ctx.stroke();
  }

  // 3. Faint outer liquid membrane (secondary meniscus aura)
  ctx.save();
  drawOrganicPath(
    ctx,
    cx,
    cy,
    radius * 1.13,
    state.time * 0.85,
    wobbleAmp * 1.25,
    1.1,
    reducedMotion,
    4,
  );
  const outerMembrane = ctx.createRadialGradient(
    cx - radius * 0.16,
    cy - radius * 0.2,
    radius * 0.1,
    cx,
    cy,
    radius * 1.2,
  );
  outerMembrane.addColorStop(0, `rgba(203, 213, 225, ${(0.045 + exp * 0.055) * dim})`);
  outerMembrane.addColorStop(0.65, `rgba(71, 85, 105, ${(0.055 + exp * 0.05) * dim})`);
  outerMembrane.addColorStop(1, `rgba(15, 23, 42, ${0.015 * dim})`);
  ctx.fillStyle = outerMembrane;
  ctx.fill();
  ctx.strokeStyle = `rgba(148, 163, 184, ${(0.09 + exp * 0.09) * dim})`;
  ctx.lineWidth = 0.85;
  ctx.stroke();
  ctx.restore();

  // 4. Primary liquid-glass orb body (frosted obsidian to moonlit pearl)
  ctx.save();
  drawOrganicPath(ctx, cx, cy, radius, state.time, wobbleAmp, 0, reducedMotion, 3);
  const bodyGrad = ctx.createRadialGradient(
    cx - radius * 0.28 + state.pointerOffsetX * 18,
    cy - radius * 0.32 + state.pointerOffsetY * 18,
    radius * 0.06,
    cx,
    cy,
    radius * 1.06,
  );
  bodyGrad.addColorStop(0, `rgba(241, 245, 249, ${(0.28 + exp * 0.22) * dim})`);
  bodyGrad.addColorStop(0.28, `rgba(203, 213, 225, ${(0.17 + exp * 0.14) * dim})`);
  bodyGrad.addColorStop(0.62, `rgba(71, 85, 105, ${(0.14 + exp * 0.08) * dim})`);
  bodyGrad.addColorStop(0.88, `rgba(30, 41, 59, ${(0.22 + exp * 0.06) * dim})`);
  bodyGrad.addColorStop(1, `rgba(148, 163, 184, ${(0.16 + exp * 0.12) * dim})`);
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Clip inner caustics & pearl sheen inside the liquid glass body
  ctx.clip();

  // Counter-rotating inner refracted slate veil
  const driftX = reducedMotion ? 0 : Math.cos(state.time * 0.42) * radius * 0.18;
  const driftY = reducedMotion ? 0 : Math.sin(state.time * 0.37) * radius * 0.16;
  drawOrganicPath(
    ctx,
    cx + driftX,
    cy + driftY,
    radius * 0.78,
    -state.time * 0.9,
    wobbleAmp * 1.4,
    2.4,
    reducedMotion,
    3,
  );
  const innerVeil = ctx.createRadialGradient(
    cx + driftX,
    cy + driftY,
    radius * 0.05,
    cx + driftX,
    cy + driftY,
    radius * 0.85,
  );
  innerVeil.addColorStop(0, `rgba(238, 242, 246, ${(0.22 + exp * 0.18) * dim})`);
  innerVeil.addColorStop(0.55, `rgba(148, 163, 184, ${(0.08 + exp * 0.08) * dim})`);
  innerVeil.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = innerVeil;
  ctx.fill();

  // Secondary deep slate counterbalance for optical glass curvature
  const counterX = reducedMotion ? 0 : -Math.cos(state.time * 0.33) * radius * 0.24;
  const counterY = reducedMotion ? 0 : Math.sin(state.time * 0.29) * radius * 0.22;
  const shadowPool = ctx.createRadialGradient(
    cx + counterX,
    cy + radius * 0.34 + counterY * 0.5,
    radius * 0.04,
    cx + counterX,
    cy + radius * 0.32,
    radius * 0.75,
  );
  shadowPool.addColorStop(0, `rgba(0, 0, 0, ${0.46})`);
  shadowPool.addColorStop(0.7, `rgba(2, 6, 23, ${0.2})`);
  shadowPool.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shadowPool;
  ctx.fillRect(cx - radius * 1.2, cy - radius * 1.2, radius * 2.4, radius * 2.4);

  // Specular moonlit crescent highlight (glass catchlight)
  const specX = cx - radius * 0.32;
  const specY = cy - radius * 0.34;
  const specGrad = ctx.createRadialGradient(specX, specY, 0, specX, specY, radius * 0.56);
  specGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.28 + exp * 0.14) * dim})`);
  specGrad.addColorStop(0.42, `rgba(226, 232, 240, ${(0.08 + exp * 0.05) * dim})`);
  specGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = specGrad;
  ctx.beginPath();
  ctx.arc(specX, specY, radius * 0.56, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // 5. Crisp frosted pearl rim line around the glass body
  ctx.save();
  drawOrganicPath(ctx, cx, cy, radius, state.time, wobbleAmp, 0, reducedMotion, 3);
  const rimGrad = ctx.createLinearGradient(
    cx - radius * 0.8,
    cy - radius * 0.9,
    cx + radius * 0.8,
    cy + radius * 0.9,
  );
  rimGrad.addColorStop(0, `rgba(241, 245, 249, ${(0.42 + exp * 0.24) * dim})`);
  rimGrad.addColorStop(0.48, `rgba(148, 163, 184, ${(0.18 + exp * 0.12) * dim})`);
  rimGrad.addColorStop(1, `rgba(226, 232, 240, ${(0.28 + exp * 0.16) * dim})`);
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = state.isHolding ? 1.45 : 1.05;
  ctx.stroke();
  ctx.restore();

  // 6. Quiet inner luminous pearl core dot (breathes calmly at center)
  const coreRadius = radius * (0.28 + exp * 0.1);
  const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreRadius);
  coreGrad.addColorStop(0, `rgba(248, 250, 252, ${(0.18 + exp * 0.2) * dim})`);
  coreGrad.addColorStop(0.55, `rgba(203, 213, 225, ${(0.06 + exp * 0.08) * dim})`);
  coreGrad.addColorStop(1, 'rgba(203, 213, 225, 0)');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, coreRadius, 0, Math.PI * 2);
  ctx.fill();

  // 7. Delicate outer progress arc (60s somatic scan OR subtle breath cadence ring)
  const ringRadius = Math.max(radius + 22, restRadius + 46);
  if (state.mode === 'unclench') {
    const startAngle = -Math.PI / 2;
    // Faint full 60s track
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(148, 163, 184, ${0.14 * dim})`;
    ctx.lineWidth = 1;
    ctx.stroke();

    // 5 quiet tick dots marking each 12-second somatic release
    for (let s = 0; s < 5; s++) {
      const angle = startAngle + (s / 5) * Math.PI * 2;
      const reached = state.scanProgress >= s / 5 && state.phase !== 'idle';
      const tx = cx + Math.cos(angle) * ringRadius;
      const ty = cy + Math.sin(angle) * ringRadius;
      ctx.beginPath();
      ctx.arc(tx, ty, reached ? 2.6 : 1.7, 0, Math.PI * 2);
      ctx.fillStyle = reached
        ? `rgba(238, 242, 246, ${0.78 * dim})`
        : `rgba(148, 163, 184, ${0.28 * dim})`;
      ctx.fill();
    }

    if (state.scanProgress > 0.002) {
      ctx.beginPath();
      ctx.arc(
        cx,
        cy,
        ringRadius,
        startAngle,
        startAngle + Math.PI * 2 * Math.min(1, state.scanProgress),
      );
      ctx.strokeStyle = `rgba(238, 242, 246, ${0.56 * dim})`;
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  } else if (state.isActive && state.phaseProgress > 0.01 && state.phase !== 'idle') {
    const startAngle = -Math.PI / 2;
    const arcRadius = radius + 16;
    const sweep =
      state.phase === 'exhale'
        ? Math.PI * 2 * (1 - state.phaseProgress)
        : Math.PI * 2 * state.phaseProgress;

    ctx.beginPath();
    ctx.arc(cx, cy, arcRadius, startAngle, startAngle + sweep);
    ctx.strokeStyle =
      state.phase === 'hold'
        ? `rgba(238, 242, 246, ${0.32 * dim})`
        : `rgba(203, 213, 225, ${0.22 * dim})`;
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
}

export function LiquidOrbCanvas({ engine }: LiquidOrbCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;
    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
    };
    motionQuery.addEventListener('change', handleMotionChange);

    let width = window.innerWidth;
    let height = window.innerHeight;
    let rafId = 0;
    let lastTime = performance.now();

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const frame = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;
      engine.step(dt);
      renderOrb(ctx, width, height, engine.renderState, reducedMotion);
      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      motionQuery.removeEventListener('change', handleMotionChange);
    };
  }, [engine]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 block h-full w-full pointer-events-none"
    />
  );
}
