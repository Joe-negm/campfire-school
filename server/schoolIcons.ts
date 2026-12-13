import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export type SchoolIconVariant = '180' | '192' | '512' | 'maskable-512';

interface DecodedRgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePngToRgba(pngBuf: Buffer): DecodedRgbaImage | null {
  if (pngBuf.length < 33 || !pngBuf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return null;
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette: Buffer | null = null;
  let trns: Buffer | null = null;
  const idatChunks: Buffer[] = [];

  while (offset + 12 <= pngBuf.length) {
    const length = pngBuf.readUInt32BE(offset);
    const type = pngBuf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > pngBuf.length) break;
    const chunkData = pngBuf.subarray(dataStart, dataEnd);

    if (type === 'IHDR' && length >= 13) {
      width = chunkData.readUInt32BE(0);
      height = chunkData.readUInt32BE(4);
      bitDepth = chunkData[8];
      colorType = chunkData[9];
      interlace = chunkData[12];
    } else if (type === 'PLTE') {
      palette = Buffer.from(chunkData);
    } else if (type === 'tRNS') {
      trns = Buffer.from(chunkData);
    } else if (type === 'IDAT') {
      idatChunks.push(chunkData);
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4;
  }

  if (
    width <= 0 ||
    height <= 0 ||
    width > 4096 ||
    height > 4096 ||
    interlace !== 0 ||
    (bitDepth !== 8 && bitDepth !== 16) ||
    idatChunks.length === 0
  ) {
    return null;
  }

  let channels = 0;
  if (colorType === 0) channels = 1;
  else if (colorType === 2) channels = 3;
  else if (colorType === 3) channels = 1;
  else if (colorType === 4) channels = 2;
  else if (colorType === 6) channels = 4;
  else return null;

  const bytesPerSample = bitDepth === 16 ? 2 : 1;
  const bpp = channels * bytesPerSample;
  const stride = width * bpp;

  let inflated: Buffer;
  try {
    inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  } catch {
    return null;
  }

  const expectedLen = height * (1 + stride);
  if (inflated.length < expectedLen) {
    return null;
  }

  const raw = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + stride);
    const filterType = inflated[rowStart];
    const outRow = y * stride;
    const prevRow = (y - 1) * stride;

    for (let x = 0; x < stride; x++) {
      const filt = inflated[rowStart + 1 + x];
      const left = x >= bpp ? raw[outRow + x - bpp] : 0;
      const up = y > 0 ? raw[prevRow + x] : 0;
      const upLeft = y > 0 && x >= bpp ? raw[prevRow + x - bpp] : 0;

      let recon = filt;
      if (filterType === 1) recon = (filt + left) & 0xff;
      else if (filterType === 2) recon = (filt + up) & 0xff;
      else if (filterType === 3) recon = (filt + ((left + up) >> 1)) & 0xff;
      else if (filterType === 4) recon = (filt + paethPredictor(left, up, upLeft)) & 0xff;
      else if (filterType !== 0) return null;

      raw[outRow + x] = recon;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const srcIdx = i * bpp;
    const dstIdx = i * 4;
    if (colorType === 6) {
      rgba[dstIdx] = raw[srcIdx];
      rgba[dstIdx + 1] = raw[srcIdx + bytesPerSample];
      rgba[dstIdx + 2] = raw[srcIdx + bytesPerSample * 2];
      rgba[dstIdx + 3] = raw[srcIdx + bytesPerSample * 3];
    } else if (colorType === 2) {
      const r = raw[srcIdx];
      const g = raw[srcIdx + bytesPerSample];
      const b = raw[srcIdx + bytesPerSample * 2];
      const isTransparent =
        trns &&
        trns.length >= 6 &&
        r === trns[1] &&
        g === trns[3] &&
        b === trns[5];
      rgba[dstIdx] = r;
      rgba[dstIdx + 1] = g;
      rgba[dstIdx + 2] = b;
      rgba[dstIdx + 3] = isTransparent ? 0 : 255;
    } else if (colorType === 3) {
      const idx = raw[srcIdx];
      if (palette && idx * 3 + 2 < palette.length) {
        rgba[dstIdx] = palette[idx * 3];
        rgba[dstIdx + 1] = palette[idx * 3 + 1];
        rgba[dstIdx + 2] = palette[idx * 3 + 2];
        rgba[dstIdx + 3] = trns && idx < trns.length ? trns[idx] : 255;
      } else {
        rgba[dstIdx + 3] = 0;
      }
    } else if (colorType === 4) {
      const gray = raw[srcIdx];
      rgba[dstIdx] = gray;
      rgba[dstIdx + 1] = gray;
      rgba[dstIdx + 2] = gray;
      rgba[dstIdx + 3] = raw[srcIdx + bytesPerSample];
    } else if (colorType === 0) {
      const gray = raw[srcIdx];
      rgba[dstIdx] = gray;
      rgba[dstIdx + 1] = gray;
      rgba[dstIdx + 2] = gray;
      rgba[dstIdx + 3] = 255;
    }
  }

