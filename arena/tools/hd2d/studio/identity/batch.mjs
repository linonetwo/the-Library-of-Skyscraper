import {readFileSync} from "node:fs";
import {fixedOrders} from "./fixed.mjs";

// Emit work orders, not API calls. A later art pass can use a different
// provider without losing an approved identity or costume revision.
const text = name => readFileSync(new URL(`${name}.txt`,import.meta.url),"utf8").trim();
const hero = text("identity");
const jobs = [
  ["scene", "hero-18+peer", text("lineup")],
  ["scale", "tall+small", text("stature")],
  ["dialogue", "hero-18", hero+"\n"+text("A")],
  ["key-art", "hero-18", hero+"\n"+text("B")],
];
const orders = process.argv.length > 2
  ? fixedOrders(process.argv.slice(2), text)
  : jobs.map(([usage,subject,prompt]) => ({revision:"gallery-01",subject,usage,prompt}));
for (const order of orders) console.log(JSON.stringify(order));
