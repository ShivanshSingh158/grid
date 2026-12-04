import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { describeCircuit, lcdLines } from '../services/monitor.ts';
import { thermalWireColor, type SolvedCircuitPhysics } from '../services/mnaSolver.ts';
import type { Connection, GridTelemetry } from '../types/grid.ts';
import type { InspectorData } from './CircuitStage.tsx';

type CameraPreset = 'iso' | 'top' | 'relays';

interface Scene3DProps {
  telemetry: GridTelemetry | null;
  connection: Connection;
  physics: SolvedCircuitPhysics;
  probeMode: boolean;
  activeData: InspectorData | null;
  sparkKeys: [number, number];
  hoverComp: (id: string) => {
    onPointerEnter: (e: ReactPointerEvent) => void;
    onPointerLeave: () => void;
    onFocus: () => void;
    onClick: (e: React.MouseEvent) => void;
    onKeyDown: (e: ReactKeyboardEvent) => void;
  };
  inspect: (data: InspectorData, isPin: boolean) => void;
  scheduleLeave: () => void;
}

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  iso: { pos: [0, 5.15, 5.45], target: [0, 0.08, 0.14] },
  top: { pos: [0, 7.65, 0.35], target: [0, 0, 0.06] },
  relays: { pos: [2.25, 2.35, 3.25], target: [2.18, 0.18, 0.92] },
};

function createChassisSilkscreenTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 824;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#dedcc7';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Clean drafting grid on chassis top
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.11)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= canvas.width; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 0; y <= canvas.height; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(51, 65, 85, 0.36)';
  ctx.lineWidth = 3;
  ctx.strokeRect(16, 16, canvas.width - 32, canvas.height - 32);

  // Non-overlapping chassis silkscreen labels aligned to component bays
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 19px "Inter", system-ui, sans-serif';
  ctx.fillText('BT1 · 11.1 V (3x18650)', 84, 52);
  ctx.fillText('SW1', 332, 46);
  ctx.fillText('U1 · LM2596 5V', 392, 312);
  ctx.fillText('U2 · ARDUINO UNO R3', 600, 48);
  ctx.fillText('BRANCH 1 (A0)', 902, 74);
  ctx.fillText('BRANCH 2 (A1)', 1068, 74);
  ctx.fillText('LCD1 · 16x2 I2C (0x27)', 242, 344);
  ctx.fillText('LP1 (12V)', 152, 524);
  ctx.fillText('LP2 (12V)', 374, 524);
  ctx.fillText('HC-05 BLUETOOTH SPP', 562, 788);
  ctx.fillText('K1 (#1)', 846, 782);
  ctx.fillText('K2 (#2)', 982, 782);
  ctx.fillText('K3 (BACK UP)', 1094, 782);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function drawLcdCanvas(
  ctx: CanvasRenderingContext2D,
  line1: string,
  line2: string,
  powered: boolean,
  backup: number | null,
) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;

  if (!powered) {
    ctx.fillStyle = '#1e293b';
  } else {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, backup ? '#075985' : '#10349e');
    grad.addColorStop(1, backup ? '#0e7490' : '#1d4ed8');
    ctx.fillStyle = grad;
  }
  ctx.fillRect(0, 0, w, h);

  const cols = 16;
  const rows = 2;
  const padX = 24;
  const padY = 22;
  const cellW = (w - padX * 2) / cols;
  const cellH = (h - padY * 2) / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = powered ? 'rgba(0, 0, 0, 0.14)' : 'rgba(15, 23, 42, 0.35)';
      ctx.fillRect(padX + c * cellW + 2, padY + r * cellH + 3, cellW - 4, cellH - 6);
    }
  }

  ctx.font = 'bold 34px "JetBrains Mono", Consolas, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = powered ? '#e0f2fe' : '#64748b';
  const r1 = (powered ? line1 : 'LCD UNPOWERED   ').padEnd(16, ' ').slice(0, 16);
  const r2 = (powered ? line2 : 'SWITCH SW1 OFF  ').padEnd(16, ' ').slice(0, 16);
  ctx.fillText(r1, padX + 4, padY + cellH * 0.52, w - padX * 2 - 8);
  ctx.fillText(r2, padX + 4, padY + cellH * 1.52, w - padX * 2 - 8);
}

interface JumperWireProps {
  points: [number, number, number][];
  color: string;
  flow: boolean;
  current: number;
  energized?: boolean;
  highlighted?: boolean;
}

