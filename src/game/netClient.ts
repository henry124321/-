import type { ClientToServerMsg, ServerToClientMsg } from './netTypes';

type MsgListener = (msg: ServerToClientMsg) => void;
type StatusListener = (connected: boolean) => void;

class SoccerNetClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<MsgListener>();
  private statusListeners = new Set<StatusListener>();
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private intentionallyClosed = false;
  private pendingQueue: ClientToServerMsg[] = [];
  public connected = false;
  public rttMs: number | null = null;

  public connect(): void {
    if (typeof window === 'undefined') return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.intentionallyClosed = false;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        this.notifyStatus(true);
        // Flush any queued messages while connecting
        const queued = this.pendingQueue.splice(0);
        for (const msg of queued) {
          ws.send(JSON.stringify(msg));
        }
        this.startPing();
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as ServerToClientMsg;
          if (msg.type === 'pong') {
            this.rttMs = Math.max(1, Math.round(Date.now() - msg.ts));
          }
          for (const listener of this.listeners) {
            listener(msg);
          }
        } catch {
          // Ignore invalid JSON payloads
        }
      };

      ws.onclose = () => {
        this.connected = false;
        this.stopPing();
        this.notifyStatus(false);
        this.ws = null;
        if (!this.intentionallyClosed) {
          this.scheduleReconnect();
        }
      };

      ws.onerror = () => {
        // Close handler manages reconnect cleanly
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  public disconnect(): void {
    this.intentionallyClosed = true;
    this.stopPing();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    this.rttMs = null;
    this.pendingQueue = [];
    this.notifyStatus(false);
  }

  public send(msg: ClientToServerMsg): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else if (msg.type !== 'input' && msg.type !== 'ping') {
      // Queue non-volatile lobby commands until socket opens
      this.pendingQueue.push(msg);
      this.connect();
    }
  }

  public subscribe(listener: MsgListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.connected);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private notifyStatus(connected: boolean): void {
    for (const l of this.statusListeners) l(connected);
  }

  private startPing(): void {
    this.stopPing();
    this.send({ type: 'ping', ts: Date.now() });
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping', ts: Date.now() });
    }, 3000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.intentionallyClosed) {
        this.connect();
      }
    }, 1800);
  }
}

export const netClient = new SoccerNetClient();

export function getRoomCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room');
  if (!raw) return null;
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return cleaned || null;
}
