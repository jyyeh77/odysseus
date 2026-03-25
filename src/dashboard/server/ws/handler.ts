// ============================================================
// Odysseus Dashboard — WebSocket Handler
// ============================================================

import { WebSocket } from 'ws';
import type { StateStore } from '../../../store/state-store.js';

export interface WsEvent {
  type: string;
  payload: any;
  timestamp: Date;
}

export class WebSocketHandler {
  private clients: Set<WebSocket> = new Set();

  constructor(private store: StateStore) {}

  handleConnection(ws: WebSocket): void {
    this.clients.add(ws);

    // Send current state to newly connected client
    const state = {
      type: 'initial-state',
      payload: {
        projects: this.store.listProjects(),
        pendingDecisions: this.store.getPendingHumanDecisions(),
      },
      timestamp: new Date(),
    };

    ws.send(JSON.stringify(state));

    ws.on('close', () => {
      this.clients.delete(ws);
    });
  }

  broadcast(event: WsEvent): void {
    const message = JSON.stringify(event);
    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }

  getClientCount(): number {
    return this.clients.size;
  }
}