  return { width, height, data: rgba };
}

export function encodeRgbaToPng(image: DecodedRgbaImage): Buffer {
  const { width, height, data } = image;
  const stride = width * 4;
  const raw = Buffer.alloc(height * (1 + stride));

  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + stride);
    raw[rowStart] = 0;
    const srcStart = y * stride;
    raw.set(data.subarray(srcStart, srcStart + stride), rowStart + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function paintGradientBackground(
  canvas: Uint8Array,
  size: number,
  topLeft: [number, number, number],
  bottomRight: [number, number, number],
): void {
  for (let y = 0; y < size; y++) {
    const ty = y / Math.max(1, size - 1);
    for (let x = 0; x < size; x++) {
      const tx = x / Math.max(1, size - 1);
      const t = (tx + ty) * 0.5;
      const idx = (y * size + x) * 4;
      canvas[idx] = Math.round(topLeft[0] + (bottomRight[0] - topLeft[0]) * t);
      canvas[idx + 1] = Math.round(topLeft[1] + (bottomRight[1] - topLeft[1]) * t);
      canvas[idx + 2] = Math.round(topLeft[2] + (bottomRight[2] - topLeft[2]) * t);
      canvas[idx + 3] = 255;
    }
  }
}

function fillRoundedCard(
  canvas: Uint8Array,
  size: number,
  inset: number,
  radius: number,
  fill: [number, number, number, number],
  border?: [number, number, number, number],
): void {
  const minX = inset;
  const minY = inset;
  const maxX = size - 1 - inset;
  const maxY = size - 1 - inset;

  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    if (y < 0 || y >= size) continue;
    for (let x = Math.floor(minX); x <= Math.ceil(maxX); x++) {
      if (x < 0 || x >= size) continue;
      const cx = Math.max(minX + radius, Math.min(maxX - radius, x));
      const cy = Math.max(minY + radius, Math.min(maxY - radius, y));
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > radius + 0.5) continue;

      const isBorder = border && dist >= radius - 2.2;
      const src = isBorder ? border : fill;
      const alpha = (src[3] / 255) * (dist > radius - 0.5 ? Math.max(0, radius + 0.5 - dist) : 1);
      if (alpha <= 0) continue;

      const idx = (y * size + x) * 4;
      const inv = 1 - alpha;
      canvas[idx] = Math.round(src[0] * alpha + canvas[idx] * inv);
      canvas[idx + 1] = Math.round(src[1] * alpha + canvas[idx + 1] * inv);
      canvas[idx + 2] = Math.round(src[2] * alpha + canvas[idx + 2] * inv);
      canvas[idx + 3] = 255;
    }
  }
}

function sampleRgbaBilinear(img: DecodedRgbaImage, sx: number, sy: number): [number, number, number, number] {
  const x0 = Math.max(0, Math.min(img.width - 1, Math.floor(sx)));
  const y0 = Math.max(0, Math.min(img.height - 1, Math.floor(sy)));
  const x1 = Math.min(img.width - 1, x0 + 1);
  const y1 = Math.min(img.height - 1, y0 + 1);
  const fx = sx - x0;
  const fy = sy - y0;

  const i00 = (y0 * img.width + x0) * 4;
  const i10 = (y0 * img.width + x1) * 4;
  const i01 = (y1 * img.width + x0) * 4;
  const i11 = (y1 * img.width + x1) * 4;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  return [
    img.data[i00] * w00 + img.data[i10] * w10 + img.data[i01] * w01 + img.data[i11] * w11,
    img.data[i00 + 1] * w00 + img.data[i10 + 1] * w10 + img.data[i01 + 1] * w01 + img.data[i11 + 1] * w11,
    img.data[i00 + 2] * w00 + img.data[i10 + 2] * w10 + img.data[i01 + 2] * w01 + img.data[i11 + 2] * w11,
    img.data[i00 + 3] * w00 + img.data[i10 + 3] * w10 + img.data[i01 + 3] * w01 + img.data[i11 + 3] * w11,
  ];
}

