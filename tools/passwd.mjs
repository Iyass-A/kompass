// Change the password. Needs the old one. Data stays as it is.
//   KOMPASS_PASSWORD='old' KOMPASS_NEW_PASSWORD='new' node tools/passwd.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { changePassword } from "../assets/crypto.js";

const url = new URL("../data/keys.json", import.meta.url);
const keys = JSON.parse(readFileSync(url, "utf8"));
const next = process.env.KOMPASS_NEW_PASSWORD;
if (!next || next.length < 10) throw new Error("Set KOMPASS_NEW_PASSWORD (10+ characters).");
writeFileSync(url, JSON.stringify(await changePassword(keys, process.env.KOMPASS_PASSWORD || "", next), null, 2) + "\n");
console.log("password changed");
