import { emptyMonitor, observeTelemetry, WINDOW_MS } from './monitor.ts';
import { parseGridLine } from './telemetry.ts';
import { SAMPLE_INTERVAL } from '../types/grid.ts';
import type { GridEvent, GridTelemetry, CurrentSample } from '../types/grid.ts';

const LOG_LIMIT = 100;
const SAMPLE_LIMIT = WINDOW_MS / SAMPLE_INTERVAL + 1;

export function emptyDashboard(events: GridEvent[] = [], nextId = 1) {
  return {
    events, nextId, monitor: emptyMonitor(),
    telemetry: null as GridTelemetry | null,
    samples: [] as CurrentSample[],
  };
}

export type DashboardState = ReturnType<typeof emptyDashboard>;
type Message = NonNullable<ReturnType<typeof parseGridLine>>;

function appendEvents(state: DashboardState, entries: Omit<GridEvent, 'id'>[]) {
  if (!entries.length) return state;
  return {
    ...state,
    events: [...state.events, ...entries.map((event, index) => ({ ...event, id: state.nextId + index }))].slice(-LOG_LIMIT),
    nextId: state.nextId + entries.length,
  };
}

export function acceptMessage(state: DashboardState, message: Message) {
  if (message.kind === 'event') return appendEvents(state, [message.data]);
  const data = message.data;
  const { monitor, messages } = observeTelemetry(state.monitor, state.telemetry, data);
  const events = messages.map((text) => ({ timestamp: data.lastUpdated, text, source: 'STATUS', type: 'info' } as const));
  return appendEvents({ ...state, telemetry: data, monitor }, events);
}

export function captureSample(state: DashboardState, timestamp: number) {
  if (!state.telemetry) return state;
  const { b1, b2 } = state.telemetry;
  const samples = [...state.samples.slice(1 - SAMPLE_LIMIT), { timestamp, b1, b2 }];
  return { ...state, samples };
}
