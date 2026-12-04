import { useRef } from 'react';
import {
  Bluetooth,
  Download,
  FlaskConical,
  HelpCircle,
  Laptop,
  Maximize2,
  Monitor,
  Moon,
  MoreHorizontal,
  Sun,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { useGrid } from '../context/GridContext.tsx';
import { PairingDialog } from './OperatorControls.tsx';

export type ThemeMode = 'system' | 'light' | 'dark';

export function ConnectionToolbar({
  themeMode,
  onThemeChange,
  sound,
  onToggleSound,
  presentation,
  onTogglePresentation,
  onFullscreen,
  onSnapshot,
}: {
  themeMode: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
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

  let status = 'Standby';
  if (demo) status = 'Demo';
  else if (connection.kind === 'replay') status = 'Replay';
  else if (connected) status = `Live · ${connection.label}`;
  else if (connection.kind === 'connecting') status = 'Connecting';
  else if (connection.kind === 'disconnecting') status = 'Closing';

  const closeMenu = () => {
    toolsMenuRef.current?.hidePopover?.();
  };

  return (
    <header className="cmd-bar">
      <div className="cmd-left">
        <div className="brand-badge" aria-hidden="true">
          <Zap size={15} strokeWidth={1.5} />
        </div>
        <div className="brand-copy">
          <h1>Self-Healing Microgrid</h1>
          <span className="brand-tag">PEC Electrical Engineering</span>
        </div>

        <span className={`conn-pill ${connection.kind}`} role="status">
          <span className="conn-dot" />
          {status}
        </span>

        <span className="link-meta" aria-label="Telemetry link freshness">
          {age === null
            ? 'Awaiting data'
            : connected
              ? `${rate} pkt/s · 9600 baud`
              : age >= 10
                ? `No new data for ${age} s`
                : `${rate} pkt/s · Live`}
        </span>
      </div>

      <div className="cmd-right">
        <div className="cmd-actions hide-in-presentation">
          {connected ? (
            <button type="button" className="btn btn-danger-outline" onClick={disconnect}>
              Disconnect
            </button>
          ) : !demo ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!serialSupported || connection.kind !== 'disconnected'}
              onClick={connect}
              title={serialSupported ? 'Connect to HC-05 COM port at 9600 baud' : 'Use Chrome or Edge on localhost/HTTPS for Web Serial'}
            >
              <Bluetooth size={15} strokeWidth={1.5} />
              Connect Bluetooth
            </button>
          ) : null}

          <button
            type="button"
            className="btn"
            disabled={busy || connection.kind === 'replay'}
            aria-pressed={demo}
            onClick={toggleDemo}
          >
            <FlaskConical size={15} strokeWidth={1.5} />
            {demo ? 'Stop Demo' : 'Demo Mode'}
          </button>
        </div>

        <button type="button" className="btn" aria-pressed={presentation} onClick={onTogglePresentation}>
          <Monitor size={15} strokeWidth={1.5} />
          {presentation ? 'Exit' : 'Presentation'}
        </button>

        <button
          type="button"
          className="btn btn-icon hide-in-presentation"
          popoverTarget="tools-popover"
          aria-label="More tools and settings"
        >
          <MoreHorizontal size={15} strokeWidth={1.5} />
        </button>

        <div ref={toolsMenuRef} id="tools-popover" popover="auto" className="tools-menu anchored-top-panel">
          <div className="tools-section">
            <span className="tools-section-label">Appearance</span>
            <div className="theme-segmented" role="group" aria-label="Theme mode">
              {([
                ['system', 'Auto', Laptop],
                ['light', 'Light', Sun],
                ['dark', 'Dark', Moon],
              ] as const).map(([mode, label, Icon]) => (
                <button
                  key={mode}
                  type="button"
                  className="seg-btn"
                  aria-pressed={themeMode === mode}
                  onClick={() => onThemeChange(mode)}
                >
                  <Icon size={13} strokeWidth={1.5} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="tools-menu-list">
            <button
              type="button"
              role="switch"
              aria-checked={sound}
              className="tools-menu-item switch-row"
              onClick={onToggleSound}
            >
              <span className="tools-item-lead">
                {sound ? <Volume2 size={15} strokeWidth={1.5} /> : <VolumeX size={15} strokeWidth={1.5} />}
                <span>Sound alerts</span>
              </span>
              <span className="ui-switch-track" aria-hidden="true">
                <span className="ui-switch-thumb" />
              </span>
            </button>

            <button type="button" className="tools-menu-item" onClick={() => { closeMenu(); pairingDialogRef.current?.showModal(); }}>
              <span className="tools-item-lead"><HelpCircle size={15} strokeWidth={1.5} /><span>HC-05 pairing guide</span></span>
            </button>
            <button type="button" className="tools-menu-item" onClick={() => { closeMenu(); onFullscreen(); }}>
              <span className="tools-item-lead"><Maximize2 size={15} strokeWidth={1.5} /><span>Toggle fullscreen</span></span>
            </button>
            <button type="button" className="tools-menu-item" onClick={() => { closeMenu(); onSnapshot(); }}>
              <span className="tools-item-lead"><Download size={15} strokeWidth={1.5} /><span>Save circuit as PNG</span></span>
            </button>
          </div>
        </div>

        <PairingDialog dialogRef={pairingDialogRef} />
      </div>
    </header>
  );
}
