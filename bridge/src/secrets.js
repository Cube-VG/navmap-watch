const bytes = (text) => new TextEncoder().encode(text);
export const hex = (buffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (text) => Uint8Array.from(text.match(/../g) ?? [], (h) => Number.parseInt(h, 16));

export const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
export const sha256 = async (text) => hex(await crypto.subtle.digest("SHA-256", bytes(text)));

/** Compares two hex digests without telling, by its timing, how much of them matched. */
export function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const aes = (secret) => {
  if (!/^[0-9a-f]{64}$/.test(secret ?? "")) throw new Error("KEY_SECRET must be 64 hex characters");
  return crypto.subtle.importKey("raw", unhex(secret), "AES-GCM", false, ["encrypt", "decrypt"]);
};

/** The user's Google key as it is stored: AES-GCM, with a key only the Worker has. */
export async function seal(secret, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return `${hex(iv)}.${hex(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aes(secret), bytes(text)))}`;
}

export async function open(secret, sealed) {
  const [iv, data] = sealed.split(".").map(unhex);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await aes(secret), data));
}
