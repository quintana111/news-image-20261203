// news-image-20261203 — "The Thursday Desk" (v2, fresh rewrite)
// A complete, self-contained Node 22 program (stdlib only: fs, path, url, zlib).
// Draws a 1024x1024 illustrated newspaper front page PNG and writes it out.
//
// v2 fixes over the first draft: the ALSO TODAY band holds 32 one-liners at
// exactly one line each; small-row bodies are at most 100 characters; every
// text block is measured and HARD-CLIPPED to its own panel (placeText shortens
// text that would overflow instead of letting it spill into the next element).
//
// Deterministic: no network, no clock, no Math.random, no file reads. Two runs
// produce byte-identical PNGs.
//
// PNG encoder note: scanline bytes are assembled in a Node Buffer and copied
// with Uint8Array.prototype.set — never .copy on a Uint8Array (it has none).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------
const CREAM = [247, 241, 227];
const NAVY = [27, 42, 74];
const INK = [17, 17, 17];
const GREY = [90, 90, 90];
const RED = [179, 38, 30];
const GOLD = [201, 162, 39];
const WHITE = [255, 255, 255];

// ---------------------------------------------------------------------------
// Story texts (verbatim from STORIES-V2.md, uppercase as written)
// ---------------------------------------------------------------------------
const LEAD_HEADLINE = "THE ORACLE BOWS OUT BUFFETT DIES AT 96";
const LEAD_SUBHEAD =
  "BERKSHIRE HATHAWAY CONFIRMS THE DEATH OF WARREN BUFFETT, THE INVESTOR WHO TURNED A FAILING TEXTILE MILL INTO A $1 TRILLION EMPIRE. TRIBUTES POUR IN FROM OBAMA AND CLINTON.";
const MID_LEFT_HEADLINE = "KIM RIDES THE ARMORED TRAIN TO BEIJING";
const MID_LEFT_BODY =
  "NORTH KOREA'S KIM JONG UN ARRIVES IN CHINA FOR HIS FIRST STATE VISIT IN 15 YEARS, FOR A SUMMIT WITH PRESIDENT XI JINPING.";
const MID_RIGHT_HEADLINE = "M7.5 QUAKE OFF ALASKA, TSUNAMI WARNING";
const MID_RIGHT_BODY =
  "A MAGNITUDE 7.5 EARTHQUAKE STRIKES NEAR ALASKA'S ALEUTIAN ISLANDS. A TSUNAMI WARNING IS ISSUED FOR COASTAL AREAS.";

const SMALL_ITEMS = [
  {
    headline: "MICHAEL CAINE DIES AT 93",
    body: "THE LEGENDARY BRITISH ACTOR AND TWO-TIME OSCAR WINNER LEAVES A CELEBRATED CAREER ON SCREEN.",
  },
  {
    headline: "ISRAELI STRIKE KILLS TWO MSF STAFF IN GAZA",
    body: "TWO MSF WORKERS KILLED IN A GAZA CLINIC STRIKE. UN REPORT: ISRAEL COMMITTED WAR CRIMES IN LEBANON.",
  },
  {
    headline: "24 KILLED AS RUSSIA HITS KYIV",
    body: "RUSSIAN STRIKES KILL AT LEAST 24 ACROSS UKRAINE. THE GERMAN EMBASSY IN KYIV IS DAMAGED.",
  },
];

