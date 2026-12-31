/**
 * Pure TypeScript ISO/IEC 18004 QR Code Encoder (Byte Mode, Error Correction Level M, Versions 1..14)
 * + Saudi ZATCA Phase 1 E-Invoicing TLV Base64 Encoder.
 * Zero external runtime dependencies or third-party QR image APIs.
 */

export interface ZatcaTlvParams {
  sellerName: string;
  vatNumber: string;
  timestamp: string;
  totalWithVat: string | number;
  vatAmount: string | number;
}

function toBase64Bytes(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function encodeTlvField(tag: number, value: string): Uint8Array {
  const enc = new TextEncoder();
  const valBytes = enc.encode(value);
  const len = valBytes.length;
  // Standard ZATCA TLV uses 1-byte length up to 255 bytes
  if (len <= 255) {
    const out = new Uint8Array(2 + len);
    out[0] = tag & 0xff;
    out[1] = len & 0xff;
    out.set(valBytes, 2);
    return out;
  }
  const truncated = valBytes.slice(0, 255);
  const out = new Uint8Array(2 + truncated.length);
  out[0] = tag & 0xff;
  out[1] = truncated.length;
  out.set(truncated, 2);
  return out;
}

/**
 * Generates standard Saudi ZATCA Phase 1 TLV Base64 payload:
 * Tag 1: Seller Name
 * Tag 2: VAT Registration Number
 * Tag 3: ISO 8601 Timestamp
 * Tag 4: Invoice Total (with VAT)
 * Tag 5: VAT Total
 */
export function buildZatcaTlvBase64(params: ZatcaTlvParams): string {
  const seller = (params.sellerName || "WASIT AL TAOUN for Recruitment").trim();
  const vatNo = (params.vatNumber || "300000000000003").trim();
  let isoTs = params.timestamp;
  const parsedDate = new Date(params.timestamp);
  if (!Number.isNaN(parsedDate.getTime())) {
    isoTs = parsedDate.toISOString();
  }
  const totalStr = Number(params.totalWithVat || 0).toFixed(2);
  const vatStr = Number(params.vatAmount || 0).toFixed(2);

  const chunks = [
    encodeTlvField(1, seller),
    encodeTlvField(2, vatNo),
    encodeTlvField(3, isoTs),
    encodeTlvField(4, totalStr),
    encodeTlvField(5, vatStr),
  ];

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return toBase64Bytes(merged);
}

// ---------------------------------------------------------------------------
// GF(256) Arithmetic & Reed-Solomon Error Correction (Primitive poly 0x11d)
// ---------------------------------------------------------------------------
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecCount: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < ecCount; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const buf = new Uint8Array(data.length + ecCount);
  buf.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const factor = buf[i];
    if (factor !== 0) {
      for (let j = 0; j < gen.length; j++) {
        buf[i + j] ^= gfMul(gen[j], factor);
      }
    }
  }
  return buf.slice(data.length);
}

// ISO/IEC 18004 Error Correction Level M parameters (Versions 1..14)
interface VersionSpec {
  version: number;
  totalCodewords: number;
  dataCodewords: number;
  ecPerBlock: number;
  g1Blocks: number;
  g1Data: number;
  g2Blocks: number;
  g2Data: number;
  byteCap: number;
  alignment: number[];
}