function compositeLogoIntoCanvas(
  canvas: Uint8Array,
  size: number,
  logo: DecodedRgbaImage,
  boxInset: number,
): void {
  const avail = size - boxInset * 2;
  if (avail <= 0) return;

  const scale = Math.min(avail / logo.width, avail / logo.height);
  const drawW = Math.max(1, Math.round(logo.width * scale));
  const drawH = Math.max(1, Math.round(logo.height * scale));
  const startX = Math.floor((size - drawW) / 2);
  const startY = Math.floor((size - drawH) / 2);

  for (let dy = 0; dy < drawH; dy++) {
    const py = startY + dy;
    if (py < 0 || py >= size) continue;
    const sy = ((dy + 0.5) / drawH) * logo.height - 0.5;
    for (let dx = 0; dx < drawW; dx++) {
      const px = startX + dx;
      if (px < 0 || px >= size) continue;
      const sx = ((dx + 0.5) / drawW) * logo.width - 0.5;
      const [sr, sg, sb, sa] = sampleRgbaBilinear(logo, sx, sy);
      if (sa <= 0.5) continue;
      const alpha = sa / 255;
      const inv = 1 - alpha;
      const idx = (py * size + px) * 4;
      canvas[idx] = Math.round(sr * alpha + canvas[idx] * inv);
      canvas[idx + 1] = Math.round(sg * alpha + canvas[idx + 1] * inv);
      canvas[idx + 2] = Math.round(sb * alpha + canvas[idx + 2] * inv);
      canvas[idx + 3] = 255;
    }
  }
}

function parseHexRgb(hex: string | null | undefined, fallback: [number, number, number]): [number, number, number] {
  if (!hex) return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

const BITMAP_FONT_5X7: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
};

const SCHOOL_CREST_7X7: string[] = [
  '0001000',
  '0011100',
  '0111110',
  '1111111',
  '0101010',
  '0101010',
  '1111111',
];

