import { memo, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { describeCircuit, lcdLines } from '../services/monitor.ts';
import type { Connection, GridTelemetry } from '../types/grid.ts';

type NetTone = 'vb' | '5v' | 'signal' | 'backup' | 'fault' | 'gnd' | 'off';
type NetGroupId = 'vb' | '5v' | 'gnd' | 'rv1' | 'rv2' | 'i2c' | 'd2' | 'd4' | 'd5' | 'd6' | 'uart' | 'load1' | 'load2' | 'tie';
type LiveTone = 'ok' | 'warn' | 'bad' | 'tie' | 'neutral';

interface InspectorData {
  id: string;
  title: string;
  live: string;
  liveTone: LiveTone;
  plain: string;
  spec: string;
  net?: NetGroupId;
  pinned?: boolean;
}

function getComponentInfo(id: string, telemetry: GridTelemetry | null, connection: Connection): InspectorData {
  const circuit = telemetry ? describeCircuit(telemetry) : null;
  const backup = circuit?.backup ?? null;
  const [lcd1, lcd2] = lcdLines(telemetry);

  switch (id) {
    case 'BT1':
      return {
        id: 'BT1',
        title: 'Main Battery Pack (3 × 18650)',
        live: telemetry ? 'Supplying 11.1 V DC power to the grid.' : 'Ready — awaiting live telemetry.',
        liveTone: telemetry ? 'ok' : 'neutral',
        plain: 'Provides the main 11.1 V DC power that lights both 12 V lamps and runs the Arduino controller.',
        spec: '3 × 3.7 V cells · 1200 mAh · 11.1 V nominal',
        net: 'vb',
      };
    case 'SW1':
      return {
        id: 'SW1',
        title: 'Main Rocker Power Switch',
        live: telemetry ? 'Closed — passing +VB (11.1 V) to the microgrid.' : 'Main DC disconnect switch.',
        liveTone: telemetry ? 'ok' : 'neutral',
        plain: 'Manual on/off power switch between the battery pack and the rest of the circuit.',
        spec: 'KCD1 rocker · Main DC disconnect',
        net: 'vb',
      };
    case 'U1':
      return {
        id: 'U1',
        title: '5V Buck Converter (LM2596)',
        live: telemetry ? 'Stepping 11.1 V battery down to a steady +5V rail.' : 'Regulates +VB down to +5V.',
        liveTone: telemetry ? 'ok' : 'neutral',
        plain: 'Lowers 11.1 V down to steady 5 V so the relays, display, pots, and Bluetooth stay safe.',
        spec: 'In: 4.5–40 V · Out: 5.00 V · 3 A max',
        net: '5v',
      };
    case 'RV1': {
      const b1 = telemetry?.b1;
      const over = b1 !== undefined && b1 > 3;
      return {
        id: 'RV1',
        title: 'Branch 1 Load Dial (Potentiometer)',
        live: b1 === undefined ? 'Waiting for Branch 1 reading.' : `Set to ${b1.toFixed(2)} A ${over ? '— ABOVE 3.00 A limit!' : '— safe (≤ 3.00 A).'}`,
        liveTone: b1 === undefined ? 'neutral' : over ? 'bad' : b1 >= 2.4 ? 'warn' : 'ok',
        plain: 'Simulates how much electrical current Branch 1 is drawing (0 to 5 A).',
        spec: '10 kΩ · 0–5 V wiper -> Arduino A0',
        net: 'rv1',
      };
    }
    case 'RV2': {
      const b2 = telemetry?.b2;
      const over = b2 !== undefined && b2 > 3;
      return {
        id: 'RV2',
        title: 'Branch 2 Load Dial (Potentiometer)',
        live: b2 === undefined ? 'Waiting for Branch 2 reading.' : `Set to ${b2.toFixed(2)} A ${over ? '— ABOVE 3.00 A limit!' : '— safe (≤ 3.00 A).'}`,
        liveTone: b2 === undefined ? 'neutral' : over ? 'bad' : b2 >= 2.4 ? 'warn' : 'ok',
        plain: 'Simulates how much electrical current Branch 2 is drawing (0 to 5 A).',
        spec: '10 kΩ · 0–5 V wiper -> Arduino A1',
        net: 'rv2',
      };
    }
    case 'U2':
      return {
        id: 'U2',
        title: 'Arduino Uno Controller',
        live: !telemetry ? 'Standby — waiting for packets.'
          : telemetry.f1 && telemetry.f2 ? 'Both branches faulted — K1 & K2 open, K3 disabled.'
          : backup === 1 ? 'Branch 1 faulted — tripped K1 and closed backup tie K3.'
          : backup === 2 ? 'Branch 2 faulted — tripped K2 and closed backup tie K3.'
          : 'Normal operation — monitoring both branches every 150 ms.',
        liveTone: !telemetry ? 'neutral' : telemetry.f1 && telemetry.f2 ? 'bad' : backup ? 'tie' : 'ok',
        plain: 'Reads both dials every 150 ms. If current stays above 3.00 A for 1.0 s, it trips that breaker and closes K3.',
        spec: 'ATmega328P · 5 V logic · 16 MHz',
      };
    case 'LCD1':
      return {
        id: 'LCD1',
        title: 'On-Board 16×2 Display',
        live: `Showing: "${lcd1}" / "${lcd2}"`,
        liveTone: telemetry ? (backup ? 'tie' : telemetry.f1 && telemetry.f2 ? 'bad' : 'ok') : 'neutral',
        plain: 'Small blue I²C screen wired to the Arduino to display live status directly on the hardware.',
        spec: '16×2 I²C (0x27) · SDA A4 / SCL A5',
        net: 'i2c',
      };
    case 'S1':
      return {
        id: 'S1',
        title: 'Manual Reset Button (Not Fitted)',
        live: 'Hardware button is not mounted on this prototype board.',
        liveTone: 'neutral',
        plain: 'Pin D2 clears a latched fault once both currents drop below 3.00 A. In Demo mode, use Reset below.',
        spec: 'Arduino D2 (INPUT_PULLUP) · Not fitted',
        net: 'd2',
      };
    case 'K1': {
      const closed = circuit?.relays[0];
      return {
        id: 'K1',
        title: 'K1 — Branch 1 Circuit Breaker (Board #1)',
        live: closed === undefined ? 'Standby.'
          : closed ? `CLOSED (D4 LOW) — powering Lamp 1 at ${telemetry?.b1.toFixed(2)} A.`
          : 'TRIPPED OPEN (D4 HIGH) — Branch 1 isolated.',
        liveTone: closed === undefined ? 'neutral' : closed ? 'ok' : 'bad',
        plain: 'Automatic safety switch for Branch 1. Opens after 1.0 s of >3.00 A overcurrent to isolate the fault.',
        spec: 'Active-LOW D4 · 5 V coil · 10 A contacts',
        net: 'load1',
      };
    }
    case 'K2': {
      const closed = circuit?.relays[1];
      return {
        id: 'K2',
        title: 'K2 — Branch 2 Circuit Breaker (Board #2)',
        live: closed === undefined ? 'Standby.'
          : closed ? `CLOSED (D5 LOW) — powering Lamp 2 at ${telemetry?.b2.toFixed(2)} A.`
          : 'TRIPPED OPEN (D5 HIGH) — Branch 2 isolated.',
        liveTone: closed === undefined ? 'neutral' : closed ? 'ok' : 'bad',
        plain: 'Automatic safety switch for Branch 2. Opens after 1.0 s of >3.00 A overcurrent.',
        spec: 'Active-LOW D5 · 5 V coil · 10 A contacts',
        net: 'load2',
      };
    }
    case 'K3': {
      const closed = circuit?.relays[2];
      return {
        id: 'K3',
        title: 'K3 — Backup Tie Switch (Board: BACK UP)',
        live: closed === undefined ? 'Standby — tie open.'
          : closed ? `CLOSED (D6 LOW) — routing backup power to Lamp ${backup ?? '?'}.`
          : telemetry?.f1 && telemetry?.f2 ? 'LOCKED OPEN (D6 HIGH) — disabled (dual fault).'
          : 'OPEN (D6 HIGH) — both branches run independently.',
        liveTone: closed === undefined ? 'neutral' : closed ? 'tie' : telemetry?.f1 && telemetry?.f2 ? 'bad' : 'neutral',
        plain: 'Self-healing bridge between node 1 and node 2. Closes only when one branch trips so the healthy side keeps both lamps lit.',
        spec: 'Active-LOW D6 · COM->node1, NO->node2',
        net: 'tie',
      };
    }
    case 'LP1': {
      const lit = circuit?.lamps[0];
      return {
        id: 'LP1',
        title: 'LP1 — Branch 1 COB LED Lamp',
        live: !circuit ? 'Awaiting telemetry.'
          : backup === 1 ? 'LIT VIA BACKUP — supplied from Branch 2 through K3!'
          : lit ? 'LIT — supplied by primary breaker K1.'
          : 'OFF (Dark) — no healthy feed available.',
        liveTone: !circuit ? 'neutral' : backup === 1 ? 'tie' : lit ? 'ok' : 'bad',
        plain: '12 V COB LED load for Branch 1. Stays lit during a Branch 1 fault via the K3 backup tie.',
        spec: '12 V DC COB LED · ~2.4 W (~0.2 A)',
        net: backup === 1 ? 'tie' : 'load1',
      };
    }
    case 'LP2': {
      const lit = circuit?.lamps[1];
      return {
        id: 'LP2',
        title: 'LP2 — Branch 2 COB LED Lamp',
        live: !circuit ? 'Awaiting telemetry.'
          : backup === 2 ? 'LIT VIA BACKUP — supplied from Branch 1 through K3!'
          : lit ? 'LIT — supplied by primary breaker K2.'
          : 'OFF (Dark) — no healthy feed available.',
        liveTone: !circuit ? 'neutral' : backup === 2 ? 'tie' : lit ? 'ok' : 'bad',
        plain: '12 V COB LED load for Branch 2. Stays lit during a Branch 2 fault if Branch 1 is healthy.',
        spec: '12 V DC COB LED · ~2.4 W (~0.2 A)',
        net: backup === 2 ? 'tie' : 'load2',
      };
    }
    case 'R1':
      return {
        id: 'R1',
        title: 'R1 — Voltage Divider Resistor (1 kΩ)',
        live: 'Carrying Arduino D11 TX signal into the 3.3 V divider.',
        liveTone: telemetry ? 'ok' : 'neutral',
        plain: 'Works with R2 to drop Arduino 5 V serial TX down to 3.3 V for the HC-05 RXD pin.',
        spec: '1 kΩ · Series leg (5 V -> 3.3 V)',
        net: 'uart',
      };
    case 'R2':
      return {
        id: 'R2',
        title: 'R2 — Voltage Divider Resistor (2 kΩ)',
        live: 'Pulls the divider node toward GND to set 3.3 V logic.',
        liveTone: telemetry ? 'ok' : 'neutral',
        plain: 'Lower leg of the 5 V -> 3.3 V resistor divider protecting the Bluetooth receiver.',
        spec: '2 kΩ · Shunt leg to GND',
        net: 'uart',
      };
    default:
      return {
        id: 'HC-05',
        title: 'HC-05 Bluetooth Telemetry Radio',
        live: connection.kind === 'connected' ? `Transmitting live packets (${connection.label}, 9600 baud).`
          : connection.kind === 'demo' ? 'Simulator active (mirroring hardware Bluetooth packets).'
          : connection.kind === 'replay' ? 'Replaying recorded session telemetry.'
          : 'Waiting for Bluetooth COM port connection.',
        liveTone: connection.kind === 'connected' || connection.kind === 'demo' ? 'tie' : 'neutral',
        plain: 'Sends current readings and trip alerts wirelessly from the Arduino to this dashboard.',
        spec: 'Bluetooth SPP · 3.3 V · 9600 baud 8N1',
        net: 'uart',
      };
  }
}

interface WireProps {
  d: string;
  tone: NetTone;
  net: NetGroupId;
  flow?: boolean;
  current?: number;
  highlighted?: boolean;
}

function Wire({ d, tone, net, flow = false, current = 1, highlighted = false }: WireProps) {
  const duration = Math.max(0.32, 1.3 - Math.min(5, Math.max(0, current)) / 5) + 's';
  return (
    <g className={`net-group net-${tone}${highlighted ? ' highlighted' : ''}`} data-net={net}>
      <path d={d} className="wire-base" />
      {flow && <path d={d} className="wire-flow" style={{ animationDuration: duration }} />}
    </g>
  );
}

function PowerFlag5V({
  x, y, dir = 'up', active, highlighted,
}: {
  x: number; y: number; dir?: 'up' | 'left' | 'right'; active: boolean; highlighted: boolean;
}) {
  const tone: NetTone = active ? '5v' : 'off';
  if (dir === 'left') {
    return (
      <g className={`net-group net-${tone}${highlighted ? ' highlighted' : ''}`} data-net="5v">
        <path d={`M${x} ${y}h-14`} className="wire-base" />
        <line x1={x - 14} y1={y - 7} x2={x - 14} y2={y + 7} stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        <text x={x - 18} y={y + 3.5} textAnchor="end" className="sch-rail-tag" style={{ fontSize: '10px' }}>+5V</text>
      </g>
    );
  }
  if (dir === 'right') {
    return (
      <g className={`net-group net-${tone}${highlighted ? ' highlighted' : ''}`} data-net="5v">
        <path d={`M${x} ${y}h14`} className="wire-base" />
        <line x1={x + 14} y1={y - 7} x2={x + 14} y2={y + 7} stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        <text x={x + 19} y={y + 3.5} textAnchor="start" className="sch-rail-tag" style={{ fontSize: '10px' }}>+5V</text>
      </g>
    );
  }
  return (
    <g className={`net-group net-${tone}${highlighted ? ' highlighted' : ''}`} data-net="5v">
      <path d={`M${x} ${y}v-14`} className="wire-base" />
      <line x1={x - 9} y1={y - 14} x2={x + 9} y2={y - 14} stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <text x={x} y={y - 20} textAnchor="middle" className="sch-rail-tag" style={{ fontSize: '10px' }}>+5V</text>
    </g>
  );
}

function GroundSymbol({
  x, y, dir = 'down', highlighted, flow = false, current = 1,
}: {
  x: number; y: number; dir?: 'down' | 'left'; highlighted: boolean; flow?: boolean; current?: number;
}) {
  const duration = Math.max(0.32, 1.3 - Math.min(5, Math.max(0, current)) / 5) + 's';
  if (dir === 'left') {
    return (
      <g className={`net-group net-gnd${highlighted ? ' highlighted' : ''}`} data-net="gnd">
        <path d={`M${x} ${y}h-13v10`} className="wire-base" />
        <line x1={x - 21} y1={y + 10} x2={x - 5} y2={y + 10} stroke="currentColor" strokeWidth="2.2" />
        <line x1={x - 18} y1={y + 14} x2={x - 8} y2={y + 14} stroke="currentColor" strokeWidth="2" />
        <line x1={x - 15} y1={y + 18} x2={x - 11} y2={y + 18} stroke="currentColor" strokeWidth="1.8" />
      </g>
    );
  }
  return (
    <g className={`net-group net-gnd${highlighted ? ' highlighted' : ''}`} data-net="gnd">
      <path d={`M${x} ${y}v14`} className="wire-base" />
      {flow && <path d={`M${x} ${y}v14`} className="wire-flow" style={{ animationDuration: duration }} />}
      <line x1={x - 9} y1={y + 14} x2={x + 9} y2={y + 14} stroke="currentColor" strokeWidth="2.2" />
      <line x1={x - 6} y1={y + 18} x2={x + 6} y2={y + 18} stroke="currentColor" strokeWidth="2" />
      <line x1={x - 3} y1={y + 22} x2={x + 3} y2={y + 22} stroke="currentColor" strokeWidth="1.8" />
    </g>
  );
}

interface TerminalProps {
  id: string;
  x: number;
  y: number;
  netName: string;
  voltage: string;
  liveText: string;
  plain: string;
  tone: NetTone;
  netGroup: NetGroupId;
  onInspect: (data: InspectorData, pin: boolean) => void;
  onLeave: () => void;
}

function Terminal({ id, x, y, netName, voltage, liveText, plain, tone, netGroup, onInspect, onLeave }: TerminalProps) {
  const build = (): InspectorData => ({
    id,
    title: `Terminal ${id} (${netName})`,
    live: liveText,
    liveTone: tone === 'fault' ? 'bad' : tone === 'backup' ? 'tie' : tone === 'off' ? 'neutral' : 'ok',
    plain,
    spec: `Net: ${netName} · ${voltage}`,
    net: netGroup,
  });

  return (
    <g
      className={`sch-terminal net-${tone}`}
      data-terminal={id}
      role="button"
      tabIndex={0}
      aria-label={`${id}, ${netName}, ${voltage}, ${liveText}`}
      onPointerEnter={() => onInspect(build(), false)}
      onPointerLeave={onLeave}
      onFocus={() => onInspect(build(), false)}
      onClick={(e) => { e.stopPropagation(); onInspect(build(), true); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onInspect(build(), true); }
      }}
    >
      <circle cx={x} cy={y} r={9} className="term-hit" />
      <circle cx={x} cy={y} r={3.8} className="term-dot" />
    </g>
  );
}

