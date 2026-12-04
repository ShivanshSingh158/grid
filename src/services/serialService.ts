const BAUD_RATE = 9600;
const MAX_LINE_LENGTH = 2048;

type LineHandler = (line: string) => void;

export class LineAccumulator {
  private pending = '';
  private discarding = false;
  private readonly emit: LineHandler;

  constructor(emit: LineHandler) {
    this.emit = emit;
  }

  push(chunk: string) {
    let start = 0;
    while (start < chunk.length) {
      const newline = chunk.indexOf('\n', start);
      const end = newline === -1 ? chunk.length : newline;
      if (!this.discarding) {
        if (this.pending.length + end - start > MAX_LINE_LENGTH) {
          this.discarding = true;
          this.pending = '';
        } else {
          this.pending += chunk.slice(start, end);
        }
      }

      if (newline === -1) break;
      const line = this.discarding ? '' : this.pending.trimEnd();
      this.pending = '';
      this.discarding = false;
      if (line) this.emit(line);
      start = newline + 1;
    }
  }
}

interface Session {
  port: SerialPort;
  abort: AbortController;
  reader: ReadableStreamDefaultReader<string>;
  pipe: Promise<void>;
  read: Promise<void>;
  onDisconnect: EventListener;
  onLost: () => void;
  closing?: Promise<void>;
}

export class SerialService {
  private session?: Session;
  private connecting = false;
  private cancelled = false;
  private readonly serial: Serial | undefined;

  constructor(serial = globalThis.navigator?.serial) {
    this.serial = serial;
  }

  async connect(onLine: LineHandler, onLost: () => void): Promise<string> {
    const serial = this.serial;
    if (!serial) throw new Error('Web Serial requires Chrome or Edge on HTTPS or localhost.');
    if (this.session || this.connecting) throw new Error('A serial connection is already in progress.');

    this.connecting = true;
    this.cancelled = false;
    let openedPort: SerialPort | undefined;
    try {
      const port = await serial.requestPort();
      this.throwIfCancelled();
      await port.open({ baudRate: BAUD_RATE });
      openedPort = port;
      this.throwIfCancelled();
      if (!port.readable) throw new Error('The selected port has no readable stream.');

      const label = getPortLabel(port);
      const abort = new AbortController();
      const decoder = new TextDecoderStream();
      const reader = decoder.readable.getReader();
      const readable = port.readable as ReadableStream<BufferSource>;
      const pipe = readable.pipeTo(decoder.writable, { signal: abort.signal }).catch(() => {});
      const onDisconnect: EventListener = (event) => {
        const disconnectedPort = (event as Event & { port?: SerialPort }).port ?? event.target;
        if (disconnectedPort === port) void this.finish(session, true);
      };
      const session: Session = { port, abort, reader, pipe, onDisconnect, onLost, read: Promise.resolve() };
      this.session = session;
      serial.addEventListener('disconnect', onDisconnect);

      const lines = new LineAccumulator(onLine);
      session.read = this.readLines(reader, lines).catch(() => {});
      void session.read.then(() => this.finish(session, true));
      return label;
    } catch (error) {
      if (openedPort) await openedPort.close().catch(() => {});
      throw error;
    } finally {
      this.connecting = false;
    }
  }

  async disconnect() {
    this.cancelled = true;
    if (this.session) await this.finish(this.session, false);
  }

  private throwIfCancelled() {
    if (this.cancelled) throw new DOMException('Serial connection cancelled.', 'AbortError');
  }

  private async readLines(reader: ReadableStreamDefaultReader<string>, lines: LineAccumulator) {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      lines.push(value);
    }
  }

  private finish(session: Session, lost: boolean) {
    session.closing ??= this.closeSession(session, lost);
    return session.closing;
  }

  private async closeSession(session: Session, lost: boolean) {
    this.serial?.removeEventListener('disconnect', session.onDisconnect);
    session.abort.abort();
    await session.reader.cancel().catch(() => {});
    await session.read;
    session.reader.releaseLock();
    await session.pipe;
    await session.port.close().catch(() => {});
    if (this.session === session) this.session = undefined;
    if (lost) session.onLost();
  }
}

function getPortLabel(port: SerialPort) {
  const info = port.getInfo() as SerialPortInfo & { bluetoothServiceClassId?: string };
  if (info.bluetoothServiceClassId) return 'BLUETOOTH';
  if (info.usbVendorId !== undefined) return 'USB SERIAL';
  return 'SERIAL';
}
