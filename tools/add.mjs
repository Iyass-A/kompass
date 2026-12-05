// Append one encrypted batch to data/log.jsonl. Needs only the PUBLIC key, no password.
//   node tools/add.mjs path/to/records.json
// The JSON file holds an array of records (see tools/README.md). Records without "ts" get the current time.
import { readFileSync, appendFileSync } from "node:fs";
import { sealBatch } from "../assets/crypto.js";

const file = process.argv[2];
if (!file) throw new Error("Usage: node tools/add.mjs records.json");
const keys = JSON.parse(readFileSync(new URL("../data/keys.json", import.meta.url), "utf8"));
const records = JSON.parse(readFileSync(file, "utf8"));
if (!Array.isArray(records) || !records.length) throw new Error("Expected a non-empty array of records.");
const now = new Date().toISOString();
for (const r of records) {
  if (!r.type) throw new Error("Every record needs a type.");
  r.ts ||= now;
}
const line = await sealBatch(keys, records);
appendFileSync(new URL("../data/log.jsonl", import.meta.url), JSON.stringify(line) + "\n");
console.log(`added ${records.length} record(s)`);
