import { X } from 'lucide-react';
import { useGrid } from '../context/GridContext.tsx';
import { eventsToCsv } from '../services/telemetry.ts';

const eventTime = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export function EventsPopover({ id }: { id: string }) {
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
    <div id={id} popover="auto" className="dock-popover dock-popover-wide anchored-bottom-panel" aria-labelledby="events-pop-title">
      <div className="dock-pop-head">
        <div className="dock-pop-title-group">
          <h3 id="events-pop-title">Events</h3>
          <span className="dock-count-tag">{events.length}</span>
        </div>
        <div className="dock-pop-actions">
          <button type="button" className="log-btn" disabled={!events.length} onClick={clearEvents}>
            Clear
          </button>
          <button type="button" className="log-btn" disabled={!events.length} onClick={exportCsv}>
            CSV
          </button>
          <button type="button" className="dock-close-btn" popoverTarget={id} popoverTargetAction="hide" aria-label="Close events panel">
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <div className="log-scroll dock-log-scroll" role="log" aria-label="Grid event history, newest first" tabIndex={0}>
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
    </div>
  );
}
