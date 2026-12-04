import { useRef } from 'react';
import { useGrid } from '../context/GridContext.tsx';
import { PairingDialog } from './OperatorControls.tsx';

const clockFmt = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export function ConnectionToolbar({
  light,
  onToggleTheme,
  sound,
  onToggleSound,
  presentation,
  onTogglePresentation,
  onFullscreen,
  onSnapshot,
}: {
  light: boolean;
  onToggleTheme: () => void;
  sound: boolean;
  onToggleSound: () => void;
  presentation: boolean;
  onTogglePresentation: () => void;
  onFullscreen: () => void;
  onSnapshot: () => void;
}) {
  const { connection, serialSupported, connect, disconnect, toggleDemo, monitor, telemetry, now } = useGrid();
  const demo = connection.kind === 'demo';
  const connected = connection.kind === 'connected';
  const busy = connection.kind === 'connecting' || connection.kind === 'disconnecting';
  const pairingDialogRef = useRef<HTMLDialogElement>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);

  const age = telemetry ? Math.max(0, Math.floor((now - telemetry.lastUpdated) / 1000)) : null;
  const rate = monitor.arrivals.filter((time) => now - time <= 1000).length;

  let status = 'STANDBY';
  if (demo) status = 'DEMO';
  else if (connection.kind === 'replay') status = 'REPLAY';
  else if (connected) status = `LIVE · ${connection.label}`;
  else if (connection.kind === 'connecting') status = 'CONNECTING';
  else if (connection.kind === 'disconnecting') status = 'CLOSING';

  const closeMenu = () => {
    toolsMenuRef.current?.hidePopover?.();
  };

  return (
    <header className="cmd-bar">
      <div className="cmd-left">
        <div className="brand-copy">
          <h1>Self-Healing Microgrid</h1>
          <span className="brand-tag">PEC SCADA</span>
        </div>

        <span className={`conn-pill ${connection.kind}`} role="status">
          <span className="conn-dot" />
          {status}
        </span>

        <div className="link-meta" aria-label="Telemetry link metrics">
          <span>{rate} pkt/s</span>
          {connected && <span>9600 baud</span>}
          <span>{age === null ? 'Awaiting data' : `${age}s ago`}</span>
          {age !== null && age >= 10 && <span className="quiet-pill">No data for {age}s</span>}
        </div>
      </div>

      <div className="cmd-right">
        <div className="cmd-right hide-in-presentation">
          {connected ? (
            <button className="btn btn-danger-outline" onClick={disconnect}>
              Disconnect
            </button>
          ) : (
            <button
              className="btn btn-primary"
              disabled={!serialSupported || connection.kind !== 'disconnected'}
              onClick={connect}
              title={serialSupported ? 'Connect to HC-05 COM port at 9600 baud' : 'Use Chrome or Edge on localhost/HTTPS for Web Serial'}
            >
              Connect Bluetooth
            </button>
          )}

          <button
            className="btn btn-demo"
            disabled={busy || connection.kind === 'replay'}
            aria-pressed={demo}
            onClick={toggleDemo}
          >
            {demo ? 'Exit Demo' : 'Demo Mode'}
          </button>

          <button className="btn" aria-pressed={!light} onClick={onToggleTheme}>
            {light ? 'Dark Mode' : 'Light Mode'}
          </button>

          <button
            className="btn"
            popoverTarget="tools-popover"
            aria-label="Open tools menu"
          >
            Tools ▾
          </button>

          <div ref={toolsMenuRef} id="tools-popover" popover="auto" className="tools-menu" role="menu">
            <div className="tools-menu-list">
              <button className="tools-menu-item" role="menuitem" onClick={() => { closeMenu(); pairingDialogRef.current?.showModal(); }}>
                HC-05 Pairing Guide<span>?</span>
              </button>
              <button className="tools-menu-item" role="menuitem" onClick={() => { closeMenu(); onToggleSound(); }}>
                Sound Alerts: {sound ? 'On' : 'Off'}<span>M</span>
              </button>
              <button className="tools-menu-item" role="menuitem" onClick={() => { closeMenu(); onSnapshot(); }}>
                Save PNG Snapshot<span>PNG</span>
              </button>
              <button className="tools-menu-item" role="menuitem" onClick={() => { closeMenu(); onFullscreen(); }}>
                Toggle Fullscreen<span>F</span>
              </button>
            </div>
          </div>
          <PairingDialog dialogRef={pairingDialogRef} />
        </div>

        <button className="btn" aria-pressed={presentation} onClick={onTogglePresentation}>
          {presentation ? 'Exit Presentation' : 'Present'}
        </button>

        <time className="cmd-clock" dateTime={new Date(now).toISOString()}>
          {clockFmt.format(now)}
        </time>
      </div>
    </header>
  );
}
