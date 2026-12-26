// Response header snapshot for yongji.is-a.dev/headers/
// Usage: node .github/scripts/headers-check.mjs <out.json>
// Collects real response headers from public URLs only. No secrets or private hosts.
import fs from "node:fs";

const OUT_PATH = process.argv[2] || "headers.json";
const TIMEOUT_MS = 15000;

const TARGETS = [
  { id: "site", name: "yongji.is-a.dev", url: "https://yongji.is-a.dev/" },
  { id: "web", name: "스텔노트 웹", url: "https://yongji.is-a.dev/stelnote/" },
  { id: "api", name: "스텔노트 API", url: "https://stelnote-api.stelnote.workers.dev/api" },
  { id: "notify", name: "스텔노트 알림 봇", url: "https://stelnote-bot.stelnote.workers.dev/health" }
];

// Headers worth keeping in the snapshot (public values only, no request IDs or tokens).
const KEEP = [
  "content-type",
  "cache-control",
  "server",
  "access-control-allow-origin",
  "access-control-allow-methods",
  "access-control-allow-headers",
  "access-control-expose-headers",
  "access-control-max-age",
  "strict-transport-security",
  "content-security-policy",
  "content-security-policy-report-only",
  "x-frame-options",
  "x-content-type-options",
  "referrer-policy",
  "permissions-policy",
  "cross-origin-opener-policy",
  "cross-origin-resource-policy",
  "cross-origin-embedder-policy",
  "x-xss-protection",
  "x-permitted-cross-domain-policies",
  "vary"
];

async function collect(target) {
  const started = Date.now();
  try {
    const res = await fetch(target.url, {
      method: "GET",
      redirect: "follow",
      cache: "no-store",
      headers: { "user-agent": "yongji-headers-check/1.0 (+https://yongji.is-a.dev/headers/)" },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const ms = Date.now() - started;
    const headers = {};
    for (const name of KEEP) {
      const val = res.headers.get(name);
      if (val != null) headers[name] = val;
    }
    return { id: target.id, name: target.name, url: target.url, status: res.status, ms, headers };
  } catch (err) {
    return { id: target.id, name: target.name, url: target.url, status: 0, ms: null, headers: {}, error: err && err.name ? err.name : "error" };
  }
}

async function main() {
  const targets = [];
  for (const t of TARGETS) {
    targets.push(await collect(t)); // one after another to keep load gentle
  }
  const now = new Date();
  const out = {
    version: 1,
    collectedAt: now.toISOString(),
    collector: "GitHub Actions runner · Node fetch (실제 응답 헤더)",
    targets
  };
  fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2) + "\n", "utf8");
  console.log(`headers snapshot ${out.collectedAt} · ` + targets.map((t) => `${t.id}:${t.status}(${t.ms == null ? "-" : t.ms + "ms"})`).join(" "));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
