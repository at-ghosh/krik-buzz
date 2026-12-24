import crypto from 'node:crypto';

const EVENTS_CHANNEL = 'krikbuzz:events:demo';
const COMMANDS_CHANNEL = 'krikbuzz:commands:demo';
const STATE_KEY = 'krikbuzz:state:demo';
const INSTANCE_ID = crypto.randomUUID();

export async function createRealtime({
  redisUrl,
  isLeader,
  onRemoteEvent,
  onRemoteState,
  onSimulateCommand,
}) {
  if (!redisUrl) {
    return {
      enabled: false,
      instanceId: INSTANCE_ID,
      publishEvent: () => {},
      publishState: () => {},
      loadState: async () => null,
      requestSimulate: async () => null,
      close: async () => {},
    };
  }

  const { createClient } = await import('redis');
  const pub = createClient({ url: redisUrl });
  const sub = pub.duplicate();
  const pendingSimAcks = new Map();

  pub.on('error', (err) => console.warn('Redis pub error:', err.message));
  sub.on('error', (err) => console.warn('Redis sub error:', err.message));

  await Promise.all([pub.connect(), sub.connect()]);

  await sub.subscribe(EVENTS_CHANNEL, (raw) => {
    try {
      const env = JSON.parse(raw);
      if (env.origin === INSTANCE_ID) return;
      if (env.kind === 'event') {
        onRemoteEvent?.(env.payload);
      } else if (env.kind === 'state') {
        onRemoteState?.(env.payload);
      } else if (env.kind === 'sim_ack') {
        const pending = pendingSimAcks.get(env.payload?.requestId);
        if (pending) {
          clearTimeout(pending.timer);
          pendingSimAcks.delete(env.payload.requestId);
          pending.resolve(env.payload.lastSeq);
        }
      }
    } catch (err) {
      console.warn('Bad Redis event message:', err.message);
    }
  });

  if (isLeader) {
    await sub.subscribe(COMMANDS_CHANNEL, async (raw) => {
      try {
        const cmd = JSON.parse(raw);
        if (cmd.action !== 'simulate') return;
        const lastSeq = await onSimulateCommand?.();
        await pub.publish(
          EVENTS_CHANNEL,
          JSON.stringify({
            origin: INSTANCE_ID,
            kind: 'sim_ack',
            payload: { requestId: cmd.requestId, lastSeq },
          }),
        );
      } catch (err) {
        console.warn('Redis simulate command error:', err.message);
      }
    });
  }

  const publishEvent = (payload) => {
    pub
      .publish(EVENTS_CHANNEL, JSON.stringify({ origin: INSTANCE_ID, kind: 'event', payload }))
      .catch((err) => console.warn('Redis publishEvent failed:', err.message));
  };

  const publishState = (payload) => {
    pub
      .set(STATE_KEY, JSON.stringify(payload))
      .then(() =>
        pub.publish(
          EVENTS_CHANNEL,
          JSON.stringify({ origin: INSTANCE_ID, kind: 'state', payload }),
        ),
      )
      .catch((err) => console.warn('Redis publishState failed:', err.message));
  };

  const loadState = async () => {
    const raw = await pub.get(STATE_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };

  const requestSimulate = (timeoutMs = 5000) =>
    new Promise((resolve) => {
      const requestId = crypto.randomUUID();
      const timer = setTimeout(() => {
        pendingSimAcks.delete(requestId);
        resolve(null);
      }, timeoutMs);
      pendingSimAcks.set(requestId, { resolve, timer });
      pub
        .publish(COMMANDS_CHANNEL, JSON.stringify({ action: 'simulate', requestId }))
        .catch(() => {
          clearTimeout(timer);
          pendingSimAcks.delete(requestId);
          resolve(null);
        });
    });

  const close = async () => {
    for (const pending of pendingSimAcks.values()) {
      clearTimeout(pending.timer);
      pending.resolve(null);
    }
    pendingSimAcks.clear();
    await Promise.allSettled([sub.quit(), pub.quit()]);
  };

  return {
    enabled: true,
    instanceId: INSTANCE_ID,
    publishEvent,
    publishState,
    loadState,
    requestSimulate,
    close,
  };
}
