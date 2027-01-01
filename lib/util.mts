import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
  });
}

// Wraps a handler so thrown HttpErrors become JSON error responses.
export function handle(fn: (req: Request, ctx: any) => Promise<Response>) {
  return async (req: Request, ctx: any) => {
    try {
      return await fn(req, ctx);
    } catch (e: any) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "Something went wrong. Please try again." }, 500);
    }
  };
}

// Long random secret for a private link (144 bits).
export function newKey() {
  return randomBytes(18).toString("base64url");
}

// Random public id for bookings and guests (96 bits is plenty: ids are never the secret).
export function newId(bytes = 9) {
  return randomBytes(bytes).toString("base64url");
}

export function hashKey(key: string) {
  return createHash("sha256").update(String(key)).digest("hex");
}

export function keyMatches(key: string | null | undefined, hash: string | undefined) {
  if (!key || !hash) return false;
  const a = Buffer.from(hashKey(key), "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function keyFrom(req: Request) {
  const h = req.headers.get("x-key");
  if (h) return h;
  return new URL(req.url).searchParams.get("k");
}

export async function body(req: Request): Promise<any> {
  try {
    return await req.json();
  } catch {
    throw new HttpError(400, "The request body must be JSON.");
  }
}

export function str(v: unknown, max = 200) {
  return String(v ?? "").trim().slice(0, max);
}

export function email(v: unknown) {
  const s = str(v, 254);
  if (!s) return "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new HttpError(400, "That email address doesn't look right.");
  return s;
}

export function siteUrl(req: Request) {
  return (process.env.SITE_URL || new URL(req.url).origin).replace(/\/$/, "");
}

export function adminCheck(req: Request) {
  const expected = process.env.ADMIN_KEY;
  if (!expected) throw new HttpError(503, "ADMIN_KEY is not set on this site.");
  const given = req.headers.get("x-admin-key") || "";
  const a = Buffer.from(hashKey(given), "hex");
  const b = Buffer.from(hashKey(expected), "hex");
  if (!timingSafeEqual(a, b)) throw new HttpError(401, "Wrong admin key.");
}
