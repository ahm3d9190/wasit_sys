import crypto from "crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/**
 * Generates a cryptographically strong Base32 secret compatible with
 * Google Authenticator, Authy, 1Password, and standard RFC 6238 TOTP apps.
 */
export function generateTotpBase32Secret(byteLength = 20): string {
  const bytes = crypto.randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = "";

  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/**
 * Computes a 6-digit RFC 6238 HMAC-SHA1 TOTP code for a given time counter step.
 */
export function generateTotpAtCounter(secretBase32: string, counter: number, digits = 6): string {
  const key = decodeBase32(secretBase32);
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % Math.pow(10, digits);
  return otp.toString().padStart(digits, "0");
}

/**
 * Constant-time RFC 6238 TOTP verification with +/- `window` 30-second drift tolerance.
 */
export function verifyTotpCode(
  secretBase32: string,
  rawCode: string,
  options?: { stepSeconds?: number; window?: number; nowMs?: number }
): boolean {
  const normalized = String(rawCode || "").replace(/\s|-/g, "");
  if (!/^\d{6}$/.test(normalized)) return false;
  if (!secretBase32 || secretBase32.trim().length < 16) return false;

  const stepSeconds = options?.stepSeconds ?? 30;
  const window = options?.window ?? 1;
  const nowMs = options?.nowMs ?? Date.now();
  const currentStep = Math.floor(nowMs / 1000 / stepSeconds);

  const providedBuf = Buffer.from(normalized, "utf8");
  let matched = false;

  for (let delta = -window; delta <= window; delta++) {
    const candidate = generateTotpAtCounter(secretBase32, currentStep + delta, 6);
    const candidateBuf = Buffer.from(candidate, "utf8");
    if (
      candidateBuf.length === providedBuf.length &&
      crypto.timingSafeEqual(candidateBuf, providedBuf)
    ) {
      matched = true;
    }
  }

  return matched;
}

/**
 * Builds standard otpauth:// URI for Google Authenticator / Authy QR code scanning.
 */
export function buildTotpOtpAuthUri(params: {
  accountEmail: string;
  secretBase32: string;
  issuer?: string;
}): string {
  const issuer = (params.issuer || "WASIT DevConsole").trim() || "WASIT DevConsole";
  const accountEmail = (params.accountEmail || "developer@wasit.local").trim();
  const secretBase32 = params.secretBase32.toUpperCase().replace(/[^A-Z2-7]/g, "");
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountEmail)}`;
  const query = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  })
    .toString()
    .replace(/\+/g, "%20");
  return `otpauth://totp/${label}?${query}`;
}

/**
 * Generates a high-entropy human-copyable vault/master recovery key (e.g., WASIT-VLT-XXXX-XXXX-XXXX-XXXX).
 */
export function generateFormattedVaultKey(prefix: "WASIT-VLT" | "WASIT-MREC"): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const groups: string[] = [];
  for (let g = 0; g < 4; g++) {
    let segment = "";
    const rand = crypto.randomBytes(5);
    for (let i = 0; i < 5; i++) {
      segment += alphabet[rand[i] % alphabet.length];
    }
    groups.push(segment);
  }
  return `${prefix}-${groups.join("-")}`;
}

/**
 * Generates a strong temporary password guaranteed to satisfy WASIT password policy.
 */
export function generateStrongTemporaryPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnpqrstuvwxyz";
  const digits = "23456789";
  const symbols = "@#$%&*!";
  const all = upper + lower + digits + symbols;
  const chars = [
    upper[crypto.randomInt(upper.length)],
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];
  for (let i = 0; i < 6; i++) {
    chars.push(all[crypto.randomInt(all.length)]);
  }
  // Fisher-Yates shuffle using crypto.randomInt
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
