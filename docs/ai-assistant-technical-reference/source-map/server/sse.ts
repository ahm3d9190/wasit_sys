/**
 * Server-Sent Events (SSE) broadcast hub.
 *
 * Every authenticated client opens a persistent `GET /api/events` connection.
 * When any mutating route handler calls `broadcastDataChange(scope)`, all
 * connected SSE clients (except the originator, identified by `skipUserId`)
 * receive a lightweight JSON message so their UI reloads the affected module
 * automatically — zero F5 needed.
 */

import type { Response } from "express";

export interface SseClient {
  id: string;
  userId: string;
  res: Response;
}

const clients = new Map<string, SseClient>();
let clientIdCounter = 0;

export function addSseClient(userId: string, res: Response): string {
  const id = `sse-${++clientIdCounter}-${Date.now()}`;
  clients.set(id, { id, userId, res });

  res.on("close", () => {
    clients.delete(id);
  });

  return id;
}

export function removeSseClient(id: string): void {
  clients.delete(id);
}

export function getSseClientCount(): number {
  return clients.size;
}

export interface DataChangeEvent {
  /** Top-level scope that changed, e.g. "candidates", "requests", "finance" */
  scope: string;
  /** The HTTP method that caused the change */
  method: string;
  /** The API path that was called */
  path: string;
  /** ISO timestamp */
  timestamp: string;
}

/**
 * Broadcast a data-change event to all SSE clients,
 * optionally skipping the user who triggered the mutation (they already
 * see the change via the local `emitDataMutation` path).
 */
export function broadcastDataChange(
  event: DataChangeEvent,
  skipUserId?: string
): void {
  const payload = `data: ${JSON.stringify(event)}\n\n`;

  for (const client of clients.values()) {
    if (skipUserId && client.userId === skipUserId) continue;
    try {
      client.res.write(payload);
    } catch {
      clients.delete(client.id);
    }
  }
}

/**
 * Send a heartbeat `:ping` comment to all clients to keep connections alive
 * through proxies and load balancers.
 */
export function heartbeatAllClients(): void {
  const ping = `:ping ${Date.now()}\n\n`;
  for (const client of clients.values()) {
    try {
      client.res.write(ping);
    } catch {
      clients.delete(client.id);
    }
  }
}
