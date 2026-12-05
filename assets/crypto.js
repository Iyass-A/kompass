// Kompass crypto — shared by the browser app and the Node tools.
//
// Scheme
//   • A P-256 ECDH key pair belongs to the dashboard.
//   • The public key is stored in clear (data/keys.json). Anyone holding it can ADD data,
//     nobody can READ data with it.
//   • The private key is stored encrypted with AES-256-GCM under a key derived from the
//     password (PBKDF2-SHA-256, 600 000 iterations).
//   • Every data batch is encrypted with a fresh ephemeral ECDH key + HKDF-SHA-256 → AES-256-GCM.
//   • Readers: password → private key → decrypt every batch in data/log.jsonl.

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();
const INFO = enc.encode("kompass-v1");
export const PBKDF2_ITER = 600000;

export const b64 = {
  enc(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = "";
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return btoa(s);
  },
  dec(str) {
    const s = atob(str);
    const u8 = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
    return u8;
  },
};

const rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

async function passwordKey(password, salt, iter) {
  const base = await subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: iter },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function sharedAesKey(privateKey, publicKey, epkRaw, usage) {
  const bits = await subtle.deriveBits({ name: "ECDH", public: publicKey }, privateKey, 256);
  const hk = await subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: epkRaw, info: INFO },
    hk,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
}

const importPublic = (raw) => subtle.importKey("raw", raw, { name: "ECDH", namedCurve: "P-256" }, true, []);

/** One-time setup: new key pair, private key wrapped with the password. */
export async function createKeys(password) {
  const pair = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const pkcs8 = new Uint8Array(await subtle.exportKey("pkcs8", pair.privateKey));
  const pub = new Uint8Array(await subtle.exportKey("raw", pair.publicKey));
  return wrapPrivate(pkcs8, pub, password);
}

async function wrapPrivate(pkcs8, pub, password) {
  const salt = rand(16);
  const iv = rand(12);
  const k = await passwordKey(password, salt, PBKDF2_ITER);
  const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv }, k, pkcs8));
  return {
    v: 1,
    curve: "P-256",
    pub: b64.enc(pub),
    kdf: { name: "PBKDF2", hash: "SHA-256", iter: PBKDF2_ITER, salt: b64.enc(salt) },
    wrapped: { iv: b64.enc(iv), ct: b64.enc(ct) },
  };
}

/** Password → private CryptoKey (non-extractable unless asked). Throws on a wrong password. */
export async function unlock(keys, password, extractable = false) {
  const k = await passwordKey(password, b64.dec(keys.kdf.salt), keys.kdf.iter);
  const pkcs8 = await subtle.decrypt({ name: "AES-GCM", iv: b64.dec(keys.wrapped.iv) }, k, b64.dec(keys.wrapped.ct));
  return subtle.importKey("pkcs8", pkcs8, { name: "ECDH", namedCurve: "P-256" }, extractable, ["deriveBits"]);
}

/** Re-wrap the private key under a new password (needs the old one). */
export async function changePassword(keys, oldPassword, newPassword) {
  const priv = await unlock(keys, oldPassword, true);
  const pkcs8 = new Uint8Array(await subtle.exportKey("pkcs8", priv));
  return wrapPrivate(pkcs8, b64.dec(keys.pub), newPassword);
}

/** Encrypt one batch (any JSON value) for the dashboard's public key → one log line object. */
export async function sealBatch(keys, value) {
  const recipient = await importPublic(b64.dec(keys.pub));
  const eph = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const epk = new Uint8Array(await subtle.exportKey("raw", eph.publicKey));
  const key = await sharedAesKey(eph.privateKey, recipient, epk, "encrypt");
  const iv = rand(12);
  const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(value))));
  return { v: 1, epk: b64.enc(epk), iv: b64.enc(iv), ct: b64.enc(ct) };
}

/** Decrypt one log line object with the unlocked private key. */
export async function openBatch(privateKey, line) {
  const epk = b64.dec(line.epk);
  const pub = await importPublic(epk);
  const key = await sharedAesKey(privateKey, pub, epk, "decrypt");
  const pt = await subtle.decrypt({ name: "AES-GCM", iv: b64.dec(line.iv) }, key, b64.dec(line.ct));
  return JSON.parse(dec.decode(pt));
}
