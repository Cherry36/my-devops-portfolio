// portfolio-messages: stores contact-form messages from the portfolio and
// shows them only to the portfolio owner.
//
//   POST {action:"send", name, contact, message, website}  -> anyone (rate limited)
//   POST {action:"list"}                                    -> owner only
//   POST {action:"mark", id, read}                          -> owner only
//   POST {action:"delete", id}                              -> owner only
//
// "Owner only" means the request carries a GitHub token (header x-github-token)
// that belongs to the GitHub account OWNER. The token is checked with GitHub
// and never stored.

const OWNER = "cherry36"; // GitHub login, lower case
const ALLOWED_ORIGINS = ["https://cherry36.github.io"];
const RATE_LIMIT = 3; // messages
const RATE_WINDOW_MIN = 10; // per this many minutes, per visitor

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TABLE = `${SB_URL}/rest/v1/contact_messages`;
const DB_HEADERS = {
  apikey: SB_KEY,
  Authorization: `Bearer ${SB_KEY}`,
  "Content-Type": "application/json",
};

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, x-github-token",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function reply(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(req), "Content-Type": "application/json" },
  });
}

function clean(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function isOwner(req: Request): Promise<boolean> {
  const token = req.headers.get("x-github-token") ?? "";
  if (!token || token.length > 300) return false;
  const res = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "portfolio-messages",
    },
  });
  if (!res.ok) return false;
  const user = await res.json();
  return String(user.login ?? "").toLowerCase() === OWNER;
}

async function send(req: Request, body: Record<string, unknown>): Promise<Response> {
  // Hidden "website" field: people never fill it, simple spam bots do.
  if (clean(body.website, 200)) return reply(req, 200, { ok: true });

  const name = clean(body.name, 100);
  const contact = clean(body.contact, 150);
  const message = clean(body.message, 2000);
  if (!name || !message) return reply(req, 400, { error: "Please write your name and a message." });

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const ipHash = await sha256(`${SB_URL}|${ip}`);
  const since = new Date(Date.now() - RATE_WINDOW_MIN * 60_000).toISOString();
  const recent = await fetch(
    `${TABLE}?select=id&ip_hash=eq.${ipHash}&created_at=gte.${encodeURIComponent(since)}&limit=${RATE_LIMIT}`,
    { headers: DB_HEADERS },
  );
  if (recent.ok && (await recent.json()).length >= RATE_LIMIT) {
    return reply(req, 429, { error: "Too many messages. Please try again in a few minutes." });
  }

  const ins = await fetch(TABLE, {
    method: "POST",
    headers: { ...DB_HEADERS, Prefer: "return=minimal" },
    body: JSON.stringify({ name, contact: contact || null, message, ip_hash: ipHash }),
  });
  if (!ins.ok) return reply(req, 500, { error: "Could not save the message." });
  return reply(req, 200, { ok: true });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return reply(req, 405, { error: "Use POST." });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply(req, 400, { error: "Bad request." });
  }

  const action = body.action;
  if (action === "send") return send(req, body);

  if (action !== "list" && action !== "mark" && action !== "delete") {
    return reply(req, 400, { error: "Unknown action." });
  }
  if (!(await isOwner(req))) return reply(req, 401, { error: "Only the portfolio owner can do this." });

  if (action === "list") {
    const res = await fetch(
      `${TABLE}?select=id,created_at,name,contact,message,read&order=created_at.desc&limit=200`,
      { headers: DB_HEADERS },
    );
    if (!res.ok) return reply(req, 500, { error: "Could not load messages." });
    return reply(req, 200, { messages: await res.json() });
  }

  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return reply(req, 400, { error: "Bad message id." });

  if (action === "mark") {
    const res = await fetch(`${TABLE}?id=eq.${id}`, {
      method: "PATCH",
      headers: { ...DB_HEADERS, Prefer: "return=minimal" },
      body: JSON.stringify({ read: body.read !== false }),
    });
    return res.ok ? reply(req, 200, { ok: true }) : reply(req, 500, { error: "Could not update." });
  }

  const res = await fetch(`${TABLE}?id=eq.${id}`, { method: "DELETE", headers: { ...DB_HEADERS, Prefer: "return=minimal" } });
  return res.ok ? reply(req, 200, { ok: true }) : reply(req, 500, { error: "Could not delete." });
});
