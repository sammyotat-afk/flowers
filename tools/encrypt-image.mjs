import { promises as fs } from "node:fs";
import { randomBytes } from "node:crypto";

const MAGIC = "ENCV1";
const ITERATIONS = 120000;

function getArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) {
    return null;
  }
  return process.argv[idx + 1];
}

function usage() {
  console.log("Usage: node tools/encrypt-image.mjs --input <image> --output <encrypted-file> [--key <secret>]");
}

async function deriveKey(secret, salt) {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "PBKDF2" },
    false,
    ["deriveKey"],
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations: ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
}

function inferExt(path) {
  const dot = path.lastIndexOf(".");
  if (dot === -1) return "jpg";
  return path.slice(dot + 1).toLowerCase();
}

async function main() {
  const input = getArg("--input");
  const output = getArg("--output");
  const key = getArg("--key") || process.env.REFERENCE_IMAGE_SECRET;

  if (!input || !output) {
    usage();
    process.exit(1);
  }

  if (!key) {
    console.error("Missing encryption key. Provide --key or REFERENCE_IMAGE_SECRET.");
    process.exit(1);
  }

  const plain = new Uint8Array(await fs.readFile(input));
  const extension = inferExt(input);
  const extBytes = new TextEncoder().encode(extension);
  if (extBytes.length > 255) {
    throw new Error("File extension is too long");
  }

  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const aesKey = await deriveKey(key, salt);

  const cipherBuffer = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
    },
    aesKey,
    plain,
  );

  const cipher = new Uint8Array(cipherBuffer);
  const header = new Uint8Array(34 + extBytes.length);
  header.set(new TextEncoder().encode(MAGIC), 0);
  header.set(salt, 5);
  header.set(iv, 21);
  header[33] = extBytes.length;
  header.set(extBytes, 34);

  const out = new Uint8Array(header.length + cipher.length);
  out.set(header, 0);
  out.set(cipher, header.length);

  await fs.writeFile(output, out);
  console.log(`Encrypted image written to ${output}`);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