const VERSION_SPECS_M: VersionSpec[] = [
  { version: 1, totalCodewords: 26, dataCodewords: 16, ecPerBlock: 10, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0, byteCap: 14, alignment: [] },
  { version: 2, totalCodewords: 44, dataCodewords: 28, ecPerBlock: 16, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0, byteCap: 26, alignment: [6, 18] },
  { version: 3, totalCodewords: 70, dataCodewords: 44, ecPerBlock: 26, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0, byteCap: 42, alignment: [6, 22] },
  { version: 4, totalCodewords: 100, dataCodewords: 64, ecPerBlock: 18, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0, byteCap: 62, alignment: [6, 26] },
  { version: 5, totalCodewords: 134, dataCodewords: 86, ecPerBlock: 24, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0, byteCap: 84, alignment: [6, 30] },
  { version: 6, totalCodewords: 172, dataCodewords: 108, ecPerBlock: 16, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0, byteCap: 106, alignment: [6, 34] },
  { version: 7, totalCodewords: 196, dataCodewords: 124, ecPerBlock: 18, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0, byteCap: 122, alignment: [6, 22, 38] },
  { version: 8, totalCodewords: 242, dataCodewords: 154, ecPerBlock: 22, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39, byteCap: 152, alignment: [6, 24, 42] },
  { version: 9, totalCodewords: 292, dataCodewords: 182, ecPerBlock: 22, g1Blocks: 3, g1Data: 36, g2Blocks: 2, g2Data: 37, byteCap: 180, alignment: [6, 26, 46] },
  { version: 10, totalCodewords: 346, dataCodewords: 216, ecPerBlock: 26, g1Blocks: 4, g1Data: 43, g2Blocks: 1, g2Data: 44, byteCap: 213, alignment: [6, 28, 50] },
  { version: 11, totalCodewords: 404, dataCodewords: 254, ecPerBlock: 30, g1Blocks: 1, g1Data: 50, g2Blocks: 4, g2Data: 51, byteCap: 251, alignment: [6, 30, 54] },
  { version: 12, totalCodewords: 466, dataCodewords: 290, ecPerBlock: 22, g1Blocks: 6, g1Data: 36, g2Blocks: 2, g2Data: 37, byteCap: 287, alignment: [6, 32, 58] },
  { version: 13, totalCodewords: 532, dataCodewords: 334, ecPerBlock: 22, g1Blocks: 8, g1Data: 37, g2Blocks: 1, g2Data: 38, byteCap: 331, alignment: [6, 34, 62] },
  { version: 14, totalCodewords: 581, dataCodewords: 365, ecPerBlock: 24, g1Blocks: 4, g1Data: 40, g2Blocks: 5, g2Data: 41, byteCap: 362, alignment: [6, 26, 46, 66] },
];

// BCH(15, 5) Format Strings for EC Level M (indicator bits 00) XOR 0x5412, indexed by mask 0..7
const FORMAT_INFO_M = [
  0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0,
];

// BCH(18, 6) Version Info bits for Versions 7..14
const VERSION_INFO_BITS: Record<number, number> = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
  11: 0x0bbf6,
  12: 0x0c762,
  13: 0x0d847,
  14: 0x0e60d,
};

function encodeByteCodewords(rawBytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode: Byte (0100)
  pushBits(0b0100, 4);
  // Character count indicator: 8 bits for V1..9, 16 bits for V10..14
  pushBits(rawBytes.length, spec.version >= 10 ? 16 : 8);

  for (let i = 0; i < rawBytes.length; i++) {
    pushBits(rawBytes[i], 8);
  }

  const maxDataBits = spec.dataCodewords * 8;
  const termLen = Math.min(4, maxDataBits - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);

  while (bits.length % 8 !== 0) bits.push(0);

  const bytes = new Uint8Array(spec.dataCodewords);
  for (let i = 0; i < bits.length / 8; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) {
      b = (b << 1) | bits[i * 8 + j];
    }
    bytes[i] = b;
  }

  let idx = bits.length / 8;
  let padSwitch = true;
  while (idx < spec.dataCodewords) {
    bytes[idx++] = padSwitch ? 0xec : 0x11;
    padSwitch = !padSwitch;
  }

  // Split into RS blocks & interleave
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let cursor = 0;

  for (let i = 0; i < spec.g1Blocks; i++) {
    const block = bytes.slice(cursor, cursor + spec.g1Data);
    cursor += spec.g1Data;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, spec.ecPerBlock));
  }
  for (let i = 0; i < spec.g2Blocks; i++) {
    const block = bytes.slice(cursor, cursor + spec.g2Data);
    cursor += spec.g2Data;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, spec.ecPerBlock));
  }

  const interleaved = new Uint8Array(spec.totalCodewords);
  let outPos = 0;
  const maxBlockData = Math.max(spec.g1Data, spec.g2Data);
  for (let col = 0; col < maxBlockData; col++) {
    for (const blk of dataBlocks) {
      if (col < blk.length) interleaved[outPos++] = blk[col];
    }
  }
  for (let col = 0; col < spec.ecPerBlock; col++) {
    for (const ec of ecBlocks) {
      interleaved[outPos++] = ec[col];
    }
  }
  return interleaved;
}

