// Public service uptime check for yongji.is-a.dev/status/
// Usage: node .github/scripts/uptime-check.mjs <prev.json|-> <out.json>
// Only public endpoints are checked. No secrets, private hosts, or internal endpoints.
import fs from "node:fs";

const PREV_PATH = process.argv[2] || "-";
const OUT_PATH = process.argv[3] || "uptime.json";
const TIMEOUT_MS = 12000;
const SLOW_MS = 2000;
const RETENTION_DAYS = 30;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

const SERVICES = [
  {
    id: "api",
    name: "스텔노트 API",
    url: "https://stelnote-api.stelnote.workers.dev/api",
    validate: async (res) => {
      if (!res.ok) return false;
      const body = await res.json().catch(() => null);
      return !!(body && body.ok === true);
    }
  },
  {
    id: "notify",
    name: "스텔노트 알림 봇",
    url: "https://stelnote-bot.stelnote.workers.dev/health",
    validate: async (res) => {
      if (!res.ok) return false;
      const body = await res.json().catch(() => null);
      return !!(body && body.ok === true);
    }
  },
  {
    id: "clip",
    name: "자동클립 수집 봇",
    url: "https://stelnote-api.stelnote.workers.dev/api/live/chat-stats",
    validate: async (res) => {
      if (!res.ok) return false;
      const body = await res.json().catch(() => null);
      return !!(body && body.ok === true);
    }
  },
  {
    id: "web",
    name: "스텔노트 웹",
    url: "https://yongji.is-a.dev/stelnote/",
    validate: async (res) => res.ok
  }
];

function kstDateKey(date) {
  return new Date(date.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

function dayKeyToUtcMs(key) {
  return Date.parse(key + "T00:00:00Z");
}

function cutoffKey(todayKey) {
  const d = new Date(dayKeyToUtcMs(todayKey) - (RETENTION_DAYS - 1) * 86400000);
  return d.toISOString().slice(0, 10);
}

async function checkService(svc) {
  const started = Date.now();
  try {
    const res = await fetch(svc.url, {
      method: "GET",
      redirect: "follow",
      cache: "no-store",
      headers: { "user-agent": "yongji-uptime-check/1.0 (+https://yongji.is-a.dev/status/)" },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const ok = await svc.validate(res);
    const ms = Date.now() - started;
    return { ok: !!ok, ms, status: res.status };
  } catch (err) {
    return { ok: false, ms: null, status: 0, error: err && err.name ? err.name : "error" };
  }
}

function mergeDay(prev, result) {
  const base = prev && typeof prev === "object" ? prev : {};
  const checks = Number.isFinite(base.checks) ? base.checks + 1 : 1;
  const ok = Number.isFinite(base.ok) ? base.ok + (result.ok ? 1 : 0) : result.ok ? 1 : 0;
  const slow = Number.isFinite(base.slow) ? base.slow + (result.ok && result.ms > SLOW_MS ? 1 : 0) : result.ok && result.ms > SLOW_MS ? 1 : 0;
  const next = { checks, ok, slow };
  if (result.ok && Number.isFinite(result.ms)) {
    const ms = Math.round(result.ms);
    const prevSum = Number.isFinite(base.sumMs) ? base.sumMs : 0;
    next.sumMs = prevSum + ms;
    next.avgMs = Math.round(next.sumMs / ok);
    next.minMs = Number.isFinite(base.minMs) ? Math.min(base.minMs, ms) : ms;
    next.maxMs = Number.isFinite(base.maxMs) ? Math.max(base.maxMs, ms) : ms;
  } else if (Number.isFinite(base.avgMs)) {
    next.sumMs = Number.isFinite(base.sumMs) ? base.sumMs : base.avgMs * (ok || 1);
    next.avgMs = base.avgMs;
    next.minMs = base.minMs;
    next.maxMs = base.maxMs;
  }
  if (Number.isFinite(base.fail)) next.fail = base.fail + (result.ok ? 0 : 1);
  else if (!result.ok) next.fail = 1;
  return next;
}

async function main() {
  const now = new Date();
  const todayKey = kstDateKey(now);

  let prev = null;
  if (PREV_PATH !== "-" && fs.existsSync(PREV_PATH)) {
    try {
      prev = JSON.parse(fs.readFileSync(PREV_PATH, "utf8"));
    } catch (e) {
      prev = null;
    }
  }

  const days = {};
  const minKey = cutoffKey(todayKey);
  if (prev && prev.days && typeof prev.days === "object") {
    for (const [key, val] of Object.entries(prev.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
      if (key < minKey || key > todayKey) continue;
      if (val && typeof val === "object") days[key] = val;
    }
  }

  const results = await Promise.all(SERVICES.map((svc) => checkService(svc)));
  const today = days[todayKey] && typeof days[todayKey] === "object" ? { ...days[todayKey] } : {};
  const latest = {};
  SERVICES.forEach((svc, i) => {
    const r = results[i];
    today[svc.id] = mergeDay(today[svc.id], r);
    latest[svc.id] = { ok: r.ok, ms: r.ok && Number.isFinite(r.ms) ? Math.round(r.ms) : null, status: r.status || 0 };
  });
  days[todayKey] = today;

  const sortedDays = {};
  Object.keys(days).sort().forEach((k) => { sortedDays[k] = days[k]; });

  const out = {
    version: 1,
    updatedAt: now.toISOString(),
    timezone: "Asia/Seoul",
    retentionDays: RETENTION_DAYS,
    slowThresholdMs: SLOW_MS,
    services: SERVICES.map((s) => ({ id: s.id, name: s.name })),
    latest,
    days: sortedDays
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2) + "\n", "utf8");
  console.log(`uptime snapshot ${out.updatedAt} · ${todayKey} · ${SERVICES.map((s, i) => `${s.id}:${results[i].ok ? "ok" : "fail"}${results[i].ok && Number.isFinite(results[i].ms) ? "(" + Math.round(results[i].ms) + "ms)" : ""}`).join(" ")} · days kept: ${Object.keys(sortedDays).length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
