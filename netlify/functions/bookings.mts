// Booking API for lead bookers (lead key) and guests (party key).
//
// POST   /api/bookings                          create from the public venue link (rate limited)
// GET    /api/bookings/{id}?k=                  booking, guests, totals
// PATCH  /api/bookings/{id}                     lead: change party details
// POST   /api/bookings/{id}/guests              lead or party: add a name
// PUT    /api/bookings/{id}/guests/{guestId}    lead or party: save one guest's order
// DELETE /api/bookings/{id}/guests/{guestId}    lead: remove a name
// POST   /api/bookings/{id}/submit              lead: lock and email the restaurant
// POST   /api/bookings/{id}/reopen              lead: unlock before the deadline
import type { Config } from "@netlify/functions";
import { cleanItems, isDate, londonToday, pastDeadline, summarise } from "../../public/assets/core.js";
import { bookingView, createBooking, deadlineFor, links, MAX_GUESTS, roleFor, saveGuest } from "../../lib/bookings.mts";
import { leadCopyEmail, orderEmail, sendEmail } from "../../lib/email.mts";
import { del, getBooking, getGuests, getJSON, getVenue, saveBooking } from "../../lib/store.mts";
import { body, email, handle, HttpError, json, keyFrom, newId, siteUrl, str } from "../../lib/util.mts";

