// Manager API (manager key). Everything a restaurant does happens here.
//
// GET    /api/manager/{slug}                           venue, menu awaiting approval, bookings list
// GET    /api/manager/{slug}/bookings/{id}             one booking in full (for the kitchen sheet)
// POST   /api/manager/{slug}/bookings                  create a booking link for a lead booker
// POST   /api/manager/{slug}/bookings/{id}/lead-link   make a new organiser link (the old one stops working)
// DELETE /api/manager/{slug}/bookings/{id}             delete a booking (e.g. a test)
// POST   /api/manager/{slug}/menu/approve              approve the menu waiting for approval
// POST   /api/manager/{slug}/menu/changes              ask Jon for changes to it
import type { Config } from "@netlify/functions";
import { londonToday, summarise } from "../../public/assets/core.js";
import { bookingView, createBooking, links } from "../../lib/bookings.mts";
import { sendEmail } from "../../lib/email.mts";
import { deleteBooking, getBooking, getGuests, getMenu, getVenue, listKeys, publicVenue, saveBooking, setJSON } from "../../lib/store.mts";
import { body, handle, hashKey, HttpError, json, keyFrom, keyMatches, newKey, siteUrl, str } from "../../lib/util.mts";

export default handle(async (req) => {
  const [, , , slug, sub, id, action] = new URL(req.url).pathname.split("/");
  const site = siteUrl(req);
  const venue = await getVenue(slug || "");
  if (!keyMatches(keyFrom(req), venue.managerKeyHash)) throw new HttpError(404, "This manager link doesn't work. Ask for a new one.");

  if (!sub && req.method === "GET") {
    const ids = (await listKeys(`by-venue/${slug}/`)).map((k) => k.split("/").pop()!);
    const today = londonToday();
    const bookings = (
      await Promise.all(ids.map(async (bid) => {
        try {
          const b = await getBooking(bid);
          const s = summarise(await getGuests(bid), b.menu);
          return {
            id: b.id, partyName: b.partyName, date: b.date, time: b.time, deadline: b.deadline, status: b.status,
            amended: b.amended, leadName: b.leadName, leadEmail: b.leadEmail, leadPhone: b.leadPhone, size: b.size,
            guests: s.people.length, done: s.doneCount, total: s.total, past: b.date < today, partyLink: links(site, b).partyLink
          };
        } catch { return null; }
      }))
    ).filter(Boolean).sort((a: any, b: any) => (a.past === b.past ? (a.past ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)) : a.past ? 1 : -1));
    const pending = venue.pendingMenuId ? await getMenu(slug, venue.pendingMenuId) : null;
    const current = venue.menuId ? await getMenu(slug, venue.menuId) : null;
    return json({
      venue: { ...publicVenue(venue), orderEmail: venue.orderEmail, ccEmail: venue.ccEmail || "" },
      venueLink: `${site}/v/${slug}`,
      pendingMenu: pending,
      currentMenu: current && { id: current.id, approvedAt: current.approvedAt, approvedBy: current.approvedBy, title: current.title },
      bookings,
      today
    });
  }

  if (sub === "menu" && req.method === "POST") {
    const input = await body(req);
    if (!venue.pendingMenuId) throw new HttpError(409, "There's no menu waiting for approval.");
    const menu = await getMenu(slug, venue.pendingMenuId);
    if (!menu) throw new HttpError(404, "Menu not found.");
    const who = str(input.name, 80);
    if (!who) throw new HttpError(400, "Please type your name.");
    if (id === "approve") {
      menu.status = "approved";
      menu.approvedBy = who;
      menu.approvedAt = new Date().toISOString();
      await setJSON(`venues/${slug}/menus/${menu.id}.json`, menu);
      venue.menuId = menu.id;
      venue.pendingMenuId = null;
      await setJSON(`venues/${slug}/config.json`, venue);
      return json({ ok: true });
    }
    if (id === "changes") {
      menu.status = "changes requested";
      menu.changeRequest = { by: who, at: new Date().toISOString(), text: str(input.text, 4000) };
      await setJSON(`venues/${slug}/menus/${menu.id}.json`, menu);
      if (process.env.ADMIN_EMAIL) {
        await sendEmail({
          to: process.env.ADMIN_EMAIL,
          subject: `Menu changes requested: ${venue.name}`,
          text: `${who} asked for changes to the ${venue.name} menu:\n\n${menu.changeRequest.text}`,
          html: `<p><b>${venue.name}</b>: ${who} asked for changes to the menu:</p><pre style="white-space:pre-wrap">${menu.changeRequest.text.replace(/</g, "&lt;")}</pre>`
        });
      }
      return json({ ok: true });
    }
  }

  if (sub === "bookings") {
    if (!id && req.method === "POST") {
      const r = await createBooking(venue, await body(req), "manager", site);
      return json({ id: r.booking.id, leadLink: r.leadLink, partyLink: r.partyLink, emailed: r.emailed }, 201);
    }
    const b = await getBooking(id || "");
    if (b.venue !== slug) throw new HttpError(404, "Booking not found.");
    if (!action && req.method === "GET") return json(await bookingView(b, "manager", venue, site));
    if (!action && req.method === "DELETE") {
      await deleteBooking(b);
      return json({ ok: true });
    }
    if (action === "lead-link" && req.method === "POST") {
      const leadKey = newKey();
      b.leadKeyHash = hashKey(leadKey);
      await saveBooking(b);
      return json({ leadLink: links(site, b, leadKey).leadLink });
    }
  }

  throw new HttpError(404, "Not found.");
});

export const config: Config = { path: ["/api/manager/:slug", "/api/manager/:slug/*"] };