const BAND_LINES = [
  "CHINA TESTED A NEW SPACE WEAPON IN OCTOBER, PENTAGON CONFIRMS.",
  "M6.8 QUAKE RATTLES SOUTHERN MEXICO, FELT IN THE CAPITAL.",
  "INDIA PASSES DELIMITATION BILL: SEATS RISE 790 TO 850.",
  "US HOUSE VOTES TO FORCE RELEASE OF MORE EPSTEIN FILES.",
  "LA STORM: ONE DEAD IN FLASH FLOODS; EMERGENCY DECLARED.",
  "MAURITANIA BOAT WRECK KILLS AT LEAST 100 MIGRANTS.",
  "MYANMAR BUS CRASH KILLS AT LEAST 24, INCLUDING STUDENTS.",
  "OPENAI COUNTERSUES APPLE OVER ALLEGED TRADE SECRETS.",
  "PANTONE NAMES 'AQUA SPLASH' ITS 2027 COLOUR OF THE YEAR.",
  "GAIA RELEASES MAP OF 2.8 BILLION STARS.",
  "OXFORD WORD OF THE YEAR 2026: 'SLOPAGANDA'.",
  "INDIA V NZ TEST DRAWN; SERIES FINISHES 0-0.",
  "SINNER TO HAVE KNEE SURGERY; AUSTRALIAN OPEN IN DOUBT.",
  "HASINA SETS DECEMBER 16 FOR BANGLADESH RETURN.",
  "HACKERS BREACH US AIR FORCE CLOUD ONE PLATFORM.",
  "IRAN USED STARLINK IN ATTACKS ON US FORCES, POST SAYS.",
  "122 BODIES FOUND IN CAPE TOWN FUNERAL PARLOUR PROBE.",
  "LITHUANIA SENDS TROOPS TO ITS KALININGRAD BORDER.",
  "FRENCH PM MOVES TO PASS 2027 BUDGET WITHOUT A VOTE.",
  "UK SANCTIONS BUILDER OF RUSSIA'S STARLINK RIVAL.",
  "RUBIO WARNS UKRAINE WAR RISKS SPREADING FURTHER.",
  "RESSA TO ICC: DUTERTE KILLINGS BEGAN 'WITHIN HOURS'.",
  "BRENT CRUDE ABOVE $96 AMID HORMUZ SHIPPING FEARS.",
  "TATA SONS APPROVES $1.4BN AIR INDIA INFUSION.",
  "SENSEX FALLS 852 POINTS FOR A SECOND STRAIGHT DAY.",
  "EVA AIR RESTARTS TAIPEI-DELHI FLIGHTS AFTER SIX YEARS.",
  "SAMSUNG-GOOGLE AI GLASSES ON SALE 10 DEC, FROM $395.",
  "LEBANON HARDENS STANCE ON HEZBOLLAH DESPITE PROTESTS.",
  "SCHUMER SURVIVES US SENATE LEADERSHIP CHALLENGE.",
  "EISENKOT CLOSE TO FORMING A NEW ISRAELI GOVERNMENT.",
  "CANADA HIT BY SUSPECTED AI-ENABLED CYBERATTACKS.",
  "TRIBUNAL REJECTS ARGENTINA BID OVER FALKLANDS DRILLING.",
];

const FOOTER_TEXT =
  "THE THURSDAY DESK — 3 DECEMBER 2026 — EVERY STORY REPORTED 3 DECEMBER 2026";
const MASTHEAD_TITLE = "THE THURSDAY DESK";
const DATELINE =
  "THURSDAY, 3 DECEMBER 2026  |  WORLD NEWS IN ONE IMAGE  |  PRICE: ONE DAY";

