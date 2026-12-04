import { TRIP_LIMIT } from '../types/grid.ts';
import { CONFIRM_MS } from './monitor.ts';
import type { BranchIndex } from './monitor.ts';

type Currents = [number, number];
const SAFE = [1.02, 0.98] as const;
const STATUS = 'STATUS: System Normal (B1 + B2 Active, Tie OFF)';

export function createDemoController(emit: (line: string) => void) {
  let values: Currents = [...SAFE];
  let lastSent: Currents | null = null;
  let flags: [boolean, boolean] = [false, false];
  const pending: [ReturnType<typeof setTimeout>?, ReturnType<typeof setTimeout>?] = [];
  let spikeTimer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const publish = (force = false) => {
    const previous = lastSent;
    if (!force && previous && values.every((value, branch) => Math.round(Math.abs(value - previous[branch]) * 100) < 8)) return;
    lastSent = [...values];
    emit('DATA,B1:' + values[0].toFixed(2) + ',B2:' + values[1].toFixed(2) +
      ',F1:' + Number(flags[0]) + ',F2:' + Number(flags[1]) + ',TIE:' + Number(flags[0] !== flags[1]));
  };

  const setValues = (next: Currents) => {
    if (stopped) return;
    values = next;
    for (const branch of [0, 1] as const) {
      if (values[branch] <= TRIP_LIMIT || flags[branch]) {
        clearTimeout(pending[branch]);
        pending[branch] = undefined;
      } else if (pending[branch] === undefined) {
        pending[branch] = setTimeout(() => {
          pending[branch] = undefined;
          flags[branch] = true;
          emit('ALERT: BRANCH ' + (branch + 1) + ' FAULT DETECTED -> ISOLATING B' + (branch + 1));
          publish(true);
        }, CONFIRM_MS);
      }
    }
    publish();
  };

  const reset = () => {
    if (stopped) return;
    if (values.some((value) => value >= TRIP_LIMIT)) {
      emit('WARNING: Reset Rejected -> Fault Condition Still Active');
      return;
    }
    flags = [false, false];
    emit('EVENT: Manual Reset Executed -> Normal Grid Restored');
    publish(true);
    emit(STATUS);
  };

  emit('SYSTEM: Self-Healing Microgrid Simulator Initialized');
  emit(STATUS);
  publish(true);

  return {
    input(branch: BranchIndex, current: number) {
      const next: Currents = [...values];
      next[branch] = Math.max(0, Math.min(5, current));
      setValues(next);
    },
    levels: () => [...values] as Currents,
    fault(branch: BranchIndex | 'both') {
      setValues([branch === 1 ? values[0] : 3.5, branch === 0 ? values[1] : 3.5]);
    },
    safe: () => setValues([...SAFE]),
    reset,
    spike() {
      if (values[0] > TRIP_LIMIT || flags[0]) return;
      const original = values[0];
      setValues([3.5, values[1]]);
      clearTimeout(spikeTimer);
      spikeTimer = setTimeout(() => {
        if (values[0] === 3.5) setValues([original, values[1]]);
      }, 420);
    },
    stop() {
      stopped = true;
      pending.forEach((timer) => clearTimeout(timer));
      clearTimeout(spikeTimer);
    },
  };
}

export type DemoController = ReturnType<typeof createDemoController>;
