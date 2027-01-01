// Daily: remind lead bookers 3 days and 1 day before the deadline if they haven't sent the order.
// Reminder emails can't contain the organiser link (only its hash is stored), so they point the
// lead booker to the original "your pre-order is set up" email, which has it.
import type { Config } from "@netlify/functions";
import { daysBetween, londonToday, summarise } from "../../public/assets/core.js";
import { reminderEmail, sendEmail } from "../../lib/email.mts";
import { getGuests, getJSON, getVenue, listKeys, saveBooking } from "../../lib/store.mts";

export async function remind(today = londonToday()) {
  const markers = await listKeys("by-venue/");
  let sent = 0;
  for (const key of markers) {
    const b = await getJSON<any>(`bookings/${key.split("/").pop()}/booking.json`);
    if (!b || b.status !== "open" || !b.leadEmail) continue;
    const days = daysBetween(today, b.deadline);
    if (days !== 3 && days !== 1) continue;
    b.reminded = b.reminded || [];
    if (b.reminded.includes(days)) continue;
    const venue = await getVenue(b.venue);
    const summary = summarise(await getGuests(b.id), b.menu);
    const m = reminderEmail(venue, b, summary, "", days);
    const r = await sendEmail({ to: b.leadEmail, ...m, fromName: venue.name, replyTo: venue.orderEmail });
    if (r.sent || r.error === "email not configured") {
      b.reminded.push(days);
      await saveBooking(b);
      sent++;
    }
  }
  console.log(`reminders: ${sent} sent`);
  return sent;
}

export default async () => {
  await remind();
};

export const config: Config = { schedule: "@daily" };
