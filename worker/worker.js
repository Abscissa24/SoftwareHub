// Software Hub API: a small Cloudflare Worker.
// It (1) caches your release list so the site never hits GitHub's request limit,
// (2) collects "notify me" email sign-ups, problem reports, and reviews, and
// (3) optionally emails subscribers when you publish a new stable release.
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Max-Age": "86400" };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const repos = (env) => (env.REPOS || "").split(",").map((s) => s.trim()).filter(Boolean);
// Admin auth: "Authorization: Bearer <token>" only (used by /console/ on the website; never put in a URL).
const safeEq = (a, b) => {
  const x = new TextEncoder().encode(String(a)), y = new TextEncoder().encode(String(b));
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
};
const adminToken = (req, u) => {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : "";
};
const isAdmin = (req, u, env) => Boolean(env.ADMIN_TOKEN) && safeEq(adminToken(req, u), env.ADMIN_TOKEN);
async function adminGate(req, u, env) {
  const k = `rl:adm:${req.headers.get("CF-Connecting-IP") || "unknown"}:${Math.floor(Date.now() / 36e5)}`;
  const n = parseInt((await env.HUB.get(k)) || "0", 10);
  if (n >= 10) return json({ error: "too many attempts" }, 429);
  if (isAdmin(req, u, env)) return null;
  await env.HUB.put(k, String(n + 1), { expirationTtl: 3700 });
  return json({ error: "not found" }, 404);
}
const clip = (v, n) => String(v || "").slice(0, n);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const when = (t) => { const d = new Date(Number(t)); return isNaN(d) ? "Unknown date" : d.toISOString().replace("T", " ").slice(0, 16) + " UTC"; };
const html = (body) => new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" } });

// Emails a notification to the company inbox (needs RESEND_API_KEY and MAIL_FROM; see wrangler.toml).
async function notify(env, subject, text, replyTo) {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) return;
  const body = { from: env.MAIL_FROM, to: env.NOTIFY_TO || "info@abscissa.co.za", subject: String(subject).replace(/[\r\n]+/g, " ").slice(0, 200), text };
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(replyTo || ""))) body.reply_to = replyTo;
  try {
    await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {}
}

// Basic abuse protection: per-IP hourly limit (stored in KV) and optional Cloudflare Turnstile check.
async function limited(env, req, kind, max) {
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  const k = `rl:${kind}:${ip}:${Math.floor(Date.now() / 36e5)}`;
  const n = parseInt((await env.HUB.get(k)) || "0", 10);
  if (n >= max) return true;
  await env.HUB.put(k, String(n + 1), { expirationTtl: 3700 });
  return false;
}
async function human(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true;
  if (!token) return false;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: String(token), remoteip: ip }) });
    return Boolean((await r.json()).success);
  } catch { return false; }
}

async function entries(env, prefix) {
  const list = await env.HUB.list({ prefix, limit: 1000 });
  return Promise.all(list.keys.map(async (k) => {
    let v = {};
    try { v = JSON.parse((await env.HUB.get(k.name)) || "{}"); } catch {}
    return { key: k.name, ...(v && typeof v === "object" ? v : {}) };
  }));
}

