import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Crosshair,
  Shield,
  ShieldAlert,
  Eye,
  Flame,
  Cpu,
  Radio,
  Compass,
  Settings,
  Target,
  Lock,
  Unlock,
  RotateCcw,
  CheckCircle2,
  Sliders,
  AlertTriangle,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Activity,
  Zap,
  Maximize2
} from 'lucide-react';

/**
 * Simulated Tactical Camera Canvas Component
 * Renders realistic animated EO (Electro-Optical) or IR (Infrared Thermal) terrain,
 * elevation horizon, moving targets with AI bounding boxes, ballistic tracers, and calibrated reticle.
 */
// Video shown in the camera feed: H.264 copy of custom datasets/ds 4/DJI_0342.MP4 (utkarsh/app/public)
const VIDEO_SRC = '/DJI_0342_h264.mp4';

const TacticalCameraFeed = ({
  stationId,
  title,
  sensorMode,
  aiEnabled,
  targets,
  lockedTargetId,
  onSelectTarget,
  panAngle,
  tiltAngle,
  reticleOffset,
  irPalette = 'WHITE_HOT',
  confidenceThreshold = 0.65,
  isFiring = false,
  isReadOnly = false,
  ammoCount = 250
}) => {
  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const targetScreenCoordsRef = useRef([]);
  const videoRef = useRef(null);

  // Live video source (replaces the simulated terrain background)
  useEffect(() => {
    const v = document.createElement('video');
    v.src = VIDEO_SRC;
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.autoplay = true;
    v.play().catch(() => {});
    videoRef.current = v;
    return () => {
      v.pause();
      v.removeAttribute('src');
      v.load();
      videoRef.current = null;
    };
  }, []);

  // Handle canvas resize cleanly without CLS
  useEffect(() => {
    const updateSize = () => {
      if (containerRef.current && canvasRef.current) {
        const { clientWidth, clientHeight } = containerRef.current;
        if (canvasRef.current.width !== clientWidth || canvasRef.current.height !== clientHeight) {
          canvasRef.current.width = clientWidth;
          canvasRef.current.height = clientHeight;
        }
      }
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  // Main 60FPS tactical simulation render loop
  useEffect(() => {
    let animationFrameId;
    let frameCount = 0;

    const render = () => {
      frameCount++;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const w = canvas.width;
      const h = canvas.height;
      if (w === 0 || h === 0) {
        animationFrameId = requestAnimationFrame(render);
        return;
      }

      // 1. Background & Sensor Palette Styling
      ctx.save();
      if (sensorMode === 'EO') {
        // Electro-Optical low-light/daylight tactical green-slate sky & terrain
        const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
        skyGrad.addColorStop(0, '#0b191e');
        skyGrad.addColorStop(0.55, '#162b29');
        skyGrad.addColorStop(1, '#0d1714');
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, w, h);
      } else {
        // Infrared Thermal palettes
        if (irPalette === 'BLACK_HOT') {
          ctx.fillStyle = '#d4d8dd';
        } else if (irPalette === 'IRONBOW') {
          const ironGrad = ctx.createLinearGradient(0, 0, 0, h);
          ironGrad.addColorStop(0, '#120726');
          ironGrad.addColorStop(0.6, '#2d114d');
          ironGrad.addColorStop(1, '#1a092e');
          ctx.fillStyle = ironGrad;
        } else {
          // WHITE_HOT default
          ctx.fillStyle = '#090b0d';
        }
        ctx.fillRect(0, 0, w, h);
      }

      // Apply camera recoil shake when firing MMG
      const shakeX = isFiring ? (Math.random() - 0.5) * 7 : 0;
      const shakeY = isFiring ? (Math.random() - 0.5) * 7 : 0;

      // Convert Pan/Tilt degrees to pixel parallax offsets
      const pxOffsetX = -panAngle * 6.5 + shakeX;
      const pxOffsetY = tiltAngle * 6.5 + shakeY;

      // Video feed (cover-fit); IR mode renders it monochrome
      const vid = videoRef.current;
      if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
        const s = Math.max(w / vid.videoWidth, h / vid.videoHeight);
        const dw = vid.videoWidth * s;
        const dh = vid.videoHeight * s;
        ctx.save();
        ctx.filter =
          sensorMode === 'IR'
            ? irPalette === 'BLACK_HOT'
              ? 'grayscale(1) invert(1) contrast(1.2)'
              : 'grayscale(1) contrast(1.2)'
            : 'none';
        ctx.drawImage(vid, (w - dw) / 2, (h - dh) / 2, dw, dh);
        ctx.restore();
      }

      // 2. Tactical Horizon (kept for target placement; terrain drawing removed)
      const horizonY = h * 0.48 + pxOffsetY;

      // 3. Render Simulated Targets & AI Detection Bounding Boxes
      const coordsSnapshot = [];
      targets.forEach((tgt) => {
        // Smooth continuous movement in world space
        const t = frameCount * 0.012;
        const dynamicWorldX = tgt.baseX + Math.sin(t * tgt.speed + tgt.phase) * tgt.patrolRadius;
        const dynamicWorldY =
          tgt.type === 'UAV_DRONE'
            ? tgt.baseY + Math.cos(t * tgt.speed * 1.4 + tgt.phase) * 18
            : tgt.baseY + Math.sin(t * 0.6 + tgt.phase) * 4;

        const screenX = w / 2 + dynamicWorldX + pxOffsetX;
        const screenY = horizonY + dynamicWorldY;
        const boxW = tgt.width;
        const boxH = tgt.height;

        coordsSnapshot.push({
          id: tgt.id,
          x: screenX - boxW / 2,
          y: screenY - boxH / 2,
          w: boxW,
          h: boxH
        });

        // Draw target silhouette (High heat signature in IR, tactical silhouette in EO)
        ctx.save();
        if (sensorMode === 'IR') {
          if (irPalette === 'BLACK_HOT') {
            ctx.fillStyle = '#111317';
            ctx.shadowColor = 'rgba(0,0,0,0.4)';
          } else if (irPalette === 'IRONBOW') {
            ctx.fillStyle = '#fde047';
            ctx.shadowColor = '#f97316';
          } else {
            ctx.fillStyle = '#ffffff';
            ctx.shadowColor = 'rgba(255,255,255,0.65)';
          }
          ctx.shadowBlur = 12;
        } else {
          ctx.fillStyle = '#334155';
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1.2;
        }

        if (tgt.type === 'ARMORED_APC') {
          // Hull + Turret shape
          ctx.fillRect(screenX - boxW * 0.36, screenY - boxH * 0.12, boxW * 0.72, boxH * 0.34);
          ctx.fillRect(screenX - boxW * 0.18, screenY - boxH * 0.32, boxW * 0.36, boxH * 0.22);
          if (sensorMode === 'EO') {
            ctx.strokeRect(screenX - boxW * 0.36, screenY - boxH * 0.12, boxW * 0.72, boxH * 0.34);
          }
        } else if (tgt.type === 'UAV_DRONE') {
          // Quad/Fixed-wing silhouette
          ctx.beginPath();
          ctx.moveTo(screenX - boxW * 0.38, screenY);
          ctx.lineTo(screenX, screenY - boxH * 0.16);
          ctx.lineTo(screenX + boxW * 0.38, screenY);
          ctx.lineTo(screenX, screenY + boxH * 0.14);
          ctx.closePath();
          ctx.fill();
        } else {
          // Light Tactical Vehicle
          ctx.fillRect(screenX - boxW * 0.32, screenY - boxH * 0.15, boxW * 0.64, boxH * 0.32);
          ctx.fillRect(screenX - boxW * 0.15, screenY - boxH * 0.3, boxW * 0.32, boxH * 0.18);
        }
        ctx.restore();

        // Render AI Detection Overlay if AI stream is ON and confidence >= threshold
        const isLocked = lockedTargetId === tgt.id;
        if (aiEnabled && tgt.confidence >= confidenceThreshold) {
          const bx = screenX - boxW / 2;
          const by = screenY - boxH / 2;
          const cornerLen = 10;

          const boxColor = isLocked
            ? '#ef4444' // Locked target crimson
            : sensorMode === 'IR' && irPalette === 'BLACK_HOT'
            ? '#0284c7'
            : '#06b6d4'; // Tactical cyan

          ctx.strokeStyle = boxColor;
          ctx.lineWidth = isLocked ? 2.2 : 1.5;

          // Tactical corner brackets
          ctx.beginPath();
          // Top-left
          ctx.moveTo(bx, by + cornerLen);
          ctx.lineTo(bx, by);
          ctx.lineTo(bx + cornerLen, by);
          // Top-right
          ctx.moveTo(bx + boxW - cornerLen, by);
          ctx.lineTo(bx + boxW, by);
          ctx.lineTo(bx + boxW, by + cornerLen);
          // Bottom-right
          ctx.moveTo(bx + boxW, by + boxH - cornerLen);
          ctx.lineTo(bx + boxW, by + boxH);
          ctx.lineTo(bx + boxW - cornerLen, by + boxH);
          // Bottom-left
          ctx.moveTo(bx + cornerLen, by + boxH);
          ctx.lineTo(bx, by + boxH);
          ctx.lineTo(bx, by + boxH - cornerLen);
          ctx.stroke();

          if (isLocked) {
            // Dashed lock box + lead indicator
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = 'rgba(239, 68, 68, 0.55)';
            ctx.strokeRect(bx - 4, by - 4, boxW + 8, boxH + 8);
            ctx.setLineDash([]);

            // Line from crosshair to locked target
            const cx = w / 2 + reticleOffset.x;
            const cy = h / 2 + reticleOffset.y;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(screenX, screenY);
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
            ctx.lineWidth = 1;
            ctx.stroke();
          }

          // Label tag above bounding box
          const labelText = `${isLocked ? '★ LOCKED ' : ''}${tgt.id} [${Math.round(
            tgt.confidence * 100
          )}%] ${tgt.range}m`;
          ctx.font = '600 10px monospace';
          const textMetrics = ctx.measureText(labelText);
          const tagW = textMetrics.width + 8;
          const tagH = 15;

          ctx.fillStyle = isLocked ? 'rgba(185, 28, 28, 0.9)' : 'rgba(10, 12, 14, 0.82)';
          ctx.fillRect(bx, by - tagH - 3, tagW, tagH);
          ctx.fillStyle = isLocked ? '#ffffff' : '#22d3ee';
          ctx.fillText(labelText, bx + 4, by - 7);
        }
      });

      targetScreenCoordsRef.current = coordsSnapshot;

      // 4. Ballistic Tracer Rounds Effect when Firing MMG
      const cx = w / 2 + reticleOffset.x + shakeX;
      const cy = h / 2 + reticleOffset.y + shakeY;

      if (isFiring && ammoCount > 0) {
        for (let i = 0; i < 3; i++) {
          const progress = ((frameCount * 0.18 + i * 0.33) % 1);
          const startX = w * 0.52;
          const startY = h * 0.96;
          const curX = startX + (cx - startX) * progress + (Math.random() - 0.5) * 6;
          const curY = startY + (cy - startY) * progress + (Math.random() - 0.5) * 6;

          ctx.beginPath();
          ctx.moveTo(curX, curY);
          ctx.lineTo(
            curX - (cx - startX) * 0.12,
            curY - (cy - startY) * 0.12
          );
          ctx.strokeStyle = i % 2 === 0 ? '#fbbf24' : '#ef4444';
          ctx.lineWidth = 3 * (1 - progress * 0.6);
          ctx.stroke();
        }

        // Muzzle flash glow at bottom
        const flashGrad = ctx.createRadialGradient(w * 0.5, h, 5, w * 0.5, h, 140);
        flashGrad.addColorStop(0, 'rgba(251, 191, 36, 0.45)');
        flashGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
        ctx.fillStyle = flashGrad;
        ctx.fillRect(0, h - 140, w, 140);
      }

      // 5. Precision Calibrated Ballistic Crosshair Reticle
      const reticleColor =
        sensorMode === 'IR' && irPalette === 'BLACK_HOT'
          ? '#dc2626'
          : isFiring
          ? '#ef4444'
          : '#f59e0b';

      ctx.strokeStyle = reticleColor;
      ctx.fillStyle = reticleColor;
      ctx.lineWidth = 1.5;

      // Outer tactical ring
      ctx.beginPath();
      ctx.arc(cx, cy, 34, 0, Math.PI * 2);
      ctx.strokeStyle =
        sensorMode === 'IR' && irPalette === 'BLACK_HOT'
          ? 'rgba(220, 38, 38, 0.45)'
          : 'rgba(245, 158, 11, 0.45)';
      ctx.stroke();

      // Crosshair stadia lines with center gap
      ctx.strokeStyle = reticleColor;
      const gap = 8;
      const len = 54;
      ctx.beginPath();
      ctx.moveTo(cx - len, cy);
      ctx.lineTo(cx - gap, cy);
      ctx.moveTo(cx + gap, cy);
      ctx.lineTo(cx + len, cy);
      ctx.moveTo(cx, cy - len);
      ctx.lineTo(cx, cy - gap);
      ctx.moveTo(cx, cy + gap);
      ctx.lineTo(cx, cy + len);
      ctx.stroke();

      // Mil-dot ticks along horizontal & vertical axes
      for (let m = -3; m <= 3; m++) {
        if (m === 0) continue;
        const offset = m * 14;
        ctx.fillRect(cx + offset - 1, cy - 2.5, 2, 5);
        ctx.fillRect(cx - 2.5, cy + offset - 1, 5, 2);
      }

      // Center aiming pip
      ctx.beginPath();
      ctx.arc(cx, cy, 2, 0, Math.PI * 2);
      ctx.fill();

      // Subtle scanline overlay for authentic military sensor look
      ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
      for (let sy = 0; sy < h; sy += 4) {
        ctx.fillRect(0, sy, w, 1);
      }

      ctx.restore();
      animationFrameId = requestAnimationFrame(render);
    };

    animationFrameId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animationFrameId);
  }, [
    sensorMode,
    aiEnabled,
    targets,
    lockedTargetId,
    panAngle,
    tiltAngle,
    reticleOffset,
    irPalette,
    confidenceThreshold,
    isFiring,
    ammoCount
  ]);

  // Handle clicking on a bounding box directly inside the camera feed
  const handleCanvasClick = (e) => {
    if (isReadOnly || !aiEnabled || !onSelectTarget) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    // Check if click intersects any detected bounding box (with generous touch padding)
    const pad = 12;
    for (const box of targetScreenCoordsRef.current) {
      if (
        clickX >= box.x - pad &&
        clickX <= box.x + box.w + pad &&
        clickY >= box.y - pad &&
        clickY <= box.y + box.h + pad
      ) {
        onSelectTarget(box.id === lockedTargetId ? null : box.id);
        return;
      }
    }
  };

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden bg-[#0A0C0E] select-none">
      <canvas
        ref={canvasRef}
        onClick={handleCanvasClick}
        className={`block w-full h-full ${
          !isReadOnly && aiEnabled ? 'cursor-crosshair' : 'cursor-default'
        }`}
      />

      {/* Top-Center Subtle Compass / Azimuth Tape */}
      <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 flex items-center gap-3 px-3 py-1 rounded bg-black/55 backdrop-blur-md border border-slate-800/80 text-[11px] font-mono text-slate-300">
        <span className="text-amber-400 font-semibold">{title}</span>
        <span className="text-slate-600">|</span>
        <span>
          AZM: <strong className="text-cyan-400">{panAngle >= 0 ? `+${panAngle.toFixed(1)}` : panAngle.toFixed(1)}°</strong>
        </span>
        <span>
          ELV: <strong className="text-cyan-400">{tiltAngle >= 0 ? `+${tiltAngle.toFixed(1)}` : tiltAngle.toFixed(1)}°</strong>
        </span>
        {(reticleOffset.x !== 0 || reticleOffset.y !== 0) && (
          <span className="text-[10px] text-amber-400/90">
            [CAL {reticleOffset.x > 0 ? `+${reticleOffset.x}` : reticleOffset.x},
            {reticleOffset.y > 0 ? `+${reticleOffset.y}` : reticleOffset.y}]
          </span>
        )}
      </div>
    </div>
  );
};

