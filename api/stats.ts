interface StatsPayload {
  type?: 'visit' | 'interaction' | 'run';
  event?: string;
  deviceId?: string;
  name?: string;
  score?: number;
  distance?: number;
  coins?: number;
  chapter?: number;
  ts?: number;
}

interface RunEntry {
  deviceId: string;
  name: string;
  score: number;
  distance: number;
  coins: number;
  chapter: number;
  ts: number;
}

const memoryStore = {
  visits: 0,
  interactions: 0,
  byEvent: {} as Record<string, number>,
  runs: [] as RunEntry[],
};

function sanitizeRun(body: StatsPayload): RunEntry | null {
  const score = Math.floor(Number(body.score));
  if (!Number.isFinite(score) || score <= 0) return null;
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 24) : 'Guest';
  const deviceId = typeof body.deviceId === 'string' && body.deviceId.trim() ? body.deviceId.trim().slice(0, 64) : 'unknown';
  const clamp = (v: unknown, max: number) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0;
  };
  return {
    deviceId,
    name,
    score: Math.min(10_000_000, score),
    distance: clamp(body.distance, 1_000_000),
    coins: clamp(body.coins, 1_000_000),
    chapter: clamp(body.chapter, 999),
    ts: Number.isFinite(Number(body.ts)) && Number(body.ts) > 0 ? Number(body.ts) : Date.now(),
  };
}

async function kvCommand(args: (string | number)[]): Promise<unknown> {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { result?: unknown };
  return data.result ?? null;
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const hasKV = Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);

  if (req.method === 'POST') {
    let body: StatsPayload = {};
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    } catch {
      body = {};
    }

    if (body.type === 'run') {
      const entry = sanitizeRun(body);
      if (!entry) return res.status(400).json({ ok: false, error: 'invalid run' });
      if (hasKV) {
        await kvCommand(['ZADD', 'rec3d:leaderboard', String(entry.score), JSON.stringify(entry)]);
        // Keep only the top 500 runs on the board.
        await kvCommand(['ZREMRANGEBYRANK', 'rec3d:leaderboard', '0', '-501']);
        return res.status(200).json({ ok: true, storage: 'upstash-kv' });
      }
      memoryStore.runs.push(entry);
      if (memoryStore.runs.length > 500) memoryStore.runs.splice(0, memoryStore.runs.length - 500);
      return res.status(200).json({ ok: true, storage: 'in-memory' });
    }

    const type = body.type === 'interaction' ? 'interaction' : 'visit';
    const eventName = typeof body.event === 'string' && body.event.trim() ? body.event.trim().slice(0, 64) : null;

    if (hasKV) {
      if (type === 'visit') {
        await kvCommand(['INCR', 'rec3d:visits']);
      } else {
        await kvCommand(['INCR', 'rec3d:interactions']);
        if (eventName) {
          await kvCommand(['HINCRBY', 'rec3d:events', eventName, 1]);
        }
      }
      return res.status(200).json({ ok: true, storage: 'upstash-kv' });
    }

    if (type === 'visit') {
      memoryStore.visits += 1;
    } else {
      memoryStore.interactions += 1;
      if (eventName) {
        memoryStore.byEvent[eventName] = (memoryStore.byEvent[eventName] ?? 0) + 1;
      }
    }
    return res.status(200).json({ ok: true, storage: 'in-memory' });
  }

  if (req.method === 'GET') {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.searchParams.get('board') === 'leaderboard') {
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || 50));
      if (hasKV) {
        const raw = await kvCommand(['ZREVRANGE', 'rec3d:leaderboard', '0', String(limit - 1), 'WITHSCORES']);
        const entries: RunEntry[] = [];
        if (Array.isArray(raw)) {
          for (let i = 0; i < raw.length; i += 2) {
            try {
              const parsed = JSON.parse(String(raw[i])) as RunEntry;
              if (parsed && typeof parsed.score === 'number') entries.push(parsed);
            } catch {
              // Skip malformed members rather than failing the whole board.
            }
          }
        }
        return res.status(200).json({ entries, storage: 'upstash-kv' });
      }
      const entries = [...memoryStore.runs].sort((a, b) => b.score - a.score).slice(0, limit);
      return res.status(200).json({ entries, storage: 'in-memory' });
    }

    if (hasKV) {
      const [visitsRaw, interactionsRaw, eventsRaw] = await Promise.all([
        kvCommand(['GET', 'rec3d:visits']),
        kvCommand(['GET', 'rec3d:interactions']),
        kvCommand(['HGETALL', 'rec3d:events']),
      ]);

      const byEvent: Record<string, number> = {};
      if (Array.isArray(eventsRaw)) {
        for (let i = 0; i < eventsRaw.length; i += 2) {
          const k = String(eventsRaw[i]);
          const v = Number(eventsRaw[i + 1]) || 0;
          byEvent[k] = v;
        }
      }

      return res.status(200).json({
        visits: Number(visitsRaw) || 0,
        interactions: Number(interactionsRaw) || 0,
        byEvent,
        storage: 'upstash-kv',
      });
    }

    return res.status(200).json({
      visits: memoryStore.visits,
      interactions: memoryStore.interactions,
      byEvent: memoryStore.byEvent,
      storage: 'in-memory',
    });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
