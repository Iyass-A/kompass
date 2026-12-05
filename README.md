# Kompass

A small personal dashboard for food, sleep, weight and training, built for a phone.

All personal data in this repository is end-to-end encrypted. `data/log.jsonl` holds encrypted batches
(ephemeral ECDH P-256 + HKDF-SHA-256 + AES-256-GCM). The private key in `data/keys.json` is itself
encrypted with a password (PBKDF2-SHA-256, 600 000 iterations). The page decrypts everything in the
browser, so nothing readable ever leaves the device.

No build step, no third-party scripts. Font: Readex Pro (SIL Open Font License).