export default handle(async (req) => {
  const url = new URL(req.url);
  const [, , , id, sub, guestId] = url.pathname.split("/"); // "", api, bookings, id, sub, guestId
  const site = siteUrl(req);

  // ----- Create (public venue link) -----
  if (!id) {
    if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
    const input = await body(req);
    if (input.website) throw new HttpError(400, "Bad request."); // honeypot field, hidden from people
    const venue = await getVenue(str(input.venue, 48));
    const r = await createBooking(venue, input, "lead", site);
    return json({ id: r.booking.id, leadLink: r.leadLink, partyLink: r.partyLink, emailed: r.emailed }, 201);
  }

  const b = await getBooking(id);
  const role = roleFor(b, keyFrom(req));
  const venue = await getVenue(b.venue);
  const isLead = role === "lead";
  const view = async () => json(await bookingView(b, role, venue, site));

  const mustBeLead = () => { if (!isLead) throw new HttpError(403, "Only the organiser can do that."); };
  const mustBeOpen = () => {
    if (b.status !== "open") throw new HttpError(409, "This pre-order has been sent to the restaurant, so it can't be changed. Ask the organiser to reopen it.");
    if (!isLead && pastDeadline(b)) throw new HttpError(409, "The deadline has passed, so only the organiser can make changes now.");
  };

  if (!sub) {
    if (req.method === "GET") return view();
    if (req.method === "PATCH") {
      mustBeLead();
      if (b.status !== "open") throw new HttpError(409, "Reopen the pre-order before changing it.");
      const input = await body(req);
      for (const f of ["partyName", "leadName", "leadPhone", "notes"] as const) {
        if (f in input) b[f] = str(input[f], f === "notes" ? 500 : 80);
      }
      if (!b.leadName) throw new HttpError(400, "The organiser needs a name.");
      if ("leadEmail" in input) b.leadEmail = email(input.leadEmail);
      if ("time" in input) {
        const t = str(input.time, 5);
        if (t && !/^\d{2}:\d{2}$/.test(t)) throw new HttpError(400, "Please give the time as hh:mm.");
        b.time = t;
      }
      if ("date" in input && input.date !== b.date) {
        if (!isDate(input.date) || input.date < londonToday()) throw new HttpError(400, "Please choose a date from today onwards.");
        b.date = input.date;
        b.deadline = deadlineFor(b.date, venue.deadlineDays ?? 7);
      }
      await saveBooking(b);
      return view();
    }
    throw new HttpError(405, "Method not allowed.");
  }

  if (sub === "guests") {
    mustBeOpen();
    if (!guestId && req.method === "POST") {
      const input = await body(req);
      const name = str(input.name, 60);
      if (!name) throw new HttpError(400, "Please type a name.");
      const guests = await getGuests(b.id);
      if (guests.length >= MAX_GUESTS) throw new HttpError(409, `A party can have up to ${MAX_GUESTS} people.`);
      const same = guests.find((g) => g.name.toLowerCase() === name.toLowerCase());
      if (same) throw new HttpError(409, `${same.name} is already on the list. Tap their name to choose.`);
      const order = guests.reduce((m, g) => Math.max(m, g.order ?? 0), -1) + 1;
      const g = { id: newId(6), name, items: {}, notes: "", done: false, order, createdAt: new Date().toISOString() };
      await saveGuest(b.id, g);
      return json({ guest: g }, 201);
    }
    if (!/^[A-Za-z0-9_-]{4,16}$/.test(guestId || "")) throw new HttpError(404, "Guest not found.");
    const key = `bookings/${b.id}/guests/${guestId}.json`;
    const g = await getJSON<any>(key);
    if (!g) throw new HttpError(404, "That person has been removed from the party.");

    if (req.method === "PUT") {
      const input = await body(req);
      if ("name" in input) {
        const name = str(input.name, 60);
        if (!name) throw new HttpError(400, "A name can't be empty.");
        g.name = name;
      }
      if ("items" in input) g.items = cleanItems(input.items, b.menu);
      if ("notes" in input) g.notes = str(input.notes, 500);
      if ("done" in input) g.done = !!input.done;
      await saveGuest(b.id, g);
      return json({ guest: g });
    }
    if (req.method === "DELETE") {
      mustBeLead();
      await del(key);
      return json({ ok: true });
    }
    throw new HttpError(405, "Method not allowed.");
  }

  if (sub === "submit" && req.method === "POST") {
    mustBeLead();
    if (b.status !== "open") throw new HttpError(409, "This pre-order has already been sent.");
    const guests = await getGuests(b.id);
    if (!guests.length) throw new HttpError(400, "Add at least one person before sending.");
    const summary = summarise(guests, b.menu);
    b.amended = b.submitCount > 0;
    b.submitCount += 1;
    b.status = "submitted";
    b.submittedAt = new Date().toISOString();
    b.submitted = { at: b.submittedAt, total: summary.total, guests: summary.people.length };
    await saveBooking(b);

    const toVenue = orderEmail(venue, b, summary, "");
    const venueMail = await sendEmail({ to: venue.orderEmail, cc: venue.ccEmail ? [venue.ccEmail] : undefined, ...toVenue, fromName: `${venue.name} pre-orders`, replyTo: b.leadEmail || undefined });
    let leadMail = { sent: false };
    if (b.leadEmail) {
      // The lead key isn't stored, so the copy links back using the key they submitted with.
      const leadLink = links(site, b, keyFrom(req)!).leadLink!;
      leadMail = await sendEmail({ to: b.leadEmail, ...leadCopyEmail(venue, b, summary, leadLink), fromName: venue.name, replyTo: venue.orderEmail });
    }
    const res: any = await bookingView(b, role, venue, site);
    res.emailed = { venue: venueMail.sent, lead: leadMail.sent };
    return json(res);
  }

  if (sub === "reopen" && req.method === "POST") {
    mustBeLead();
    if (b.status !== "submitted") throw new HttpError(409, "This pre-order is already open.");
    if (pastDeadline(b)) throw new HttpError(409, `The deadline has passed. Please contact ${venue.name} directly to change the order.`);
    b.status = "open";
    b.reopenedAt = new Date().toISOString();
    await saveBooking(b);
    return view();
  }

  throw new HttpError(404, "Not found.");
});

export const config: Config = {
  path: ["/api/bookings", "/api/bookings/*"],
  // Netlify's documented rate-limit shape; the published types lag behind and omit windowLimit.
  rateLimit: { windowLimit: 300, windowSize: 60, aggregateBy: ["ip", "domain"] } as any
};
