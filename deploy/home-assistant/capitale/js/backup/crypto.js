import { validateBackup } from "./backup.js";

const ITERATIONS = 310000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export async function encryptBackup(backup, password) {
  return encryptBackupWithKey(backup, await importBackupKey(password));
}

export async function encryptBackupWithKey(backup, material) {
  validateBackup(backup);
  return encrypt(encoder.encode(JSON.stringify(backup)), material);
}

export async function decryptBackup(envelope, password) {
  const material = await importBackupKey(password);
  return validateBackup(JSON.parse(decoder.decode(await decrypt(envelope, material))));
}

export function importBackupKey(password) {
  if (typeof password !== "string" || password.length < 8) throw new TypeError("La password deve contenere almeno 8 caratteri.");
  const bytes = encoder.encode(password);
  try {
    return crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveKey"]);
  } finally {
    bytes.fill(0);
  }
}

// Il riscontro locale serve soltanto nei browser che non persistono la CryptoKey.
export function createBackupKeyCheck(material) {
  return encrypt(encoder.encode("Capitale"), material);
}

export async function verifyBackupKeyCheck(check, material) {
  return decoder.decode(await decrypt(check, material)) === "Capitale";
}

async function encrypt(plaintext, material) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(material, salt, "encrypt");
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  return { format: "capitale-encrypted-backup", formatVersion: 1, algorithm: "AES-256-GCM", kdf: { name: "PBKDF2", hash: "SHA-256", iterations: ITERATIONS, salt: encode(salt) }, iv: encode(iv), ciphertext: encode(new Uint8Array(ciphertext)) };
}

async function decrypt(envelope, material) {
  if (!envelope || envelope.format !== "capitale-encrypted-backup" || envelope.formatVersion !== 1 || envelope.algorithm !== "AES-256-GCM" || envelope.kdf?.name !== "PBKDF2" || envelope.kdf?.hash !== "SHA-256" || envelope.kdf?.iterations !== ITERATIONS) throw new TypeError("Backup cifrato non supportato.");
  try {
    const key = await deriveKey(material, decode(envelope.kdf.salt), "decrypt");
    return await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(envelope.iv) }, key, decode(envelope.ciphertext));
  } catch (error) {
    if (error instanceof TypeError) throw error;
    throw new Error("Password errata o backup cifrato alterato.");
  }
}

function deriveKey(material, salt, usage) {
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, material, { name: "AES-GCM", length: 256 }, false, [usage]);
}

function encode(bytes) { let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary); }
function decode(value) { if (typeof value !== "string") throw new TypeError("Backup cifrato non valido."); const binary = atob(value); return Uint8Array.from(binary, (character) => character.charCodeAt(0)); }
