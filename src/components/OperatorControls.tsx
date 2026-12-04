import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { useGrid } from '../context/GridContext.tsx';
import { downloadFile, readRecording, recordingCsv } from '../services/recording.ts';
import { durationText } from './ProtectionDesk.tsx';

export function PairingDialog({ dialogRef }: { dialogRef: RefObject<HTMLDialogElement | null> }) {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    };

    dialog.addEventListener('click', handleBackdropClick);
    return () => dialog.removeEventListener('click', handleBackdropClick);
  }, [dialogRef]);

  return (
    <dialog
      ref={dialogRef}
      className="pairing-dialog"
      aria-labelledby="pairing-title"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <h2 id="pairing-title" style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Pair the HC‑05 Bluetooth Module</h2>
        <form method="dialog">
          <button className="btn" aria-label="Close pairing help">Close</button>
        </form>
      </div>
      <ol>
        <li>Pair <strong>HC-05</strong> in your OS Bluetooth settings. Try PIN <strong>1234</strong> (or <strong>0000</strong>).</li>
        <li>On Windows, check <strong>Bluetooth &amp; devices → More Bluetooth settings → COM Ports</strong> for the <em>Outgoing</em> HC-05 port. On macOS use <code>/dev/cu.HC-05-SerialPort</code>.</li>
        <li>Close any Arduino Serial Monitor or terminal holding that COM port.</li>
        <li>Open this page in desktop Chrome or Edge, click <strong>Connect Bluetooth</strong>, and choose the port (opened at <strong>9600 baud, 8N1</strong>).</li>
        <li>Turn either potentiometer slightly to send the first telemetry line.</li>
      </ol>
    </dialog>
  );
}

export function FooterControls({ onError }: { onError: (error: string | null) => void }) {
  const {
    connection, pots, setPot, demoAction, automatic, setAutomatic, telemetry,
    recording, session, toggleRecording, replay, openReplay, closeReplay, seekReplay, togglePlayback,
  } = useGrid();
  const fileInput = useRef<HTMLInputElement>(null);

  const mayReplay = connection.kind === 'disconnected' || connection.kind === 'replay';
  const active = connection.kind === 'demo' || connection.kind === 'connected';
  const exported = replay?.session ?? session;

  const upload = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 12_000_000) throw new Error('The session exceeds the 12 MB import limit.');
      openReplay(readRecording(await file.text()));
      onError(null);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not open the session file.');
    }
  };

  if (connection.kind === 'demo') {
    const actions = [
      ['fault1', 'Fault B1', true],
      ['fault2', 'Fault B2', true],
      ['both', 'Both', true],
      ['spike', 'Spike', false],
      ['safe', 'Lower', false],
      ['reset', 'Reset', false],
    ] as const;

    return (
      <div className="footer-controls hide-in-presentation" aria-label="Simulator controls">
        <div className="pot-slider-group">
          {([0, 1] as const).map((index) => {
            const val = automatic && telemetry ? (index === 0 ? telemetry.b1 : telemetry.b2) : pots[index];
            return (
              <label key={index} className="pot-slider">
                <span>P{index + 1}</span>
                <input
                  type="range"
                  min="0"
                  max="5"
                  step="0.01"
                  value={val}
                  disabled={automatic}
                  onChange={(e) => setPot(index, e.currentTarget.valueAsNumber)}
                />
                <output>{val.toFixed(2)}A</output>
              </label>
            );
          })}
        </div>

        {actions.map(([action, label, isFault]) => (
          <button
            key={action}
            className={`btn btn-chip ${isFault ? 'fault-btn' : ''}`}
            disabled={automatic}
            onClick={() => demoAction(action)}
          >
            {label}
          </button>
        ))}

        <button className="btn btn-chip" aria-pressed={automatic} onClick={() => setAutomatic(!automatic)}>
          {automatic ? 'Manual' : 'Auto'}
        </button>

        <button className="btn btn-chip" onClick={toggleRecording} aria-pressed={recording} title="Record demo session">
          {recording ? 'Stop' : 'Rec'}
        </button>
        {recording && <span className="rec-dot">● REC</span>}
        {exported && (
          <button className="btn btn-chip" onClick={() => downloadFile('microgrid-session.json', JSON.stringify(exported), 'application/json')} title="Save JSON for replay">
            JSON
          </button>
        )}
      </div>
    );
  }

  if (replay) {
    return (
      <div className="footer-controls hide-in-presentation" aria-label="Session replay controls">
        <button className="btn btn-chip" disabled={!replay.session.duration} onClick={togglePlayback}>
          {replay.playing ? 'Pause' : 'Play'}
        </button>
        <label className="replay-scrubber">
          <span>{durationText(replay.elapsed)} / {durationText(replay.session.duration)}</span>
          <input
            aria-label="Replay timeline"
            type="range"
            min="0"
            max={Math.max(1, replay.session.duration)}
            value={replay.elapsed}
            disabled={!replay.session.duration}
            onChange={(e) => seekReplay(e.currentTarget.valueAsNumber)}
          />
        </label>
        <button className="btn btn-chip" onClick={() => downloadFile('microgrid-session.csv', recordingCsv(replay.session), 'text/csv;charset=utf-8')}>
          CSV
        </button>
        <button className="btn btn-chip" onClick={closeReplay}>Exit Replay</button>
      </div>
    );
  }

  return (
    <div className="footer-controls hide-in-presentation" aria-label="Recording and replay controls">
      <button className="btn btn-chip" onClick={toggleRecording} disabled={!active} aria-pressed={recording}>
        {recording ? 'Stop Recording' : 'Record'}
      </button>
      {recording && <span className="rec-dot">● REC</span>}
      <button className="btn btn-chip" disabled={!mayReplay} onClick={() => fileInput.current?.click()}>
        Open JSON
      </button>
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          void upload(e.currentTarget.files?.[0]);
          e.currentTarget.value = '';
        }}
      />
      {session && (
        <button className="btn btn-chip" disabled={!mayReplay} onClick={() => openReplay(session)}>
          Replay Last
        </button>
      )}
      <button className="btn btn-chip" disabled={!exported} onClick={() => exported && downloadFile('microgrid-session.json', JSON.stringify(exported), 'application/json')}>
        JSON
      </button>
      <button className="btn btn-chip" disabled={!exported} onClick={() => exported && downloadFile('microgrid-session.csv', recordingCsv(exported), 'text/csv;charset=utf-8')}>
        CSV
      </button>
    </div>
  );
}
