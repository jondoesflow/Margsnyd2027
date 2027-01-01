// Nightly: delete every booking 30 days after its date (personal data is not kept longer).
// The restaurant keeps its own copy in the order email.
import type { Config } from "@netlify/functions";
import { addDays, londonToday } from "../../public/assets/core.js";
import { del, deleteBooking, getJSON, listKeys } from "../../lib/store.mts";

export const RETENTION_DAYS = 30;

export async function cleanup(today = londonToday()) {
  const cutoff = addDays(today, -RETENTION_DAYS);
  const markers = await listKeys("by-venue/");
  let deleted = 0;
  for (const key of markers) {
    const m = await getJSON<any>(key);
    const id = key.split("/").pop()!;
    const b = await getJSON<any>(`bookings/${id}/booking.json`);
    if (!b) { await del(key); continue; }
    if ((b.date || m?.date) < cutoff) {
      await deleteBooking(b);
      deleted++;
    }
  }
  console.log(`cleanup: deleted ${deleted} booking(s) dated before ${cutoff}`);
  return deleted;
}

export default async () => {
  await cleanup();
};

export const config: Config = { schedule: "@daily" };
