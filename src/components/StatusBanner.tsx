import { useGrid } from '../context/GridContext.tsx';
import type { GridTelemetry } from '../types/grid.ts';
import { durationText } from './ProtectionDesk.tsx';

export function describeGridStatus(data: GridTelemetry, isDemo = false) {
  switch (data.systemStatus) {
    case 'TOTAL_BLACKOUT':
      return {
        tone: 'fault',
        title: data.tie ? 'DUAL FAULT · TIE CLOSED' : 'BLACKOUT · BACKUP DISABLED',
        detail: isDemo
          ? 'Both breakers latched open. Click Lower then Reset below to restore.'
          : 'Both branches tripped (>3.00 A for 1.0 s). Lower both currents below 3.00 A and reset.',
      };
    case 'B1_ISOLATED':
    case 'B2_ISOLATED': {
      const isolated = data.f1 ? 1 : 2;
      const healthy = data.f1 ? 2 : 1;
      return {
        tone: data.tie ? 'tie' : 'fault',
        title: `BRANCH ${isolated} TRIPPED · ${data.tie ? 'BACKUP ACTIVE' : 'ISOLATED'}`,
        detail: data.tie
          ? `Breaker K${isolated} open; K3 feeds Lamp ${isolated} from Branch ${healthy}.${isDemo ? ' Click Lower + Reset to clear.' : ''}`
          : `Branch ${isolated} is isolated with no alternate feed.`,
      };
    }
    case 'NORMAL':
      return {
        tone: 'healthy',
        title: 'SYSTEM NORMAL',
        detail: isDemo
          ? 'Both branches powered by K1 & K2. Try Fault B1, Fault B2, or Spike below.'
          : 'Both branches powered by K1 & K2; backup tie K3 is open.',
      };
  }
}

export function StatusBanner() {
  const { connection, serialSupported, telemetry, monitor, now } = useGrid();
  const awaiting = connection.kind === 'connected' || connection.kind === 'demo' || connection.kind === 'replay';
  const info = telemetry
    ? describeGridStatus(telemetry, connection.kind === 'demo')
    : {
        tone: 'idle',
        title: awaiting ? 'AWAITING PACKET' : 'READY IN STANDBY',
        detail: awaiting
          ? 'Connected — move a potentiometer slightly or wait for the first telemetry line.'
          : serialSupported
            ? 'Click Connect Bluetooth to use live hardware, or Demo Mode to simulate faults.'
            : 'Click Demo Mode to simulate live hardware, or open in Chrome/Edge over HTTPS for Bluetooth.',
      };

  const faultTime = monitor.faultTotal + (monitor.faultSince === null ? 0 : Math.max(0, now - monitor.faultSince));

  return (
    <section className={`status-strip ${info.tone}`} aria-live="polite" aria-label="Grid protection status and session statistics">
      <div className="status-strip-main">
        <span className="status-dot-lead" aria-hidden="true" />
        <span className="status-strip-title">{info.title}</span>
        <span className="status-strip-detail">{info.detail}</span>
      </div>

      <div className="stats-inline" aria-label="Session statistics">
        <span>Session <strong>{monitor.started === null ? '00:00' : durationText(now - monitor.started)}</strong></span>
        <span>Peak I1 <strong>{monitor.started === null ? '—' : `${monitor.peaks[0].toFixed(2)} A`}</strong></span>
        <span>Peak I2 <strong>{monitor.started === null ? '—' : `${monitor.peaks[1].toFixed(2)} A`}</strong></span>
        <span>Trips <strong>{monitor.trips}</strong></span>
        <span>Fault <strong>{durationText(faultTime)}</strong></span>
      </div>
    </section>
  );
}
