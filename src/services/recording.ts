import { parseGridLine } from './telemetry.ts';

export const MAX_FRAMES = 60_000;
export const MAX_DURATION = 24 * 60 * 60 * 1000;
export type Frame = { at: number; line: string };
export type Recording = { version: 1; started: number; duration: number; frames: Frame[] };

export function readRecording(text: string): Recording {
  if (text.length > 12_000_000) throw new Error('The session exceeds the 12 MB import limit.');
  const data = JSON.parse(text);
  if (!data || data.version !== 1 || !Number.isSafeInteger(data.started) || data.started < 0 ||
      data.started + MAX_DURATION > 8.64e15 || !Number.isSafeInteger(data.duration) ||
      data.duration < 0 || data.duration > MAX_DURATION || !Array.isArray(data.frames) ||
      !data.frames.length || data.frames.length > MAX_FRAMES) {
    throw new Error('Choose a valid Microgrid session JSON file.');
  }
  let previous = 0;
  for (const frame of data.frames) {
    if (!frame || !Number.isSafeInteger(frame.at) || frame.at < previous || frame.at > data.duration ||
        typeof frame.line !== 'string' || frame.line.length > 2048 || /[\r\n]/.test(frame.line) ||
        !parseGridLine(frame.line, data.started + frame.at)) {
      throw new Error('The session contains an invalid packet.');
    }
    previous = frame.at;
  }
  return data as Recording;
}

export function recordingCsv(session: Recording) {
  const rows = session.frames.map(({ at, line }) => {
    const parsed = parseGridLine(line);
    const cells = parsed?.kind === 'telemetry'
      ? [parsed.data.b1, parsed.data.b2, Number(parsed.data.f1), Number(parsed.data.f2), Number(parsed.data.tie)]
      : ['', '', '', '', ''];
    return [at, ...cells, '"' + line.replaceAll('"', '""') + '"'].join(',');
  });
  return ['elapsed_ms,b1_a,b2_a,f1,f2,tie,line', ...rows].join('\r\n') + '\r\n';
}

export function downloadFile(name: string, content: string | Blob, mime?: string) {
  const blob = typeof content === 'string' ? new Blob([content], { type: mime }) : content;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
