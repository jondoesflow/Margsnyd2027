// Admin API for Jon (header x-admin-key must equal the ADMIN_KEY environment variable).
//
// GET  /api/admin/venues                          list venues
// POST /api/admin/venues                          create a venue (returns its manager link)
// GET  /api/admin/venues/{slug}                   one venue with its menus
// PUT  /api/admin/venues/{slug}                   update settings and branding
// PUT  /api/admin/venues/{slug}/logo              upload logo (raw image body)
// POST /api/admin/venues/{slug}/menu              save a menu and send it for approval (or approve on the manager's behalf)
// POST /api/admin/venues/{slug}/manager-link      make a new manager link (old one stops working); optionally email it
import type { Config } from "@netlify/functions";
import { BODY_FONTS, HEADING_FONTS, normaliseMenu, slugify, validateMenu } from "../../public/assets/core.js";
import { managerLinkEmail, sendEmail } from "../../lib/email.mts";
import { getJSON, getMenu, getVenue, listDirs, setJSON, store } from "../../lib/store.mts";
import { adminCheck, body, email, handle, hashKey, HttpError, json, newId, newKey, siteUrl, str } from "../../lib/util.mts";

const HEX = /^#[0-9a-fA-F]{6}$/;

function applySettings(v: any, input: any) {
  if ("name" in input) v.name = str(input.name, 80);
  if (!v.name) throw new HttpError(400, "The venue needs a name.");
  if ("tagline" in input) v.tagline = str(input.tagline, 80);
  if ("orderEmail" in input) v.orderEmail = email(input.orderEmail);
  if (!v.orderEmail) throw new HttpError(400, "The venue needs an email address for orders.");
  if ("ccEmail" in input) v.ccEmail = email(input.ccEmail);
  if ("managerEmail" in input) v.managerEmail = email(input.managerEmail);
  if ("deadlineDays" in input) v.deadlineDays = Math.max(0, Math.min(60, Math.floor(Number(input.deadlineDays) || 0)));
  if ("allergenNote" in input) v.allergenNote = str(input.allergenNote, 1000);
  const b = input.brand || {};
  v.brand = v.brand || {};
  for (const k of ["primary", "accent", "background"] as const) {
    if (k in b) {
      if (b[k] && !HEX.test(b[k])) throw new HttpError(400, `Brand colour "${k}" must look like #d42a2f.`);
      v.brand[k] = b[k] || undefined;
    }
  }
  if ("headingFont" in b) v.brand.headingFont = HEADING_FONTS.includes(b.headingFont) ? b.headingFont : HEADING_FONTS[0];
  if ("bodyFont" in b) v.brand.bodyFont = BODY_FONTS.includes(b.bodyFont) ? b.bodyFont : BODY_FONTS[0];
}

function adminVenue(v: any) {
  const { managerKeyHash, ...rest } = v;
  return rest;
}

export default handle(async (req) => {
  adminCheck(req);
  const [, , , what, slug, sub] = new URL(req.url).pathname.split("/");
  if (what !== "venues") throw new HttpError(404, "Not found.");
  const site = siteUrl(req);

  if (!slug) {
    if (req.method === "GET") {
      const dirs = await listDirs("venues/");
      const venues = (await Promise.all(dirs.map((d) => getJSON<any>(`${d}/config.json`)))).filter(Boolean).map(adminVenue);
      return json({ venues: venues.sort((a, b) => a.name.localeCompare(b.name)) });
    }
    if (req.method === "POST") {
      const input = await body(req);
      const s = slugify(input.slug || input.name);
      if (!s) throw new HttpError(400, "Please give the venue a name.");
      if (await getJSON(`venues/${s}/config.json`)) throw new HttpError(409, `There is already a venue at /v/${s}.`);
      const v: any = { slug: s, createdAt: new Date().toISOString(), deadlineDays: 7, brand: { primary: "#d42a2f", accent: "#2f8a3c", headingFont: HEADING_FONTS[0], bodyFont: BODY_FONTS[0] }, menuId: null, pendingMenuId: null };
      applySettings(v, input);
      const managerKey = newKey();
      v.managerKeyHash = hashKey(managerKey);
      await setJSON(`venues/${s}/config.json`, v);
      return json({ venue: adminVenue(v), managerLink: `${site}/m/${s}?k=${managerKey}`, venueLink: `${site}/v/${s}` }, 201);
    }
    throw new HttpError(405, "Method not allowed.");
  }

  const v = await getVenue(slug);
  const save = () => setJSON(`venues/${slug}/config.json`, v);

  if (!sub) {
    if (req.method === "GET") {
      return json({
        venue: adminVenue(v),
        venueLink: `${site}/v/${slug}`,
        pendingMenu: await getMenu(slug, v.pendingMenuId),
        currentMenu: await getMenu(slug, v.menuId)
      });
    }
    if (req.method === "PUT") {
      applySettings(v, await body(req));
      await save();
      return json({ venue: adminVenue(v) });
    }
  }

  if (sub === "logo" && req.method === "PUT") {
    const type = req.headers.get("content-type") || "";
    if (!/^image\/(png|jpeg|webp|svg\+xml|gif)$/.test(type)) throw new HttpError(400, "The logo must be a PNG, JPEG, WebP, GIF or SVG image.");
    const data = await req.arrayBuffer();
    if (data.byteLength > 1_000_000) throw new HttpError(400, "Please use a logo under 1 MB.");
    await store().set(`venues/${slug}/logo`, data, { metadata: { contentType: type } });
    v.hasLogo = true;
    v.logoVersion = (v.logoVersion || 0) + 1;
    await save();
    return json({ venue: adminVenue(v) });
  }

  if (sub === "menu" && req.method === "POST") {
    const input = await body(req);
    const menu = normaliseMenu(input.menu);
    const errors = validateMenu(menu);
    if (errors.length) return json({ error: "The menu has problems.", errors }, 400);
    menu.id = new Date().toISOString().slice(0, 10) + "-" + newId(4);
    menu.createdAt = new Date().toISOString();
    if (input.approveAs) {
      // For when the manager has approved by email or in person: recorded as such.
      menu.status = "approved";
      menu.approvedBy = str(input.approveAs, 120);
      menu.approvedAt = menu.createdAt;
      v.menuId = menu.id;
      v.pendingMenuId = null;
    } else {
      menu.status = "awaiting approval";
      v.pendingMenuId = menu.id;
    }
    await setJSON(`venues/${slug}/menus/${menu.id}.json`, menu);
    await save();
    return json({ venue: adminVenue(v), menu });
  }

  if (sub === "manager-link" && req.method === "POST") {
    const input = await body(req);
    const managerKey = newKey();
    v.managerKeyHash = hashKey(managerKey);
    await save();
    const managerLink = `${site}/m/${slug}?k=${managerKey}`;
    const venueLink = `${site}/v/${slug}`;
    let emailed = false;
    if (input.sendEmail) {
      if (!v.managerEmail) throw new HttpError(400, "Add the manager's email address first.");
      emailed = (await sendEmail({ to: v.managerEmail, ...managerLinkEmail(v, managerLink, venueLink), fromName: "Group pre-orders", replyTo: process.env.ADMIN_EMAIL })).sent;
    }
    return json({ managerLink, venueLink, emailed });
  }

  throw new HttpError(404, "Not found.");
});

export const config: Config = { path: ["/api/admin/*"] };
