import { TRIP_LIMIT } from '../types/grid.ts';
import type { GridTelemetry } from '../types/grid.ts';
import { parseGridLine } from './telemetry.ts';

type Branch = 1 | 2;
type SimulatorStep = { wait: number; lines: string[] };

const normalStatus = 'STATUS: System Normal (B1 + B2 Active, Tie OFF)';
const resetEvent = 'EVENT: Manual Reset Executed -> Normal Grid Restored';
const resetRejected = 'WARNING: Reset Rejected -> Fault Condition Still Active';

function normalCurrent() {
  return 1 + Math.random() * 1.5;
}

function packet(b1: number, b2: number, f1 = false, f2 = false) {
  return ['DATA', 'B1:' + b1.toFixed(2), 'B2:' + b2.toFixed(2),
    'F1:' + Number(f1), 'F2:' + Number(f2), 'TIE:' + Number(f1 !== f2)].join(',');
}

function faultAlert(branch: Branch) {
  return 'ALERT: BRANCH ' + branch + ' FAULT DETECTED -> ISOLATING B' + branch;
}

function* scenario(branch: Branch): Generator<SimulatorStep> {
  const normalSteps = 5 + Math.floor(Math.random() * 5);
  for (let index = 0; index < normalSteps; index++) {
    yield { wait: 700, lines: [packet(normalCurrent(), normalCurrent())] };
  }

  const otherCurrent = normalCurrent();
  const b1 = branch === 1 ? 4.5 : otherCurrent;
  const b2 = branch === 2 ? 4.5 : otherCurrent;
  const tripB1 = branch === 1;
  const tripB2 = branch === 2;
  yield { wait: 1000, lines: [packet(b1, b2)] };
  yield { wait: 1800, lines: [faultAlert(branch), packet(b1, b2, tripB1, tripB2)] };

  if (tripB2) {
    yield { wait: 1000, lines: [packet(4.5, 4.5, false, true)] };
    yield { wait: 2200, lines: [faultAlert(1), packet(4.5, 4.5, true, true)] };
  }

  yield { wait: 900, lines: [resetRejected] };
  const safeB1 = normalCurrent();
  const safeB2 = normalCurrent();
  yield { wait: 750, lines: [packet(safeB1, safeB2, true, tripB2)] };
  yield { wait: 950, lines: [resetEvent, packet(safeB1, safeB2), normalStatus] };
}

function* simulation(ordered: boolean, initialize = true): Generator<SimulatorStep, never> {
  if (initialize) {
    yield {
      wait: 700,
      lines: ['SYSTEM: Self-Healing Microgrid Simulator Initialized', normalStatus, packet(1.8, 1.48)],
    };
  }
  for (;;) {
    const first = ordered || Math.random() < 0.5 ? 1 : 2;
    yield* scenario(first);
    yield* scenario(first === 1 ? 2 : 1);
  }
}

export function startSimulator(onLine: (line: string) => void, ordered = false) {
  let steps = simulation(ordered);
  let reading: GridTelemetry | null = null;
  const emit = (line: string) => {
    const message = parseGridLine(line);
    if (message?.kind === 'telemetry') reading = message.data;
    onLine(line);
  };
  let timer: ReturnType<typeof setTimeout>;

  const next = () => {
    const { value } = steps.next();
    value.lines.forEach(emit);
    timer = setTimeout(next, value.wait);
  };

  timer = setTimeout(next, 0);
  return {
    stop: () => clearTimeout(timer),
    reset() {
      if (!reading) return;
      const { b1, b2 } = reading;
      if (b1 >= TRIP_LIMIT || b2 >= TRIP_LIMIT) {
        emit(resetRejected);
        return;
      }
      clearTimeout(timer);
      emit(resetEvent);
      emit(packet(b1, b2));
      emit(normalStatus);
      steps = simulation(ordered, false);
      timer = setTimeout(next, 950);
    },
  };
}