export const CircuitStage = memo(function CircuitStage({
  telemetry,
  connection,
  expanded,
  onToggleExpand,
}: {
  telemetry: GridTelemetry | null;
  connection: Connection;
  expanded: boolean;
  onToggleExpand: () => void;
}) {
  const [hovered, setHovered] = useState<InspectorData | null>(null);
  const [pinned, setPinned] = useState<InspectorData | null>(null);
  const hideTimer = useRef<number | undefined>(undefined);
  const hudHovered = useRef(false);

  const prevRelays = useRef<[boolean | undefined, boolean | undefined]>([undefined, undefined]);
  const [sparkKeys, setSparkKeys] = useState<[number, number]>([0, 0]);

  useEffect(() => {
    const k1 = telemetry?.k1;
    const k2 = telemetry?.k2;
    const [p1, p2] = prevRelays.current;
    if ((p1 === true && k1 === false) || (p2 === true && k2 === false)) {
      setSparkKeys(([s1, s2]) => [
        p1 === true && k1 === false ? s1 + 1 : s1,
        p2 === true && k2 === false ? s2 + 1 : s2,
      ]);
    }
    prevRelays.current = [k1, k2];
  }, [telemetry?.k1, telemetry?.k2]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinned(null);
        setHovered(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const activeData = pinned ?? hovered;
  const activeNet = activeData?.net;

  const inspect = (data: InspectorData, isPin: boolean) => {
    window.clearTimeout(hideTimer.current);
    if (isPin) {
      setPinned((prev) => (prev?.id === data.id ? null : { ...data, pinned: true }));
    } else if (!pinned) {
      setHovered(data);
    }
  };

  const scheduleLeave = () => {
    if (pinned) return;
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (!hudHovered.current) setHovered(null);
    }, 100);
  };

  const hoverComp = (id: string) => {
    const info = getComponentInfo(id, telemetry, connection);
    return {
      onPointerEnter: (_e: ReactPointerEvent) => inspect(info, false),
      onPointerLeave: scheduleLeave,
      onFocus: () => inspect(info, false),
      onClick: (e: React.MouseEvent) => { e.stopPropagation(); inspect(info, true); },
      onKeyDown: (e: ReactKeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inspect(info, true); }
      },
    };
  };

  const circuit = telemetry ? describeCircuit(telemetry) : null;
  const backup = circuit?.backup ?? null;
  const k1Closed = circuit?.relays[0];
  const k2Closed = circuit?.relays[1];
  const k3Closed = circuit?.relays[2];
  const lp1Lit = Boolean(circuit?.lamps[0]);
  const lp2Lit = Boolean(circuit?.lamps[1]);
  const b1 = telemetry?.b1 ?? 0;
  const b2 = telemetry?.b2 ?? 0;
  const [lcd1, lcd2] = lcdLines(telemetry);

  const hasTelemetry = Boolean(telemetry);
  const vbTone: NetTone = hasTelemetry ? 'vb' : 'off';
  const v5Tone: NetTone = hasTelemetry ? '5v' : 'off';
  const sigTone: NetTone = hasTelemetry ? 'signal' : 'off';

  const load1Tone: NetTone = !hasTelemetry ? 'off' : k1Closed ? 'vb' : 'fault';
  const load1AfterNodeTone: NetTone = !hasTelemetry ? 'off' : backup === 1 ? 'backup' : k1Closed ? 'vb' : 'fault';
  const load2Tone: NetTone = !hasTelemetry ? 'off' : k2Closed ? 'vb' : 'fault';
  const load2AfterNodeTone: NetTone = !hasTelemetry ? 'off' : backup === 2 ? 'backup' : k2Closed ? 'vb' : 'fault';
  const tieTone: NetTone = backup ? 'backup' : 'off';

  const liveHudData = activeData
    ? (activeData.id.includes('.') || activeData.id.startsWith('node') || activeData.id === 'serial-divider'
      ? activeData
      : getComponentInfo(activeData.id, telemetry, connection))
    : null;

  return (
    <section className="panel schematic-panel" aria-labelledby="circuit-title">
      <div className="panel-head">
        <h2 id="circuit-title">Live Circuit Diagram</h2>
        <div className="schematic-head-right">
          <div className="schematic-legend" aria-label="Wire color key">
            <span style={{ color: 'var(--net-vb)' }}><i />+VB 11.1V</span>
            <span style={{ color: 'var(--net-5v)' }}><i />+5V</span>
            <span style={{ color: 'var(--net-signal)' }}><i />Signal</span>
            <span style={{ color: 'var(--net-backup)' }}><i />Backup</span>
            <span style={{ color: 'var(--net-fault)' }}><i />Tripped</span>
            <span style={{ color: 'var(--net-gnd)' }}><i />GND</span>
          </div>
          <button
            className="expand-btn"
            aria-pressed={expanded}
            onClick={onToggleExpand}
            title="Expand or restore circuit view (Z)"
          >
            {expanded ? 'Show Panels' : 'Expand Circuit'}
          </button>
        </div>
      </div>

      <div
        className="schematic-canvas-wrap"
        onClick={() => { setPinned(null); setHovered(null); }}
      >
        <svg
          className="circuit-svg"
          viewBox="0 0 1160 630"
          preserveAspectRatio="xMidYMid meet"
          role="group"
          aria-label="Interactive self-healing microgrid circuit schematic"
        >
          {/* ================= 1. MAIN POWER BUSBAR (+VB 11.1 V) ================= */}
          <Wire d="M120 72V40H168 M228 40H522" tone={vbTone} net="vb" flow={hasTelemetry} current={2} highlighted={activeNet === 'vb'} />
          <Wire d="M334 40V72" tone={vbTone} net="vb" flow={hasTelemetry} current={1.2} highlighted={activeNet === 'vb'} />
          <Wire d="M522 40V148" tone={vbTone} net="vb" flow={hasTelemetry} current={1} highlighted={activeNet === 'vb'} />
          <Wire d="M522 40H896V176" tone={vbTone} net="vb" flow={Boolean(k1Closed)} current={backup === 2 ? b1 + b2 : b1} highlighted={activeNet === 'vb'} />
          <Wire d="M648 40V346H896V396" tone={vbTone} net="vb" flow={Boolean(k2Closed)} current={backup === 1 ? b1 + b2 : b2} highlighted={activeNet === 'vb'} />
          <text className="sch-rail-tag net-vb" x="304" y="25">+VB · 11.1 V (SWITCHED BATTERY BUS)</text>

          {[[334, 40], [522, 40], [648, 40]].map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r="3.6" fill="var(--net-vb)" />
          ))}

          {/* ================= 2. STRUCTURED NET FLAGS (+5V & GND) ================= */}
          <PowerFlag5V x={406} y={114} dir="right" active={hasTelemetry} highlighted={activeNet === '5v'} />
          <GroundSymbol x={334} y={154} highlighted={activeNet === 'gnd'} />
          <GroundSymbol x={522} y={514} highlighted={activeNet === 'gnd'} />

          {/* Column 1 Left Rail (+5V & GND cleanly aligned on x=84) */}
          <GroundSymbol x={84} y={136} dir="left" highlighted={activeNet === 'gnd'} />
          <PowerFlag5V x={84} y={214} dir="left" active={hasTelemetry} highlighted={activeNet === '5v'} />
          <GroundSymbol x={84} y={248} dir="left" highlighted={activeNet === 'gnd'} />
          <PowerFlag5V x={84} y={318} dir="left" active={hasTelemetry} highlighted={activeNet === '5v'} />
          <GroundSymbol x={84} y={352} dir="left" highlighted={activeNet === 'gnd'} />
          <PowerFlag5V x={84} y={422} dir="left" active={hasTelemetry} highlighted={activeNet === '5v'} />
          <GroundSymbol x={84} y={464} dir="left" highlighted={activeNet === 'gnd'} />
          <GroundSymbol x={84} y={540} dir="left" highlighted={activeNet === 'gnd'} />

          {/* Column 3 Relay Rail (+5V & GND cleanly aligned on x=720) */}
          <PowerFlag5V x={720} y={168} dir="left" active={hasTelemetry} highlighted={activeNet === '5v'} />
          <GroundSymbol x={720} y={210} dir="left" highlighted={activeNet === 'gnd'} />
          <PowerFlag5V x={720} y={278} dir="left" active={hasTelemetry} highlighted={activeNet === '5v'} />
          <GroundSymbol x={720} y={320} dir="left" highlighted={activeNet === 'gnd'} />
          <PowerFlag5V x={720} y={388} dir="left" active={hasTelemetry} highlighted={activeNet === '5v'} />
          <GroundSymbol x={720} y={430} dir="left" highlighted={activeNet === 'gnd'} />

          {/* Bottom Telemetry Rail (Spacious, Zero Text Overlap) */}
          <PowerFlag5V x={862} y={520} dir="left" active={hasTelemetry} highlighted={activeNet === '5v'} />
          <GroundSymbol x={950} y={586} highlighted={activeNet === 'gnd'} />
          <GroundSymbol x={766} y={592} highlighted={activeNet === 'gnd'} />

          {/* ================= 3. CLEAN ORTHOGONAL SIGNAL TRACES ================= */}
          <Wire d="M274 224H420" tone={sigTone} net="rv1" highlighted={activeNet === 'rv1'} />
          <Wire d="M274 328H420" tone={sigTone} net="rv2" highlighted={activeNet === 'rv2'} />
          <Wire d="M274 424H420 M274 454H420" tone={sigTone} net="i2c" highlighted={activeNet === 'i2c'} />
          <Wire d="M274 540H352V490H420" tone="off" net="d2" highlighted={activeNet === 'd2'} />

          <Wire d="M624 186H720" tone={!hasTelemetry ? 'off' : k1Closed ? '5v' : 'fault'} net="d4" highlighted={activeNet === 'd4'} />
          <Wire d="M624 296H720" tone={!hasTelemetry ? 'off' : k3Closed ? 'backup' : 'signal'} net="d6" highlighted={activeNet === 'd6'} />
          <Wire d="M624 406H720" tone={!hasTelemetry ? 'off' : k2Closed ? '5v' : 'fault'} net="d5" highlighted={activeNet === 'd5'} />

          {/* UART 5V -> 3.3V Divider -> HC-05.RXD */}
          <Wire d="M624 486H648V542H676 M736 542H862 M766 542V552" tone={sigTone} net="uart" highlighted={activeNet === 'uart'} />
          <circle cx="766" cy="542" r="3.4" fill="var(--net-signal)" />
          <text className="sch-pin-label" x="766" y="527" textAnchor="middle">3.3 V</text>

          {/* ================= 4. LOAD, TIE & TRUE GROUND RETURNS ================= */}
          <Wire d="M944 192H984" tone={load1Tone} net="load1" flow={Boolean(k1Closed)} current={b1} highlighted={activeNet === 'load1'} />
          <Wire d="M984 192H1044" tone={load1AfterNodeTone} net={backup === 1 ? 'tie' : 'load1'} flow={lp1Lit} current={backup === 1 ? b2 : b1} highlighted={activeNet === 'load1' || activeNet === 'tie'} />
          <GroundSymbol x={1090} y={236} highlighted={activeNet === 'gnd'} flow={lp1Lit} current={backup === 1 ? b2 : b1} />

          <Wire d="M944 412H1010" tone={load2Tone} net="load2" flow={Boolean(k2Closed)} current={b2} highlighted={activeNet === 'load2'} />
          <Wire d="M1010 412H1044" tone={load2AfterNodeTone} net={backup === 2 ? 'tie' : 'load2'} flow={lp2Lit} current={backup === 2 ? b1 : b2} highlighted={activeNet === 'load2' || activeNet === 'tie'} />
          <GroundSymbol x={1090} y={456} highlighted={activeNet === 'gnd'} flow={lp2Lit} current={backup === 2 ? b1 : b2} />

          <Wire
            d={backup === 1 ? 'M1010 412V320H944 M944 282H984V192' : 'M984 192V282H944 M944 320H1010V412'}
            tone={tieTone}
            net="tie"
            flow={Boolean(backup)}
            current={backup === 1 ? b2 : b1}
            highlighted={activeNet === 'tie'}
          />

          {/* Directional Power Arrows */}
          {k1Closed && <polygon points="958,187 968,192 958,197" fill="var(--net-vb)" />}
          {lp1Lit && <polygon points="1014,187 1024,192 1014,197" fill={backup === 1 ? 'var(--net-backup)' : 'var(--net-vb)'} />}
          {k2Closed && <polygon points="964,407 974,412 964,417" fill="var(--net-vb)" />}
          {lp2Lit && <polygon points="1020,407 1030,412 1020,417" fill={backup === 2 ? 'var(--net-backup)' : 'var(--net-vb)'} />}

          {/* Live Inline Branch Current Badges */}
          {hasTelemetry && (
            <g>
              <rect x="954" y="152" width="52" height="18" rx="4" fill="var(--cad-box)" stroke={k1Closed ? 'var(--net-vb)' : 'var(--net-fault)'} strokeWidth="1.2" />
              <text x="980" y="164.5" textAnchor="middle" fontFamily="var(--sans)" fontSize="10" fontWeight="700" fill={k1Closed ? 'var(--net-vb)' : 'var(--net-fault)'}>
                {k1Closed ? `${b1.toFixed(2)} A` : '0.00 A'}
              </text>

              <rect x="954" y="372" width="52" height="18" rx="4" fill="var(--cad-box)" stroke={k2Closed ? 'var(--net-vb)' : 'var(--net-fault)'} strokeWidth="1.2" />
              <text x="980" y="384.5" textAnchor="middle" fontFamily="var(--sans)" fontSize="10" fontWeight="700" fill={k2Closed ? 'var(--net-vb)' : 'var(--net-fault)'}>
                {k2Closed ? `${b2.toFixed(2)} A` : '0.00 A'}
              </text>
            </g>
          )}

          {backup && (
            <g>
              {backup === 1
                ? <polygon points="979,240 984,230 989,240" fill="var(--net-backup)" />
                : <polygon points="1005,360 1010,370 1015,360" fill="var(--net-backup)" />}
              <rect x="950" y="290" width="90" height="22" rx="4" fill="var(--cad-box)" stroke="var(--net-backup)" strokeWidth="1.4" />
              <text x="995" y="305" textAnchor="middle" className="sch-rail-tag net-backup" style={{ fontSize: '9.5px' }}>
                {backup === 1 ? 'BACKUP ↑ LP1' : 'BACKUP ↓ LP2'}
              </text>
            </g>
          )}

          {/* ================= 5. STRUCTURED HARDWARE CARDS (ALIGNED GRID) ================= */}
          {/* BT1 Battery Pack Card */}
          <g className={`sch-interactive${activeData?.id === 'BT1' ? ' is-active' : ''}`} data-component="BT1" role="button" tabIndex={0} aria-label="BT1 Battery Pack" {...hoverComp('BT1')}>
            <rect className="sch-box" x="84" y="72" width="160" height="82" rx="7" />
            <rect className="sch-card-head" x="85" y="73" width="158" height="22" rx="6" />
            <line className="sch-card-divider" x1="84" y1="95" x2="244" y2="95" />
            <text className="sch-id" x="94" y="88">BT1 · BATTERY</text>
            <text className="sch-badge-text" x="234" y="88" textAnchor="end" fill="var(--net-vb)">11.1 V</text>

            {/* Clean Cell Symbol inside left of BT1 body */}
            <line className="sch-sym" x1="104" y1="108" x2="136" y2="108" strokeWidth="2" />
            <line className="sch-sym" x1="111" y1="116" x2="129" y2="116" strokeWidth="3.2" />
            <line className="sch-sym" x1="104" y1="124" x2="136" y2="124" strokeWidth="2" />
            <line className="sch-sym" x1="111" y1="132" x2="129" y2="132" strokeWidth="3.2" />
            <line className="sch-sym" x1="104" y1="140" x2="136" y2="140" strokeWidth="2" />
            <line className="sch-sym" x1="111" y1="148" x2="129" y2="148" strokeWidth="3.2" />
            <text className="sch-pin-label" x="93" y="111" fill="var(--net-vb)">+</text>
            <text className="sch-pin-label" x="93" y="140">−</text>

            <text className="sch-title" x="150" y="120">3×18650 Pack</text>
            <text className="sch-sub" x="150" y="137">1200 mAh</text>
          </g>

          {/* SW1 Main Switch */}
          <g className={`sch-interactive${activeData?.id === 'SW1' ? ' is-active' : ''}`} data-component="SW1" role="button" tabIndex={0} aria-label="SW1 Rocker Switch" {...hoverComp('SW1')}>
            <rect x="160" y="14" width="76" height="40" rx="5" fill="transparent" />
            <line x1="168" y1="40" x2="228" y2="36" stroke="var(--net-vb)" strokeWidth="2.8" strokeLinecap="round" />
            <text className="sch-pin-label" x="198" y="25" textAnchor="middle">SW1 · ON</text>
          </g>

          {/* U1 LM2596 Buck Converter Card (Aligned on Supply Row) */}
          <g className={`sch-interactive${activeData?.id === 'U1' ? ' is-active' : ''}`} data-component="U1" role="button" tabIndex={0} aria-label="U1 LM2596 Buck Converter" {...hoverComp('U1')}>
            <rect className="sch-box" x="262" y="72" width="144" height="82" rx="7" />
            <rect className="sch-card-head" x="263" y="73" width="142" height="22" rx="6" />
            <line className="sch-card-divider" x1="262" y1="95" x2="406" y2="95" />
            <text className="sch-id" x="272" y="88">U1 · LM2596</text>
            <text className="sch-badge-text" x="396" y="88" textAnchor="end" fill="var(--net-5v)">BUCK 5V</text>

            <path className="sch-sym" d="M276 118q5 -7 10 0q5 -7 10 0q5 -7 10 0" />
            <text className="sch-title" x="316" y="121">5.0 V · 3 A</text>
            <text className="sch-sub" x="274" y="141">11.1 V IN → +5V OUT</text>
          </g>

          {/* RV1 & RV2 Potentiometer Cards (Strictly Aligned in Col 1) */}
          {[0, 1].map((idx) => {
            const id = idx === 0 ? 'RV1' : 'RV2';
            const y = idx === 0 ? 180 : 284;
            const amps = idx === 0 ? telemetry?.b1 : telemetry?.b2;
            const over = amps !== undefined && amps > 3;
            const angle = -130 + 52 * (amps ?? 0);
            return (
              <g key={id} className={`sch-interactive${activeData?.id === id ? ' is-active' : ''}`} data-component={id} role="button" tabIndex={0} aria-label={`${id} Potentiometer`} {...hoverComp(id)}>
                <rect className="sch-box" x="84" y={y} width="190" height="82" rx="7" />
                <rect className="sch-card-head" x="85" y={y + 1} width="188" height="22" rx="6" />
                <line className="sch-card-divider" x1="84" y1={y + 23} x2="274" y2={y + 23} />
                <text className="sch-id" x="94" y={y + 16}>{id} · POT {idx + 1}</text>
                <text className="sch-badge-text" x="264" y={y + 16} textAnchor="end" fill="var(--cad-muted)">10 kΩ</text>

                <text className="sch-title" x="94" y={y + 41}>Branch {idx + 1} Load</text>
                <text className="sch-sub" x="94" y={y + 57} style={{ fill: over ? 'var(--net-fault)' : amps !== undefined ? 'var(--cad-ink)' : undefined, fontWeight: 700 }}>
                  {amps === undefined ? '0–5.00 A range' : `${amps.toFixed(2)} A`}
                </text>
                <text className="sch-pin-label" x="94" y={y + 72}>0–5 V → A{idx}</text>

                <circle className="pot-dial" cx="238" cy={y + 51} r="18" />
                <path d={`M ${238 + 18 * Math.cos((-90 + 26) * Math.PI / 180)} ${y + 51 + 18 * Math.sin((-90 + 26) * Math.PI / 180)} A 18 18 0 0 1 ${238 + 18 * Math.cos((-90 + 130) * Math.PI / 180)} ${y + 51 + 18 * Math.sin((-90 + 130) * Math.PI / 180)}`}
                  fill="none" stroke="var(--net-fault)" strokeWidth="2.6" opacity="0.85" />
                <path className="pot-needle" d={`M238 ${y + 51}v-13`} transform={`rotate(${angle} 238 ${y + 51})`} />
                <circle cx="238" cy={y + 51} r="2.8" fill="var(--cad-ink)" />
              </g>
            );
          })}

          {/* LCD1 16x2 Display Card (Aligned in Col 1) */}
          <g className={`sch-interactive${activeData?.id === 'LCD1' ? ' is-active' : ''}`} data-component="LCD1" role="button" tabIndex={0} aria-label="LCD1 16x2 I2C Display" {...hoverComp('LCD1')}>
            <rect className="sch-box" x="84" y="388" width="190" height="96" rx="7" />
            <rect className="sch-card-head" x="85" y="389" width="188" height="22" rx="6" />
            <line className="sch-card-divider" x1="84" y1="411" x2="274" y2="411" />
            <text className="sch-id" x="94" y="404">LCD1 · 16×2 I²C</text>
            <text className="sch-badge-text" x="264" y="404" textAnchor="end" fill="var(--net-signal)">0x27</text>

            <rect x="94" y="418" width="170" height="56" rx="4" fill="#0f2c75" stroke="#2563eb" strokeWidth="1.4" />
            <text x="102" y="440" fill="#bae6fd" fontFamily="var(--mono)" fontSize="11.5" fontWeight="600">{lcd1.slice(0, 16)}</text>
            <text x="102" y="460" fill="#bae6fd" fontFamily="var(--mono)" fontSize="11.5" fontWeight="600">{lcd2.slice(0, 16)}</text>
          </g>

          {/* S1 Reset Card (Dashed Optional Placeholder Aligned in Col 1) */}
          <g className={`sch-interactive${activeData?.id === 'S1' ? ' is-active' : ''}`} data-component="S1" role="button" tabIndex={0} aria-label="S1 Reset Button (Not Fitted)" {...hoverComp('S1')}>
            <rect className="sch-box-dashed" x="84" y="508" width="190" height="60" rx="7" />
            <line x1="98" y1="540" x2="118" y2="540" stroke="var(--cad-muted)" strokeWidth="1.8" />
            <line x1="142" y1="540" x2="160" y2="540" stroke="var(--cad-muted)" strokeWidth="1.8" />
            <circle cx="118" cy="540" r="2.6" fill="var(--cad-muted)" />
            <circle cx="142" cy="540" r="2.6" fill="var(--cad-muted)" />
            <line x1="116" y1="530" x2="144" y2="530" stroke="var(--cad-muted)" strokeWidth="2.2" />
            <line x1="130" y1="523" x2="130" y2="530" stroke="var(--cad-muted)" strokeWidth="2" />
            <text className="sch-id" x="170" y="534" style={{ fontSize: '11.5px', fill: 'var(--cad-secondary)' }}>S1 · RESET</text>
            <text className="sch-sub" x="170" y="550">Not fitted · Pin D2</text>
          </g>

          {/* ================= 6. ARDUINO UNO (COLUMN 2 — ALIGNED HEADER & PINS) ================= */}
          <g className={`sch-interactive${activeData?.id === 'U2' ? ' is-active' : ''}`} data-component="U2" role="button" tabIndex={0} aria-label="U2 Arduino Uno" {...hoverComp('U2')}>
            <rect className="sch-box" x="420" y="148" width="204" height="366" rx="8" />
            <rect className="sch-card-head" x="421" y="149" width="202" height="24" rx="7" />
            <line className="sch-card-divider" x1="420" y1="173" x2="624" y2="173" />
            <rect x="412" y="182" width="14" height="22" rx="2" fill="#475569" stroke="#94a3b8" strokeWidth="1" />

            <text className="sch-id" x="432" y="165">U2 · ARDUINO UNO</text>
            <text className="sch-badge-text" x="614" y="165" textAnchor="end" fill="var(--net-signal)">5V LOGIC</text>

            <text className="sch-pin-label" x="522" y="191" textAnchor="middle">VIN (+VB)</text>
            <text className="sch-title" x="522" y="218" textAnchor="middle">ATmega328P</text>
            <text className="sch-sub" x="522" y="234" textAnchor="middle">Trip &gt;3.00 A · 1.0 s</text>

            <rect x="498" y="260" width="48" height="100" rx="4" fill="#0d1522" stroke="#2d3f59" strokeWidth="1.2" />
            <path d="M516 260a6 6 0 0 0 12 0" fill="none" stroke="#475569" strokeWidth="1.2" />
            {[0, 1, 2, 3, 4, 5, 6].map((pinIdx) => (
              <g key={pinIdx}>
                <rect x="492" y={272 + pinIdx * 12} width="6" height="4" fill="#64748b" />
                <rect x="546" y={272 + pinIdx * 12} width="6" height="4" fill="#64748b" />
              </g>
            ))}
            <text x="522" y="312" textAnchor="middle" fill="#64748b" fontFamily="var(--sans)" fontSize="8.5" fontWeight="700" transform="rotate(-90 522 312)">ATMEGA328P</text>

            <circle cx="566" cy="466" r="3.6" fill={hasTelemetry ? 'var(--net-backup)' : '#334155'} />
            <text className="sch-pin-label" x="558" y="469" textAnchor="end" style={{ fontSize: '9px' }}>TX</text>

            <text className="sch-pin-label" x="522" y="504" textAnchor="middle">GND</text>

            <text className="sch-pin-label" x="432" y="228">A0 (I1)</text>
            <text className="sch-pin-label" x="432" y="332">A1 (I2)</text>
            <text className="sch-pin-label" x="432" y="428">A4 SDA</text>
            <text className="sch-pin-label" x="432" y="458">A5 SCL</text>
            <text className="sch-pin-label" x="432" y="494">D2 RST</text>

            <text className="sch-pin-label" x="610" y="190" textAnchor="end">D4 (K1)</text>
            <text className="sch-pin-label" x="610" y="300" textAnchor="end">D6 (K3)</text>
            <text className="sch-pin-label" x="610" y="410" textAnchor="end">D5 (K2)</text>
            <text className="sch-pin-label" x="610" y="490" textAnchor="end">D11 TX</text>
          </g>

          {/* ================= 7. RELAY MODULES (COLUMN 3 — HEADER BAND + RIGHT CONTACT BAY) ================= */}
          {([
            { id: 'K1', branch: 1, top: 136, closed: k1Closed, pin: 'D4', amps: backup === 2 ? b1 + b2 : b1, sparkKey: sparkKeys[0] },
            { id: 'K2', branch: 2, top: 356, closed: k2Closed, pin: 'D5', amps: backup === 1 ? b1 + b2 : b2, sparkKey: sparkKeys[1] },
          ] as const).map(({ id, branch, top, closed, pin, amps, sparkKey }) => {
            const yCom = top + 56;
            const yNo = top + 40;
            const yNc = top + 74;
            const stateClass = closed === true ? 'is-closed' : closed === false ? 'is-tripped' : '';
            const statusText = closed === true ? 'CLOSED' : closed === false ? 'TRIPPED' : 'STANDBY';
            const statusColor = closed === true ? 'var(--net-5v)' : closed === false ? 'var(--net-fault)' : 'var(--cad-muted)';
            const coilColor = closed === true ? 'var(--net-5v)' : closed === false ? 'var(--net-fault)' : 'var(--net-off-ink)';
            const duration = Math.max(0.32, 1.3 - Math.min(5, Math.max(0, amps)) / 5) + 's';

            return (
              <g key={id} className={`sch-interactive sch-relay ${stateClass}${activeData?.id === id ? ' is-active' : ''}`}
                data-component={id} role="button" tabIndex={0} aria-label={`${id} Branch ${branch} Breaker`}
                {...hoverComp(id)}>
                <rect className="sch-box" x="720" y={top} width="224" height="90" rx="7" />
                <rect className="sch-card-head" x="721" y={top + 1} width="222" height="22" rx="6" />
                <line className="sch-card-divider" x1="720" y1={top + 23} x2="944" y2={top + 23} />

                <text className="sch-id" x="730" y={top + 16}>{id} · CB{branch}</text>
                <text className="sch-badge-text" x="876" y={top + 16} textAnchor="end" fill={statusColor}>{statusText}</text>

                <text className="sch-pin-label" x="728" y={top + 35}>VCC</text>
                <text className="sch-pin-label" x="728" y={top + 53}>IN</text>
                <text className="sch-pin-label" x="728" y={top + 77}>GND</text>

                {/* Electromagnetic Coil Symbol */}
                <rect x="758" y={top + 39} width="15" height="32" rx="3" fill="var(--cad-bg)" stroke={coilColor} strokeWidth="1.5" />
                <path d={`M760 ${top + 47}h11 M760 ${top + 55}h11 M760 ${top + 63}h11`} stroke={coilColor} strokeWidth="1.5" />
                <line x1="774" y1={yCom} x2="872" y2={yCom} stroke={coilColor} strokeWidth="1.3" strokeDasharray="3 3" opacity="0.6" />

                <text className="sch-sub" x="784" y={top + 48}>Board #{branch}</text>
                <text className="sch-sub" x="784" y={top + 66}>{closed === undefined ? `${pin}: —` : closed ? `${pin}: LOW` : `${pin}: HIGH`}</text>

                {/* Right Contact Bay */}
                <text className="sch-pin-label" x="885" y={yNo + 3} textAnchor="end">NO</text>
                <text className="sch-pin-label" x="885" y={yNc + 3} textAnchor="end">NC</text>
                <text className="sch-pin-label" x="937" y={yCom - 10} textAnchor="end">COM</text>

                <path
                  className={`relay-arm ${closed === false ? 'open' : 'closed'}`}
                  style={{ transformOrigin: `944px ${yCom}px`, transform: `rotate(${closed === true ? '22deg' : '-22deg'})` }}
                  d={`M944 ${yCom}h-50`}
                />
                {closed === true && (
                  <path
                    d={`M896 ${yNo} L944 ${yCom}`}
                    className="wire-flow"
                    style={{ stroke: '#fef08a', strokeWidth: 3.4, animationDuration: duration }}
                  />
                )}
                {sparkKey > 0 && closed === false && (
                  <g key={sparkKey} className="trip-spark">
                    <path d={`M896 ${yNo}l-7 -6m12 -2l3 -9m6 11l8 -4`} />
                  </g>
                )}
              </g>
            );
          })}

          {/* K3 Backup Tie Relay */}
          <g className={`sch-interactive sch-relay ${k3Closed ? 'is-tie-on' : ''}${activeData?.id === 'K3' ? ' is-active' : ''}`}
            data-component="K3" role="button" tabIndex={0} aria-label="K3 Backup Tie Relay"
            {...hoverComp('K3')}>
            <rect className="sch-box" x="720" y="246" width="224" height="90" rx="7" />
            <rect className="sch-card-head" x="721" y="247" width="222" height="22" rx="6" />
            <line className="sch-card-divider" x1="720" y1="269" x2="944" y2="269" />

            <text className="sch-id" x="730" y="262">K3 · TIE</text>
            <text className="sch-badge-text" x="876" y="262" textAnchor="end" fill={k3Closed ? 'var(--net-backup)' : 'var(--cad-muted)'}>
              {k3Closed ? 'TIE CLOSED' : hasTelemetry ? 'OPEN' : 'STANDBY'}
            </text>

            <text className="sch-pin-label" x="728" y="281">VCC</text>
            <text className="sch-pin-label" x="728" y="299">IN</text>
            <text className="sch-pin-label" x="728" y="323">GND</text>

            <rect x="758" y="285" width="15" height="32" rx="3" fill="var(--cad-bg)" stroke={k3Closed ? 'var(--net-backup)' : 'var(--net-off-ink)'} strokeWidth="1.5" />
            <path d="M760 293h11 M760 301h11 M760 309h11" stroke={k3Closed ? 'var(--net-backup)' : 'var(--net-off-ink)'} strokeWidth="1.5" />
            <line x1="774" y1="301" x2="872" y2="301" stroke={k3Closed ? 'var(--net-backup)' : 'var(--net-off-ink)'} strokeWidth="1.3" strokeDasharray="3 3" opacity="0.6" />

            <text className="sch-sub" x="784" y="294">Board: BACK UP</text>
            <text className="sch-sub" x="784" y="312">{k3Closed === undefined ? 'D6: —' : k3Closed ? 'D6: LOW' : 'D6: HIGH'}</text>

            <text className="sch-pin-label" x="937" y="277" textAnchor="end">COM</text>
            <text className="sch-pin-label" x="937" y="331" textAnchor="end">NO</text>
            <text className="sch-pin-label" x="886" y="329" textAnchor="middle">NC</text>
            <line x1="912" y1="282" x2="944" y2="282" stroke={k3Closed ? 'var(--net-backup)' : 'var(--net-off)'} strokeWidth="2.5" />
            <line x1="912" y1="320" x2="944" y2="320" stroke={k3Closed ? 'var(--net-backup)' : 'var(--net-off)'} strokeWidth="2.5" />
            <path
              className={`relay-arm ${k3Closed ? 'tie-closed' : 'tie-open'}`}
              style={{ transformOrigin: '912px 282px', transform: `rotate(${k3Closed ? '0deg' : '38deg'})` }}
              d="M912 282v38"
            />
          </g>

          {/* ================= 8. STRUCTURED COB LED MODULES (COLUMN 4) ================= */}
          {[1, 2].map((branch) => {
            const id = `LP${branch}`;
            const top = branch === 1 ? 148 : 368;
            const cy = top + 54;
            const lit = branch === 1 ? lp1Lit : lp2Lit;
            const viaBackup = backup === branch;
            const statusColor = viaBackup ? 'var(--net-backup)' : lit ? 'var(--net-vb)' : 'var(--cad-muted)';
            const statusLabel = !hasTelemetry ? '12 V' : viaBackup ? 'BKUP' : lit ? 'ON' : 'OFF';

            return (
              <g key={id} className={`sch-interactive${activeData?.id === id ? ' is-active' : ''}`}
                data-component={id} role="button" tabIndex={0} aria-label={`${id} Branch ${branch} Lamp`}
                {...hoverComp(id)}>
                <rect className="sch-box" x="1044" y={top} width="92" height="88" rx="7" />
                <rect className="sch-card-head" x="1045" y={top + 1} width="90" height="22" rx="6" />
                <line className="sch-card-divider" x1="1044" y1={top + 23} x2="1136" y2={top + 23} />
                <text className="sch-id" x="1053" y={top + 16}>{id}</text>
                <text className="sch-badge-text" x="1127" y={top + 16} textAnchor="end" fill={statusColor}>{statusLabel}</text>

                <rect
                  x="1068"
                  y={cy - 22}
                  width="44"
                  height="44"
                  rx="6"
                  fill={lit ? '#f8fafc' : '#263449'}
                  stroke={viaBackup ? 'var(--net-backup)' : lit ? 'var(--net-vb)' : 'var(--cad-stroke)'}
                  strokeWidth={lit ? '2' : '1.4'}
                />
                <circle cx="1074" cy={cy - 16} r="1.8" fill="#94a3b8" />
                <circle cx="1106" cy={cy + 16} r="1.8" fill="#94a3b8" />
                <circle cx="1090" cy={cy} r="14" className={`lamp-circle ${viaBackup ? 'backup-lit' : lit ? 'lit' : ''}`} />
              </g>
            );
          })}

          {/* ================= 9. BOTTOM TELEMETRY BAY (DIVIDER + HC-05 BLUETOOTH) ================= */}
          <g className={`sch-interactive${activeData?.id === 'R1' ? ' is-active' : ''}`} data-component="R1" role="button" tabIndex={0} aria-label="R1 1k Ohm Resistor" {...hoverComp('R1')}>
            <rect x="672" y="514" width="68" height="44" fill="transparent" />
            <path className="sch-sym" d="M676 542h6l4-8l6 16l6-16l6 16l6-16l4 8h22" stroke="var(--net-signal)" />
            <text className="sch-pin-label" x="706" y="518" textAnchor="middle">R1 · 1 kΩ</text>
          </g>

          <g className={`sch-interactive${activeData?.id === 'R2' ? ' is-active' : ''}`} data-component="R2" role="button" tabIndex={0} aria-label="R2 2k Ohm Resistor" {...hoverComp('R2')}>
            <rect x="742" y="548" width="44" height="48" fill="transparent" />
            <path className="sch-sym" d="M766 552v5l-7 3l14 5l-14 5l14 5l-14 5l7 3v9" stroke="var(--net-signal)" />
            <text className="sch-pin-label" x="752" y="576" textAnchor="end">R2 · 2 kΩ</text>
          </g>

          <g className={`sch-interactive${activeData?.id === 'HC-05' ? ' is-active' : ''}`} data-component="HC-05" role="button" tabIndex={0} aria-label="HC-05 Bluetooth Module" {...hoverComp('HC-05')}>
            <rect className="sch-box" x="862" y="492" width="176" height="94" rx="7" />
            <rect className="sch-card-head" x="863" y="493" width="174" height="22" rx="6" />
            <line className="sch-card-divider" x1="862" y1="515" x2="1038" y2="515" />

            <text className="sch-id" x="872" y="508">HC-05 · SPP</text>
            <circle cx="1010" cy="504" r="3.6" fill={hasTelemetry ? 'var(--net-backup)' : 'var(--net-off)'} />
            <text className="sch-badge-text" x="1030" y="508" textAnchor="end" fill={hasTelemetry ? 'var(--net-backup)' : 'var(--cad-muted)'}>BT</text>

            {/* Left Pin Labels Cleanly Aligned Inside HC-05 */}
            <text className="sch-pin-label" x="870" y="527">VCC</text>
            <text className="sch-pin-label" x="870" y="545">RXD</text>
            <text className="sch-pin-label" x="870" y="567">TXD</text>

            {/* Module Specs & Antenna Trace Cleanly Right of Pins */}
            <text className="sch-title" x="916" y="541">3.3 V · 9600 baud</text>
            <text className="sch-sub" x="916" y="558">TXD not wired</text>
            <text className="sch-pin-label" x="950" y="579" textAnchor="middle">GND</text>
            <path d="M1012 526h14v7h-10v7h10v7h-10v7h14" fill="none" stroke="var(--net-signal)" strokeWidth="1.7" />
          </g>

          <path className={`rf-arc${hasTelemetry ? ' live' : ''}`} d="M1052 526q10 12 0 24" />
          <path className={`rf-arc${hasTelemetry ? ' live' : ''}`} d="M1064 519q15 19 0 38" />
          <path className={`rf-arc${hasTelemetry ? ' live' : ''}`} d="M1076 512q20 26 0 52" />
          <text className="sch-sub" x="1096" y="537" style={{ fill: connection.kind === 'connected' ? 'var(--net-5v)' : connection.kind === 'demo' ? 'var(--net-signal)' : undefined, fontWeight: 700 }}>
            {connection.kind === 'connected' ? 'LIVE BT' : connection.kind === 'demo' ? 'DEMO' : '9600'}
          </text>
          <text className="sch-pin-label" x="1096" y="551">-&gt; UI</text>

          {/* ================= 10. TERMINALS ================= */}
          <Terminal id="BT1.+" x={120} y={72} netName="Battery +" voltage="11.1 V" tone={vbTone} netGroup="vb"
            liveText={hasTelemetry ? '11.1 V positive battery terminal.' : 'Battery positive terminal.'}
            plain="Positive terminal of the 3-cell 18650 pack." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="BT1.−" x={84} y={136} netName="Ground" voltage="0 V" tone="gnd" netGroup="gnd"
            liveText="0 V common return." plain="Negative return of the battery pack." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="SW1.IN" x={168} y={40} netName="Battery +" voltage="11.1 V" tone={vbTone} netGroup="vb"
            liveText="Switch input from BT1." plain="Battery power enters SW1 here." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="SW1.OUT" x={228} y={40} netName="+VB" voltage="11.1 V" tone={vbTone} netGroup="vb"
            liveText={hasTelemetry ? 'Energized at 11.1 V.' : 'Switched +VB output.'}
            plain="Main switched 11.1 V bus feeding buck converter, Arduino VIN, and breakers." onInspect={inspect} onLeave={scheduleLeave} />

          <Terminal id="U1.IN+" x={334} y={72} netName="+VB" voltage="11.1 V" tone={vbTone} netGroup="vb"
            liveText="11.1 V buck input." plain="Battery voltage enters LM2596 here." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="U1.GND" x={334} y={154} netName="Ground" voltage="0 V" tone="gnd" netGroup="gnd"
            liveText="0 V ground pin." plain="Shared ground return for 5 V regulator." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="U1.OUT+" x={406} y={114} netName="+5V" voltage="5.0 V" tone={v5Tone} netGroup="5v"
            liveText={hasTelemetry ? 'Steady +5V supply active.' : '5 V regulated output.'}
            plain="Supplies 5 V to pots, LCD, relay coils, and HC-05." onInspect={inspect} onLeave={scheduleLeave} />

          <Terminal id="RV1.1" x={84} y={214} netName="+5V" voltage="5.0 V" tone={v5Tone} netGroup="5v" liveText="5 V top reference." plain="Top leg of RV1." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="RV1.2" x={274} y={224} netName="RV1 Wiper -> A0" voltage="0–5 V" tone={sigTone} netGroup="rv1"
            liveText={hasTelemetry ? `Sending ${b1.toFixed(2)} A scaled signal.` : 'Waiting.'} plain="Wiper output proportional to Branch 1 current." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="RV1.3" x={84} y={248} netName="Ground" voltage="0 V" tone="gnd" netGroup="gnd" liveText="0 V bottom leg." plain="Ground leg of RV1." onInspect={inspect} onLeave={scheduleLeave} />

          <Terminal id="RV2.1" x={84} y={318} netName="+5V" voltage="5.0 V" tone={v5Tone} netGroup="5v" liveText="5 V top reference." plain="Top leg of RV2." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="RV2.2" x={274} y={328} netName="RV2 Wiper -> A1" voltage="0–5 V" tone={sigTone} netGroup="rv2"
            liveText={hasTelemetry ? `Sending ${b2.toFixed(2)} A scaled signal.` : 'Waiting.'} plain="Wiper output proportional to Branch 2 current." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="RV2.3" x={84} y={352} netName="Ground" voltage="0 V" tone="gnd" netGroup="gnd" liveText="0 V bottom leg." plain="Ground leg of RV2." onInspect={inspect} onLeave={scheduleLeave} />

          <Terminal id="LCD1.VCC" x={84} y={422} netName="+5V" voltage="5.0 V" tone={v5Tone} netGroup="5v" liveText="5 V LCD supply." plain="Powers LCD1." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="LCD1.GND" x={84} y={464} netName="Ground" voltage="0 V" tone="gnd" netGroup="gnd" liveText="0 V return." plain="LCD ground." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="LCD1.SDA" x={274} y={424} netName="I²C SDA" voltage="5 V logic" tone={sigTone} netGroup="i2c" liveText="I²C text data." plain="Data wire from Arduino A4." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="LCD1.SCL" x={274} y={454} netName="I²C SCL" voltage="5 V logic" tone={sigTone} netGroup="i2c" liveText="I²C clock." plain="Clock wire from Arduino A5." onInspect={inspect} onLeave={scheduleLeave} />

          <Terminal id="U2.DC" x={522} y={148} netName="+VB VIN" voltage="11.1 V" tone={vbTone} netGroup="vb" liveText="Arduino VIN supply." plain="11.1 V input to Arduino." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="U2.GND" x={522} y={514} netName="Ground" voltage="0 V" tone="gnd" netGroup="gnd" liveText="0 V reference." plain="Arduino ground." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="U2.A0" x={420} y={224} netName="Analog A0" voltage="0–5 V" tone={sigTone} netGroup="rv1" liveText={hasTelemetry ? `Reading I1 = ${b1.toFixed(2)} A.` : 'Awaiting RV1.'} plain="Reads Branch 1 dial." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="U2.A1" x={420} y={328} netName="Analog A1" voltage="0–5 V" tone={sigTone} netGroup="rv2" liveText={hasTelemetry ? `Reading I2 = ${b2.toFixed(2)} A.` : 'Awaiting RV2.'} plain="Reads Branch 2 dial." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="U2.A4" x={420} y={424} netName="I²C SDA" voltage="5 V logic" tone={sigTone} netGroup="i2c" liveText="I²C data." plain="Hardware SDA pin." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="U2.A5" x={420} y={454} netName="I²C SCL" voltage="5 V logic" tone={sigTone} netGroup="i2c" liveText="I²C clock." plain="Hardware SCL pin." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="U2.D2" x={420} y={490} netName="Reset Input" voltage="5 V pull-up" tone="off" netGroup="d2" liveText="Not fitted." plain="Optional reset button pin." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="U2.D4" x={624} y={186} netName="K1 Control" voltage={k1Closed ? '0 V (LOW)' : '5 V (HIGH)'} tone={!hasTelemetry ? 'off' : k1Closed ? '5v' : 'fault'} netGroup="d4"
            liveText={k1Closed === undefined ? 'Standby.' : k1Closed ? 'LOW — K1 closed.' : 'HIGH — K1 tripped open.'} plain="Active-LOW pin driving K1." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="U2.D6" x={624} y={296} netName="K3 Control" voltage={k3Closed ? '0 V (LOW)' : '5 V (HIGH)'} tone={!hasTelemetry ? 'off' : k3Closed ? 'backup' : 'signal'} netGroup="d6"
            liveText={k3Closed === undefined ? 'Standby.' : k3Closed ? 'LOW — K3 backup tie closed!' : 'HIGH — K3 open.'} plain="Active-LOW pin driving K3 tie." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="U2.D5" x={624} y={406} netName="K2 Control" voltage={k2Closed ? '0 V (LOW)' : '5 V (HIGH)'} tone={!hasTelemetry ? 'off' : k2Closed ? '5v' : 'fault'} netGroup="d5"
            liveText={k2Closed === undefined ? 'Standby.' : k2Closed ? 'LOW — K2 closed.' : 'HIGH — K2 tripped open.'} plain="Active-LOW pin driving K2." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="U2.D11" x={624} y={486} netName="Serial TX" voltage="5 V logic" tone={sigTone} netGroup="uart" liveText="9600 baud TX." plain="Sends packets to HC-05." onInspect={inspect} onLeave={scheduleLeave} />

          <Terminal id="K1.VCC" x={720} y={168} netName="+5V" voltage="5.0 V" tone={v5Tone} netGroup="5v" liveText="5 V coil supply." plain="Powers K1 coil." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K1.IN" x={720} y={186} netName="D4 Signal" voltage={k1Closed ? '0 V (LOW)' : '5 V (HIGH)'} tone={!hasTelemetry ? 'off' : k1Closed ? '5v' : 'fault'} netGroup="d4" liveText={k1Closed ? 'LOW (coil on).' : 'HIGH (coil off).'} plain="K1 trigger pin." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K1.GND" x={720} y={210} netName="Ground" voltage="0 V" tone="gnd" netGroup="gnd" liveText="0 V return." plain="K1 coil ground." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K1.NO" x={896} y={176} netName="+VB" voltage="11.1 V" tone={vbTone} netGroup="vb" liveText="11.1 V waiting at NO." plain="Normally-open contact fed by +VB." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K1.COM" x={944} y={192} netName="Load Node 1" voltage={k1Closed ? '11.1 V' : '0 V'} tone={load1Tone} netGroup="load1" liveText={k1Closed ? 'Connected to +VB.' : 'Isolated.'} plain="K1 switched output to node 1." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K1.NC" x={896} y={210} netName="Unused NC" voltage="Floating" tone="off" netGroup="load1" liveText="Unwired." plain="Unused normally-closed terminal." onInspect={inspect} onLeave={scheduleLeave} />

          <Terminal id="K3.VCC" x={720} y={278} netName="+5V" voltage="5.0 V" tone={v5Tone} netGroup="5v" liveText="5 V coil supply." plain="Powers K3 coil." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K3.IN" x={720} y={296} netName="D6 Signal" voltage={k3Closed ? '0 V (LOW)' : '5 V (HIGH)'} tone={!hasTelemetry ? 'off' : k3Closed ? 'backup' : 'signal'} netGroup="d6" liveText={k3Closed ? 'LOW (tie closed).' : 'HIGH (tie open).'} plain="K3 trigger pin." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K3.GND" x={720} y={320} netName="Ground" voltage="0 V" tone="gnd" netGroup="gnd" liveText="0 V return." plain="K3 coil ground." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K3.COM" x={944} y={282} netName="Tie -> node1" voltage={lp1Lit ? '11.1 V' : '0 V'} tone={tieTone} netGroup="tie" liveText={k3Closed ? 'Bridged to NO.' : 'Open.'} plain="Links K3 to Branch 1 node." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K3.NO" x={944} y={320} netName="Tie -> node2" voltage={lp2Lit ? '11.1 V' : '0 V'} tone={tieTone} netGroup="tie" liveText={k3Closed ? 'Bridged to COM.' : 'Open.'} plain="Links K3 to Branch 2 node." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K3.NC" x={886} y={315} netName="Unused NC" voltage="Floating" tone="off" netGroup="tie" liveText="Unwired." plain="Unused normally-closed screw terminal on K3." onInspect={inspect} onLeave={scheduleLeave} />

          <Terminal id="K2.VCC" x={720} y={388} netName="+5V" voltage="5.0 V" tone={v5Tone} netGroup="5v" liveText="5 V coil supply." plain="Powers K2 coil." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K2.IN" x={720} y={406} netName="D5 Signal" voltage={k2Closed ? '0 V (LOW)' : '5 V (HIGH)'} tone={!hasTelemetry ? 'off' : k2Closed ? '5v' : 'fault'} netGroup="d5" liveText={k2Closed ? 'LOW (coil on).' : 'HIGH (coil off).'} plain="K2 trigger pin." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K2.GND" x={720} y={430} netName="Ground" voltage="0 V" tone="gnd" netGroup="gnd" liveText="0 V return." plain="K2 coil ground." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K2.NO" x={896} y={396} netName="+VB" voltage="11.1 V" tone={vbTone} netGroup="vb" liveText="11.1 V waiting at NO." plain="Normally-open contact fed by +VB." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K2.COM" x={944} y={412} netName="Load Node 2" voltage={k2Closed ? '11.1 V' : '0 V'} tone={load2Tone} netGroup="load2" liveText={k2Closed ? 'Connected to +VB.' : 'Isolated.'} plain="K2 switched output to node 2." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="K2.NC" x={896} y={430} netName="Unused NC" voltage="Floating" tone="off" netGroup="load2" liveText="Unwired." plain="Unused normally-closed terminal." onInspect={inspect} onLeave={scheduleLeave} />

          <Terminal id="node1" x={984} y={192} netName="Load Node 1" voltage={lp1Lit ? '11.1 V' : '0 V'} tone={load1AfterNodeTone} netGroup={backup === 1 ? 'tie' : 'load1'}
            liveText={!hasTelemetry ? 'Standby.' : backup === 1 ? 'Energized via K3 backup!' : lp1Lit ? 'Energized via K1.' : '0 V.'}
            plain="Junction joining K1.COM, K3.COM, and LP1." onInspect={inspect} onLeave={scheduleLeave} />
          <text className="sch-pin-label" x="984" y="179" textAnchor="middle">node 1</text>

          <Terminal id="node2" x={1010} y={412} netName="Load Node 2" voltage={lp2Lit ? '11.1 V' : '0 V'} tone={load2AfterNodeTone} netGroup={backup === 2 ? 'tie' : 'load2'}
            liveText={!hasTelemetry ? 'Standby.' : backup === 2 ? 'Energized via K3 backup!' : lp2Lit ? 'Energized via K2.' : '0 V.'}
            plain="Junction joining K2.COM, K3.NO, and LP2." onInspect={inspect} onLeave={scheduleLeave} />
          <text className="sch-pin-label" x="1010" y="432" textAnchor="middle">node 2</text>

          <Terminal id="LP1.+" x={1044} y={192} netName="Load Node 1" voltage={lp1Lit ? '11.1 V' : '0 V'} tone={load1AfterNodeTone} netGroup="load1" liveText={lp1Lit ? 'Lit.' : 'Off.'} plain="Lamp 1 positive input." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="LP1.−" x={1090} y={236} netName="Ground" voltage="0 V" tone="gnd" netGroup="gnd" liveText="0 V return." plain="Lamp 1 ground." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="LP2.+" x={1044} y={412} netName="Load Node 2" voltage={lp2Lit ? '11.1 V' : '0 V'} tone={load2AfterNodeTone} netGroup="load2" liveText={lp2Lit ? 'Lit.' : 'Off.'} plain="Lamp 2 positive input." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="LP2.−" x={1090} y={456} netName="Ground" voltage="0 V" tone="gnd" netGroup="gnd" liveText="0 V return." plain="Lamp 2 ground." onInspect={inspect} onLeave={scheduleLeave} />

          <Terminal id="R1.1" x={676} y={542} netName="Arduino TX" voltage="5 V logic" tone={sigTone} netGroup="uart" liveText="5 V serial input." plain="R1 input." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="R1.2" x={736} y={542} netName="3.3 V Node" voltage="3.3 V logic" tone={sigTone} netGroup="uart" liveText="3.3 V output." plain="R1 output." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="serial-divider" x={766} y={542} netName="3.3 V Node" voltage="3.3 V logic" tone={sigTone} netGroup="uart" liveText="3.3 V safe level." plain="Divider junction protecting HC-05 RXD." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="R2.1" x={766} y={552} netName="3.3 V Node" voltage="3.3 V logic" tone={sigTone} netGroup="uart" liveText="Connected to divider." plain="R2 top pin." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="R2.2" x={766} y={592} netName="Ground" voltage="0 V" tone="gnd" netGroup="gnd" liveText="0 V ground." plain="R2 ground pin." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="HC-05.RXD" x={862} y={542} netName="3.3 V Serial" voltage="3.3 V logic" tone={sigTone} netGroup="uart" liveText="Receiving Arduino TX." plain="HC-05 serial receive pin." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="HC-05.TXD" x={862} y={564} netName="Unwired TXD" voltage="Floating" tone="off" netGroup="uart" liveText="Not connected (one-way telemetry)." plain="HC-05 transmit pin is unused in this hardware build." onInspect={inspect} onLeave={scheduleLeave} />
          <path d="M845 559l8 10m0-10l-8 10" stroke="var(--net-fault)" strokeWidth="1.6" />
          <Terminal id="HC-05.VCC" x={862} y={520} netName="+5V" voltage="5.0 V" tone={v5Tone} netGroup="5v" liveText="5 V power." plain="Powers HC-05." onInspect={inspect} onLeave={scheduleLeave} />
          <Terminal id="HC-05.GND" x={950} y={586} netName="Ground" voltage="0 V" tone="gnd" netGroup="gnd" liveText="0 V return." plain="HC-05 ground." onInspect={inspect} onLeave={scheduleLeave} />
        </svg>

        {!liveHudData ? (
          <div className="inspector-hint">
            {expanded
              ? 'Hover any component or pin for live details · Click Show Panels (Z) to restore telemetry'
              : 'Hover any component or pin for live details · Click to pin · Expand Circuit (Z) for full screen'}
          </div>
        ) : (
          <div
            className="inspector-hud"
            role="status"
            aria-live="polite"
            onClick={(e) => e.stopPropagation()}
            onPointerEnter={() => { hudHovered.current = true; window.clearTimeout(hideTimer.current); }}
            onPointerLeave={() => { hudHovered.current = false; scheduleLeave(); }}
          >
            <div className="inspector-hud-left">
              <span className="inspector-id">{liveHudData.id}</span>
              <h3 className="inspector-title">{liveHudData.title}</h3>
              <span className={`inspector-live ${liveHudData.liveTone}`}>{liveHudData.live}</span>
              <p className="inspector-desc">{liveHudData.plain}</p>
            </div>
            <div className="inspector-hud-right">
              <span className="inspector-spec">{liveHudData.spec}</span>
              {pinned && (
                <button className="inspector-close" aria-label="Unpin inspector" onClick={() => { setPinned(null); setHovered(null); }}>
                  Unpin ✕
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
});
