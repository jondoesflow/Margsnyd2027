// GET /api/venue/{slug}        public venue branding and its approved menu
// GET /api/venue/{slug}/logo   the venue's logo image
import type { Config } from "@netlify/functions";
import { getMenu, getVenue, publicVenue, store } from "../../lib/store.mts";
import { handle, HttpError, json } from "../../lib/util.mts";

export default handle(async (req) => {
  if (req.method !== "GET") throw new HttpError(405, "Method not allowed.");
  const parts = new URL(req.url).pathname.split("/").filter(Boolean); // api, venue, slug, [logo]
  const slug = parts[2] || "";
  const venue = await getVenue(slug);

  if (parts[3] === "logo") {
    const res = await store().getWithMetadata(`venues/${slug}/logo`, { type: "arrayBuffer" });
    if (!res) throw new HttpError(404, "No logo.");
    return new Response(res.data as ArrayBuffer, {
      headers: { "content-type": String(res.metadata?.contentType || "image/png"), "cache-control": "public, max-age=300" }
    });
  }

  const menu = await getMenu(slug, venue.menuId);
  return json({ venue: publicVenue(venue), menu: menu && { ...menu, approvedBy: undefined } });
});

export const config: Config = { path: ["/api/venue/:slug", "/api/venue/:slug/logo"] };
