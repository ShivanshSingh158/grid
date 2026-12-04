import { useGrid } from '../context/GridContext.tsx';
import { eventsToCsv } from '../services/telemetry.ts';

const eventTime = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export function EventTerminal() {
  const { events, clearEvents } = useGrid();

  const exportCsv = () => {
    const file = new Blob([eventsToCsv(events)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'microgrid-events-' + new Date().toISOString().slice(0, 10) + '.csv';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section className="panel log-panel" aria-labelledby="terminal-title">
      <div className="panel-head">
        <h2 id="terminal-title">Event Log</h2>
        <div className="log-actions">
          <span className="panel-meta">{events.length}</span>
          <button className="log-btn hide-in-presentation" disabled={!events.length} onClick={clearEvents}>
            Clear
          </button>
          <button className="log-btn hide-in-presentation" disabled={!events.length} onClick={exportCsv}>
            CSV
          </button>
        </div>
      </div>

      <div className="log-scroll" role="log" aria-label="Grid event history, newest first" tabIndex={0}>
        {events.length === 0 ? (
          <p className="log-empty">No events yet. Connect Bluetooth or start Demo Mode.</p>
        ) : (
          <ol className="log-list">
            {[...events].reverse().map((event) => (
              <li key={event.id} className={`log-row ${event.source.toLowerCase()}`}>
                <time dateTime={new Date(event.timestamp).toISOString()}>{eventTime.format(event.timestamp)}</time>
                <span className="log-tag">{event.source}</span>
                <span className="log-msg">{event.text.slice(event.source.length + 1).trimStart()}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
