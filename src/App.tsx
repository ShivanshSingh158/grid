import { useCallback, useEffect, useRef, useState } from 'react';
import { ConnectionToolbar } from './components/ConnectionToolbar.tsx';
import type { ThemeMode } from './components/ConnectionToolbar.tsx';
import { CircuitStage } from './components/CircuitStage.tsx';
import { Oscilloscope } from './components/Oscilloscope.tsx';
import { GaugePanel, SequencePanel } from './components/ProtectionDesk.tsx';
import { FooterControls } from './components/OperatorControls.tsx';
import { describeGridStatus, StatusBanner } from './components/StatusBanner.tsx';
import { useGrid } from './context/GridContext.tsx';
import { exportDashboardSnapshot } from './services/snapshot.ts';

function readInitialTheme(): ThemeMode {
  try {
    const stored = localStorage.getItem('color-scheme');
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Ignore storage access errors
  }
  return 'system';
}

export function App() {
  const { connection, telemetry, notice, monitor, demoAction, toggleDemo, setAutomatic, automatic } = useGrid();
  const [presentation, setPresentation] = useState(false);
  const [expandedCircuit, setExpandedCircuit] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>(readInitialTheme);
  const [sound, setSound] = useState(false);
  const [issue, setIssue] = useState<string | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const previous = useRef({ trips: 0, pending: 0 });

  const toggleSound = useCallback(() => {
    if (sound) {
      setSound(false);
      return;
    }
    try {
      const context = audio.current ?? new AudioContext();
      audio.current = context;
      void context.resume().then(() => setSound(true), () => setIssue('Audio is unavailable in this browser.'));
    } catch {
      setIssue('Audio is unavailable in this browser.');
    }
  }, [sound]);

  useEffect(() => {
    const pending = monitor.pending.filter((value) => value !== null).length;
    const tripped = monitor.trips > previous.current.trips;
    const overload = pending > previous.current.pending;
    previous.current = { trips: monitor.trips, pending };
    const context = audio.current;
    if (!sound || !context || (!tripped && !overload)) return;

    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = tripped ? 520 : 790;
    oscillator.connect(gain);
    gain.connect(context.destination);
    gain.gain.value = 0.055;
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.14);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.15);
  }, [monitor.pending, monitor.trips, sound]);

  useEffect(() => () => { void audio.current?.close(); audio.current = null; }, []);

  useEffect(() => {
    const apply = (mode: ThemeMode) => {
      const schemeMeta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
      if (schemeMeta) {
        schemeMeta.content = mode === 'system' ? 'light dark' : mode;
      }
      if (mode === 'system') delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = mode;
    };

    apply(themeMode);
    try {
      if (themeMode === 'system') localStorage.removeItem('color-scheme');
      else localStorage.setItem('color-scheme', themeMode);
    } catch {
      // Ignore storage errors
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== 'color-scheme') return;
      const next: ThemeMode = event.newValue === 'light' || event.newValue === 'dark' ? event.newValue : 'system';
      setThemeMode(next);
      apply(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [themeMode]);

  const fullscreen = useCallback(() => {
    const operation = document.fullscreenElement
      ? document.exitFullscreen?.()
      : document.documentElement.requestFullscreen?.();
    if (operation) void operation.catch(() => setIssue('Fullscreen is unavailable in this browser.'));
  }, []);

  const togglePresentation = useCallback(async () => {
    const next = !presentation;
    setPresentation(next);
    if (connection.kind === 'demo') setAutomatic(next);
    else if (next && connection.kind === 'disconnected') {
      await toggleDemo();
      setAutomatic(true);
    }
  }, [connection.kind, presentation, setAutomatic, toggleDemo]);

  const handleSnapshot = useCallback(async () => {
    try {
      const modeTitle = telemetry ? describeGridStatus(telemetry).title : 'Standby';
      await exportDashboardSnapshot(telemetry, modeTitle);
      setIssue(null);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : 'Could not export PNG snapshot.');
    }
  }, [telemetry]);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        event.defaultPrevented || event.repeat || event.ctrlKey || event.altKey || event.metaKey ||
        (target instanceof Element && target.closest('input,textarea,select,button,[contenteditable],[role=button]')) ||
        document.querySelector('dialog[open]')
      ) return;

      const key = event.key.toLowerCase();
      if (key === 'f') fullscreen();
      if (key === 'm') toggleSound();
      if (key === 'z') setExpandedCircuit((prev) => !prev);
      if (key === 'd' && connection.kind !== 'connected') void toggleDemo();
      if (connection.kind === 'demo' && !automatic) {
        if (key === '1') demoAction('fault1');
        if (key === '2') demoAction('fault2');
        if (key === '3') demoAction('both');
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [automatic, connection.kind, demoAction, fullscreen, toggleDemo, toggleSound]);

  const linkMessage = issue ?? notice;
  const shellClass = [
    'cockpit-shell',
    linkMessage ? 'has-notice' : '',
    presentation ? 'presentation-mode' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={shellClass}>
      <ConnectionToolbar
        themeMode={themeMode}
        onThemeChange={setThemeMode}
        sound={sound}
        onToggleSound={toggleSound}
        presentation={presentation}
        onTogglePresentation={() => void togglePresentation()}
        onFullscreen={fullscreen}
        onSnapshot={() => void handleSnapshot()}
      />

      {linkMessage && (
        <div className="connection-notice" role="alert">
          <span>Notice: {linkMessage}</span>
        </div>
      )}

      <StatusBanner />

      <main className={`workspace-grid${expandedCircuit ? ' schematic-expanded' : ''}`}>
        <CircuitStage
          telemetry={telemetry}
          connection={connection}
          expanded={expandedCircuit}
          onToggleExpand={() => setExpandedCircuit((prev) => !prev)}
        />
        <aside className="telemetry-rail" aria-label="Branch telemetry">
          <GaugePanel />
          <Oscilloscope />
        </aside>
      </main>

      <footer className="cockpit-footer">
        <SequencePanel />
        <FooterControls onError={setIssue} />
      </footer>
    </div>
  );
}