function evaluateMaskPenalty(grid: boolean[][]): number {
  const n = grid.length;
  let penalty = 0;

  // Rule 1: 5+ consecutive same-color modules in row/col
  for (let r = 0; r < n; r++) {
    let runLen = 1;
    for (let c = 1; c < n; c++) {
      if (grid[r][c] === grid[r][c - 1]) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c++) {
    let runLen = 1;
    for (let r = 1; r < n; r++) {
      if (grid[r][c] === grid[r - 1][c]) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 3: Finder-like 1:1:3:1:1 patterns
  const matchPattern = (arr: boolean[], start: number) =>
    arr[start] &&
    !arr[start + 1] &&
    arr[start + 2] &&
    arr[start + 3] &&
    arr[start + 4] &&
    !arr[start + 5] &&
    arr[start + 6];

  for (let r = 0; r < n; r++) {
    for (let c = 0; c <= n - 11; c++) {
      if (
        (matchPattern(grid[r], c) && !grid[r][c + 7] && !grid[r][c + 8] && !grid[r][c + 9] && !grid[r][c + 10]) ||
        (!grid[r][c] && !grid[r][c + 1] && !grid[r][c + 2] && !grid[r][c + 3] && matchPattern(grid[r], c + 4))
      ) {
        penalty += 40;
      }
    }
  }
  for (let c = 0; c < n; c++) {
    const colArr = grid.map((row) => row[c]);
    for (let r = 0; r <= n - 11; r++) {
      if (
        (matchPattern(colArr, r) && !colArr[r + 7] && !colArr[r + 8] && !colArr[r + 9] && !colArr[r + 10]) ||
        (!colArr[r] && !colArr[r + 1] && !colArr[r + 2] && !colArr[r + 3] && matchPattern(colArr, r + 4))
      ) {
        penalty += 40;
      }
    }
  }

  // Rule 4: Dark ratio deviation from 50%
  let dark = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (grid[r][c]) dark++;
    }
  }
  const pct = (dark * 100) / (n * n);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

export function generateQrMatrix(payload: string): boolean[][] {
  const enc = new TextEncoder();
  let rawBytes = enc.encode(payload || "WASIT");
  // Cap to Version 14-M max byte capacity (362 bytes) if an exceptionally long string is passed
  if (rawBytes.length > 362) {
    rawBytes = rawBytes.slice(0, 362);
  }

  const spec =
    VERSION_SPECS_M.find((v) => rawBytes.length <= v.byteCap) ||
    VERSION_SPECS_M[VERSION_SPECS_M.length - 1];

  const size = spec.version * 4 + 17;
  const baseModules: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const isFunc: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const setFunc = (r: number, c: number, val: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      baseModules[r][c] = val;
      isFunc[r][c] = true;
    }
  };

  // Place Finder Patterns (7x7) + 1px white separators
  const drawFinder = (topR: number, leftC: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr;
        const c = leftC + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const in7 = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        if (!in7) {
          setFunc(r, c, false);
        } else {
          const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const center = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunc(r, c, border || center);
        }
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment Patterns (5x5)
  const coords = spec.alignment;
  for (const ar of coords) {
    for (const ac of coords) {
      // Skip if overlapping any finder pattern
      if (isFunc[ar][ac]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const border = Math.abs(dr) === 2 || Math.abs(dc) === 2;
          const center = dr === 0 && dc === 0;
          setFunc(ar + dr, ac + dc, border || center);
        }
      }
    }
  }

  // Timing Patterns (row 6 and col 6)
  for (let i = 8; i < size - 8; i++) {
    if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
    if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
  }

  // Dark Module
  setFunc(4 * spec.version + 9, 8, true);

  // Reserve Format Info slots
  for (let i = 0; i <= 8; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = size - 8; i < size; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }

  // Reserve & write Version Info slots (Version >= 7)
  if (spec.version >= 7) {
    const verBits = VERSION_INFO_BITS[spec.version] ?? 0;
    for (let i = 0; i < 18; i++) {
      const bit = ((verBits >>> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFunc(r, c, bit);
      setFunc(c, r, bit);
    }
  }

  // Place data & EC codewords in zigzag pattern
  const codewords = encodeByteCodewords(rawBytes, spec);
  const totalBits = codewords.length * 8;
  let bitIndex = 0;
  let upward = true;

  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5; // Skip vertical timing column
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = rightCol - dx;
        if (!isFunc[r][c]) {
          let bit = false;
          if (bitIndex < totalBits) {
            const byteIdx = bitIndex >>> 3;
            const shift = 7 - (bitIndex & 7);
            bit = ((codewords[byteIdx] >>> shift) & 1) === 1;
            bitIndex++;
          }
          baseModules[r][c] = bit;
        }
      }
    }
    upward = !upward;
  }

  // Apply and score all 8 masks, choose the best
  let bestMask = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestGrid = baseModules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseModules.map((row, r) =>
      row.map((val, c) => (isFunc[r][c] ? val : val !== maskCondition(mask, r, c)))
    );

    // Stamp 15-bit format info for this mask
    const fmt = FORMAT_INFO_M[mask];
    for (let i = 0; i < 15; i++) {
      const bit = ((fmt >>> i) & 1) === 1;
      // Copy 1 (top-left)
      if (i < 6) candidate[8][i] = bit;
      else if (i < 8) candidate[8][i + 1] = bit;
      else candidate[14 - i][8] = bit;

      // Copy 2 (top-right / bottom-left)
      if (i < 8) candidate[size - 1 - i][8] = bit;
      else candidate[8][size - 15 + i] = bit;
    }

    const score = evaluateMaskPenalty(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestGrid = candidate;
    }
  }

  void bestMask;
  return bestGrid;
}

