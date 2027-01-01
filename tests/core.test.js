import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { addDays, cleanItems, daysBetween, formatTime, lineIndex, normaliseMenu, pastDeadline, summarise, validateMenu } from "../public/assets/core.js";

const menu = normaliseMenu(JSON.parse(fs.readFileSync(new URL("../public/samples/margheritas-deal.menu.json", import.meta.url))));

test("sample menu is valid and has stable ids", () => {
  assert.deepEqual(validateMenu(menu), []);
  const idx = lineIndex(menu);
  assert.equal(idx["starters/zuppa"].price, 7.7);
  assert.ok(Object.keys(idx).some((k) => k.startsWith("breads-sides/") && k.split("/").length === 3), "options get their own line");
});

test("validateMenu catches missing prices and bad tags", () => {
  const errs = validateMenu({ sections: [{ title: "Mains", items: [{ name: "Steak" }, { name: "Soup", price: 5, diet: ["keto"] }] }] });
  assert.equal(errs.length, 2);
  assert.match(errs[0], /Steak.*price/);
  assert.match(errs[1], /keto/);
});

test("cleanItems drops unknown dishes and clamps quantities", () => {
  assert.deepEqual(cleanItems({ "starters/zuppa": 2, "nope/x": 1, "starters/melone": -3, "starters/caprese-salad": 99 }, menu), { "starters/zuppa": 2, "starters/caprese-salad": 20 });
});

test("summarise prices from the menu, not from the client", () => {
  const guests = [
    { id: "a", name: "Esme", items: { "starters/zuppa": 2 }, notes: " no cheese ", done: true },
    { id: "b", name: "Tilly", items: { "starters/zuppa": 1, "starters/melone": 1 }, done: false },
    { id: "c", name: "Jon", items: {} }
  ];
  const s = summarise(guests, menu);
  assert.equal(s.total, 30.8);
  assert.equal(s.people[0].notes, "no cheese");
  assert.equal(s.doneCount, 1);
  assert.deepEqual(s.kitchen.map((k) => [k.title, k.qty]), [["Zuppa", 3], ["Melone", 1]]);
});

test("date helpers", () => {
  assert.equal(addDays("2027-03-01", -7), "2027-02-22");
  assert.equal(daysBetween("2027-02-22", "2027-03-01"), 7);
  assert.equal(formatTime("12:00"), "12 noon");
  assert.equal(formatTime("19:30"), "7:30pm");
  assert.equal(pastDeadline({ deadline: "2027-01-01" }, new Date("2027-01-01T23:30:00Z")), false);
  assert.equal(pastDeadline({ deadline: "2027-01-01" }, new Date("2027-01-02T00:30:00Z")), true);
});
