import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import { useGrid } from '../context/GridContext.tsx';
import type { GridTelemetry } from '../types/grid.ts';

export function describeGridStatus(data: GridTelemetry, isDemo = false) {
  switch (data.systemStatus) {
    case 'TOTAL_BLACKOUT':
      return {
        tone: 'fault' as const,
        title: data.tie ? 'Dual fault · Tie closed' : 'Blackout · Backup disabled',
        detail: isDemo
          ? 'Both breakers latched open. Open Demo controls to Lower and Reset.'
          : 'Both branches tripped (>3.00 A for 1.0 s). Lower both currents below 3.00 A and reset.',
      };
    case 'B1_ISOLATED':
    case 'B2_ISOLATED': {
      const isolated = data.f1 ? 1 : 2;
      const healthy = data.f1 ? 2 : 1;
      return {
        tone: (data.tie ? 'tie' : 'fault') as 'tie' | 'fault',
        title: `Branch ${isolated} isolated`,
        detail: data.tie
          ? `Breaker K${isolated} is open; backup tie K3 feeds Lamp ${isolated} from Branch ${healthy}.`
          : `Branch ${isolated} tripped with no backup feed available.`,
      };
    }
    case 'NORMAL':
      return {
        tone: 'healthy' as const,
        title: 'Grid normal',
        detail: 'Both lamps have a primary feed. The backup tie is open.',
      };
  }
}

export function StatusBanner() {
  const { connection, serialSupported, telemetry } = useGrid();
  const awaiting = connection.kind === 'connected' || connection.kind === 'demo' || connection.kind === 'replay';
  const info = telemetry
    ? describeGridStatus(telemetry, connection.kind === 'demo')
    : {
        tone: 'idle' as const,
        title: awaiting ? 'Awaiting data' : 'Standby',
        detail: awaiting
          ? 'Connected — turn a potentiometer or wait for the next telemetry frame.'
          : serialSupported
            ? 'Click Connect Bluetooth for live hardware, or Demo Mode to simulate faults.'
            : 'Click Demo Mode to simulate live hardware, or use Chrome/Edge over HTTPS for Bluetooth.',
      };

  const Icon = info.tone === 'healthy'
    ? CheckCircle2
    : info.tone === 'fault'
      ? ShieldAlert
      : info.tone === 'tie'
        ? AlertTriangle
        : Info;

  return (
    <section className={`status-strip ${info.tone}`} aria-live="polite" aria-label="Grid protection status">
      <Icon size={15} className="status-icon" aria-hidden="true" />
      <span className="status-strip-title">{info.title}</span>
      <span className="status-strip-detail">{info.detail}</span>
    </section>
  );
}
