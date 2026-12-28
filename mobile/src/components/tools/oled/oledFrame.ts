// =====================================================================
// oledFrame.ts — pure 1-bit 128x64 OLED frame buffer that draws exactly
// like U8g2 2.36.19 (SH1106 128x64, transparent font mode, baseline).
//
// The glyph bitmaps/metrics come from oledFonts.ts (extracted from the
// U8g2 font data the firmware uses). The decode/draw rules follow
// csrc/u8g2_font.c: glyph top-left = (cursor + xOff, baseline - h - yOff),
// advance = delta x, and getStrWidth() uses the balanced-width formula
// (U8G2_BALANCED_STR_WIDTH_CALCULATION is on by default in U8g2 2.36.19).
// =====================================================================
import { OLED_FONTS, type OledFontData } from "./oledFonts";

export const OLED_W = 128;
export const OLED_H = 64;

export type OledRun = { x: number; y: number; w: number };

export class OledFrame {
  /** 64 rows x 128 columns; 1 = lit pixel. */
  readonly fb: Uint8Array = new Uint8Array(OLED_W * OLED_H);
  drawColor = 1;
  font: OledFontData = OLED_FONTS["5x8_tr"]!;

  clear(): void {
    this.fb.fill(0);
    this.drawColor = 1;
  }

  setPixel(x: number, y: number, color: number = this.drawColor): void {
    if (x < 0 || y < 0 || x >= OLED_W || y >= OLED_H) return;
    this.fb[y * OLED_W + x] = color ? 1 : 0;
  }

  getPixel(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= OLED_W || y >= OLED_H) return 0;
    return this.fb[y * OLED_W + x]!;
  }

  drawHLine(x: number, y: number, w: number, color: number = this.drawColor): void {
    for (let i = 0; i < w; i++) this.setPixel(x + i, y, color);
  }

  drawVLine(x: number, y: number, h: number, color: number = this.drawColor): void {
    for (let i = 0; i < h; i++) this.setPixel(x, y + i, color);
  }

  /** u8g2 drawFrame: 1 px outline. */
  drawFrame(x: number, y: number, w: number, h: number, color: number = this.drawColor): void {
    if (w <= 0 || h <= 0) return;
    this.drawHLine(x, y, w, color);
    this.drawHLine(x, y + h - 1, w, color);
    this.drawVLine(x, y, h, color);
    this.drawVLine(x + w - 1, y, h, color);
  }

  /** u8g2 drawBox: filled rectangle. */
  drawBox(x: number, y: number, w: number, h: number, color: number = this.drawColor): void {
    if (w <= 0 || h <= 0) return;
    for (let j = 0; j < h; j++) this.drawHLine(x, y + j, w, color);
  }

  setFont(font: OledFontData): void {
    this.font = font;
  }

  /** u8g2 getMaxCharHeight(): the font header's max_char_height byte. */
  getMaxCharHeight(): number {
    return this.font.maxHeight;
  }

  /** u8g2 getAscent(): ascent of "A" (font_ref_ascent in the default text mode). */
  getAscent(): number {
    return this.font.ascent;
  }

  /** u8g2 getDescent(): descent of "g" (negative). */
  getDescent(): number {
    return this.font.descent;
  }

  /** u8g2_GetStrWidth (balanced width calculation, U8g2 2.36.19 default). */
  getStrWidth(s: string): number {
    let w = 0;
    let dx = 0;
    let gw = 0;
    let gx = 0;
    let initialXOff: number | null = null;
    for (const ch of s) {
      const g = this.font.glyphs[ch.codePointAt(0) ?? 0];
      if (!g) continue;
      gw = g[0];
      gx = g[2];
      dx = g[4];
      if (initialXOff === null) initialXOff = gx;
      w += dx;
    }
    if (gw !== 0) {
      w -= dx;
      w += gw;
      w += gx;
      if (initialXOff !== null && initialXOff > 0) w += initialXOff;
    }
    return w;
  }

  /** u8g2 drawStr in transparent mode: only foreground glyph pixels are set. */
  drawStr(x: number, baselineY: number, s: string): void {
    let cursor = x;
    for (const ch of s) {
      const code = ch.codePointAt(0) ?? 0;
      const g = this.font.glyphs[code];
      if (!g) continue;
      const w = g[0];
      const h = g[1];
      const xOff = g[2];
      const yOff = g[3];
      const advance = g[4];
      const pix = g[5];
      if (w > 0) {
        const tx = cursor + xOff;
        const ty = baselineY - h - yOff;
        for (let j = 0; j < h; j++) {
          for (let i = 0; i < w; i++) {
            if (pix[j * w + i] === "1") this.setPixel(tx + i, ty + j, this.drawColor);
          }
        }
      }
      cursor += advance;
    }
  }

  /** Clip a string to a pixel width the way firmware does: drop trailing chars. */
  clipStr(s: string, maxW: number, minLen = 1): string {
    let out = s;
    while (this.getStrWidth(out) > maxW && out.length > minLen) out = out.slice(0, -1);
    return out;
  }

  /** Lit pixels merged into horizontal runs (for SVG rendering). */
  litRuns(): OledRun[] {
    const runs: OledRun[] = [];
    for (let y = 0; y < OLED_H; y++) {
      let start = -1;
      for (let x = 0; x <= OLED_W; x++) {
        const on = x < OLED_W && this.fb[y * OLED_W + x] === 1;
        if (on && start < 0) start = x;
        if (!on && start >= 0) {
          runs.push({ x: start, y, w: x - start });
          start = -1;
        }
      }
    }
    return runs;
  }

  /** SVG path data for all lit pixels (one horizontal run = one M..H subpath). */
  svgPath(): string {
    let d = "";
    for (const r of this.litRuns()) {
      d += `M${r.x} ${r.y}h${r.w}v1h-${r.w}z`;
    }
    return d;
  }
}