function JumperWire3D({ points, color, flow, current, energized = false, highlighted = false }: JumperWireProps) {
  const { curve, geometry } = useMemo(() => {
    const vectors = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const c = new THREE.CatmullRomCurve3(vectors, false, 'catmullrom', 0.12);
    const g = new THREE.TubeGeometry(c, 48, highlighted ? 0.023 : 0.016, 8, false);
    return { curve: c, geometry: g };
  }, [points, highlighted]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  const beadRefs = useRef<(THREE.Mesh | null)[]>([]);
  const speed = 0.24 + Math.min(5, Math.max(0, current)) * 0.14;

  useFrame((state) => {
    if (!flow) return;
    const tBase = state.clock.getElapsedTime() * speed;
    beadRefs.current.forEach((mesh, idx) => {
      if (!mesh) return;
      const u = (tBase + idx / 3) % 1;
      mesh.position.copy(curve.getPointAt(u));
    });
  });

  return (
    <group>
      <mesh geometry={geometry} castShadow>
        <meshStandardMaterial
          color={color}
          emissive={flow || highlighted ? color : '#000000'}
          emissiveIntensity={highlighted ? 0.9 : flow ? 0.28 : energized ? 0.08 : 0}
          roughness={0.38}
          metalness={0.14}
        />
      </mesh>
      {flow && [0, 1, 2].map((idx) => (
        <mesh key={idx} ref={(el) => { beadRefs.current[idx] = el; }}>
          <sphereGeometry args={[0.03, 10, 10]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
      ))}
    </group>
  );
}

function RelayCube3D({
  position,
  closed,
  powered,
  isTie,
  xray,
  sparkKey,
  highlighted,
  onHover,
  onUnhover,
  onSelect,
}: {
  position: [number, number, number];
  closed: boolean | undefined;
  powered: boolean;
  isTie: boolean;
  xray: boolean;
  sparkKey: number;
  highlighted: boolean;
  onHover: () => void;
  onUnhover: () => void;
  onSelect: () => void;
}) {
  const armRef = useRef<THREE.Group | null>(null);
  const sparkRef = useRef<THREE.Mesh | null>(null);
  const sparkLife = useRef(0);

  useEffect(() => {
    if (sparkKey > 0 && closed === false) {
      sparkLife.current = 1;
    }
  }, [sparkKey, closed]);

  useFrame((_, delta) => {
    if (armRef.current) {
      const targetAngle = closed ? 0 : 0.42;
      armRef.current.rotation.z = THREE.MathUtils.lerp(armRef.current.rotation.z, targetAngle, Math.min(1, delta * 14));
    }
    if (sparkRef.current) {
      sparkLife.current = Math.max(0, sparkLife.current - delta * 2.2);
      const s = sparkLife.current;
      sparkRef.current.visible = s > 0.02;
      sparkRef.current.scale.setScalar(0.6 + (1 - s) * 1.4);
      const mat = sparkRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = s;
    }
  });

  const activeColor = isTie ? '#22d3ee' : closed ? '#10b981' : closed === false ? '#ef4444' : '#64748b';

  return (
    <group
      position={position}
      onPointerOver={(e) => { e.stopPropagation(); onHover(); }}
      onPointerOut={(e) => { e.stopPropagation(); onUnhover(); }}
      onClick={(e) => { e.stopPropagation(); onSelect(); }}
    >
      <mesh position={[0, 0.02, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.56, 0.04, 1.02]} />
        <meshStandardMaterial color="#0f172a" roughness={0.65} metalness={0.2} emissive={highlighted ? '#0ea5e9' : '#000000'} emissiveIntensity={highlighted ? 0.35 : 0} />
      </mesh>

      {/* Blue 3-Pin Screw Terminal Block (NO=-0.14, COM=0, NC=+0.14 at z=+0.39) */}
      <mesh position={[0, 0.13, 0.39]} castShadow>
        <boxGeometry args={[0.44, 0.18, 0.18]} />
        <meshStandardMaterial color="#1d4ed8" roughness={0.45} />
      </mesh>
      {[-0.14, 0, 0.14].map((sx, idx) => (
        <mesh key={idx} position={[sx, 0.225, 0.39]}>
          <cylinderGeometry args={[0.032, 0.032, 0.015, 12]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.25} />
        </mesh>
      ))}

      {/* Back Header Pins (VCC=-0.13, IN=0, GND=+0.13 at z=-0.41) + Optocoupler + SMD LEDs */}
      <mesh position={[-0.12, 0.055, -0.35]}>
        <boxGeometry args={[0.14, 0.035, 0.12]} />
        <meshStandardMaterial color="#1e293b" roughness={0.5} />
      </mesh>
      {[-0.13, 0, 0.13].map((px, idx) => (
        <mesh key={idx} position={[px, 0.055, -0.43]}>
          <cylinderGeometry args={[0.015, 0.015, 0.05, 8]} />
          <meshStandardMaterial color="#eab308" metalness={0.9} roughness={0.2} />
        </mesh>
      ))}
      <mesh position={[0.15, 0.05, -0.34]}>
        <sphereGeometry args={[0.022, 10, 10]} />
        <meshStandardMaterial color="#22c55e" emissive={powered ? '#22c55e' : '#000000'} emissiveIntensity={powered ? 3.5 : 0} />
      </mesh>
      <mesh position={[0.07, 0.05, -0.34]}>
        <sphereGeometry args={[0.022, 10, 10]} />
        <meshStandardMaterial color={activeColor} emissive={powered ? activeColor : '#000000'} emissiveIntensity={powered ? 3.5 : 0} />
      </mesh>

      {/* Internal Copper Coil + Armature + Trip Spark */}
      <group position={[0, 0.18, -0.02]}>
        <mesh position={[-0.08, 0, -0.06]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.095, 0.095, 0.22, 18]} />
          <meshStandardMaterial color="#d97706" metalness={0.78} roughness={0.28} emissive={closed ? '#b45309' : '#000000'} emissiveIntensity={closed ? 0.3 : 0} />
        </mesh>
        <mesh position={[-0.08, 0.04, 0.08]}>
          <boxGeometry args={[0.14, 0.18, 0.05]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.85} roughness={0.3} />
        </mesh>
        <group position={[0.1, -0.04, 0.04]} ref={armRef}>
          <mesh position={[0, 0.11, 0]}>
            <boxGeometry args={[0.025, 0.22, 0.06]} />
            <meshStandardMaterial color={closed ? (isTie ? '#22d3ee' : '#facc15') : '#cbd5e1'} metalness={0.9} roughness={0.2} emissive={closed ? (isTie ? '#06b6d4' : '#f59e0b') : '#000000'} emissiveIntensity={closed ? 0.8 : 0} />
          </mesh>
        </group>
        <mesh position={[0.1, 0.07, 0.12]}>
          <cylinderGeometry args={[0.025, 0.025, 0.08, 10]} />
          <meshStandardMaterial color="#f59e0b" metalness={0.9} roughness={0.2} />
        </mesh>
        <mesh ref={sparkRef} position={[0.1, 0.08, 0.08]} visible={false}>
          <octahedronGeometry args={[0.13, 0]} />
          <meshBasicMaterial color="#fef08a" transparent opacity={0} wireframe />
        </mesh>
      </group>

      <mesh position={[0, 0.22, -0.02]} castShadow={!xray}>
        <boxGeometry args={[0.48, 0.36, 0.56]} />
        <meshPhysicalMaterial
          color="#1d63b8"
          transparent={xray}
          opacity={xray ? 0.32 : 1}
          depthWrite={!xray}
          roughness={xray ? 0.18 : 0.38}
          metalness={0.08}
          clearcoat={xray ? 0.65 : 0.2}
        />
      </mesh>
    </group>
  );
}

function WorkbenchContents({
  telemetry,
  physics,
  activeData,
  sparkKeys,
  xray,
  preset,
  hoverComp,
  scheduleLeave,
}: {
  telemetry: GridTelemetry | null;
  physics: SolvedCircuitPhysics;
  activeData: InspectorData | null;
  sparkKeys: [number, number];
  xray: boolean;
  preset: CameraPreset;
  hoverComp: Scene3DProps['hoverComp'];
  scheduleLeave: () => void;
}) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();

  const circuit = telemetry ? describeCircuit(telemetry) : null;
  const backup = circuit?.backup ?? null;
  const k1Closed = circuit?.relays[0];
  const k2Closed = circuit?.relays[1];
  const k3Closed = circuit?.relays[2];
  const lp1Lit = Boolean(circuit?.lamps[0]);
  const lp2Lit = Boolean(circuit?.lamps[1]);
  const b1 = telemetry?.b1 ?? 0;
  const b2 = telemetry?.b2 ?? 0;
  const hasTelemetry = Boolean(telemetry);
  const [lcd1, lcd2] = lcdLines(telemetry);

  useEffect(() => {
    const cfg = CAMERA_PRESETS[preset];
    camera.position.set(...cfg.pos);
    if (controlsRef.current) {
      controlsRef.current.target.set(...cfg.target);
      controlsRef.current.update();
    }
  }, [preset, camera]);

  const silkscreenTex = useMemo(() => createChassisSilkscreenTexture(), []);
  useEffect(() => () => silkscreenTex.dispose(), [silkscreenTex]);

  const { lcdCanvas, lcdTexture } = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 144;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return { lcdCanvas: c, lcdTexture: t };
  }, []);
  useEffect(() => () => lcdTexture.dispose(), [lcdTexture]);

  useEffect(() => {
    const ctx = lcdCanvas.getContext('2d');
    if (ctx) {
      drawLcdCanvas(ctx, lcd1, lcd2, hasTelemetry, backup);
      lcdTexture.needsUpdate = true;
    }
  }, [lcdCanvas, lcdTexture, lcd1, lcd2, hasTelemetry, backup]);

  const rockerRef = useRef<THREE.Mesh | null>(null);
  const knob1Ref = useRef<THREE.Group | null>(null);
  const knob2Ref = useRef<THREE.Group | null>(null);
  const unoTxRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const hc05LedRef = useRef<THREE.MeshStandardMaterial | null>(null);

  useFrame((state, delta) => {
    if (rockerRef.current) {
      rockerRef.current.rotation.z = THREE.MathUtils.lerp(
        rockerRef.current.rotation.z,
        hasTelemetry ? -0.22 : 0.34,
        Math.min(1, delta * 12),
      );
    }
    if (knob1Ref.current) {
      const a1 = -((-2.25) + (b1 / 5) * 4.5);
      knob1Ref.current.rotation.y = THREE.MathUtils.lerp(knob1Ref.current.rotation.y, a1, Math.min(1, delta * 10));
    }
    if (knob2Ref.current) {
      const a2 = -((-2.25) + (b2 / 5) * 4.5);
      knob2Ref.current.rotation.y = THREE.MathUtils.lerp(knob2Ref.current.rotation.y, a2, Math.min(1, delta * 10));
    }
    const pulse = hasTelemetry && Math.sin(state.clock.getElapsedTime() * 14) > 0.15;
    if (unoTxRef.current) unoTxRef.current.emissiveIntensity = pulse ? 3.2 : hasTelemetry ? 0.5 : 0;
    if (hc05LedRef.current) hc05LedRef.current.emissiveIntensity = hasTelemetry ? (Math.sin(state.clock.getElapsedTime() * 6) > 0 ? 3.5 : 0.8) : 0;
  });

  const makeHandlers = (id: string) => {
    const h = hoverComp(id);
    return {
      onHover: () => h.onPointerEnter({} as ReactPointerEvent),
      onUnhover: scheduleLeave,
      onSelect: () => h.onClick({ stopPropagation: () => {} } as React.MouseEvent),
    };
  };

  const btHandlers = makeHandlers('BT1');
  const swHandlers = makeHandlers('SW1');
  const u1Handlers = makeHandlers('U1');
  const u2Handlers = makeHandlers('U2');
  const rstHandlers = makeHandlers('U2.RST');
  const rv1Handlers = makeHandlers('RV1');
  const rv2Handlers = makeHandlers('RV2');
  const lcdHandlers = makeHandlers('LCD1');
  const lp1Handlers = makeHandlers('LP1');
  const lp2Handlers = makeHandlers('LP2');
  const k1Handlers = makeHandlers('K1');
  const k2Handlers = makeHandlers('K2');
  const k3Handlers = makeHandlers('K3');
  const hcHandlers = makeHandlers('HC-05');

  const branch1Thermal = k1Closed ? thermalWireColor('#f8fafc', physics.branch1Thermal) : '#ef4444';
  const branch2Thermal = k2Closed ? thermalWireColor('#f8fafc', physics.branch2Thermal) : '#ef4444';
  const lp1Color = backup === 1 ? '#22d3ee' : lp1Lit ? '#facc15' : '#eab308';
  const lp2Color = backup === 2 ? '#22d3ee' : lp2Lit ? '#facc15' : '#eab308';

  // Larger Spacious Chassis Coordinates (7.6 x 4.9)
  const ux = 0.42;
  const uz = -1.24;
  const u1x = -1.08;
  const u1z = -1.12;
  const k1x = 1.44;
  const k2x = 2.24;
  const k3x = 3.04;
  const kZ = 0.92;
  const kTermZ = kZ + 0.39; // 1.31 (Blue screw terminals: NO=x-0.14, COM=x, NC=x+0.14)
  const kHdrZ = kZ - 0.43; // 0.49 (Logic header: VCC=x-0.13, IN=x, GND=x+0.13)

  return (
    <>
      <ambientLight intensity={0.64} />
      <directionalLight position={[5.2, 8.2, 4.8]} intensity={1.35} castShadow shadow-mapSize={[1024, 1024]} />
      <directionalLight position={[-4.8, 3.8, -3.8]} intensity={0.48} color="#93c5fd" />

      <OrbitControls
        ref={controlsRef}
        enableDamping
        dampingFactor={0.07}
        minDistance={2.5}
        maxDistance={12}
        maxPolarAngle={Math.PI * 0.47}
      />

      {/* Spacious Composite Chassis (7.6 x 4.9) */}
      <mesh position={[0, -0.07, 0]} receiveShadow>
        <boxGeometry args={[7.6, 0.14, 4.9]} />
        <meshStandardMaterial map={silkscreenTex} roughness={0.78} metalness={0.04} />
      </mesh>
      {[[-3.6, -2.28], [3.6, -2.28], [-3.6, 2.28], [3.6, 2.28]].map(([sx, sz], i) => (
        <mesh key={i} position={[sx, 0.01, sz]}>
          <cylinderGeometry args={[0.05, 0.05, 0.02, 12]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.25} />
        </mesh>
      ))}

      {/* ================= 1. BT1 (3x18650 Battery Pack) ================= */}
      <group
        position={[-2.74, 0, -1.44]}
        onPointerOver={(e) => { e.stopPropagation(); btHandlers.onHover(); }}
        onPointerOut={(e) => { e.stopPropagation(); btHandlers.onUnhover(); }}
        onClick={(e) => { e.stopPropagation(); btHandlers.onSelect(); }}
      >
        <mesh position={[0, 0.09, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.22, 0.18, 0.86]} />
          <meshStandardMaterial color="#18181b" roughness={0.6} emissive={activeData?.id === 'BT1' ? '#f59e0b' : '#000000'} emissiveIntensity={activeData?.id === 'BT1' ? 0.35 : 0} />
        </mesh>
        {[-0.24, 0, 0.24].map((cz, i) => (
          <group key={i} position={[0, 0.18, cz]}>
            <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.105, 0.105, 1.08, 20]} />
              <meshStandardMaterial color="#9333ea" roughness={0.28} metalness={0.22} />
            </mesh>
            <mesh position={[0.56, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.045, 0.045, 0.04, 12]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.9} roughness={0.2} />
            </mesh>
          </group>
        ))}
        <mesh position={[0, 0.16, 0]}>
          <boxGeometry args={[0.06, 0.24, 0.88]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.45} />
        </mesh>
      </group>

      {/* ================= 2. SW1 (KCD1 Rocker Switch) ================= */}
      <group
        position={[-1.72, 0, -1.78]}
        onPointerOver={(e) => { e.stopPropagation(); swHandlers.onHover(); }}
        onPointerOut={(e) => { e.stopPropagation(); swHandlers.onUnhover(); }}
        onClick={(e) => { e.stopPropagation(); swHandlers.onSelect(); }}
      >
        <mesh position={[0, 0.08, 0]} castShadow>
          <boxGeometry args={[0.42, 0.16, 0.28]} />
          <meshStandardMaterial color="#18181b" roughness={0.55} />
        </mesh>
        <mesh ref={rockerRef} position={[0, 0.17, 0]} castShadow>
          <boxGeometry args={[0.3, 0.07, 0.2]} />
          <meshStandardMaterial color={hasTelemetry ? '#27272a' : '#52525b'} roughness={0.4} emissive={hasTelemetry ? '#f59e0b' : '#000000'} emissiveIntensity={hasTelemetry ? 0.25 : 0} />
        </mesh>
      </group>

      {/* ================= 3. U1 (LM2596 Buck Converter + Heatsink + 4 Corner Terminals) ================= */}
      <group
        position={[u1x, 0, u1z]}
        onPointerOver={(e) => { e.stopPropagation(); u1Handlers.onHover(); }}
        onPointerOut={(e) => { e.stopPropagation(); u1Handlers.onUnhover(); }}
        onClick={(e) => { e.stopPropagation(); u1Handlers.onSelect(); }}
      >
        <mesh position={[0, 0.025, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.92, 0.05, 0.52]} />
          <meshStandardMaterial color="#1d4ed8" roughness={0.5} emissive={activeData?.id === 'U1' ? '#10b981' : '#000000'} emissiveIntensity={activeData?.id === 'U1' ? 0.35 : 0} />
        </mesh>
        {/* Copper Solder Pads IN+/IN- (left) & OUT+/OUT- (right) */}
        {[[-0.42, -0.18], [-0.42, 0.18], [0.42, -0.18], [0.42, 0.18]].map(([px, pz], i) => (
          <mesh key={i} position={[px, 0.053, pz]}>
            <cylinderGeometry args={[0.04, 0.04, 0.01, 12]} />
            <meshStandardMaterial color="#eab308" metalness={0.9} roughness={0.22} />
          </mesh>
        ))}
        {[-0.28, 0.28].map((cx, i) => (
          <mesh key={i} position={[cx, 0.13, 0.04]} castShadow>
            <cylinderGeometry args={[0.085, 0.085, 0.17, 18]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.22} />
          </mesh>
        ))}
        <mesh position={[0.14, 0.105, -0.08]} castShadow>
          <boxGeometry args={[0.2, 0.12, 0.2]} />
          <meshStandardMaterial color="#1e293b" roughness={0.65} />
        </mesh>
        <mesh position={[-0.1, 0.08, -0.05]}>
          <boxGeometry args={[0.18, 0.06, 0.18]} />
          <meshStandardMaterial color="#0f172a" roughness={0.4} />
        </mesh>
        {[-0.14, -0.1, -0.06].map((fx, i) => (
          <mesh key={i} position={[fx, 0.17, -0.06]} castShadow>
            <boxGeometry args={[0.015, 0.14, 0.16]} />
            <meshStandardMaterial color="#e2e8f0" metalness={0.9} roughness={0.2} />
          </mesh>
        ))}
        <mesh position={[0.04, 0.085, 0.14]}>
          <boxGeometry args={[0.16, 0.07, 0.09]} />
          <meshStandardMaterial color="#2563eb" roughness={0.4} />
        </mesh>
        <mesh position={[0.35, 0.065, -0.14]}>
          <sphereGeometry args={[0.024, 10, 10]} />
          <meshStandardMaterial color="#ef4444" emissive={hasTelemetry ? '#ef4444' : '#000000'} emissiveIntensity={hasTelemetry ? 3 : 0} />
        </mesh>
      </group>

      {/* ================= 4. U2 (Detailed Arduino Uno R3) ================= */}
      <group
        position={[ux, 0, uz]}
        onPointerOver={(e) => { e.stopPropagation(); u2Handlers.onHover(); }}
        onPointerOut={(e) => { e.stopPropagation(); u2Handlers.onUnhover(); }}
        onClick={(e) => { e.stopPropagation(); u2Handlers.onSelect(); }}
      >
        {/* Main Teal-Blue Uno R3 PCB + Standoffs */}
        <mesh position={[0, 0.04, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.34, 0.05, 0.98]} />
          <meshStandardMaterial color="#146c94" roughness={0.4} metalness={0.08} emissive={activeData?.id === 'U2' ? '#38bdf8' : '#000000'} emissiveIntensity={activeData?.id === 'U2' ? 0.28 : 0} />
        </mesh>
        {/* White Silkscreen Outline Stripes + Arduino Badge */}
        <mesh position={[0.1, 0.066, -0.04]}>
          <boxGeometry args={[0.56, 0.004, 0.22]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.4} />
        </mesh>
        <mesh position={[0.1, 0.069, -0.04]}>
          <boxGeometry args={[0.52, 0.004, 0.18]} />
          <meshStandardMaterial color="#146c94" roughness={0.4} />
        </mesh>
        {/* Stainless Steel USB-B Port & Black Barrel Power Jack */}
        <mesh position={[-0.55, 0.145, -0.25]} castShadow>
          <boxGeometry args={[0.28, 0.16, 0.24]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.92} roughness={0.18} />
        </mesh>
        <mesh position={[-0.53, 0.135, 0.28]} castShadow>
          <boxGeometry args={[0.26, 0.14, 0.18]} />
          <meshStandardMaterial color="#0f172a" roughness={0.55} />
        </mesh>
        {/* ATmega16U2 USB Controller Chip + AMS1117 5V Regulator */}
        <mesh position={[-0.28, 0.075, -0.2]}>
          <boxGeometry args={[0.12, 0.025, 0.12]} />
          <meshStandardMaterial color="#111827" roughness={0.45} />
        </mesh>
        <mesh position={[-0.28, 0.08, 0.12]}>
          <boxGeometry args={[0.14, 0.035, 0.1]} />
          <meshStandardMaterial color="#111827" roughness={0.45} />
        </mesh>
        {/* Top Digital Female Header Strip (with 18 visible pin sockets) */}
        <mesh position={[0.14, 0.11, -0.42]} castShadow>
          <boxGeometry args={[0.92, 0.11, 0.075]} />
          <meshStandardMaterial color="#0f172a" roughness={0.48} />
        </mesh>
        {/* Bottom Power & Analog Female Header Strip */}
        <mesh position={[0.18, 0.11, 0.42]} castShadow>
          <boxGeometry args={[0.86, 0.11, 0.075]} />
          <meshStandardMaterial color="#0f172a" roughness={0.48} />
        </mesh>
        {/* ICSP 2x3 Male Header on Right Edge */}
        <mesh position={[0.56, 0.09, -0.02]}>
          <boxGeometry args={[0.09, 0.06, 0.14]} />
          <meshStandardMaterial color="#1e293b" roughness={0.5} />
        </mesh>
        {/* ATmega328P 28-Pin DIP IC in Socket + Silver Pins */}
        <mesh position={[0.2, 0.095, 0.14]} castShadow>
          <boxGeometry args={[0.7, 0.075, 0.18]} />
          <meshStandardMaterial color="#111827" roughness={0.52} />
        </mesh>
        {/* 16 MHz Silver Crystal Oscillator */}
        <mesh position={[-0.18, 0.09, -0.04]}>
          <boxGeometry args={[0.18, 0.055, 0.08]} />
          <meshStandardMaterial color="#e2e8f0" metalness={0.92} roughness={0.18} />
        </mesh>
        {/* Tactile Reset Switch (U2.RST) with Red Plunger */}
        <group
          position={[-0.5, 0.08, -0.4]}
          onPointerOver={(e) => { e.stopPropagation(); rstHandlers.onHover(); }}
          onPointerOut={(e) => { e.stopPropagation(); rstHandlers.onUnhover(); }}
          onClick={(e) => { e.stopPropagation(); rstHandlers.onSelect(); }}
        >
          <mesh>
            <boxGeometry args={[0.12, 0.04, 0.1]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.72} roughness={0.28} />
          </mesh>
          <mesh position={[0, 0.032, 0]}>
            <cylinderGeometry args={[0.028, 0.028, 0.032, 12]} />
            <meshStandardMaterial color="#dc2626" roughness={0.38} />
          </mesh>
        </group>
        {/* Built-In ON, L, TX, RX SMD LEDs */}
        <mesh position={[0.42, 0.072, -0.22]}>
          <sphereGeometry args={[0.022, 10, 10]} />
          <meshStandardMaterial color="#22c55e" emissive={hasTelemetry ? '#22c55e' : '#000000'} emissiveIntensity={hasTelemetry ? 3 : 0} />
        </mesh>
        <mesh position={[-0.08, 0.072, -0.22]}>
          <sphereGeometry args={[0.022, 10, 10]} />
          <meshStandardMaterial color="#f59e0b" emissive={backup ? '#f59e0b' : '#000000'} emissiveIntensity={backup ? 3 : 0} />
        </mesh>
        <mesh position={[0.18, 0.072, -0.22]}>
          <sphereGeometry args={[0.022, 10, 10]} />
          <meshStandardMaterial ref={unoTxRef} color="#38bdf8" emissive="#38bdf8" emissiveIntensity={0} />
        </mesh>
      </group>

      {/* ================= 5. RV1 & RV2 (Branch 1 & Branch 2 3-Pin Potentiometers) ================= */}
      {[
        { id: 'RV1', x: 1.92, handlers: rv1Handlers, ref: knob1Ref },
        { id: 'RV2', x: 2.92, handlers: rv2Handlers, ref: knob2Ref },
      ].map(({ id, x, handlers, ref }) => (
        <group
          key={id}
          position={[x, 0, -1.3]}
          onPointerOver={(e) => { e.stopPropagation(); handlers.onHover(); }}
          onPointerOut={(e) => { e.stopPropagation(); handlers.onUnhover(); }}
          onClick={(e) => { e.stopPropagation(); handlers.onSelect(); }}
        >
          {/* Red-Brown Phenolic Pot Base + 3 Distinct Lug Terminals (VCC, Wiper, GND) */}
          <mesh position={[0, 0.035, 0]} castShadow>
            <boxGeometry args={[0.44, 0.07, 0.44]} />
            <meshStandardMaterial color="#78350f" roughness={0.65} />
          </mesh>
          {[-0.14, 0, 0.14].map((lx, idx) => (
            <mesh key={idx} position={[lx, 0.04, 0.25]}>
              <boxGeometry args={[0.04, 0.03, 0.1]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.25} />
            </mesh>
          ))}
          <mesh position={[0, 0.085, 0]} castShadow>
            <cylinderGeometry args={[0.2, 0.2, 0.08, 20]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.8} roughness={0.28} />
          </mesh>
          <group ref={ref} position={[0, 0.17, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.14, 0.16, 0.14, 20]} />
              <meshStandardMaterial color="#18181b" roughness={0.45} emissive={activeData?.id === id ? '#3b82f6' : '#000000'} emissiveIntensity={activeData?.id === id ? 0.4 : 0} />
            </mesh>
            <mesh position={[0, 0.072, -0.07]}>
              <boxGeometry args={[0.024, 0.015, 0.12]} />
              <meshStandardMaterial color="#f8fafc" emissive="#ffffff" emissiveIntensity={0.4} />
            </mesh>
          </group>
        </group>
      ))}

      {/* ================= 6. LCD1 (Live CanvasTexture 16x2 Backlit LCD) ================= */}
      <group
        position={[-1.78, 0, 0.06]}
        onPointerOver={(e) => { e.stopPropagation(); lcdHandlers.onHover(); }}
        onPointerOut={(e) => { e.stopPropagation(); lcdHandlers.onUnhover(); }}
        onClick={(e) => { e.stopPropagation(); lcdHandlers.onSelect(); }}
      >
        <mesh position={[0, 0.025, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.56, 0.05, 0.68]} />
          <meshStandardMaterial color="#15803d" roughness={0.55} />
        </mesh>
        <mesh position={[0, 0.09, 0]} castShadow>
          <boxGeometry args={[1.34, 0.09, 0.48]} />
          <meshStandardMaterial color="#0f172a" roughness={0.42} metalness={0.25} />
        </mesh>
        <mesh position={[0, 0.138, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[1.2, 0.36]} />
          <meshBasicMaterial map={lcdTexture} />
        </mesh>
      </group>

      {/* ================= 7. LP1 & LP2 COB LEDs (Shifted LEFT for Uncluttered Wire Visibility!) ================= */}
      {[
        { id: 'LP1', x: -2.62, lit: lp1Lit, color: lp1Color, handlers: lp1Handlers },
        { id: 'LP2', x: -1.28, lit: lp2Lit, color: lp2Color, handlers: lp2Handlers },
      ].map(({ id, x, lit, color, handlers }) => (
        <group
          key={id}
          position={[x, 0, 1.18]}
          onPointerOver={(e) => { e.stopPropagation(); handlers.onHover(); }}
          onPointerOut={(e) => { e.stopPropagation(); handlers.onUnhover(); }}
          onClick={(e) => { e.stopPropagation(); handlers.onSelect(); }}
        >
          <mesh position={[0, 0.025, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.72, 0.045, 0.6]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.35} />
          </mesh>
          {/* Left (-) & Right (+) Copper Solder Terminals */}
          <mesh position={[-0.3, 0.052, 0]}>
            <cylinderGeometry args={[0.036, 0.036, 0.012, 12]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.9} roughness={0.2} />
          </mesh>
          <mesh position={[0.3, 0.052, 0]}>
            <cylinderGeometry args={[0.036, 0.036, 0.012, 12]} />
            <meshStandardMaterial color="#eab308" metalness={0.9} roughness={0.2} />
          </mesh>
          <mesh position={[0, 0.055, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.17, 24]} />
            <meshStandardMaterial color={color} emissive={lit ? color : '#000000'} emissiveIntensity={lit ? 2.6 : 0} />
          </mesh>
          {lit && (
            <>
              <mesh position={[0, 0.1, 0]}>
                <sphereGeometry args={[0.26, 16, 16]} />
                <meshBasicMaterial color={color} transparent opacity={0.22} depthWrite={false} />
              </mesh>
              <pointLight position={[0, 0.42, 0]} color={color} intensity={1.9} distance={2.7} decay={2} />
            </>
          )}
        </group>
      ))}

      {/* ================= 8. HC-05 + R1/R2 Divider (Moved DOWN into Clear Lower-Center Bay) ================= */}
      <group
        position={[0.08, 0, 1.82]}
        onPointerOver={(e) => { e.stopPropagation(); hcHandlers.onHover(); }}
        onPointerOut={(e) => { e.stopPropagation(); hcHandlers.onUnhover(); }}
        onClick={(e) => { e.stopPropagation(); hcHandlers.onSelect(); }}
      >
        <mesh position={[0, 0.03, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.74, 0.04, 0.4]} />
          <meshStandardMaterial color="#15803d" roughness={0.5} />
        </mesh>
        <mesh position={[0.04, 0.06, 0]}>
          <boxGeometry args={[0.58, 0.06, 0.36]} />
          <meshPhysicalMaterial color="#38bdf8" transparent opacity={0.25} roughness={0.2} clearcoat={0.7} depthWrite={false} />
        </mesh>
        <mesh position={[0.25, 0.052, 0]}>
          <boxGeometry args={[0.14, 0.01, 0.28]} />
          <meshStandardMaterial color="#eab308" metalness={0.85} roughness={0.25} />
        </mesh>
        <mesh position={[-0.14, 0.065, -0.1]}>
          <sphereGeometry args={[0.022, 10, 10]} />
          <meshStandardMaterial ref={hc05LedRef} color="#22d3ee" emissive="#22d3ee" emissiveIntensity={0} />
        </mesh>
        {/* Axial Voltage Divider Resistors R1 & R2 inline cleanly left of HC-05 header */}
        <mesh position={[-0.5, 0.045, 0.08]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.03, 0.03, 0.16, 12]} />
          <meshStandardMaterial color="#d6b38d" roughness={0.5} />
        </mesh>
        <mesh position={[-0.5, 0.045, 0.22]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.03, 0.03, 0.16, 12]} />
          <meshStandardMaterial color="#d6b38d" roughness={0.5} />
        </mesh>
      </group>

      {/* ================= 9. K1 (#1), K2 (#2), K3 (BACK UP) HW-307 RELAY MODULES ================= */}
      <RelayCube3D
        position={[k1x, 0, kZ]}
        closed={k1Closed}
        powered={hasTelemetry}
        isTie={false}
        xray={xray}
        sparkKey={sparkKeys[0]}
        highlighted={activeData?.id === 'K1'}
        {...k1Handlers}
      />
      <RelayCube3D
        position={[k2x, 0, kZ]}
        closed={k2Closed}
        powered={hasTelemetry}
        isTie={false}
        xray={xray}
        sparkKey={sparkKeys[1]}
        highlighted={activeData?.id === 'K2'}
        {...k2Handlers}
      />
      <RelayCube3D
        position={[k3x, 0, kZ]}
        closed={k3Closed}
        powered={hasTelemetry}
        isTie
        xray={xray}
        sparkKey={0}
        highlighted={activeData?.id === 'K3'}
        {...k3Handlers}
      />

      {/* ================= 10. 1:1 PHYSICAL WIRING MATCHING REAL BOARD PHOTO ================= */}

      {/* A. BT1 (+ & -) -> SW1 & LM2596 IN-/OUT- */}
      {/* BT1 + (right edge -2.14, -1.44) -> SW1 IN (-1.88, -1.78) */}
      <JumperWire3D
        points={[[-2.14, 0.16, -1.44], [-2.02, 0.18, -1.78], [-1.88, 0.1, -1.78]]}
        color="#f59e0b"
        flow={hasTelemetry}
        energized
        current={1.6}
        highlighted={activeData?.net === 'vb'}
      />
      {/* BT1 - (left edge -3.32, -1.44) -> directly across to LM2596 IN- (-1.50, -1.30) */}
      <JumperWire3D
        points={[[-3.32, 0.16, -1.44], [-3.32, 0.06, -1.94], [-1.52, 0.06, -1.94], [-1.52, 0.06, -1.3]]}
        color="#334155"
        flow={hasTelemetry && (lp1Lit || lp2Lit)}
        energized={hasTelemetry}
        current={1.0}
        highlighted={activeData?.net === 'gnd'}
      />

      {/* B. SW1.OUT (-1.54, -1.78) -> LM2596 IN+ (-1.50, -0.94), Arduino VIN, & Parallel Relay +VB (K1.NO <-> K2.NO) */}
      <JumperWire3D
        points={[[-1.54, 0.1, -1.78], [-1.5, 0.12, -1.16], [-1.5, 0.06, -0.94]]}
        color="#f59e0b"
        flow={hasTelemetry}
        energized={hasTelemetry}
        current={1.2}
        highlighted={activeData?.net === 'vb'}
      />
      {/* SW1 -> Arduino VIN routed cleanly along top corridor z = -2.06 */}
      <JumperWire3D
        points={[[-1.54, 0.1, -1.78], [-1.54, 0.06, -2.06], [-0.36, 0.06, -2.06], [-0.36, 0.06, -0.64], [0.42, 0.06, -0.64], [0.42, 0.14, -0.82]]}
        color="#f59e0b"
        flow={hasTelemetry}
        energized={hasTelemetry}
        current={1.1}
        highlighted={activeData?.net === 'vb'}
      />
      {/* SW1 +VB -> K1.NO (-0.14) via open aisle x=-0.46 -> z=1.42 -> K1.NO (stops if K1 tripped) */}
      <JumperWire3D
        points={[[-1.54, 0.1, -1.78], [-0.48, 0.06, -2.0], [-0.48, 0.06, 0.34], [0.84, 0.06, 0.34], [0.84, 0.06, 1.46], [k1x - 0.14, 0.06, 1.46], [k1x - 0.14, 0.2, kTermZ]]}
        color={!hasTelemetry ? '#d97706' : k1Closed ? '#f59e0b' : '#ef4444'}
        flow={Boolean(k1Closed)}
        energized={hasTelemetry}
        current={b1}
        highlighted={activeData?.net === 'vb'}
      />
      {/* Parallel Relay +VB Jumper: K1.NO <-> K2.NO */}
      <JumperWire3D
        points={[[k1x - 0.14, 0.2, kTermZ], [k1x - 0.14, 0.14, 1.56], [k2x - 0.14, 0.14, 1.56], [k2x - 0.14, 0.2, kTermZ]]}
        color={!hasTelemetry ? '#d97706' : k2Closed ? '#f59e0b' : '#ef4444'}
        flow={Boolean(k2Closed)}
        energized={hasTelemetry}
        current={b2}
        highlighted={activeData?.net === 'vb'}
      />

      {/* C. LP1- & LP2- RETURN STRAIGHT TO BUCK CONVERTER U1 GND (Not to BT1 directly!) */}
      {/* LP2- (-1.58, 1.18) <-> LP1- (-2.92, 1.18) -> up cleanly on far left into LM2596 IN-/OUT- (-1.50, -1.30) */}
      <JumperWire3D
        points={[[-1.58, 0.06, 1.18], [-2.1, 0.06, 1.54], [-2.92, 0.06, 1.54], [-2.92, 0.06, 1.18]]}
        color="#334155"
        flow={lp2Lit}
        energized={hasTelemetry}
        current={b2}
        highlighted={activeData?.net === 'gnd'}
      />
      <JumperWire3D
        points={[[-2.92, 0.06, 1.18], [-3.46, 0.06, 1.18], [-3.46, 0.06, -0.74], [-1.5, 0.06, -0.74], [-1.5, 0.06, -1.3]]}
        color="#334155"
        flow={lp1Lit || lp2Lit}
        energized={hasTelemetry}
        current={lp1Lit || lp2Lit ? 1.2 : 0}
        highlighted={activeData?.net === 'gnd'}
      />

      {/* D. LM2596 +5V (OUT+ [-0.66,-1.30]) & GND (OUT- [-0.66,-0.94]) PARALLEL FEEDS */}
      {/* 1. Buck 5V 2-pins (OUT+ & OUT-) -> HC-05 Bluetooth VCC & GND */}
      <JumperWire3D
        points={[[-0.66, 0.06, -1.3], [-0.52, 0.07, -0.5], [-0.52, 0.07, 1.68], [-0.28, 0.06, 1.68]]}
        color="#10b981"
        flow={hasTelemetry}
        energized={hasTelemetry}
        current={0.5}
        highlighted={activeData?.net === '5v'}
      />
      <JumperWire3D
        points={[[-0.66, 0.06, -0.94], [-0.46, 0.05, -0.54], [-0.46, 0.05, 1.76], [-0.28, 0.06, 1.76]]}
        color="#334155"
        flow={false}
        energized={hasTelemetry}
        current={0.5}
        highlighted={activeData?.net === 'gnd'}
      />
      {/* 2. Buck +5V / GND -> LCD1 */}
      <JumperWire3D
        points={[[-0.52, 0.07, -0.5], [-2.72, 0.07, -0.5], [-2.72, 0.07, -0.02], [-2.54, 0.06, -0.02]]}
        color="#10b981"
        flow={hasTelemetry}
        energized={hasTelemetry}
        current={0.4}
        highlighted={activeData?.net === '5v'}
      />
      <JumperWire3D
        points={[[-0.46, 0.05, -0.54], [-2.82, 0.05, -0.54], [-2.82, 0.05, -0.1], [-2.54, 0.06, -0.1]]}
        color="#334155"
        flow={false}
        energized={hasTelemetry}
        current={0.4}
        highlighted={activeData?.net === 'gnd'}
      />
      {/* 3. Buck +5V / GND -> Relays K1 -> K2 -> K3 Parallel Coils */}
      <JumperWire3D
        points={[[-0.52, 0.07, -0.5], [1.0, 0.07, -0.5], [1.0, 0.07, 0.24], [k1x - 0.13, 0.07, 0.24], [k1x - 0.13, 0.06, kHdrZ]]}
        color="#10b981"
        flow={hasTelemetry}
        energized={hasTelemetry}
        current={0.6}
        highlighted={activeData?.net === '5v'}
      />
      <JumperWire3D
        points={[[k1x - 0.13, 0.06, kHdrZ], [k2x - 0.13, 0.07, 0.24], [k2x - 0.13, 0.06, kHdrZ]]}
        color="#10b981"
        flow={hasTelemetry}
        energized={hasTelemetry}
        current={0.6}
        highlighted={activeData?.net === '5v'}
      />
      <JumperWire3D
        points={[[k2x - 0.13, 0.06, kHdrZ], [k3x - 0.13, 0.07, 0.24], [k3x - 0.13, 0.06, kHdrZ]]}
        color="#10b981"
        flow={hasTelemetry}
        energized={hasTelemetry}
        current={0.6}
        highlighted={activeData?.net === '5v'}
      />
      <JumperWire3D
        points={[[-0.46, 0.05, -0.54], [0.94, 0.05, -0.54], [0.94, 0.05, 0.18], [k1x + 0.13, 0.05, 0.18], [k1x + 0.13, 0.06, kHdrZ]]}
        color="#334155"
        flow={false}
        energized={hasTelemetry}
        current={0.5}
        highlighted={activeData?.net === 'gnd'}
      />
      <JumperWire3D
        points={[[k1x + 0.13, 0.06, kHdrZ], [k2x + 0.13, 0.05, 0.18], [k2x + 0.13, 0.06, kHdrZ]]}
        color="#334155"
        flow={false}
        energized={hasTelemetry}
        current={0.5}
        highlighted={activeData?.net === 'gnd'}
      />
      <JumperWire3D
        points={[[k2x + 0.13, 0.06, kHdrZ], [k3x + 0.13, 0.05, 0.18], [k3x + 0.13, 0.06, kHdrZ]]}
        color="#334155"
        flow={false}
        energized={hasTelemetry}
        current={0.5}
        highlighted={activeData?.net === 'gnd'}
      />

      {/* E. BRANCH 1 & BRANCH 2 POTENTIOMETER 3 WIRES (Exact Pin-by-Pin Connections!) */}
      {/* 1. Pin 1 (+5V Red/Green): Uno/Buck 5V -> RV1 Pin1 (1.78,-1.05) -> parallel to RV2 Pin1 (2.78,-1.05) */}
      <JumperWire3D
        points={[[0.28, 0.14, -0.82], [0.28, 0.08, -0.68], [1.78, 0.08, -0.68], [1.78, 0.04, -1.05]]}
        color="#10b981"
        flow={false}
        energized={hasTelemetry}
        current={0.3}
        highlighted={activeData?.net === '5v'}
      />
      <JumperWire3D
        points={[[1.78, 0.04, -1.05], [2.28, 0.08, -0.68], [2.78, 0.04, -1.05]]}
        color="#10b981"
        flow={false}
        energized={hasTelemetry}
        current={0.3}
        highlighted={activeData?.net === '5v'}
      />
      {/* 2. Pin 2 (Center Wiper White Signal): RV1 -> Uno A0 & RV2 -> Uno A1 */}
      <JumperWire3D
        points={[[1.92, 0.04, -1.05], [1.92, 0.1, -0.78], [0.64, 0.1, -0.78], [0.64, 0.14, -0.82]]}
        color="#f8fafc"
        flow={false}
        energized={hasTelemetry}
        current={0.4}
        highlighted={activeData?.net === 'rv1'}
      />
      <JumperWire3D
        points={[[2.92, 0.04, -1.05], [2.92, 0.1, -0.88], [0.72, 0.1, -0.88], [0.72, 0.14, -0.82]]}
        color="#f8fafc"
        flow={false}
        energized={hasTelemetry}
        current={0.4}
        highlighted={activeData?.net === 'rv2'}
      />
      {/* 3. Pin 3 (GND Black): RV2 -> parallel RV1 -> Uno GND pin */}
      <JumperWire3D
        points={[[3.06, 0.04, -1.05], [2.56, 0.05, -0.6], [2.06, 0.04, -1.05]]}
        color="#334155"
        flow={false}
        energized={hasTelemetry}
        current={0.3}
        highlighted={activeData?.net === 'gnd'}
      />
      <JumperWire3D
        points={[[2.06, 0.04, -1.05], [2.06, 0.05, -0.6], [0.35, 0.05, -0.6], [0.35, 0.14, -0.82]]}
        color="#334155"
        flow={false}
        energized={hasTelemetry}
        current={0.3}
        highlighted={activeData?.net === 'gnd'}
      />

      {/* F. LCD I2C (SDA/SCL -> Uno A4/A5) & RELAY DIGITAL PINS (D4, D5, D6) & BT TX (D11/D12 -> HC-05) */}
      <JumperWire3D
        points={[[-2.54, 0.06, 0.1], [-2.68, 0.09, -0.32], [0.9, 0.09, -0.32], [0.9, 0.14, -0.82]]}
        color="#38bdf8"
        flow={false}
        energized={hasTelemetry}
        current={0.4}
        highlighted={activeData?.net === 'i2c'}
      />
      {/* D4 -> K1.IN, D5 -> K2.IN, D6 -> K3.IN */}
      <JumperWire3D
        points={[[0.58, 0.14, -1.66], [0.58, 0.09, -1.9], [1.26, 0.09, -1.9], [1.26, 0.09, 0.08], [k1x, 0.09, 0.08], [k1x, 0.06, kHdrZ]]}
        color={!hasTelemetry ? '#60a5fa' : k1Closed ? '#10b981' : '#ef4444'}
        flow={false}
        energized={hasTelemetry}
        current={0.5}
        highlighted={activeData?.net === 'd4'}
      />
      <JumperWire3D
        points={[[0.5, 0.14, -1.66], [0.5, 0.09, -1.98], [1.34, 0.09, -1.98], [1.34, 0.09, -0.02], [k2x, 0.09, -0.02], [k2x, 0.06, kHdrZ]]}
        color={!hasTelemetry ? '#60a5fa' : k2Closed ? '#10b981' : '#ef4444'}
        flow={false}
        energized={hasTelemetry}
        current={0.5}
        highlighted={activeData?.net === 'd5'}
      />
      <JumperWire3D
        points={[[0.42, 0.14, -1.66], [0.42, 0.09, -2.06], [1.42, 0.09, -2.06], [1.42, 0.09, -0.12], [k3x, 0.09, -0.12], [k3x, 0.06, kHdrZ]]}
        color={!hasTelemetry ? '#60a5fa' : k3Closed ? '#22d3ee' : '#3b82f6'}
        flow={false}
        energized={hasTelemetry}
        current={0.5}
        highlighted={activeData?.net === 'd6'}
      />
      {/* Arduino D11/12 Serial TX -> R1/R2 Divider -> HC-05 RXD */}
      <JumperWire3D
        points={[[0.18, 0.14, -1.66], [0.18, 0.1, -1.82], [-0.26, 0.1, -1.82], [-0.26, 0.1, 1.9], [-0.42, 0.05, 1.9], [-0.28, 0.06, 1.9]]}
        color="#38bdf8"
        flow={hasTelemetry}
        energized={hasTelemetry}
        current={0.8}
        highlighted={activeData?.net === 'uart'}
      />

      {/* G. WHITE RELAY LOAD & OUTER TIE JUMPER WIRES (Exact Match to Photo!) */}
      {/* 1. White K1.COM -> LP1 + */}
      <JumperWire3D
        points={[[k1x, 0.2, kTermZ], [k1x, 0.12, 1.46], [-0.94, 0.12, 1.46], [-0.94, 0.09, 0.88], [-2.32, 0.09, 0.88], [-2.32, 0.06, 1.18]]}
        color={!hasTelemetry ? '#e2e8f0' : k1Closed ? branch1Thermal : '#ef4444'}
        flow={Boolean(k1Closed)}
        energized={Boolean(k1Closed)}
        current={b1}
        highlighted={activeData?.net === 'load1'}
      />
      {/* 2. White K2.COM -> LP2 + */}
      <JumperWire3D
        points={[[k2x, 0.2, kTermZ], [k2x, 0.12, 1.56], [-0.98, 0.12, 1.56], [-0.98, 0.06, 1.18]]}
        color={!hasTelemetry ? '#e2e8f0' : k2Closed ? branch2Thermal : '#ef4444'}
        flow={Boolean(k2Closed)}
        energized={Boolean(k2Closed)}
        current={b2}
        highlighted={activeData?.net === 'load2'}
      />
      {/* 3. White K1.COM -> K3.COM (Relay 1 to Relay 3 Bridge!) */}
      <JumperWire3D
        points={[[k1x, 0.2, kTermZ], [k1x + 0.15, 0.22, 1.72], [k3x, 0.22, 1.72], [k3x, 0.2, kTermZ]]}
        color={backup ? '#22d3ee' : '#e2e8f0'}
        flow={backup === 1}
        energized={Boolean(backup)}
        current={b2}
        highlighted={activeData?.net === 'tie'}
      />
      {/* 4. Outer-End Curved Bridge K2.COM -> K3.NO (Relay 2 to Relay 3 Outer Tie!) */}
      <JumperWire3D
        points={[[k2x, 0.2, kTermZ], [k2x + 0.15, 0.16, 1.88], [k3x + 0.22, 0.16, 1.88], [k3x + 0.22, 0.16, 1.48], [k3x - 0.14, 0.2, kTermZ]]}
        color={backup ? '#22d3ee' : '#e2e8f0'}
        flow={backup === 2}
        energized={Boolean(backup)}
        current={b1}
        highlighted={activeData?.net === 'tie'}
      />
    </>
  );
}

