// Instant-fire: platform Run/Start -> this function (server-side webhook URL)
// -> Make "Platform Automation Instant Fire" custom webhook -> engine-dispatch
// (numbered-archive direct to GitHub). Errors surface to the UI; nothing queues silently.
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "method not allowed" });
  const webhook = process.env.MAKE_AUTOMATION_WEBHOOK_URL;
  if (!webhook) return json(500, { error: "MAKE_AUTOMATION_WEBHOOK_URL not configured" });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json(401, { error: "sign in required" });
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const userRes = await fetch(supabaseUrl + "/auth/v1/user", { headers: { Authorization: "Bearer " + token, apikey: anonKey } });
  if (!userRes.ok) return json(401, { error: "session expired - sign in again" });
  let payload;
  try { payload = await req.json(); } catch { return json(400, { error: "invalid JSON" }); }  if (typeof payload?.style_name === "string") payload.style_name = payload.style_name.replace(/^reverse_engineer:/i, "");
  const started = Date.now();
  const res = await fetch(webhook, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, access_token: token }),
  });
  const text = (await res.text()).slice(0, 300);
  if (!res.ok) return json(502, { error: "Make webhook failed (" + res.status + "): " + text });
  return json(202, { ok: true, make_status: res.status, ms: Date.now() - started });
};
