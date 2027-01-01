import { addDays, isDate, londonToday, summarise } from "../public/assets/core.js";
import { leadWelcomeEmail, sendEmail } from "./email.mts";
import { getGuests, getMenu, publicBooking, publicVenue, saveBooking, setJSON } from "./store.mts";
import { email, hashKey, HttpError, keyMatches, newId, newKey, str } from "./util.mts";

export const MAX_GUESTS = 60;

export function links(site: string, b: any, leadKey?: string) {
  return {
    partyLink: `${site}/p/${b.id}?k=${b.partyKey}`,
    leadLink: leadKey ? `${site}/b/${b.id}?k=${leadKey}` : undefined
  };
}

// Deadline: N days before the booking (venue setting), never before today, never after the booking date.
export function deadlineFor(date: string, days: number, today = londonToday()) {
  let d = addDays(date, -Math.max(0, days));
  if (d < today) d = today;
  if (d > date) d = date;
  return d;
}

export function readBookingInput(input: any, { requireEmail }: { requireEmail: boolean }) {
  const date = str(input.date, 10);
  if (!isDate(date)) throw new HttpError(400, "Please choose the booking date.");
  if (date < londonToday()) throw new HttpError(400, "The booking date is in the past.");
  const time = str(input.time, 5);
  if (time && !/^\d{2}:\d{2}$/.test(time)) throw new HttpError(400, "Please give the time as hh:mm.");
  const leadName = str(input.leadName, 80);
  if (!leadName) throw new HttpError(400, "Please give the lead booker's name.");
  const leadEmail = email(input.leadEmail);
  if (requireEmail && !leadEmail) throw new HttpError(400, "Please give your email address so we can send you your links.");
  return {
    date,
    time,
    leadName,
    leadEmail,
    leadPhone: str(input.leadPhone, 30),
    partyName: str(input.partyName, 80) || `${leadName}'s party`,
    size: Math.max(0, Math.min(MAX_GUESTS, Math.floor(Number(input.size) || 0))),
    notes: str(input.notes, 500)
  };
}

export async function createBooking(venue: any, input: any, createdBy: "lead" | "manager", site: string) {
  if (!venue.menuId) throw new HttpError(409, `${venue.name} hasn't finished setting up pre-orders yet.`);
  const menu = await getMenu(venue.slug, venue.menuId);
  if (!menu) throw new HttpError(409, "The menu could not be found.");
  const data = readBookingInput(input, { requireEmail: createdBy === "lead" });

  const leadKey = newKey();
  const b: any = {
    id: newId(),
    venue: venue.slug,
    venueName: venue.name,
    ...data,
    deadline: deadlineFor(data.date, venue.deadlineDays ?? 7),
    status: "open",
    submitCount: 0,
    amended: false,
    createdBy,
    createdAt: new Date().toISOString(),
    menuId: venue.menuId,
    menu, // snapshot: later menu changes never alter this booking's prices
    leadKeyHash: hashKey(leadKey),
    partyKey: newKey() // the party link is shared on WhatsApp by design, so it is stored as-is
  };
  await saveBooking(b);
  await setJSON(`by-venue/${venue.slug}/${b.id}`, { id: b.id, date: b.date });

  // Optional starting names (lead booker's own name first).
  const names: string[] = Array.isArray(input.guestNames) ? input.guestNames : [];
  const all = [data.leadName, ...names].map((n) => str(n, 60)).filter(Boolean);
  const unique = all.filter((n, i) => all.findIndex((m) => m.toLowerCase() === n.toLowerCase()) === i).slice(0, MAX_GUESTS);
  await Promise.all(unique.map((name, i) => saveGuest(b.id, { id: newId(6), name, items: {}, notes: "", done: false, order: i, createdAt: new Date().toISOString() })));

  const l = links(site, b, leadKey);
  let emailed = false;
  if (b.leadEmail) {
    const m = leadWelcomeEmail(venue, b, l.leadLink!, l.partyLink);
    emailed = (await sendEmail({ to: b.leadEmail, ...m, fromName: venue.name, replyTo: venue.orderEmail })).sent;
  }
  return { booking: b, leadKey, ...l, emailed };
}

export async function saveGuest(bookingId: string, g: any) {
  g.updatedAt = new Date().toISOString();
  await setJSON(`bookings/${bookingId}/guests/${g.id}.json`, g);
}

export function roleFor(b: any, key: string | null): "lead" | "party" {
  if (keyMatches(key, b.leadKeyHash)) return "lead";
  if (key && b.partyKey && key.length === b.partyKey.length && keyMatches(key, hashKey(b.partyKey))) return "party";
  // Same message as a missing booking, so a wrong key reveals nothing.
  throw new HttpError(404, "This link doesn't work. Please check you copied all of it.");
}

export async function bookingView(b: any, role: "lead" | "party" | "manager", venue: any, site: string) {
  const guests = await getGuests(b.id);
  const summary = summarise(guests, b.menu);
  const view: any = {
    role,
    venue: publicVenue(venue),
    booking: publicBooking(b),
    guests,
    summary,
    today: londonToday()
  };
  delete view.booking.partyKey;
  if (role === "lead" || role === "manager") view.partyLink = links(site, b).partyLink;
  return view;
}