export default function Scene3DTwin(props: Scene3DProps) {
  const [xray, setXray] = useState(true);
  const [preset, setPreset] = useState<CameraPreset>('iso');

  return (
    <div className="scene3d-shell" onClick={(e) => e.stopPropagation()}>
      <div className="scene3d-hud-top">
        <div className="scene3d-btn-group">
          <button
            type="button"
            className={`scene3d-pill${xray ? ' is-on' : ''}`}
            aria-pressed={xray}
            onClick={() => setXray((v) => !v)}
            title="Toggle translucent X-Ray relay housings to view internal coils and contact arms"
          >
            {xray ? 'X-Ray Relays: ON' : 'X-Ray Relays: OFF'}
          </button>
          <button type="button" className={`scene3d-pill${preset === 'iso' ? ' is-on' : ''}`} onClick={() => setPreset('iso')}>
            Isometric
          </button>
          <button type="button" className={`scene3d-pill${preset === 'top' ? ' is-on' : ''}`} onClick={() => setPreset('top')}>
            Top View
          </button>
          <button type="button" className={`scene3d-pill${preset === 'relays' ? ' is-on' : ''}`} onClick={() => setPreset('relays')}>
            Relays Close-Up
          </button>
        </div>
        <span className="scene3d-status-tag">
          {props.telemetry ? `${props.physics.busVbV.toFixed(2)} V Bus · ${props.physics.coilCurrentMa.toFixed(0)} mA Coils` : 'Standby (SW1 Open)'}
        </span>
      </div>

      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: CAMERA_PRESETS.iso.pos, fov: 40, near: 0.1, far: 50 }}
        className={props.probeMode ? 'is-probe-cursor' : undefined}
      >
        <WorkbenchContents {...props} xray={xray} preset={preset} />
      </Canvas>

      <div className="scene3d-hud-hint">
        Drag to orbit 360° · Scroll to zoom · Click any 3D module to inspect or probe
      </div>
    </div>
  );
}
