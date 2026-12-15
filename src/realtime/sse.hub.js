/**
 * Lightweight Real-time Broadcast Hub using Server-Sent Events (SSE)
 * with strict multi-tenant workspace isolation.
 */
export function createSseHub() {
  const clients = new Set(); // { res, workspaceId, agentId }

  function getOnlineAgentIds(workspaceId = null) {
    const ids = new Set();
    for (const client of clients) {
      if (!client.agentId) continue;
      if (workspaceId && client.workspaceId !== workspaceId) continue;
      ids.add(client.agentId);
    }
    return [...ids];
  }

  function broadcast(eventName, data, { workspaceId = null } = {}) {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of clients) {
      if (workspaceId && client.workspaceId !== workspaceId) {
        continue;
      }
      try {
        client.res.write(frame);
      } catch {
        clients.delete(client);
      }
    }
  }

  function hasAgentConnection(workspaceId, agentId) {
    if (!agentId) return false;
    for (const c of clients) {
      if (c.workspaceId === workspaceId && c.agentId === agentId) return true;
    }
    return false;
  }

  const heartbeatTimer = setInterval(() => {
    const affectedWorkspaces = new Set();
    for (const client of clients) {
      try {
        client.res.write(`event: heartbeat\ndata: {"ts":${Date.now()}}\n\n`);
      } catch {
        clients.delete(client);
        if (client.agentId) affectedWorkspaces.add(client.workspaceId);
      }
    }
    for (const wsId of affectedWorkspaces) {
      broadcast('agent:online_updated', { onlineAgentIds: getOnlineAgentIds(wsId) }, { workspaceId: wsId });
    }
  }, 25_000);
  heartbeatTimer.unref?.();

  return {
    addClient(req, res, { workspaceId = 'ws_default', agentId = null, onDisconnect } = {}) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      const wasOnline = hasAgentConnection(workspaceId, agentId);
      const entry = { res, workspaceId, agentId: agentId || null };
      clients.add(entry);
      res.write(
        `event: connected\ndata: ${JSON.stringify({ status: 'connected', workspaceId, clients: clients.size })}\n\n`
      );
      if (agentId && !wasOnline) {
        broadcast('agent:online_updated', { onlineAgentIds: getOnlineAgentIds(workspaceId) }, { workspaceId });
      }

      req.on('close', () => {
        clients.delete(entry);
        if (agentId && !hasAgentConnection(workspaceId, agentId)) {
          broadcast('agent:online_updated', { onlineAgentIds: getOnlineAgentIds(workspaceId) }, { workspaceId });
        }
        if (typeof onDisconnect === 'function') {
          onDisconnect();
        }
      });
    },

    broadcast,

    getOnlineAgentIds,

    closeAll() {
      clearInterval(heartbeatTimer);
      for (const client of clients) {
        try {
          client.res.end();
        } catch {
          // ignore
        }
      }
      clients.clear();
    },

    getClientCount(workspaceId = null) {
      if (!workspaceId) return clients.size;
      let count = 0;
      for (const client of clients) {
        if (client.workspaceId === workspaceId) count += 1;
      }
      return count;
    },
  };
}