// ---------------------------------------------------------------------------
// 5x7 bitmap font. Each glyph is 7 rows of 5 bits (bit 4 = leftmost pixel).
// Covers A-Z, 0-9 and . , : ; ' - ! ? ( ) % $ & / + = plus | and bullet.
// ---------------------------------------------------------------------------
const FONT = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x15, 0x0a],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  "0": [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  "1": [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  "2": [0x0e, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1f],
  "3": [0x1e, 0x01, 0x01, 0x0e, 0x01, 0x01, 0x1e],
  "4": [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  "5": [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  "6": [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  "7": [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  "8": [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  "9": [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  ".": [0, 0, 0, 0, 0, 0x0c, 0x0c],
  ",": [0, 0, 0, 0, 0x0c, 0x04, 0x08],
  ":": [0, 0x0c, 0x0c, 0, 0x0c, 0x0c, 0],
  ";": [0, 0x0c, 0x0c, 0, 0x0c, 0x04, 0x08],
  "'": [0x04, 0x04, 0x08, 0, 0, 0, 0],
  "-": [0, 0, 0, 0x0e, 0, 0, 0],
  "!": [0x04, 0x04, 0x04, 0x04, 0x04, 0, 0x04],
  "?": [0x0e, 0x11, 0x01, 0x02, 0x04, 0, 0x04],
  "(": [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ")": [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  "%": [0x19, 0x1a, 0x02, 0x04, 0x08, 0x0b, 0x13],
  $: [0x04, 0x0f, 0x14, 0x0e, 0x05, 0x1e, 0x04],
  "&": [0x0c, 0x12, 0x14, 0x08, 0x15, 0x12, 0x0d],
  "/": [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10],
  "+": [0, 0x04, 0x04, 0x0e, 0x04, 0x04, 0],
  "=": [0, 0, 0x1f, 0, 0x1f, 0, 0],
  "|": [0x04, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  "•": [0, 0x0c, 0x0c, 0x0c, 0, 0, 0],
  " ": [0, 0, 0, 0, 0, 0, 0],
};

function normalizeChar(ch) {
  if (ch === "—" || ch === "–") return "-";
  if (ch === "’" || ch === "‘" || ch === "“" || ch === "”") return "'";
  return ch.toUpperCase();
}

// ---------------------------------------------------------------------------
// Layout engine: a Frame is a rectangle {x, y, w, h}; a Panel pairs a kind
// with its Frame. FrontPage owns the pixel buffer, the drawing primitives
// and the text layout (wrap / measure / hard-clip via placeText).
// ---------------------------------------------------------------------------
/** @typedef {{x:number, y:number, w:number, h:number}} Frame */
/** @typedef {{kind:string, frame:Frame, side?:string, slot?:number}} Panel */

class FrontPage {
  constructor(width, height) {
    this.w = width;
    this.h = height;
    this.buf = new Uint8Array(width * height * 3);
  }

  fill(color) {
    this.fillRect(0, 0, this.w, this.h, color);
  }

  setPixel(x, y, color) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    this.buf[i] = color[0];
    this.buf[i + 1] = color[1];
    this.buf[i + 2] = color[2];
  }

  fillRect(x, y, w, h, color, clip) {
    let x0 = Math.max(0, x);
    let y0 = Math.max(0, y);
    let x1 = Math.min(this.w, x + w);
    let y1 = Math.min(this.h, y + h);
    if (clip) {
      x0 = Math.max(x0, clip.x);
      y0 = Math.max(y0, clip.y);
      x1 = Math.min(x1, clip.x + clip.w);
      y1 = Math.min(y1, clip.y + clip.h);
    }
    for (let yy = y0; yy < y1; yy++) {
      let idx = (yy * this.w + x0) * 3;
      for (let xx = x0; xx < x1; xx++) {
        this.buf[idx] = color[0];
        this.buf[idx + 1] = color[1];
        this.buf[idx + 2] = color[2];
        idx += 3;
      }
    }
  }

  strokeRect(frame, color, thick) {
    const t = thick || 2;
    this.fillRect(frame.x, frame.y, frame.w, t, color);
    this.fillRect(frame.x, frame.y + frame.h - t, frame.w, t, color);
    this.fillRect(frame.x, frame.y, t, frame.h, color);
    this.fillRect(frame.x + frame.w - t, frame.y, t, frame.h, color);
  }

  drawLine(x0, y0, x1, y1, color) {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.setPixel(x0, y0, color);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
  }

  fillCircle(cx, cy, r, color) {
    for (let dy = -r; dy <= r; dy++) {
      const dx = Math.floor(Math.sqrt(r * r - dy * dy));
      this.fillRect(cx - dx, cy + dy, dx * 2 + 1, 1, color);
    }
  }

  fillTriangle(ax, ay, bx, by, cx, cy, color) {
    const pts = [
      [ax, ay],
      [bx, by],
      [cx, cy],
    ];
    const minY = Math.min(ay, by, cy);
    const maxY = Math.max(ay, by, cy);
    for (let y = minY; y <= maxY; y++) {
      const xs = [];
      for (let i = 0; i < 3; i++) {
        const p1 = pts[i];
        const p2 = pts[(i + 1) % 3];
        if (p1[1] === p2[1]) continue;
        if (y >= Math.min(p1[1], p2[1]) && y < Math.max(p1[1], p2[1])) {
          xs.push(p1[0] + ((y - p1[1]) * (p2[0] - p1[0])) / (p2[1] - p1[1]));
        }
      }
      if (xs.length >= 2) {
        const x0 = Math.ceil(Math.min.apply(null, xs));
        const x1 = Math.floor(Math.max.apply(null, xs));
        if (x1 >= x0) this.fillRect(x0, y, x1 - x0 + 1, 1, color);
      }
    }
  }

  drawArc(cx, cy, r, color) {
    let prev = null;
    for (let deg = 180; deg <= 360; deg += 2) {
      const rad = (deg * Math.PI) / 180;
      const x = Math.round(cx + r * Math.cos(rad));
      const y = Math.round(cy + r * Math.sin(rad));
      if (prev) this.drawLine(prev[0], prev[1], x, y, color);
      prev = [x, y];
    }
  }

  // -- text ---------------------------------------------------------------
  measureText(text, scale) {
    if (text.length === 0) return 0;
    return text.length * 6 * scale - scale;
  }

  drawGlyph(ch, x, y, scale, color, clip) {
    const rows = FONT[ch] || FONT[" "];
    for (let r = 0; r < 7; r++) {
      const bits = rows[r];
      for (let c = 0; c < 5; c++) {
        if ((bits >> (4 - c)) & 1) {
          this.fillRect(x + c * scale, y + r * scale, scale, scale, color, clip);
        }
      }
    }
  }

  paintLine(text, x, y, scale, color, clip) {
    let cx = x;
    for (const raw of text) {
      this.drawGlyph(normalizeChar(raw), cx, y, scale, color, clip);
      cx += 6 * scale;
    }
  }

  wrapLines(text, scale, maxWidth) {
    const words = text.split(" ").filter((w) => w.length > 0);
    const lines = [];
    let cur = "";
    const pushCur = () => {
      if (cur.length > 0) {
        lines.push(cur);
        cur = "";
      }
    };
    for (const word of words) {
      const trial = cur.length > 0 ? cur + " " + word : word;
      if (this.measureText(trial, scale) <= maxWidth) {
        cur = trial;
        continue;
      }
      pushCur();
      let rest = word;
      while (this.measureText(rest, scale) > maxWidth) {
        const per = Math.max(1, Math.floor(maxWidth / (6 * scale)));
        lines.push(rest.slice(0, per));
        rest = rest.slice(per);
      }
      cur = rest;
    }
    pushCur();
    return lines;
  }

  // The v2 hard-clipping text block: wraps the text to the frame, measures
  // the result, and shortens it (dropping trailing words, then characters)
  // until the wrapped lines fit the frame. Nothing is ever drawn outside
  // the frame: every glyph is also clipped to it.
  placeText(frame, text, scale, color, align) {
    const lineHeight = 7 * scale + 4;
    if (frame.h < 7 * scale || frame.w <= 0) return;
    const maxLines = Math.floor((frame.h - 7 * scale) / lineHeight) + 1;
    let t = text;
    let lines = this.wrapLines(t, scale, frame.w);
    let guard = 0;
    while (lines.length > maxLines && t.length > 0 && guard < 400) {
      guard++;
      const sp = t.lastIndexOf(" ");
      t = sp > 0 ? t.slice(0, sp) : t.slice(0, -1);
      lines = this.wrapLines(t, scale, frame.w);
    }
    while (
      lines.length === 1 &&
      lines[0] &&
      this.measureText(lines[0], scale) > frame.w &&
      guard < 800
    ) {
      guard++;
      t = t.slice(0, -1);
      lines = this.wrapLines(t, scale, frame.w);
    }
    const count = Math.min(lines.length, maxLines);
    for (let i = 0; i < count; i++) {
      const line = lines[i];
      const y = frame.y + i * lineHeight;
      let x = frame.x;
      if (align === "center") {
        x = frame.x + Math.floor((frame.w - this.measureText(line, scale)) / 2);
      }
      this.paintLine(line, x, y, scale, color, frame);
    }
  }
}

// ---------------------------------------------------------------------------
// Panels driving the render (layout v2)
// ---------------------------------------------------------------------------
const PANELS = [
  { kind: "lead", frame: { x: 32, y: 124, w: 960, h: 272 } },
  { kind: "mid", frame: { x: 32, y: 408, w: 464, h: 200 }, side: "left" },
  { kind: "mid", frame: { x: 512, y: 408, w: 480, h: 200 }, side: "right" },
  { kind: "small", frame: { x: 32, y: 620, w: 304, h: 144 }, slot: 0 },
  { kind: "small", frame: { x: 352, y: 620, w: 304, h: 144 }, slot: 1 },
  { kind: "small", frame: { x: 672, y: 620, w: 320, h: 144 }, slot: 2 },
  { kind: "band", frame: { x: 32, y: 776, w: 960, h: 200 } },
];

function drawMasthead(page) {
  page.placeText({ x: 32, y: 24, w: 960, h: 44 }, MASTHEAD_TITLE, 6, NAVY, "center");
  page.fillRect(32, 76, 960, 2, NAVY);
  page.placeText({ x: 32, y: 84, w: 960, h: 16 }, DATELINE, 2, NAVY, "center");
  page.fillRect(32, 104, 960, 2, NAVY);
}

function drawLead(page, frame) {
  page.strokeRect(frame, NAVY, 2);
  // BREAKING tag, top-left.
  page.fillRect(48, 136, 110, 26, RED);
  page.placeText({ x: 48, y: 141, w: 110, h: 14 }, "BREAKING", 2, WHITE, "center");
  // Headline, two lines, scale 4.
  page.placeText({ x: 48, y: 170, w: 560, h: 66 }, LEAD_HEADLINE, 4, NAVY, "left");
  page.fillRect(48, 240, 552, 3, RED);
  // Subhead, left column.
  page.placeText({ x: 48, y: 254, w: 552, h: 130 }, LEAD_SUBHEAD, 2, INK, "left");
  // Right illustration: flat rising bar chart on a gold baseline, 3 gold
  // coins with "$" above the tallest bars, caption below.
  const barHeights = [45, 70, 95, 120, 145];
  for (let i = 0; i < barHeights.length; i++) {
    const bx = 650 + i * 62;
    page.fillRect(bx, 340 - barHeights[i], 48, barHeights[i], NAVY);
  }
  page.fillRect(640, 340, 320, 4, GOLD);
  const coins = [
    [798, 223],
    [860, 198],
    [922, 173],
  ];
  for (const coin of coins) {
    page.fillCircle(coin[0], coin[1], 13, GOLD);
    page.paintLine("$", coin[0] - 2, coin[1] - 3, 1, NAVY, frame);
  }
  page.placeText({ x: 620, y: 356, w: 356, h: 10 }, "1930-2026", 1, NAVY, "center");
}

function drawMid(page, frame, side) {
  page.strokeRect(frame, NAVY, 2);
  const ix = frame.x + 16;
  const iw = frame.w - 32;
  if (side === "left") {
    page.placeText({ x: ix, y: 420, w: iw, h: 52 }, MID_LEFT_HEADLINE, 3, NAVY, "left");
    page.placeText({ x: ix, y: 474, w: iw, h: 76 }, MID_LEFT_BODY, 2, INK, "left");
    // Side-view armored train: navy locomotive + 3 carriages, gold windows,
    // two rails below.
    page.fillRect(48, 556, 92, 30, NAVY);
    page.fillRect(62, 564, 12, 12, GOLD);
    page.fillRect(82, 564, 12, 12, GOLD);
    page.fillRect(48, 580, 92, 4, GOLD);
    const cars = [148, 236, 324];
    for (const cx of cars) {
      page.fillRect(cx, 556, 80, 30, NAVY);
      page.fillRect(cx + 12, 564, 12, 12, GOLD);
      page.fillRect(cx + 44, 564, 12, 12, GOLD);
    }
    page.fillRect(48, 592, 360, 3, NAVY);
    page.fillRect(48, 600, 360, 3, NAVY);
  } else {
    page.placeText({ x: ix, y: 420, w: iw, h: 52 }, MID_RIGHT_HEADLINE, 3, NAVY, "left");
    page.placeText({ x: ix, y: 474, w: iw, h: 76 }, MID_RIGHT_BODY, 2, INK, "left");
    // Three navy wave arcs + red warning triangle with "!".
    page.drawArc(640, 604, 42, NAVY);
    page.drawArc(640, 604, 30, NAVY);
    page.drawArc(640, 604, 18, NAVY);
    page.fillTriangle(770, 556, 724, 604, 816, 604, RED);
    page.paintLine("!", 765, 572, 2, WHITE, frame);
  }
}

function drawSmall(page, frame, slot) {
  page.strokeRect(frame, NAVY, 2);
  const item = SMALL_ITEMS[slot];
  page.placeText(
    { x: frame.x + 16, y: frame.y + 8, w: frame.w - 32, h: 38 },
    item.headline,
    2,
    NAVY,
    "left"
  );
  page.placeText(
    { x: frame.x + 16, y: frame.y + 48, w: frame.w - 32, h: 92 },
    item.body,
    2,
    INK,
    "left"
  );
}

function drawBand(page, frame) {
  page.strokeRect(frame, NAVY, 2);
  page.placeText({ x: frame.x, y: frame.y + 4, w: frame.w, h: 16 }, "ALSO TODAY", 2, NAVY, "center");
  page.fillRect(48, 798, 928, 1, GREY);
  for (let i = 0; i < BAND_LINES.length; i++) {
    const colX = i < 16 ? 48 : 528;
    const row = i % 16;
    page.placeText(
      { x: colX, y: 802 + row * 11, w: 448, h: 11 },
      "• " + BAND_LINES[i],
      1,
      INK,
      "left"
    );
  }
}

function drawFooter(page) {
  page.placeText({ x: 32, y: 986, w: 960, h: 10 }, FOOTER_TEXT, 1, GREY, "center");
}

function renderFrontPage(page) {
  page.fill(CREAM);
  // Outer border: 6 px navy frame inset 8 px.
  page.fillRect(8, 8, 1008, 6, NAVY);
  page.fillRect(8, 1010, 1008, 6, NAVY);
  page.fillRect(8, 8, 6, 1008, NAVY);
  page.fillRect(1010, 8, 6, 1008, NAVY);
  drawMasthead(page);
  for (const panel of PANELS) {
    if (panel.kind === "lead") drawLead(page, panel.frame);
    else if (panel.kind === "mid") drawMid(page, panel.frame, panel.side);
    else if (panel.kind === "small") drawSmall(page, panel.frame, panel.slot);
    else if (panel.kind === "band") drawBand(page, panel.frame);
  }
  drawFooter(page);
}

// ---------------------------------------------------------------------------
// PNG encoder: raw RGB scanlines, filter 0, zlib deflate level 9,
// IHDR / IDAT / IEND + CRC32. Scanlines live in a Buffer and are filled with
// .set (Uint8Array has no .copy).
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  out.set(data, 8);
  out.writeUInt32BE(
    crc32(Buffer.concat([Buffer.from(type, "ascii"), data])),
    8 + data.length
  );
  return out;
}

function encodePng(width, height, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type 2 = RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter 0
    raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * stride + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Output path resolution (in order): MAKEFUN_OUTPUT_DIR (join "entry.png")
// -> OUTPUT_PATH -> argv[2] (directory -> join "entry.png", file -> use
// directly) -> "/output/entry.png". Relative paths resolve from the script
// directory, never from cwd. Never writes into the repo directory.
// ---------------------------------------------------------------------------
function resolveOutputPath() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const fromBase = (p) => (path.isAbsolute(p) ? p : path.resolve(scriptDir, p));
  const envDir = process.env.MAKEFUN_OUTPUT_DIR;
  if (envDir && envDir.trim()) {
    return path.join(fromBase(envDir.trim()), "entry.png");
  }
  const outPath = process.env.OUTPUT_PATH;
  if (outPath && outPath.trim()) {
    return fromBase(outPath.trim());
  }
  const arg = process.argv[2];
  if (arg && arg.trim()) {
    const p = fromBase(arg.trim());
    let exists = false;
    let isDir = false;
    try {
      const st = fs.statSync(p);
      exists = true;
      isDir = st.isDirectory();
    } catch {
      exists = false;
    }
    if (isDir) return path.join(p, "entry.png");
    if (exists) return p;
    if (p.endsWith(".png")) return p;
    return path.join(p, "entry.png");
  }
  return "/output/entry.png";
}

function main() {
  const page = new FrontPage(1024, 1024);
  renderFrontPage(page);
  const png = encodePng(page.w, page.h, page.buf);
  const out = resolveOutputPath();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, png);
}

main();