/**
 * Translucent Virtual 2-Axis Pan/Tilt Servo Joystick Overlay
 * Supports both mouse/touch drag thumbstick and precision directional nudge buttons.
 */
const ServoJoystickOverlay = ({
  label,
  pan,
  tilt,
  onMoveServo,
  panLimits = { min: -90, max: 90 },
  tiltLimits = { min: -25, max: 45 },
  speedMultiplier = 1.0
}) => {
  const padRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [knobPos, setKnobPos] = useState({ x: 0, y: 0 });
  const dragVectorRef = useRef({ vx: 0, vy: 0 });

  // Continuous servo slew while joystick is held off-center
  useEffect(() => {
    if (!dragging) return;
    const interval = setInterval(() => {
      const { vx, vy } = dragVectorRef.current;
      if (Math.abs(vx) > 0.05 || Math.abs(vy) > 0.05) {
        onMoveServo(vx * 1.4 * speedMultiplier, -vy * 1.1 * speedMultiplier);
      }
    }, 30);
    return () => clearInterval(interval);
  }, [dragging, onMoveServo, speedMultiplier]);

  const updateStickFromEvent = useCallback((clientX, clientY) => {
    if (!padRef.current) return;
    const rect = padRef.current.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const maxRadius = rect.width / 2 - 14;

    let dx = clientX - centerX;
    let dy = clientY - centerY;
    const dist = Math.hypot(dx, dy);

    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }

    setKnobPos({ x: dx, y: dy });
    dragVectorRef.current = { vx: dx / maxRadius, vy: dy / maxRadius };
  }, []);

  useEffect(() => {
    if (!dragging) return;
    const handleMove = (e) => {
      const point = e.touches ? e.touches[0] : e;
      updateStickFromEvent(point.clientX, point.clientY);
    };
    const handleUp = () => {
      setDragging(false);
      setKnobPos({ x: 0, y: 0 });
      dragVectorRef.current = { vx: 0, vy: 0 };
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    window.addEventListener('touchmove', handleMove, { passive: false });
    window.addEventListener('touchend', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      window.removeEventListener('touchmove', handleMove);
      window.removeEventListener('touchend', handleUp);
    };
  }, [dragging, updateStickFromEvent]);

  const startDrag = (e) => {
    e.preventDefault();
    setDragging(true);
    const point = e.touches ? e.touches[0] : e;
    updateStickFromEvent(point.clientX, point.clientY);
  };

  return (
    <div className="flex flex-col items-center gap-1.5 p-2.5 rounded-lg bg-black/55 backdrop-blur-md border border-slate-700/70 shadow-xl select-none">
      <div className="w-full flex items-center justify-between text-[10px] font-mono text-slate-400 px-0.5">
        <span className="text-amber-400 font-semibold tracking-wider">{label}</span>
        <span>SERVO</span>
      </div>

      {/* Circular Drag Thumbstick + Directional Nudge Buttons */}
      <div className="relative flex items-center justify-center w-28 h-28">
        {/* Nudge Up */}
        <button
          type="button"
          onClick={() => onMoveServo(0, 1.5)}
          title="Tilt Up"
          className="absolute top-0 left-1/2 -translate-x-1/2 z-10 p-0.5 rounded bg-slate-800/80 hover:bg-amber-500/30 text-slate-300 hover:text-amber-300 border border-slate-700/80 transition"
        >
          <ChevronUp className="w-3.5 h-3.5" />
        </button>
        {/* Nudge Down */}
        <button
          type="button"
          onClick={() => onMoveServo(0, -1.5)}
          title="Tilt Down"
          className="absolute bottom-0 left-1/2 -translate-x-1/2 z-10 p-0.5 rounded bg-slate-800/80 hover:bg-amber-500/30 text-slate-300 hover:text-amber-300 border border-slate-700/80 transition"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
        {/* Nudge Left */}
        <button
          type="button"
          onClick={() => onMoveServo(-1.5, 0)}
          title="Pan Left"
          className="absolute left-0 top-1/2 -translate-y-1/2 z-10 p-0.5 rounded bg-slate-800/80 hover:bg-amber-500/30 text-slate-300 hover:text-amber-300 border border-slate-700/80 transition"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        {/* Nudge Right */}
        <button
          type="button"
          onClick={() => onMoveServo(1.5, 0)}
          title="Pan Right"
          className="absolute right-0 top-1/2 -translate-y-1/2 z-10 p-0.5 rounded bg-slate-800/80 hover:bg-amber-500/30 text-slate-300 hover:text-amber-300 border border-slate-700/80 transition"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>

        {/* Analog Stick Base */}
        <div
          ref={padRef}
          onMouseDown={startDrag}
          onTouchStart={startDrag}
          className="relative w-20 h-20 rounded-full bg-slate-900/90 border border-slate-600/80 shadow-inner flex items-center justify-center cursor-grab active:cursor-grabbing"
        >
          {/* Crosshair guide lines inside pad */}
          <div className="absolute w-full h-[1px] bg-slate-700/50 pointer-events-none" />
          <div className="absolute h-full w-[1px] bg-slate-700/50 pointer-events-none" />

          {/* Draggable Thumb Knob */}
          <div
            style={{
              transform: `translate(${knobPos.x}px, ${knobPos.y}px)`
            }}
            className={`w-7 h-7 rounded-full border-2 flex items-center justify-center transition-colors ${
              dragging
                ? 'bg-amber-500/90 border-amber-200 shadow-[0_0_12px_rgba(245,158,11,0.7)]'
                : 'bg-slate-700/95 border-slate-400 hover:border-amber-400'
            }`}
          >
            <div className="w-2 h-2 rounded-full bg-white/90" />
          </div>
        </div>
      </div>

      {/* Live Pan / Tilt Servo Readout */}
      <div className="w-full grid grid-cols-2 gap-1 pt-1 border-t border-slate-800 text-[10px] font-mono text-center">
        <div className="bg-slate-900/80 rounded px-1 py-0.5">
          <span className="text-slate-500 block text-[9px]">PAN</span>
          <span className="text-cyan-400 font-semibold">{pan.toFixed(1)}°</span>
        </div>
        <div className="bg-slate-900/80 rounded px-1 py-0.5">
          <span className="text-slate-500 block text-[9px]">TILT</span>
          <span className="text-cyan-400 font-semibold">{tilt.toFixed(1)}°</span>
        </div>
      </div>
    </div>
  );
};