function extractSchoolMonogram(schoolName: string): string {
  const words = schoolName
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`;
  }
  if (words.length === 1) {
    return words[0].slice(0, 2);
  }
  return '';
}

function drawBitmapGlyph(
  canvas: Uint8Array,
  size: number,
  grid: string[],
  startX: number,
  startY: number,
  cellSize: number,
  color: [number, number, number],
): void {
  for (let row = 0; row < grid.length; row++) {
    const line = grid[row];
    for (let col = 0; col < line.length; col++) {
      if (line[col] !== '1') continue;
      const px0 = startX + col * cellSize;
      const py0 = startY + row * cellSize;
      for (let dy = 0; dy < cellSize; dy++) {
        const py = py0 + dy;
        if (py < 0 || py >= size) continue;
        for (let dx = 0; dx < cellSize; dx++) {
          const px = px0 + dx;
          if (px < 0 || px >= size) continue;
          const idx = (py * size + px) * 4;
          canvas[idx] = color[0];
          canvas[idx + 1] = color[1];
          canvas[idx + 2] = color[2];
          canvas[idx + 3] = 255;
        }
      }
    }
  }
}

export function buildSchoolPwaIconPng(opts: {
  logoBuffer?: Buffer | null;
  fallbackPublicDir?: string;
  variant: SchoolIconVariant;
  schoolName?: string;
  themePrimary?: string | null;
  themeSecondary?: string | null;
}): Buffer | null {
  const targetSize =
    opts.variant === '180' ? 180 : opts.variant === '192' ? 192 : 512;
  const isMaskable = opts.variant === 'maskable-512';
  const primaryRgb = parseHexRgb(opts.themePrimary, [15, 41, 66]);
  const secondaryRgb = parseHexRgb(opts.themeSecondary, [13, 148, 136]);

  const decodedLogo = opts.logoBuffer ? decodePngToRgba(opts.logoBuffer) : null;

  if (decodedLogo) {
    const canvas = new Uint8Array(targetSize * targetSize * 4);
    if (isMaskable) {
      // Full-bleed school gradient with inner white badge inside 80% safe zone
      paintGradientBackground(canvas, targetSize, primaryRgb, secondaryRgb);
      const cardInset = Math.round(targetSize * 0.14);
      fillRoundedCard(
        canvas,
        targetSize,
        cardInset,
        Math.round(targetSize * 0.14),
        [255, 255, 255, 255],
        [204, 251, 241, 255],
      );
      compositeLogoIntoCanvas(
        canvas,
        targetSize,
        decodedLogo,
        Math.round(targetSize * 0.2),
      );
    } else {
      // Crisp white app icon surface with subtle border and comfortable padding
      canvas.fill(255);
      fillRoundedCard(
        canvas,
        targetSize,
        Math.round(targetSize * 0.03),
        Math.round(targetSize * 0.18),
        [255, 255, 255, 255],
        [226, 232, 240, 255],
      );
      compositeLogoIntoCanvas(
        canvas,
        targetSize,
        decodedLogo,
        Math.round(targetSize * 0.11),
      );
    }
    return encodeRgbaToPng({ width: targetSize, height: targetSize, data: canvas });
  }

  // When a school has no uploaded logo yet, render a custom school-branded monogram/crest badge (never Campfire's logo)
  if (opts.schoolName && opts.schoolName.trim()) {
    const canvas = new Uint8Array(targetSize * targetSize * 4);
    paintGradientBackground(canvas, targetSize, primaryRgb, secondaryRgb);
    const cardInset = Math.round(targetSize * (isMaskable ? 0.16 : 0.11));
    fillRoundedCard(
      canvas,
      targetSize,
      cardInset,
      Math.round(targetSize * 0.16),
      [255, 255, 255, 248],
      [226, 232, 240, 255],
    );
    const monogram = extractSchoolMonogram(opts.schoolName);
    const glyphs = monogram
      .split('')
      .map((ch) => BITMAP_FONT_5X7[ch])
      .filter((g): g is string[] => Boolean(g));
    if (glyphs.length > 0) {
      const gapCols = glyphs.length > 1 ? 2 : 0;
      const totalCols = glyphs.length * 5 + gapCols;
      const cellSize = Math.max(4, Math.floor((targetSize * (isMaskable ? 0.42 : 0.5)) / Math.max(totalCols, 7)));
      const totalW = totalCols * cellSize;
      const totalH = 7 * cellSize;
      const startX = Math.floor((targetSize - totalW) / 2);
      const startY = Math.floor((targetSize - totalH) / 2);
      glyphs.forEach((glyph, idx) => {
        drawBitmapGlyph(
          canvas,
          targetSize,
          glyph,
          startX + idx * (5 + gapCols) * cellSize,
          startY,
          cellSize,
          primaryRgb,
        );
      });
    } else {
      const cellSize = Math.max(5, Math.floor((targetSize * (isMaskable ? 0.42 : 0.5)) / 7));
      const totalW = 7 * cellSize;
      const startX = Math.floor((targetSize - totalW) / 2);
      const startY = Math.floor((targetSize - totalW) / 2);
      drawBitmapGlyph(canvas, targetSize, SCHOOL_CREST_7X7, startX, startY, cellSize, primaryRgb);
    }
    return encodeRgbaToPng({ width: targetSize, height: targetSize, data: canvas });
  }

  // Platform-level fallback when no school context exists
  if (opts.fallbackPublicDir) {
    const fallbackName =
      opts.variant === '180'
        ? 'apple-touch-icon.png'
        : opts.variant === '192'
          ? 'pwa-192x192.png'
          : opts.variant === 'maskable-512'
            ? 'pwa-maskable-512x512.png'
            : 'pwa-512x512.png';
    const fallbackPath = path.resolve(opts.fallbackPublicDir, fallbackName);
    if (fallbackPath.startsWith(path.resolve(opts.fallbackPublicDir) + path.sep) && fs.existsSync(fallbackPath)) {
      return fs.readFileSync(fallbackPath);
    }
  }

  // Last-resort geometric badge
  const canvas = new Uint8Array(targetSize * targetSize * 4);
  paintGradientBackground(canvas, targetSize, primaryRgb, secondaryRgb);
  return encodeRgbaToPng({ width: targetSize, height: targetSize, data: canvas });
}