async function releases(env, repo) {
  const h = { "User-Agent": "software-hub", Accept: "application/vnd.github+json" };
  if (env.GITHUB_TOKEN) h.Authorization = "Bearer " + env.GITHUB_TOKEN;
  const r = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=40`, { headers: h });
  if (!r.ok) throw new Error("github " + r.status);
  return r.json();
}

// The public /releases/latest redirect points at the newest stable release and is not
// subject to the API's per-IP rate limit. The API remains a fallback.
async function latestRelease(env, repo) {
  const page = await fetch(`https://github.com/${repo}/releases/latest`, { headers: { "User-Agent": "software-hub" } });
  if (page.ok) {
    const m = page.url.match(/\/releases\/tag\/([^/?#]+)/);
    if (m) return { tag_name: decodeURIComponent(m[1]) };
  }
  const h = { "User-Agent": "software-hub", Accept: "application/vnd.github+json" };
  if (env.GITHUB_TOKEN) h.Authorization = "Bearer " + env.GITHUB_TOKEN;
  const r = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=40`, { headers: h });
  if (!r.ok) throw new Error("github " + r.status);
  const list = await r.json();
  return list.find((x) => !x.prerelease && !x.draft) || null;
}

async function sendUpdateEmail(env, repo, tag, to, test) {
  const name = repo.split("/")[1], version = String(tag).replace(/^(RT-|CCU-|v)/i, "");
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.MAIL_FROM, to, reply_to: env.NOTIFY_TO || "info@abscissa.co.za", subject: `${test ? "[TEST] " : ""}${name} ${version} is available`, text: `${test ? "[TEST EMAIL: sent only to the company inbox, not to subscribers]\n\n" : ""}A new version of ${name} (${version}) is ready to download.\n\n${env.SITE_URL || ""}\n\nYou are receiving this because you asked to be notified. Reply to this email to stop.` }),
  });
  return { ok: r.ok, error: r.ok ? "" : (await r.text()).slice(0, 300) };
}

async function runUpdates(env) {
  const out = [];
  for (const repo of repos(env)) {
    try {
      const latest = await latestRelease(env, repo);
      if (!latest) { out.push({ repo, status: "no stable release" }); continue; }
      const last = await env.HUB.get("last:" + repo);
      const from = String(env.MAIL_FROM || "");
      const mailReady = Boolean(env.RESEND_API_KEY) && Boolean(from) && !/YOUR-DOMAIN/i.test(from);
      const mailProblem = () => env.RESEND_API_KEY
        ? { status: "email misconfigured", pending: true, detail: "Set MAIL_FROM to a verified sender" }
        : { status: "email not configured", pending: true };
      if (!last) {
        if (!mailReady) { out.push({ repo, version: latest.tag_name, ...mailProblem() }); continue; }
        await env.HUB.put("last:" + repo, latest.tag_name);
        out.push({ repo, status: "baseline recorded", version: latest.tag_name });
        continue;
      }
      if (last === latest.tag_name) { out.push({ repo, status: "already current", version: latest.tag_name }); continue; }
      if (!mailReady) { out.push({ repo, version: latest.tag_name, ...mailProblem() }); continue; }
      const subs = await env.HUB.list({ prefix: `sub:${repo}:` });
      let sent = 0, failed = 0, error = "";
      for (const k of subs.keys) {
        const to = k.name.split(":").slice(2).join(":");
        const r = await sendUpdateEmail(env, repo, latest.tag_name, to, false);
        if (r.ok) sent++; else { failed++; if (!error) error = r.error; }
      }
      await env.HUB.put("last:" + repo, latest.tag_name);
      out.push({ repo, status: "checked", version: latest.tag_name, sent, failed, ...(error ? { error } : {}) });
    } catch (e) {
      out.push({ repo, status: "error", error: String(e).slice(0, 300) });
    }
  }
  return out;
}

export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url), p = u.pathname.split("/").filter(Boolean);
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    try {
      // GET /releases/<owner>/<repo>  (cached; ?refresh=1 bypasses cache)
      if (req.method === "GET" && p[0] === "releases" && p.length === 3) {
        const repo = p[1] + "/" + p[2];
        if (!repos(env).includes(repo)) return json({ error: "unknown repo" }, 404);
        const refresh = u.searchParams.get("refresh") === "1";
        const key = new Request(u.origin + "/cache/" + repo);
        let res = refresh ? null : await caches.default.match(key);
        if (!res) {
          res = new Response(JSON.stringify(await releases(env, repo)), { headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "public, max-age=300" } });
          ctx.waitUntil(caches.default.put(key, res.clone()));
        }
        return res;
      }
      // POST /subscribe  { repo, app, email }
      if (req.method === "POST" && p[0] === "subscribe") {
        if (await limited(env, req, "sub", 10)) return json({ error: "slow down" }, 429);
        const b = await req.json(), email = clip(b.email, 200).toLowerCase(), repo = clip(b.repo, 100);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !repos(env).includes(repo)) return json({ error: "invalid" }, 400);
        await env.HUB.put(`sub:${repo}:${email}`, JSON.stringify({ app: clip(b.app, 80), t: Date.now() }));
        return json({ ok: true });
      }
      // POST /feedback  { app, version, os, message, email }
      if (req.method === "POST" && p[0] === "feedback") {
        if (await limited(env, req, "fb", 5)) return json({ error: "slow down" }, 429);
        const b = await req.json(), message = clip(b.message, 3000).trim();
        if (!message) return json({ error: "empty" }, 400);
        if (clip(b.app, 80) === "Abscissa website enquiry" && !(await human(env, b.token, req.headers.get("CF-Connecting-IP") || ""))) return json({ error: "verification failed" }, 400);
        await env.HUB.put(`fb:${Date.now()}:${crypto.randomUUID().slice(0, 6)}`, JSON.stringify({ app: clip(b.app, 80), version: clip(b.version, 40), os: clip(b.os, 20), email: clip(b.email, 200), message }), { expirationTtl: 60 * 60 * 24 * 180 });
        if (clip(b.app, 80) === "Abscissa website enquiry") ctx.waitUntil(notify(env, "New website enquiry", message + "\n\nReply-to: " + clip(b.email, 200), clip(b.email, 200)));
        else ctx.waitUntil(notify(env, "Problem report: " + clip(b.app, 80) + (clip(b.version, 40) ? " " + clip(b.version, 40) : ""), message + "\n\nApp: " + clip(b.app, 80) + "\nVersion: " + (clip(b.version, 40) || "unknown") + "\nOS: " + (clip(b.os, 20) || "unknown") + "\nEmail: " + (clip(b.email, 200) || "not provided"), clip(b.email, 200)));
        return json({ ok: true });
      }
      // POST /review  { repo, app, rating, message, email }
      if (req.method === "POST" && p[0] === "review") {
        if (await limited(env, req, "rev", 5)) return json({ error: "slow down" }, 429);
        const b = await req.json(), message = clip(b.message, 3000).trim(), repo = clip(b.repo, 100);
        const rating = parseInt(b.rating, 10);
        if (!message || rating < 1 || rating > 5 || !repos(env).includes(repo)) return json({ error: "invalid" }, 400);
        await env.HUB.put(`rev:${repo}:${Date.now()}:${crypto.randomUUID().slice(0, 6)}`, JSON.stringify({ app: clip(b.app, 80), rating, message, email: clip(b.email, 200) }), { expirationTtl: 60 * 60 * 24 * 180 });
        ctx.waitUntil(notify(env, "New review: " + clip(b.app, 80) + " (" + rating + "/5)", clip(b.app, 80) + " - " + rating + " out of 5\n\n" + message + "\n\nEmail: " + (clip(b.email, 200) || "not provided"), clip(b.email, 200)));
        return json({ ok: true });
      }
      // GET /reviews/<owner>/<repo>
      if (req.method === "GET" && p[0] === "reviews" && p.length === 3) {
        const repo = p[1] + "/" + p[2];
        if (!repos(env).includes(repo)) return json({ error: "unknown repo" }, 404);
        const list = await env.HUB.list({ prefix: `rev:${repo}:`, limit: 1000 });
        const reviews = await Promise.all(list.keys.map(async (k) => {
          let v = {};
          try { v = JSON.parse((await env.HUB.get(k.name)) || "{}"); } catch {}
          const t = Number(String(k.name).split(":")[2]) || 0;
          const em = String((v && v.email) || "").match(/^([^@]+)@([^@]+)\.([^.@]+)$/);
          return { ...(v && typeof v === "object" ? v : {}), email: em ? em[1][0] + "***@" + em[2][0] + "***." + em[3] : "", t };
        }));
        return json(reviews.sort((a, b) => (b.t || 0) - (a.t || 0)));
      }
      // GET /admin (private dashboard), /admin/check, /admin/feedback, /admin/subscribers, /admin/reviews
      // Auth: "Authorization: Bearer <token>" or ?token=<token>
      if (req.method === "GET" && p[0] === "admin") {
        const denied = await adminGate(req, u, env); if (denied) return denied;
        if (p.length === 2 && p[1] === "check") return json({ ok: true });
        if (p.length === 2 && p[1] === "overview") {
          const apps = [];
          for (const repo of repos(env)) {
            let latest = "", err = "";
            try { latest = (await latestRelease(env, repo))?.tag_name || ""; } catch (e) { err = "GitHub unreachable"; }
            apps.push({ repo, name: repo.split("/")[1], latest, notified: (await env.HUB.get("last:" + repo)) || "", subscribers: (await env.HUB.list({ prefix: `sub:${repo}:` })).keys.length, ...(err ? { error: err } : {}) });
          }
          return json({ apps, notifyTo: env.NOTIFY_TO || "info@abscissa.co.za", mail: Boolean(env.RESEND_API_KEY && env.MAIL_FROM), turnstile: Boolean(env.TURNSTILE_SECRET) });
        }
        if (p.length === 2 && (p[1] === "feedback" || p[1] === "subscribers" || p[1] === "reviews")) {
          const prefix = p[1] === "feedback" ? "fb:" : p[1] === "reviews" ? "rev:" : "sub:";
          const list = await entries(env, prefix);
          // Sort by timestamp desc
          const sorted = list.sort((a, b) => {
            const ta = Number(String(a.key || "").match(/:(\d+)/)?.[1] || String(a.t) || 0);
            const tb = Number(String(b.key || "").match(/:(\d+)/)?.[1] || String(b.t) || 0);
            return tb - ta;
          });
          return json(sorted);
        }
        return json({ error: "not found" }, 404);
      }
      // POST /admin/run     (check for new releases now and email subscribers)
      // POST /admin/delete  { type: "fb"|"sub"|"rev", key: "..." }
      if (req.method === "POST" && p[0] === "admin") {
        const denied = await adminGate(req, u, env); if (denied) return denied;
        if (p.length === 2 && p[1] === "run") return json(await runUpdates(env));
        // Force-send the update email for one app to the company inbox only (never to subscribers), even when nothing is new.
        if (p.length === 2 && p[1] === "test-update") {
          const b = await req.json(), repo = clip(b.repo, 100);
          if (!repos(env).includes(repo)) return json({ error: "unknown app" }, 400);
          if (!env.RESEND_API_KEY || !env.MAIL_FROM) return json({ error: "Email is not configured on the worker" }, 400);
          const latest = await latestRelease(env, repo);
          if (!latest) return json({ error: "No stable release found" }, 404);
          const to = env.NOTIFY_TO || "info@abscissa.co.za", r = await sendUpdateEmail(env, repo, latest.tag_name, to, true);
          return r.ok ? json({ ok: true, to, version: latest.tag_name }) : json({ error: r.error || "Email failed" }, 502);
        }
        if (p[1] === "delete") {
          const b = await req.json();
          if (!/^(fb|rev|sub):/.test(String(b.key || ""))) return json({ error: "invalid" }, 400);
          await env.HUB.delete(b.key);
          return json({ ok: true });
        }
      }
    } catch (e) {
      return json({ error: "server error" }, 500);
    }
    return json({ error: "not found" }, 404);
  },

  // Runs on a schedule (see wrangler.toml) and manually via /admin/run.
  async scheduled(event, env) {
    await runUpdates(env);
  },
};
