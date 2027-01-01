// All data lives in one Netlify Blobs store called "preorder".
//
//   venues/{slug}/config.json            venue settings (incl. manager key hash)
//   venues/{slug}/logo                   logo image (binary, content type in metadata)
//   venues/{slug}/menus/{menuId}.json    one file per menu version
//   bookings/{id}/booking.json           booking, status, menu snapshot, key hashes
//   bookings/{id}/guests/{guestId}.json  one file per guest (so guests never overwrite each other)
//   by-venue/{slug}/{id}                 marker so a venue's bookings can be listed by prefix

import { getStore } from "@netlify/blobs";
import { HttpError } from "./util.mts";

export function store() {
  return getStore({ name: "preorder", consistency: "strong" });
}

export async function getJSON<T = any>(key: string): Promise<T | null> {
  return (await store().get(key, { type: "json" })) as T | null;
}

export async function setJSON(key: string, value: unknown) {
  await store().setJSON(key, value);
}

export async function del(key: string) {
  await store().delete(key);
}

export async function listKeys(prefix: string): Promise<string[]> {
  const { blobs } = await store().list({ prefix });
  return blobs.map((b) => b.key);
}

export async function listDirs(prefix: string): Promise<string[]> {
  const { directories } = await store().list({ prefix, directories: true });
  return directories;
}

// ---------- Venues ----------

export async function getVenue(slug: string) {
  if (!/^[a-z0-9-]{1,48}$/.test(slug)) throw new HttpError(404, "Venue not found.");
  const v = await getJSON<any>(`venues/${slug}/config.json`);
  if (!v) throw new HttpError(404, "Venue not found.");
  return v;
}

export async function getMenu(slug: string, menuId: string | undefined | null) {
  if (!menuId) return null;
  return getJSON<any>(`venues/${slug}/menus/${menuId}.json`);
}

export function publicVenue(v: any) {
  return {
    slug: v.slug,
    name: v.name,
    tagline: v.tagline || "",
    brand: v.brand || {},
    hasLogo: !!v.hasLogo,
    logoVersion: v.logoVersion || 0,
    deadlineDays: v.deadlineDays ?? 7,
    allergenNote: v.allergenNote || "",
    live: !!v.menuId
  };
}

// ---------- Bookings ----------

export async function getBooking(id: string) {
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(id)) throw new HttpError(404, "Booking not found.");
  const b = await getJSON<any>(`bookings/${id}/booking.json`);
  if (!b) throw new HttpError(404, "Booking not found.");
  return b;
}

export async function saveBooking(b: any) {
  b.updatedAt = new Date().toISOString();
  await setJSON(`bookings/${b.id}/booking.json`, b);
}

export async function getGuests(id: string) {
  const keys = await listKeys(`bookings/${id}/guests/`);
  const guests = (await Promise.all(keys.map((k) => getJSON<any>(k)))).filter(Boolean);
  return guests.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.createdAt).localeCompare(String(b.createdAt)));
}

export async function deleteBooking(b: any) {
  const keys = await listKeys(`bookings/${b.id}/`);
  await Promise.all(keys.map((k) => del(k)));
  await del(`by-venue/${b.venue}/${b.id}`);
}

// What the browser is allowed to see: never the key hashes.
export function publicBooking(b: any) {
  const { leadKeyHash, partyKeyHash, ...rest } = b;
  return rest;
}
