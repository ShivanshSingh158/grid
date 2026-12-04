import { useGrid } from '../context/GridContext.tsx';
import { CONFIRM_MS, describeCircuit, lcdLines } from '../services/monitor.ts';
import type { BranchIndex } from '../services/monitor.ts';
import { TRIP_LIMIT } from '../types/grid.ts';

const elapsedText = (ms: number) => (Math.max(0, ms) / 1000).toFixed(2) + 's';
const ARC_LEN = Math.PI * 52;

export function durationText(ms: number) {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  const minutes = Math.floor(seconds / 60);
  return String(minutes).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
}

function GaugeCard({ branch }: { branch: BranchIndex }) {
  const { telemetry, monitor, now } = useGrid();
  const current = branch === 0 ? telemetry?.b1 : telemetry?.b2;
  const fault = branch === 0 ? telemetry?.f1 : telemetry?.f2;
  const start = monitor.pending[branch];
  const remaining = start === null ? 0 : Math.max(0, CONFIRM_MS - (now - start));
  const progress = start === null ? 0 : 1 - Math.min(1, remaining / CONFIRM_MS);
  const accent = current === undefined ? 'idle' : current > TRIP_LIMIT ? 'danger' : current >= 2.4 ? 'caution' : 'safe';
  const margin = current === undefined ? null : TRIP_LIMIT - current;
  const ratio = Math.min(1, Math.max(0, (current ?? 0) / 5));

  return (
    <article className={`arc-card ${accent}`}>
      <div className="arc-card-head">
        <span>Branch {branch + 1}</span>
        <span>I{branch + 1}</span>
      </div>

      <div className="arc-svg-wrap">
        <svg viewBox="0 0 140 78" width="132" height="74" aria-hidden="true">
          <path d="M 18 68 A 52 52 0 0 1 122 68" fill="none" stroke="var(--border-hairline)" strokeWidth="8" strokeLinecap="round" />
          <path d="M 86.07 18.54 A 52 52 0 0 1 122 68" fill="none" stroke="var(--tone-danger)" strokeWidth="8" strokeLinecap="round" opacity="0.16" />
          {current !== undefined && (
            <path
              d="M 18 68 A 52 52 0 0 1 122 68"
              fill="none"
              stroke="var(--meter)"
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={ARC_LEN}
              strokeDashoffset={ARC_LEN * (1 - ratio)}
              style={{ transition: 'stroke-dashoffset 140ms ease, stroke 140ms ease' }}
            />
          )}
          <line x1="84.2" y1="24.3" x2="88.2" y2="12.2" stroke="var(--tone-danger)" strokeWidth="2.2" strokeLinecap="round" />
          <text x="91" y="13" fill="var(--text-muted)" fontFamily="var(--mono)" fontSize="8" fontWeight="700">3A</text>
        </svg>
        <div className="arc-center-readout">
          <strong>{current?.toFixed(2) ?? '—'}</strong>
          <small>A</small>
        </div>
      </div>

      <div className="arc-foot">
        <span>
          {margin === null ? '0–5.00 A' : margin < 0 ? `${Math.abs(margin).toFixed(2)} A over` : `${margin.toFixed(2)} A margin`}
        </span>
        <span className="meter-badge">
          {start !== null && (
            <span
              className="trip-ring"
              aria-hidden="true"
              style={{ background: `conic-gradient(var(--meter) ${progress * 360}deg, var(--border-hairline) 0)` }}
            />
          )}
          {fault ? 'LATCHED' : start !== null ? (remaining > 0 ? `TRIP ${elapsedText(remaining)}` : 'TRIPPING') : telemetry ? 'SAFE' : 'IDLE'}
        </span>
      </div>
    </article>
  );
}

export function GaugePanel() {
  const { telemetry } = useGrid();
  const circuit = telemetry ? describeCircuit(telemetry) : null;
  const lines = lcdLines(telemetry);

  const relays = [
    { id: 'K1', pin: 'D4', on: circuit?.relays[0], closedLabel: 'CLOSED', openLabel: 'OPEN', isTie: false },
    { id: 'K2', pin: 'D5', on: circuit?.relays[1], closedLabel: 'CLOSED', openLabel: 'OPEN', isTie: false },
    { id: 'K3', pin: 'D6', on: circuit?.relays[2], closedLabel: 'BACKUP', openLabel: 'OPEN', isTie: true },
  ];

  return (
    <section className="panel" aria-labelledby="gauge-title">
      <div className="panel-head">
        <h2 id="gauge-title">Live Readings &amp; Hardware</h2>
        <span className="panel-meta">TRIP &gt; 3.00 A · 1.0 s</span>
      </div>
      <div className="readings-body">
        <div className="gauge-grid">
          <GaugeCard branch={0} />
          <GaugeCard branch={1} />
        </div>

        <div className="hw-strip">
          <div className="hw-chips" aria-label="Relay states">
            {relays.map(({ id, pin, on, closedLabel, openLabel, isTie }) => {
              const toneClass = on === undefined ? '' : on ? (isTie ? 'tie' : 'ok') : isTie ? '' : 'bad';
              return (
                <div key={id} className={`hw-chip ${toneClass}`}>
                  <span>{id} · {pin} {on === undefined ? '—' : on ? 'LOW' : 'HIGH'}</span>
                  <strong>{on === undefined ? 'IDLE' : on ? closedLabel : openLabel}</strong>
                </div>
              );
            })}
          </div>
          <div className="lcd-bezel" aria-label="Hardware 16 by 2 LCD emulator">
            <div>{lines[0].slice(0, 16)}</div>
            <div>{lines[1].slice(0, 16)}</div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function SequencePanel() {
  const { monitor, telemetry } = useGrid();
  const sequence = monitor.sequence;
  const completed = sequence?.restore !== undefined ? 2 : sequence?.isolate !== undefined ? 1 : sequence ? 0 : -1;

  const steps = [
    { label: 'Detect', time: sequence?.detect, caption: '> 3.00 A' },
    { label: 'Isolate', time: sequence?.isolate, caption: 'Open breaker' },
    {
      label: 'Restore',
      time: sequence?.restore,
      caption: telemetry?.f1 && telemetry.f2 ? 'Tie disabled' : 'Close K3 tie',
    },
  ];

  return (
    <div className="sequence-bar" aria-label="Self-healing sequence">
      <span className="sequence-title">
        {sequence ? `B${sequence.branch + 1} Sequence` : 'Sequence'}
      </span>
      <ol className="sequence-steps">
        {steps.map(({ label, time, caption }, index) => (
          <li
            key={label}
            className={`seq-step ${completed === index ? 'active' : completed > index ? 'complete' : ''}`}
            aria-current={completed === index ? 'step' : undefined}
          >
            <span className="seq-num" aria-hidden="true">{completed > index ? '✓' : index + 1}</span>
            <div className="seq-copy">
              <strong>{label}</strong>
              <span>{time !== undefined && sequence ? elapsedText(time - sequence.detect) : caption}</span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
