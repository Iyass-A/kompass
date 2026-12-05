// One-time: create the dashboard key pair. The password comes from the environment, never from a file.
//   KOMPASS_PASSWORD='…' node tools/setup.mjs
import { writeFileSync, existsSync } from "node:fs";
import { createKeys } from "../assets/crypto.js";

const pw = process.env.KOMPASS_PASSWORD;
if (!pw || pw.length < 10) throw new Error("Set KOMPASS_PASSWORD (10+ characters).");
const out = new URL("../data/keys.json", import.meta.url);
if (existsSync(out) && !process.argv.includes("--force")) throw new Error("data/keys.json exists. Use --force to replace it (old data becomes unreadable).");
writeFileSync(out, JSON.stringify(await createKeys(pw), null, 2) + "\n");
console.log("data/keys.json written");
