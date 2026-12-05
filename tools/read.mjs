// Decrypt and print everything (for checking). Needs the password.
//   KOMPASS_PASSWORD='…' node tools/read.mjs
import { readFileSync } from "node:fs";
import { unlock, openBatch } from "../assets/crypto.js";

const keys = JSON.parse(readFileSync(new URL("../data/keys.json", import.meta.url), "utf8"));
const priv = await unlock(keys, process.env.KOMPASS_PASSWORD || "");
const lines = readFileSync(new URL("../data/log.jsonl", import.meta.url), "utf8").split("\n").filter(Boolean);
const all = [];
for (const l of lines) all.push(...[].concat(await openBatch(priv, JSON.parse(l))));
console.log(JSON.stringify(all, null, 2));
