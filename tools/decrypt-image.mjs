import { promises as fs } from "node:fs";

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
  console.log("Usage: node tools/decrypt-image.mjs --input <encrypted-file> --output <image> [--key <secret>]");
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
    ["decrypt"],
  );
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
    console.error("Missing decryption key. Provide --key or REFERENCE_IMAGE_SECRET.");
    process.exit(1);
  }

  const bytes = new Uint8Array(await fs.readFile(input));
  const magic = new TextDecoder().decode(bytes.slice(0, 5));
  if (magic !== MAGIC) {
    throw new Error("Invalid encrypted file header");
  }

  const salt = bytes.slice(5, 21);
  const iv = bytes.slice(21, 33);
  const extLength = bytes[33];
  const cipher = bytes.slice(34 + extLength);

  const aesKey = await deriveKey(key, salt);
  const plainBuffer = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv,
    },
    aesKey,
    cipher,
  );

  await fs.writeFile(output, new Uint8Array(plainBuffer));
  console.log(`Decrypted image written to ${output}`);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