/**
 * Renders a genuine scannable SVG QR Code with a strict 4-module quiet zone.
 */
export function renderQrSvg(payload: string, opts?: { sizePx?: number; darkColor?: string }): string {
  const matrix = generateQrMatrix(payload);
  const modules = matrix.length;
  const quiet = 4;
  const totalUnits = modules + quiet * 2;
  const sizePx = opts?.sizePx ?? 96;
  const darkColor = opts?.darkColor ?? "#0F172A";

  // Build compact horizontal run-length paths for sharp rendering and small SVG byte size
  const pathParts: string[] = [];
  for (let r = 0; r < modules; r++) {
    let runStart = -1;
    for (let c = 0; c <= modules; c++) {
      const isDark = c < modules ? matrix[r][c] : false;
      if (isDark && runStart === -1) {
        runStart = c;
      } else if (!isDark && runStart !== -1) {
        const len = c - runStart;
        pathParts.push(`M${runStart + quiet},${r + quiet}h${len}v1h-${len}z`);
        runStart = -1;
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${totalUnits} ${totalUnits}" shape-rendering="crispEdges" role="img" aria-label="Scannable QR Code"><rect width="${totalUnits}" height="${totalUnits}" fill="#FFFFFF"/><path d="${pathParts.join("")}" fill="${darkColor}"/></svg>`;
}