/**
 * Main Fire Control & Turret HUD Application
 */
export default function App() {
  // Primary Top-Bar Navigation State ('COMMANDER' | 'GUNNER' | 'CONFIGURATION')
  const [activeTab, setActiveTab] = useState('GUNNER');
  const [eStopActive, setEStopActive] = useState(false);

  // ---------------- GUNNER STATION STATE ----------------
  const [gunnerSensor, setGunnerSensor] = useState('EO'); // 'EO' | 'IR'
  const [gunnerAiEnabled, setGunnerAiEnabled] = useState(true);
  const [gunnerLockedTarget, setGunnerLockedTarget] = useState('TGT-01');
  const [gunnerServo, setGunnerServo] = useState({ pan: 0.0, tilt: 0.0 });
  const [gunnerCalOffset, setGunnerCalOffset] = useState({ x: 0, y: 0 });
  const [gunnerHardwareSwitchArmed, setGunnerHardwareSwitchArmed] = useState(false);

  // ---------------- COMMANDER MMG STATION STATE ----------------
  const [cmdMmgSensor, setCmdMmgSensor] = useState('IR'); // 'EO' | 'IR'
  const [cmdMmgAiEnabled, setCmdMmgAiEnabled] = useState(true);
  const [cmdMmgLockedTarget, setCmdMmgLockedTarget] = useState('TGT-02');
  const [cmdMmgServo, setCmdMmgServo] = useState({ pan: 0.0, tilt: 0.0 });
  const [cmdMmgCalOffset, setCmdMmgCalOffset] = useState({ x: 0, y: 0 });

  // Commander Weapon Safety & Firing State
  const [weaponSafetyUnlocked, setWeaponSafetyUnlocked] = useState(false);
  const [isFiringMmg, setIsFiringMmg] = useState(false);
  const [mmgAmmoCount, setMmgAmmoCount] = useState(250);

  // ---------------- CONFIGURATION & CALIBRATION STATE ----------------
  const [irPalette, setIrPalette] = useState('WHITE_HOT'); // 'WHITE_HOT' | 'BLACK_HOT' | 'IRONBOW'
  const [aiConfidenceThreshold, setAiConfidenceThreshold] = useState(0.65);
  const [servoSpeed, setServoSpeed] = useState(1.0);
  const [servoDeadzone, setServoDeadzone] = useState(0.05);
  const [gunnerLimits, setGunnerLimits] = useState({ minPan: -120, maxPan: 120, minTilt: -20, maxTilt: 55 });
  const [cmdLimits, setCmdLimits] = useState({ minPan: -180, maxPan: 180, minTilt: -15, maxTilt: 65 });

  // Zeroing / Homing Animation States
  const [zeroingStatus, setZeroingStatus] = useState({
    gunner: 'IDLE', // 'IDLE' | 'HOMING' | 'COMPLETE'
    commander: 'IDLE'
  });
  const [configToast, setConfigToast] = useState(null);

  // Simulated Field Targets for Gunner & Commander Feeds
  const [gunnerTargets] = useState([
    {
      id: 'TGT-01',
      label: 'T-72 MBT',
      type: 'ARMORED_APC',
      baseX: -140,
      baseY: 45,
      patrolRadius: 95,
      speed: 0.55,
      phase: 0.4,
      width: 78,
      height: 44,
      confidence: 0.94,
      range: 1240
    },
    {
      id: 'TGT-02',
      label: 'RECON UAV',
      type: 'UAV_DRONE',
      baseX: 110,
      baseY: -65,
      patrolRadius: 130,
      speed: 1.15,
      phase: 1.8,
      width: 54,
      height: 32,
      confidence: 0.88,
      range: 860
    },
    {
      id: 'TGT-03',
      label: 'LTV-4X4',
      type: 'LIGHT_VEHICLE',
      baseX: 185,
      baseY: 85,
      patrolRadius: 75,
      speed: 0.75,
      phase: 3.1,
      width: 66,
      height: 38,
      confidence: 0.76,
      range: 1580
    }
  ]);

  const [cmdMmgTargets] = useState([
    {
      id: 'TGT-01',
      label: 'T-72 MBT',
      type: 'ARMORED_APC',
      baseX: -110,
      baseY: 50,
      patrolRadius: 85,
      speed: 0.55,
      phase: 0.4,
      width: 74,
      height: 42,
      confidence: 0.91,
      range: 1215
    },
    {
      id: 'TGT-02',
      label: 'RECON UAV',
      type: 'UAV_DRONE',
      baseX: 65,
      baseY: -55,
      patrolRadius: 115,
      speed: 1.15,
      phase: 1.8,
      width: 56,
      height: 34,
      confidence: 0.95,
      range: 840
    },
    {
      id: 'TGT-04',
      label: 'INFANTRY SQD',
      type: 'LIGHT_VEHICLE',
      baseX: -30,
      baseY: 110,
      patrolRadius: 60,
      speed: 0.45,
      phase: 2.4,
      width: 58,
      height: 34,
      confidence: 0.72,
      range: 620
    }
  ]);

  // Servo Movement Handlers with Limit Clamping & E-Stop check
  const moveGunnerServo = useCallback(
    (dPan, dTilt) => {
      if (eStopActive) return;
      setGunnerServo((prev) => ({
        pan: Math.max(gunnerLimits.minPan, Math.min(gunnerLimits.maxPan, +(prev.pan + dPan).toFixed(2))),
        tilt: Math.max(gunnerLimits.minTilt, Math.min(gunnerLimits.maxTilt, +(prev.tilt + dTilt).toFixed(2)))
      }));
    },
    [eStopActive, gunnerLimits]
  );

  const moveCmdMmgServo = useCallback(
    (dPan, dTilt) => {
      if (eStopActive) return;
      setCmdMmgServo((prev) => ({
        pan: Math.max(cmdLimits.minPan, Math.min(cmdLimits.maxPan, +(prev.pan + dPan).toFixed(2))),
        tilt: Math.max(cmdLimits.minTilt, Math.min(cmdLimits.maxTilt, +(prev.tilt + dTilt).toFixed(2)))
      }));
    },
    [eStopActive, cmdLimits]
  );

  // Decrement MMG ammunition while firing button is held
  useEffect(() => {
    if (!isFiringMmg || !weaponSafetyUnlocked || eStopActive) {
      setIsFiringMmg(false);
      return;
    }
    const fireTimer = setInterval(() => {
      setMmgAmmoCount((prev) => {
        if (prev <= 1) {
          setIsFiringMmg(false);
          return 0;
        }
        return prev - 1;
      });
    }, 85); // ~700 RPM cyclic rate simulation
    return () => clearInterval(fireTimer);
  }, [isFiringMmg, weaponSafetyUnlocked, eStopActive]);

  // Re-lock safety automatically if E-Stop is engaged
  useEffect(() => {
    if (eStopActive) {
      setWeaponSafetyUnlocked(false);
      setIsFiringMmg(false);
    }
  }, [eStopActive]);

  // Automated Zeroing / Servo Homing Sequence
  const triggerAutoZero = (station) => {
    if (eStopActive) {
      setConfigToast('CANNOT ZERO: MASTER E-STOP ENGAGED');
      setTimeout(() => setConfigToast(null), 2600);
      return;
    }

    if (station === 'GUNNER' || station === 'ALL') {
      setZeroingStatus((prev) => ({ ...prev, gunner: 'HOMING' }));
      setTimeout(() => {
        setGunnerServo({ pan: 0.0, tilt: 0.0 });
        setZeroingStatus((prev) => ({ ...prev, gunner: 'COMPLETE' }));
        setTimeout(() => setZeroingStatus((prev) => ({ ...prev, gunner: 'IDLE' })), 2500);
      }, 900);
    }

    if (station === 'COMMANDER' || station === 'ALL') {
      setZeroingStatus((prev) => ({ ...prev, commander: 'HOMING' }));
      setTimeout(() => {
        setCmdMmgServo({ pan: 0.0, tilt: 0.0 });
        setZeroingStatus((prev) => ({ ...prev, commander: 'COMPLETE' }));
        setTimeout(() => setZeroingStatus((prev) => ({ ...prev, commander: 'IDLE' })), 2500);
      }, 1100);
    }

    setConfigToast(
      station === 'ALL'
        ? 'EXECUTING DUAL-TURRET SERVO ZERO HOMING...'
        : `HOMING ${station} TURRET TO 0.0° AZM / 0.0° ELV...`
    );
    setTimeout(() => setConfigToast(null), 2800);
  };

  const activeGunnerTargetObj = gunnerTargets.find((t) => t.id === gunnerLockedTarget);
  const activeCmdTargetObj = cmdMmgTargets.find((t) => t.id === cmdMmgLockedTarget);

  return (
    <div className="w-screen h-screen overflow-hidden flex flex-col bg-[#0A0C0E] text-slate-100 font-sans select-none">
      {/* ==================== SLIM TOP NAVIGATION BAR (44px) ==================== */}
      <header className="h-[44px] shrink-0 px-3 bg-[#0D1014] border-b border-[#1E242B] flex items-center justify-between z-30">
        {/* Left: System Status Telemetry */}
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <div className="flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${
                eStopActive ? 'bg-red-500 animate-ping' : 'bg-emerald-400 animate-pulse'
              }`}
            />
            <span className="font-bold tracking-wider text-slate-200">
              FCS-CORE // {eStopActive ? <span className="text-red-400">HALTED</span> : <span className="text-emerald-400">ACTIVE</span>}
            </span>
          </div>
          <span className="hidden md:inline text-slate-600">|</span>
          <span className="hidden md:inline text-slate-400">
            BUS: <strong className="text-cyan-400">28.4V</strong>
          </span>
          <span className="hidden lg:inline text-slate-400">
            LAT: <strong className="text-slate-200">4ms</strong>
          </span>
        </div>

        {/* Center: 3 Primary Navigation Tabs */}
        <nav className="flex items-center gap-1 bg-[#13171D] p-1 rounded border border-[#1E242B]">
          {[
            { id: 'COMMANDER', label: 'COMMANDER', icon: Shield },
            { id: 'GUNNER', label: 'GUNNER', icon: Crosshair },
            { id: 'CONFIGURATION', label: 'CONFIGURATION', icon: Settings }
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-mono font-semibold tracking-wider transition-all ${
                  isActive
                    ? 'bg-amber-500 text-black shadow-[0_0_12px_rgba(245,158,11,0.4)]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right: Master E-Stop / System Safe Indicator */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setEStopActive((prev) => !prev)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-mono font-bold border transition ${
              eStopActive
                ? 'bg-red-600 text-white border-red-400 shadow-[0_0_15px_rgba(239,68,68,0.65)]'
                : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-red-500/70 hover:text-red-400'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>{eStopActive ? 'E-STOP ENGAGED (RESET)' : 'SYS SAFE // E-STOP'}</span>
          </button>
        </div>
      </header>

      {/* ==================== MAIN CONTENT VIEWPORT (95%+ AREA) ==================== */}
      <main className="relative flex-1 w-full h-[calc(100vh-44px)] overflow-hidden">
        {/* =====================================================================
            TAB 1: GUNNER VIEW (FULL-BLEED MAXIMIZED CAMERA VIEWPORT)
           ===================================================================== */}
        {activeTab === 'GUNNER' && (
          <div className="relative w-full h-full">
            {/* Full-Viewport Primary Gunner Camera Feed */}
            <TacticalCameraFeed
              stationId="GUNNER"
              title="GUNNER PRIMARY OPTICS"
              sensorMode={gunnerSensor}
              aiEnabled={gunnerAiEnabled}
              targets={gunnerTargets}
              lockedTargetId={gunnerLockedTarget}
              onSelectTarget={setGunnerLockedTarget}
              panAngle={gunnerServo.pan}
              tiltAngle={gunnerServo.tilt}
              reticleOffset={gunnerCalOffset}
              irPalette={irPalette}
              confidenceThreshold={aiConfidenceThreshold}
            />

            {/* Top-Left Floating HUD Pill: EO / IR Sensor Mode Switcher */}
            <div className="absolute top-3 left-3 z-20 flex flex-col gap-2">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-black/60 backdrop-blur-md border border-slate-700/80 shadow-lg">
                <span className="px-2 text-[10px] font-mono text-slate-400">OPTICS:</span>
                <button
                  type="button"
                  onClick={() => setGunnerSensor('EO')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-mono font-semibold transition ${
                    gunnerSensor === 'EO'
                      ? 'bg-cyan-500 text-black shadow-[0_0_10px_rgba(6,182,212,0.5)]'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>EO (OPTICAL)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGunnerSensor('IR')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-mono font-semibold transition ${
                    gunnerSensor === 'IR'
                      ? 'bg-amber-500 text-black shadow-[0_0_10px_rgba(245,158,11,0.5)]'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Flame className="w-3.5 h-3.5" />
                  <span>IR (THERMAL)</span>
                </button>
              </div>

              {/* Active Target Lock Telemetry Pill */}
              {gunnerAiEnabled && activeGunnerTargetObj && (
                <div className="p-2.5 rounded-lg bg-black/60 backdrop-blur-md border border-red-500/60 shadow-lg font-mono text-xs max-w-[250px]">
                  <div className="flex items-center justify-between text-red-400 font-bold mb-1">
                    <span className="flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5 animate-pulse" />
                      LOCKED: {activeGunnerTargetObj.id}
                    </span>
                    <button
                      type="button"
                      onClick={() => setGunnerLockedTarget(null)}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-red-950/80 text-red-300 hover:bg-red-800"
                    >
                      DROP
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] text-slate-300">
                    <span className="text-slate-500">CLASS:</span>
                    <span className="text-right font-semibold">{activeGunnerTargetObj.label}</span>
                    <span className="text-slate-500">RANGE:</span>
                    <span className="text-right text-amber-400">{activeGunnerTargetObj.range} m</span>
                    <span className="text-slate-500">CONF:</span>
                    <span className="text-right text-cyan-400">
                      {Math.round(activeGunnerTargetObj.confidence * 100)}%
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Top-Right Floating HUD Pill: AI Detection Stream Toggle + Quick Target Selector */}
            <div className="absolute top-3 right-3 z-20 flex flex-col items-end gap-2">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-black/60 backdrop-blur-md border border-slate-700/80 shadow-lg">
                <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                <span className="text-[11px] font-mono text-slate-300">AI DETECTION STREAM:</span>
                <button
                  type="button"
                  onClick={() => setGunnerAiEnabled((prev) => !prev)}
                  className={`px-2.5 py-0.5 rounded text-xs font-mono font-bold transition ${
                    gunnerAiEnabled
                      ? 'bg-emerald-500 text-black shadow-[0_0_10px_rgba(16,185,129,0.5)]'
                      : 'bg-slate-800 text-slate-400 border border-slate-700'
                  }`}
                >
                  {gunnerAiEnabled ? 'ON' : 'OFF'}
                </button>
              </div>

              {/* Compact Target Selection List (Click target on video OR pick from list) */}
              {gunnerAiEnabled && (
                <div className="flex flex-col gap-1 p-2 rounded-lg bg-black/55 backdrop-blur-md border border-slate-700/70 font-mono text-[11px] min-w-[205px]">
                  <div className="text-[10px] text-slate-400 flex items-center justify-between px-1">
                    <span>DETECTED TARGETS</span>
                    <span className="text-cyan-400">{gunnerTargets.length} ACT</span>
                  </div>
                  {gunnerTargets.map((t) => {
                    const selected = gunnerLockedTarget === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setGunnerLockedTarget(selected ? null : t.id)}
                        className={`flex items-center justify-between px-2 py-1 rounded text-left transition ${
                          selected
                            ? 'bg-red-500/25 border border-red-500/80 text-white'
                            : 'bg-slate-900/70 hover:bg-slate-800 text-slate-300 border border-transparent'
                        }`}
                      >
                        <span className="font-semibold">
                          {selected ? '◉ ' : '○ '}
                          {t.id} · {t.label}
                        </span>
                        <span className="text-[10px] text-amber-400">{t.range}m</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bottom-Left Status Badge: Hardware-Only Trigger Notice (NO Software Fire Button) */}
            <div className="absolute bottom-3 left-3 z-20 flex items-center gap-2.5 px-3 py-2 rounded-lg bg-black/65 backdrop-blur-md border border-slate-700/80 shadow-lg font-mono">
              <div
                className={`p-1.5 rounded ${
                  gunnerHardwareSwitchArmed
                    ? 'bg-amber-500/20 text-amber-400 border border-amber-500/50'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                <Zap className="w-4 h-4" />
              </div>
              <div className="flex flex-col">
                <span className="text-[10px] text-slate-400 tracking-wider">
                  FIRING CONTROL: EXTERNAL PHYSICAL SWITCH ONLY
                </span>
                <div className="flex items-center gap-2 mt-0.5">
                  <span
                    className={`text-xs font-bold ${
                      gunnerHardwareSwitchArmed ? 'text-amber-400' : 'text-emerald-400'
                    }`}
                  >
                    HW TRIGGER: {gunnerHardwareSwitchArmed ? 'ARMED BY GRIP SWITCH' : 'HARDWARE SAFE'}
                  </span>
                  {/* Small simulation toggle to test external physical switch telemetry */}
                  <button
                    type="button"
                    onClick={() => setGunnerHardwareSwitchArmed((p) => !p)}
                    className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600"
                    title="Simulate external physical grip switch state"
                  >
                    SIM HW-SW
                  </button>
                </div>
              </div>
            </div>

            {/* Bottom-Right Floating Translucent 2-Axis Pan/Tilt Servo Joystick */}
            <div className="absolute bottom-3 right-3 z-20">
              <ServoJoystickOverlay
                label="GUNNER GIMBAL"
                pan={gunnerServo.pan}
                tilt={gunnerServo.tilt}
                onMoveServo={moveGunnerServo}
                panLimits={{ min: gunnerLimits.minPan, max: gunnerLimits.maxPan }}
                tiltLimits={{ min: gunnerLimits.minTilt, max: gunnerLimits.maxTilt }}
                speedMultiplier={servoSpeed}
              />
            </div>
          </div>
        )}

        {/* =====================================================================
            TAB 2: COMMANDER VIEW (50% / 50% SPLIT SCREEN + FIRE INTERLOCK)
           ===================================================================== */}
        {activeTab === 'COMMANDER' && (
          <div className="relative w-full h-full grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#1E242B]">
            {/* ---------------- LEFT PANE (50%): GUNNER MIRROR FEED ---------------- */}
            <div className="relative w-full h-full overflow-hidden">
              <TacticalCameraFeed
                stationId="GUNNER_MIRROR"
                title={`GUNNER FEED MIRROR [${gunnerSensor}]`}
                sensorMode={gunnerSensor}
                aiEnabled={gunnerAiEnabled}
                targets={gunnerTargets}
                lockedTargetId={gunnerLockedTarget}
                panAngle={gunnerServo.pan}
                tiltAngle={gunnerServo.tilt}
                reticleOffset={gunnerCalOffset}
                irPalette={irPalette}
                confidenceThreshold={aiConfidenceThreshold}
                isReadOnly={true}
              />

              {/* Top-Left Read-Only Sync Badge */}
              <div className="absolute top-3 left-3 z-20 flex flex-col gap-1.5 pointer-events-none">
                <div className="flex items-center gap-2 px-2.5 py-1 rounded bg-black/60 backdrop-blur-md border border-slate-700/80 font-mono text-[11px]">
                  <Radio className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
                  <span className="text-slate-200 font-semibold">GUNNER SYNC</span>
                  <span className="px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-300 border border-cyan-700/60 text-[10px]">
                    {gunnerSensor}
                  </span>
                  <span className="px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 text-[10px]">
                    AI:{gunnerAiEnabled ? 'ON' : 'OFF'}
                  </span>
                </div>

                {gunnerAiEnabled && activeGunnerTargetObj && (
                  <div className="px-2.5 py-1 rounded bg-black/60 backdrop-blur-md border border-red-500/50 font-mono text-[11px] text-red-300">
                    GUNNER LOCK: <strong>{activeGunnerTargetObj.id}</strong> ({activeGunnerTargetObj.range}m)
                  </div>
                )}
              </div>

              {/* Bottom-Left Gunner Status Summary */}
              <div className="absolute bottom-3 left-3 z-20 px-2.5 py-1 rounded bg-black/55 backdrop-blur-md border border-slate-800 font-mono text-[10px] text-slate-400 pointer-events-none">
                SLAVED VIDEO STREAM · READ-ONLY TELEMETRY
              </div>
            </div>

            {/* ---------------- RIGHT PANE (50%): COMMANDER MMG FEED ---------------- */}
            <div className="relative w-full h-full overflow-hidden">
              <TacticalCameraFeed
                stationId="COMMANDER_MMG"
                title={`COMMANDER MMG [${cmdMmgSensor}]`}
                sensorMode={cmdMmgSensor}
                aiEnabled={cmdMmgAiEnabled}
                targets={cmdMmgTargets}
                lockedTargetId={cmdMmgLockedTarget}
                onSelectTarget={setCmdMmgLockedTarget}
                panAngle={cmdMmgServo.pan}
                tiltAngle={cmdMmgServo.tilt}
                reticleOffset={cmdMmgCalOffset}
                irPalette={irPalette}
                confidenceThreshold={aiConfidenceThreshold}
                isFiring={isFiringMmg}
                ammoCount={mmgAmmoCount}
              />

              {/* Top-Left MMG Sensor Toggle (EO / IR) & Locked Target Readout */}
              <div className="absolute top-3 left-3 z-20 flex flex-col gap-1.5">
                <div className="flex items-center gap-1 p-1 rounded bg-black/60 backdrop-blur-md border border-slate-700/80">
                  <button
                    type="button"
                    onClick={() => setCmdMmgSensor('EO')}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition ${
                      cmdMmgSensor === 'EO' ? 'bg-cyan-500 text-black' : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    EO
                  </button>
                  <button
                    type="button"
                    onClick={() => setCmdMmgSensor('IR')}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition ${
                      cmdMmgSensor === 'IR' ? 'bg-amber-500 text-black' : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    IR
                  </button>
                </div>

                {cmdMmgAiEnabled && activeCmdTargetObj && (
                  <div className="px-2.5 py-1 rounded bg-black/65 backdrop-blur-md border border-red-500/60 font-mono text-[11px] text-red-300 flex items-center gap-2">
                    <span>
                      MMG LOCK: <strong>{activeCmdTargetObj.id}</strong> ({activeCmdTargetObj.range}m)
                    </span>
                    <button
                      type="button"
                      onClick={() => setCmdMmgLockedTarget(null)}
                      className="text-[9px] px-1 rounded bg-red-950 text-red-200 hover:bg-red-800"
                    >
                      X
                    </button>
                  </div>
                )}
              </div>

              {/* Top-Right MMG AI Detection Stream Toggle + Target Selector */}
              <div className="absolute top-3 right-3 z-20 flex flex-col items-end gap-1.5">
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-black/60 backdrop-blur-md border border-slate-700/80 font-mono text-[11px]">
                  <span className="text-slate-300">MMG AI:</span>
                  <button
                    type="button"
                    onClick={() => setCmdMmgAiEnabled((p) => !p)}
                    className={`px-2 py-0.5 rounded font-bold transition ${
                      cmdMmgAiEnabled ? 'bg-emerald-500 text-black' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {cmdMmgAiEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>

                {cmdMmgAiEnabled && (
                  <div className="flex flex-col gap-1 p-1.5 rounded bg-black/55 backdrop-blur-md border border-slate-700/70 font-mono text-[10px]">
                    {cmdMmgTargets.map((t) => {
                      const isSel = cmdMmgLockedTarget === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setCmdMmgLockedTarget(isSel ? null : t.id)}
                          className={`px-2 py-0.5 rounded text-left transition ${
                            isSel
                              ? 'bg-red-500/30 border border-red-500 text-white'
                              : 'bg-slate-900/70 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          {isSel ? '◉ ' : '○ '}
                          {t.id} ({t.range}m)
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Bottom-Right MMG Pan/Tilt Joystick Overlay */}
              <div className="absolute bottom-3 right-3 z-20">
                <ServoJoystickOverlay
                  label="MMG TURRET"
                  pan={cmdMmgServo.pan}
                  tilt={cmdMmgServo.tilt}
                  onMoveServo={moveCmdMmgServo}
                  panLimits={{ min: cmdLimits.minPan, max: cmdLimits.maxPan }}
                  tiltLimits={{ min: cmdLimits.minTilt, max: cmdLimits.maxTilt }}
                  speedMultiplier={servoSpeed}
                />
              </div>
            </div>

            {/* ---------------- BOTTOM-CENTER FLOATING WEAPON SAFETY & FIRE BAR ---------------- */}
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 px-3.5 py-2 rounded-xl bg-black/75 backdrop-blur-lg border border-slate-700/90 shadow-2xl font-mono">
              {/* Guarded Weapon Safety Lock / Unlock Toggle */}
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-400 hidden sm:inline">MMG SAFETY:</span>
                <button
                  type="button"
                  disabled={eStopActive}
                  onClick={() => {
                    setWeaponSafetyUnlocked((prev) => {
                      if (prev) setIsFiringMmg(false);
                      return !prev;
                    });
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                    weaponSafetyUnlocked
                      ? 'bg-amber-500/20 text-amber-300 border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.35)]'
                      : 'bg-slate-900 text-slate-300 border-slate-600 hover:border-slate-400'
                  } disabled:opacity-40`}
                >
                  {weaponSafetyUnlocked ? (
                    <>
                      <Unlock className="w-3.5 h-3.5 text-amber-400" />
                      <span>UNLOCKED</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5 text-emerald-400" />
                      <span>LOCKED</span>
                    </>
                  )}
                </button>
              </div>

              {/* Fire MMG Action Button (Enabled ONLY when Safety is UNLOCKED) */}
              <button
                type="button"
                disabled={!weaponSafetyUnlocked || eStopActive || mmgAmmoCount <= 0}
                onMouseDown={() => weaponSafetyUnlocked && setIsFiringMmg(true)}
                onMouseUp={() => setIsFiringMmg(false)}
                onMouseLeave={() => setIsFiringMmg(false)}
                onTouchStart={(e) => {
                  e.preventDefault();
                  if (weaponSafetyUnlocked) setIsFiringMmg(true);
                }}
                onTouchEnd={() => setIsFiringMmg(false)}
                className={`flex items-center gap-2 px-5 py-2 rounded-lg text-xs font-extrabold tracking-wider border transition-all ${
                  !weaponSafetyUnlocked || eStopActive
                    ? 'bg-slate-900/90 text-slate-600 border-slate-800 cursor-not-allowed'
                    : isFiringMmg
                    ? 'bg-red-600 text-white border-red-300 scale-95 shadow-[0_0_24px_rgba(239,68,68,0.9)]'
                    : 'bg-red-600/90 hover:bg-red-500 text-white border-red-400 shadow-[0_0_15px_rgba(239,68,68,0.5)] cursor-pointer'
                }`}
              >
                <Flame className={`w-4 h-4 ${isFiringMmg ? 'animate-bounce' : ''}`} />
                <span>{isFiringMmg ? 'FIRING MMG...' : 'FIRE MMG'}</span>
              </button>

              {/* Ammo Counter & Quick Reload */}
              <div className="flex items-center gap-1.5 pl-2 border-l border-slate-700 text-[11px]">
                <div>
                  <span className="text-[9px] text-slate-500 block">7.62MM</span>
                  <span className={`font-bold ${mmgAmmoCount < 50 ? 'text-red-400' : 'text-cyan-400'}`}>
                    {mmgAmmoCount} RDS
                  </span>
                </div>
                {mmgAmmoCount < 250 && (
                  <button
                    type="button"
                    onClick={() => setMmgAmmoCount(250)}
                    title="Reload 250-rd Belt"
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* =====================================================================
            TAB 3: CONFIGURATION & BORESIGHT CALIBRATION VIEW
           ===================================================================== */}
        {activeTab === 'CONFIGURATION' && (
          <div className="w-full h-full overflow-y-auto p-4 md:p-6 bg-[#0A0C0E]">
            <div className="max-w-7xl mx-auto flex flex-col gap-5">
              {/* Top Section Header + Master Dual-Station Auto-Zero Button */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1E242B]">
                <div>
                  <h1 className="text-base font-mono font-bold tracking-wider text-amber-400 flex items-center gap-2">
                    <Sliders className="w-4 h-4" />
                    BALLISTIC BORESIGHT & DUAL-TURRET SERVO CONFIGURATION
                  </h1>
                  <p className="text-xs text-slate-400 font-mono mt-0.5">
                    Align optical crosshairs to ballistic impact point and execute automated servo zero-point homing.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => triggerAutoZero('ALL')}
                  className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-mono text-xs font-bold shadow-[0_0_16px_rgba(245,158,11,0.35)] transition"
                >
                  <Compass className="w-4 h-4" />
                  <span>ZERO ALL STATIONS (AUTO-HOME)</span>
                </button>
              </div>

              {/* Status Banner Feedback */}
              {configToast && (
                <div className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-950/70 border border-cyan-500/60 text-cyan-200 font-mono text-xs">
                  <Activity className="w-4 h-4 text-cyan-400 animate-spin" />
                  <span>{configToast}</span>
                </div>
              )}

              {/* Two-Column Station Calibration Grid: Gunner vs Commander MMG */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* ---------- COLUMN 1: GUNNER TURRET & RETICLE CALIBRATION ---------- */}
                <section className="p-4 rounded-xl bg-[#0F1318] border border-[#1E242B] flex flex-col gap-4">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                    <span className="font-mono text-xs font-bold text-cyan-400 tracking-wider">
                      01 // GUNNER PRIMARY STATION
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      SERVO: {gunnerServo.pan.toFixed(1)}° PAN / {gunnerServo.tilt.toFixed(1)}° TILT
                    </span>
                  </div>

                  {/* Interactive Crosshair Boresight Alignment Preview */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <div className="relative h-44 rounded-lg bg-[#07090B] border border-slate-800 overflow-hidden flex items-center justify-center">
                      {/* Fixed Ballistic Impact Reference Point (True Barrel Axis) */}
                      <div className="absolute flex flex-col items-center pointer-events-none">
                        <div className="w-3 h-3 rounded-full border border-emerald-400/80 flex items-center justify-center">
                          <div className="w-1 h-1 rounded-full bg-emerald-400" />
                        </div>
                        <span className="text-[9px] font-mono text-emerald-400/80 mt-0.5">IMPACT POI</span>
                      </div>

                      {/* Adjustable Screen Crosshair Overlay */}
                      <div
                        style={{
                          transform: `translate(${gunnerCalOffset.x}px, ${gunnerCalOffset.y}px)`
                        }}
                        className="relative flex items-center justify-center pointer-events-none transition-transform duration-75"
                      >
                        <div className="w-16 h-[1px] bg-amber-400" />
                        <div className="h-16 w-[1px] bg-amber-400 absolute" />
                        <div className="w-6 h-6 rounded-full border border-amber-400/70 absolute" />
                      </div>

                      <span className="absolute bottom-1.5 left-2 text-[9px] font-mono text-slate-500">
                        OFFSET: X={gunnerCalOffset.x}px, Y={gunnerCalOffset.y}px
                      </span>
                    </div>

                    {/* Fine X/Y Offset Stepper Controls */}
                    <div className="flex flex-col gap-2 font-mono text-xs">
                      <span className="text-[11px] text-slate-300 font-semibold">
                        CROSSHAIR BORESIGHT ALIGNMENT
                      </span>
                      <div className="grid grid-cols-3 gap-1.5 w-32 mx-auto my-1">
                        <div />
                        <button
                          type="button"
                          onClick={() => setGunnerCalOffset((p) => ({ ...p, y: p.y - 2 }))}
                          className="p-2 rounded bg-slate-800 hover:bg-amber-500/30 border border-slate-700 flex justify-center"
                        >
                          <ChevronUp className="w-4 h-4" />
                        </button>
                        <div />
                        <button
                          type="button"
                          onClick={() => setGunnerCalOffset((p) => ({ ...p, x: p.x - 2 }))}
                          className="p-2 rounded bg-slate-800 hover:bg-amber-500/30 border border-slate-700 flex justify-center"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setGunnerCalOffset({ x: 0, y: 0 })}
                          title="Reset Offset to 0,0"
                          className="p-2 rounded bg-slate-900 hover:bg-slate-700 border border-slate-700 text-[10px] text-amber-400 font-bold"
                        >
                          0,0
                        </button>
                        <button
                          type="button"
                          onClick={() => setGunnerCalOffset((p) => ({ ...p, x: p.x + 2 }))}
                          className="p-2 rounded bg-slate-800 hover:bg-amber-500/30 border border-slate-700 flex justify-center"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                        <div />
                        <button
                          type="button"
                          onClick={() => setGunnerCalOffset((p) => ({ ...p, y: p.y + 2 }))}
                          className="p-2 rounded bg-slate-800 hover:bg-amber-500/30 border border-slate-700 flex justify-center"
                        >
                          <ChevronDown className="w-4 h-4" />
                        </button>
                        <div />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setConfigToast(
                            `GUNNER BORESIGHT SAVED (X: ${gunnerCalOffset.x}px, Y: ${gunnerCalOffset.y}px)`
                          );
                          setTimeout(() => setConfigToast(null), 2400);
                        }}
                        className="w-full py-1.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/50 text-[11px] font-semibold"
                      >
                        SAVE GUNNER BORESIGHT
                      </button>
                    </div>
                  </div>

                  {/* Gunner Automated Zeroing & Gimbal Stops */}
                  <div className="pt-3 border-t border-slate-800 flex flex-col gap-3 font-mono text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-slate-200 font-semibold block">GUNNER SERVO AUTO-ZERO</span>
                        <span className="text-[10px] text-slate-400">
                          Commands pan/tilt actuators to mechanical 0.0° home
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => triggerAutoZero('GUNNER')}
                        className="px-3 py-1.5 rounded bg-slate-800 hover:bg-amber-500 hover:text-black text-amber-400 border border-amber-500/40 font-bold text-[11px] transition"
                      >
                        {zeroingStatus.gunner === 'HOMING'
                          ? 'HOMING...'
                          : zeroingStatus.gunner === 'COMPLETE'
                          ? 'ZEROED ✓'
                          : 'ZERO GUNNER'}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <label className="bg-slate-900/90 p-2 rounded border border-slate-800">
                        <span className="text-slate-500 block text-[10px]">PAN TRAVEL LIMITS (°)</span>
                        <div className="flex items-center gap-1 mt-1">
                          <input
                            type="number"
                            value={gunnerLimits.minPan}
                            onChange={(e) =>
                              setGunnerLimits((p) => ({ ...p, minPan: Number(e.target.value) }))
                            }
                            className="w-full bg-black border border-slate-700 rounded px-1.5 py-0.5 text-cyan-400"
                          />
                          <span>to</span>
                          <input
                            type="number"
                            value={gunnerLimits.maxPan}
                            onChange={(e) =>
                              setGunnerLimits((p) => ({ ...p, maxPan: Number(e.target.value) }))
                            }
                            className="w-full bg-black border border-slate-700 rounded px-1.5 py-0.5 text-cyan-400"
                          />
                        </div>
                      </label>
                      <label className="bg-slate-900/90 p-2 rounded border border-slate-800">
                        <span className="text-slate-500 block text-[10px]">TILT ELEVATION LIMITS (°)</span>
                        <div className="flex items-center gap-1 mt-1">
                          <input
                            type="number"
                            value={gunnerLimits.minTilt}
                            onChange={(e) =>
                              setGunnerLimits((p) => ({ ...p, minTilt: Number(e.target.value) }))
                            }
                            className="w-full bg-black border border-slate-700 rounded px-1.5 py-0.5 text-cyan-400"
                          />
                          <span>to</span>
                          <input
                            type="number"
                            value={gunnerLimits.maxTilt}
                            onChange={(e) =>
                              setGunnerLimits((p) => ({ ...p, maxTilt: Number(e.target.value) }))
                            }
                            className="w-full bg-black border border-slate-700 rounded px-1.5 py-0.5 text-cyan-400"
                          />
                        </div>
                      </label>
                    </div>
                  </div>
                </section>

                {/* ---------- COLUMN 2: COMMANDER MMG TURRET & RETICLE CALIBRATION ---------- */}
                <section className="p-4 rounded-xl bg-[#0F1318] border border-[#1E242B] flex flex-col gap-4">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                    <span className="font-mono text-xs font-bold text-amber-400 tracking-wider">
                      02 // COMMANDER MMG STATION
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      SERVO: {cmdMmgServo.pan.toFixed(1)}° PAN / {cmdMmgServo.tilt.toFixed(1)}° TILT
                    </span>
                  </div>

                  {/* Interactive MMG Crosshair Boresight Alignment Preview */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <div className="relative h-44 rounded-lg bg-[#07090B] border border-slate-800 overflow-hidden flex items-center justify-center">
                      <div className="absolute flex flex-col items-center pointer-events-none">
                        <div className="w-3 h-3 rounded-full border border-emerald-400/80 flex items-center justify-center">
                          <div className="w-1 h-1 rounded-full bg-emerald-400" />
                        </div>
                        <span className="text-[9px] font-mono text-emerald-400/80 mt-0.5">MMG POI</span>
                      </div>

                      <div
                        style={{
                          transform: `translate(${cmdMmgCalOffset.x}px, ${cmdMmgCalOffset.y}px)`
                        }}
                        className="relative flex items-center justify-center pointer-events-none transition-transform duration-75"
                      >
                        <div className="w-16 h-[1px] bg-red-400" />
                        <div className="h-16 w-[1px] bg-red-400 absolute" />
                        <div className="w-6 h-6 rounded-full border border-red-400/70 absolute" />
                      </div>

                      <span className="absolute bottom-1.5 left-2 text-[9px] font-mono text-slate-500">
                        OFFSET: X={cmdMmgCalOffset.x}px, Y={cmdMmgCalOffset.y}px
                      </span>
                    </div>

                    {/* Fine X/Y Offset Stepper Controls */}
                    <div className="flex flex-col gap-2 font-mono text-xs">
                      <span className="text-[11px] text-slate-300 font-semibold">
                        MMG RETICLE BORESIGHT
                      </span>
                      <div className="grid grid-cols-3 gap-1.5 w-32 mx-auto my-1">
                        <div />
                        <button
                          type="button"
                          onClick={() => setCmdMmgCalOffset((p) => ({ ...p, y: p.y - 2 }))}
                          className="p-2 rounded bg-slate-800 hover:bg-amber-500/30 border border-slate-700 flex justify-center"
                        >
                          <ChevronUp className="w-4 h-4" />
                        </button>
                        <div />
                        <button
                          type="button"
                          onClick={() => setCmdMmgCalOffset((p) => ({ ...p, x: p.x - 2 }))}
                          className="p-2 rounded bg-slate-800 hover:bg-amber-500/30 border border-slate-700 flex justify-center"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCmdMmgCalOffset({ x: 0, y: 0 })}
                          title="Reset Offset to 0,0"
                          className="p-2 rounded bg-slate-900 hover:bg-slate-700 border border-slate-700 text-[10px] text-amber-400 font-bold"
                        >
                          0,0
                        </button>
                        <button
                          type="button"
                          onClick={() => setCmdMmgCalOffset((p) => ({ ...p, x: p.x + 2 }))}
                          className="p-2 rounded bg-slate-800 hover:bg-amber-500/30 border border-slate-700 flex justify-center"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                        <div />
                        <button
                          type="button"
                          onClick={() => setCmdMmgCalOffset((p) => ({ ...p, y: p.y + 2 }))}
                          className="p-2 rounded bg-slate-800 hover:bg-amber-500/30 border border-slate-700 flex justify-center"
                        >
                          <ChevronDown className="w-4 h-4" />
                        </button>
                        <div />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setConfigToast(
                            `COMMANDER MMG BORESIGHT SAVED (X: ${cmdMmgCalOffset.x}px, Y: ${cmdMmgCalOffset.y}px)`
                          );
                          setTimeout(() => setConfigToast(null), 2400);
                        }}
                        className="w-full py-1.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/50 text-[11px] font-semibold"
                      >
                        SAVE MMG BORESIGHT
                      </button>
                    </div>
                  </div>

                  {/* Commander Automated Zeroing & Gimbal Stops */}
                  <div className="pt-3 border-t border-slate-800 flex flex-col gap-3 font-mono text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-slate-200 font-semibold block">MMG SERVO AUTO-ZERO</span>
                        <span className="text-[10px] text-slate-400">
                          Commands MMG pan/tilt servos to 0.0° reference home
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => triggerAutoZero('COMMANDER')}
                        className="px-3 py-1.5 rounded bg-slate-800 hover:bg-amber-500 hover:text-black text-amber-400 border border-amber-500/40 font-bold text-[11px] transition"
                      >
                        {zeroingStatus.commander === 'HOMING'
                          ? 'HOMING...'
                          : zeroingStatus.commander === 'COMPLETE'
                          ? 'ZEROED ✓'
                          : 'ZERO MMG'}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <label className="bg-slate-900/90 p-2 rounded border border-slate-800">
                        <span className="text-slate-500 block text-[10px]">MMG PAN LIMITS (°)</span>
                        <div className="flex items-center gap-1 mt-1">
                          <input
                            type="number"
                            value={cmdLimits.minPan}
                            onChange={(e) =>
                              setCmdLimits((p) => ({ ...p, minPan: Number(e.target.value) }))
                            }
                            className="w-full bg-black border border-slate-700 rounded px-1.5 py-0.5 text-amber-400"
                          />
                          <span>to</span>
                          <input
                            type="number"
                            value={cmdLimits.maxPan}
                            onChange={(e) =>
                              setCmdLimits((p) => ({ ...p, maxPan: Number(e.target.value) }))
                            }
                            className="w-full bg-black border border-slate-700 rounded px-1.5 py-0.5 text-amber-400"
                          />
                        </div>
                      </label>
                      <label className="bg-slate-900/90 p-2 rounded border border-slate-800">
                        <span className="text-slate-500 block text-[10px]">MMG TILT LIMITS (°)</span>
                        <div className="flex items-center gap-1 mt-1">
                          <input
                            type="number"
                            value={cmdLimits.minTilt}
                            onChange={(e) =>
                              setCmdLimits((p) => ({ ...p, minTilt: Number(e.target.value) }))
                            }
                            className="w-full bg-black border border-slate-700 rounded px-1.5 py-0.5 text-amber-400"
                          />
                          <span>to</span>
                          <input
                            type="number"
                            value={cmdLimits.maxTilt}
                            onChange={(e) =>
                              setCmdLimits((p) => ({ ...p, maxTilt: Number(e.target.value) }))
                            }
                            className="w-full bg-black border border-slate-700 rounded px-1.5 py-0.5 text-amber-400"
                          />
                        </div>
                      </label>
                    </div>
                  </div>
                </section>
              </div>

              {/* Bottom Shared Sensor, AI & Servo Dynamics Panel */}
              <section className="p-4 rounded-xl bg-[#0F1318] border border-[#1E242B] grid grid-cols-1 md:grid-cols-3 gap-5 font-mono text-xs">
                {/* IR Thermal Color Palette */}
                <div className="flex flex-col gap-2">
                  <span className="text-slate-300 font-semibold">IR THERMAL SENSOR PALETTE</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'WHITE_HOT', label: 'WHITE-HOT' },
                      { id: 'BLACK_HOT', label: 'BLACK-HOT' },
                      { id: 'IRONBOW', label: 'IRONBOW' }
                    ].map((pal) => (
                      <button
                        key={pal.id}
                        type="button"
                        onClick={() => setIrPalette(pal.id)}
                        className={`py-2 px-2 rounded text-[10px] font-bold border transition ${
                          irPalette === pal.id
                            ? 'bg-amber-500 text-black border-amber-300'
                            : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {pal.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* AI Confidence Threshold */}
                <div className="flex flex-col gap-2">
                  <div className="flex justify-between">
                    <span className="text-slate-300 font-semibold">AI DETECTION THRESHOLD</span>
                    <span className="text-cyan-400 font-bold">{Math.round(aiConfidenceThreshold * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.4"
                    max="0.95"
                    step="0.05"
                    value={aiConfidenceThreshold}
                    onChange={(e) => setAiConfidenceThreshold(parseFloat(e.target.value))}
                    className="w-full accent-cyan-400 cursor-pointer mt-1"
                  />
                  <span className="text-[10px] text-slate-500">
                    Filters bounding boxes below confidence score on both feeds
                  </span>
                </div>

                {/* Joystick Slew Speed & Deadzone */}
                <div className="flex flex-col gap-2">
                  <div className="flex justify-between">
                    <span className="text-slate-300 font-semibold">SERVO JOYSTICK SLEW RATE</span>
                    <span className="text-amber-400 font-bold">{servoSpeed.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.4"
                    max="2.5"
                    step="0.1"
                    value={servoSpeed}
                    onChange={(e) => setServoSpeed(parseFloat(e.target.value))}
                    className="w-full accent-amber-400 cursor-pointer mt-1"
                  />
                  <div className="flex justify-between text-[10px] text-slate-500">
                    <span>DEADZONE: {(servoDeadzone * 100).toFixed(0)}%</span>
                    <button
                      type="button"
                      onClick={() => setServoDeadzone((d) => (d >= 0.15 ? 0.05 : +(d + 0.05).toFixed(2)))}
                      className="text-cyan-400 hover:underline"
                    >
                      CYCLE DEADZONE
                    </button>
                  </div>
                </div>
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}