// 依存なしの小さなターミナル UI：色、グラデーション、アニメーション、対話式の入力
import readline from "node:readline";

const env = process.env;
const out = process.stdout;

// ---------- 色 ----------

/** 0: 色なし / 1: 16 色 / 2: 256 色 / 3: フルカラー */
export const colorLevel = (() => {
  if ("NO_COLOR" in env) return 0;
  if (env.FORCE_COLOR) return env.FORCE_COLOR === "0" ? 0 : Math.min(3, Number(env.FORCE_COLOR) || 3);
  if (!out.isTTY || env.TERM === "dumb") return 0;
  if (env.COLORTERM === "truecolor" || env.COLORTERM === "24bit") return 3;
  if (["iTerm.app", "vscode", "WezTerm", "ghostty", "Hyper", "tabby"].includes(env.TERM_PROGRAM ?? "")) return 3;
  if (env.WT_SESSION) return 3;
  if ((env.TERM ?? "").includes("256") || env.TERM_PROGRAM === "Apple_Terminal") return 2;
  return 1;
})();

/** アニメーションしてよいか（TTY で、CI でなく、抑止されていない） */
export const animated = out.isTTY && !env.CI && !env.MOADA_NO_ANIMATION && colorLevel > 0;

const sgr = (open, close) => (s) => (colorLevel ? `\x1b[${open}m${s}\x1b[${close}m` : String(s));
export const bold = sgr(1, 22);
export const dim = sgr(2, 22);
export const italic = sgr(3, 23);
export const underline = sgr(4, 24);
export const inverse = sgr(7, 27);
export const red = sgr(31, 39);
export const green = sgr(32, 39);
export const yellow = sgr(33, 39);
export const cyan = sgr(36, 39);
export const gray = sgr(90, 39);

export function rgb(r, g, b) {
  return (s) => {
    if (colorLevel === 0) return String(s);
    if (colorLevel === 3) return `\x1b[38;2;${r};${g};${b}m${s}\x1b[39m`;
    if (colorLevel === 2) {
      const c = (v) => Math.round((v / 255) * 5);
      return `\x1b[38;5;${16 + 36 * c(r) + 6 * c(g) + c(b)}m${s}\x1b[39m`;
    }
    // 16 色：いちばん近い明るい色
    const code = 90 + ((r > 127 ? 1 : 0) | (g > 127 ? 2 : 0) | (b > 127 ? 4 : 0));
    return `\x1b[${code}m${s}\x1b[39m`;
  };
}

/** React の水色 → すみれ色 → 桃色 → Rust の橙。最後に最初へ戻して、ずらしても切れ目が出ないようにする */
const STOPS = [
  [97, 218, 251],
  [124, 92, 255],
  [225, 79, 214],
  [255, 122, 69],
  [97, 218, 251],
];

export function paletteAt(t) {
  t = ((t % 1) + 1) % 1;
  const seg = t * (STOPS.length - 1);
  const i = Math.floor(seg);
  const f = seg - i;
  const a = STOPS[i];
  const b = STOPS[Math.min(i + 1, STOPS.length - 1)];
  return a.map((v, k) => Math.round(v + (b[k] - v) * f));
}

/** 文字ごとに色を変える。offset をずらすと色が流れる。highlight の位置は白く光らせる */
export function gradient(text, { offset = 0, span = 1, highlight = -99, glow = 3 } = {}) {
  if (colorLevel === 0) return text;
  const chars = [...text];
  const n = Math.max(chars.length, 1);
  return chars
    .map((ch, i) => {
      if (ch === " ") return ch;
      let [r, g, b] = paletteAt(offset + (i / n) * span);
      const d = Math.abs(i - highlight);
      if (d < glow) {
        const k = 1 - d / glow;
        r += (255 - r) * k;
        g += (255 - g) * k;
        b += (255 - b) * k;
      }
      return rgb(Math.round(r), Math.round(g), Math.round(b))(ch);
    })
    .join("");
}

// ---------- 文字幅 ----------

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
export const stripAnsi = (s) => String(s).replace(ANSI, "");

/** 端末での表示幅（全角・絵文字は 2） */
export function width(s) {
  let w = 0;
  for (const ch of stripAnsi(s)) {
    const c = ch.codePointAt(0);
    if (c < 32 || (c >= 0x300 && c <= 0x36f) || c === 0x200d || (c >= 0xfe00 && c <= 0xfe0f)) continue;
    const wide =
      (c >= 0x1100 && c <= 0x115f) ||
      (c >= 0x2e80 && c <= 0xa4cf) ||
      (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0xfe30 && c <= 0xfe4f) ||
      (c >= 0xff00 && c <= 0xff60) ||
      (c >= 0xffe0 && c <= 0xffe6) ||
      (c >= 0x1f300 && c <= 0x1faff) ||
      c === 0x2728 || c === 0x26a1 || c === 0x2705 || c === 0x274c;
    w += wide ? 2 : 1;
  }
  return w;
}

export const padEnd = (s, n) => s + " ".repeat(Math.max(0, n - width(s)));

// ---------- 画面の書き換え ----------

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const hideCursor = () => out.isTTY && out.write("\x1b[?25l");
export const showCursor = () => out.isTTY && out.write("\x1b[?25h");
process.on("exit", showCursor);

/** 同じ場所に何行かを描き直す */
export class Frame {
  height = 0;
  render(lines) {
    let s = "";
    if (this.height) s += `\x1b[${this.height}A`;
    const cols = out.columns || 80;
    // 長すぎる行は折り返されて高さがずれるので切る
    const fitted = lines.map((l) => (width(l) >= cols ? truncate(l, cols - 1) : l));
    for (const l of fitted) s += `\r\x1b[2K${l}\n`;
    // 前回より短くなった分を消す
    for (let i = fitted.length; i < this.height; i++) s += "\r\x1b[2K\n";
    if (this.height > fitted.length) s += `\x1b[${this.height - fitted.length}A`;
    out.write(s);
    this.height = fitted.length;
  }
  /** 描いたものを消して、その場所にカーソルを戻す */
  clear() {
    this.render([]);
  }
}

function truncate(s, max) {
  // 色付きの文字列を表示幅で切る
  let w = 0;
  let res = "";
  const parts = String(s).split(/(\x1b\[[0-9;?]*[A-Za-z])/);
  for (const p of parts) {
    if (p.startsWith("\x1b[")) {
      res += p;
      continue;
    }
    for (const ch of p) {
      const cw = width(ch);
      if (w + cw > max) return res + (colorLevel ? "\x1b[0m" : "");
      w += cw;
      res += ch;
    }
  }
  return res;
}

// ---------- 記号 ----------

const unicode = process.platform !== "win32" || env.WT_SESSION || env.TERM_PROGRAM === "vscode";
export const S = unicode
  ? { active: "◆", done: "◇", cancel: "■", error: "■", bar: "│", end: "└", radioOn: "●", radioOff: "○", pointer: "❯", check: "✔" }
  : { active: "*", done: "o", cancel: "x", error: "x", bar: "|", end: "-", radioOn: ">", radioOff: " ", pointer: ">", check: "v" };

export const accent = rgb(167, 139, 250);
export const bar = gray(S.bar);

// ---------- 対話式の入力 ----------

export class CancelError extends Error {}

/**
 * キー入力を受けて描き直す、入力欄の共通部分。
 * render(state, active) が行の配列を返し、onKey(str, key, state) が "submit" を返すと確定する
 */
function prompt({ state, render, onKey }) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const frame = new Frame();
    readline.emitKeypressEvents(stdin);
    const raw = stdin.isRaw;
    stdin.setRawMode?.(true);
    stdin.resume();
    hideCursor();
    frame.render(render(state, true));

    const done = (fn) => {
      stdin.off("keypress", handler);
      stdin.setRawMode?.(raw);
      stdin.pause();
      fn();
    };
    const handler = (str, key = {}) => {
      if ((key.ctrl && key.name === "c") || key.name === "escape") {
        frame.render(render({ ...state, cancelled: true }, false));
        return done(() => reject(new CancelError()));
      }
      const r = onKey(str, key, state);
      if (r === "submit") {
        frame.render(render(state, false));
        return done(() => resolve(state));
      }
      frame.render(render(state, true));
    };
    stdin.on("keypress", handler);
  });
}

function head(title, active, state) {
  const mark = state.cancelled ? red(S.cancel) : active ? accent(S.active) : green(S.done);
  return `${mark}  ${active ? bold(title) : title}`;
}

export async function text({ title, placeholder = "", initial = "", validate = () => undefined }) {
  const st = await prompt({
    state: { value: initial, error: "" },
    render(s, active) {
      if (!active) return [head(title, false, s), `${bar}  ${s.cancelled ? gray(s.value) : dim(s.value || placeholder)}`, bar];
      const shown = s.value ? s.value + inverse(" ") : inverse(placeholder[0] ?? " ") + dim(placeholder.slice(1));
      return [
        head(title, true, s),
        `${accent(S.bar)}  ${shown}`,
        s.error ? `${yellow(S.end)}  ${yellow(s.error)}` : accent(S.end),
      ];
    },
    onKey(str, key, s) {
      if (key.name === "return") {
        if (!s.value) s.value = placeholder;
        s.error = validate(s.value) ?? "";
        return s.error ? undefined : "submit";
      }
      if (key.name === "backspace") s.value = [...s.value].slice(0, -1).join("");
      else if (key.name === "tab" && !s.value) s.value = placeholder;
      else if (str && !key.ctrl && !key.meta && str >= " ") s.value += str;
      s.error = "";
    },
  });
  return st.value;
}

export async function select({ title, options, initial = 0 }) {
  const st = await prompt({
    state: { i: initial },
    render(s, active) {
      if (!active) return [head(title, false, s), `${bar}  ${dim(options[s.i].label)}`, bar];
      const labelW = Math.max(...options.map((o) => width(o.label)));
      return [
        head(title, true, s),
        ...options.map((o, i) =>
          i === s.i
            ? `${accent(S.bar)}  ${accent(S.radioOn)} ${bold(padEnd(o.label, labelW))}  ${o.hint ? gray(o.hint) : ""}`
            : `${accent(S.bar)}  ${gray(S.radioOff)} ${dim(padEnd(o.label, labelW))}`,
        ),
        accent(S.end),
      ];
    },
    onKey(_str, key, s) {
      if (key.name === "up" || key.name === "k" || (key.name === "tab" && key.shift)) s.i = (s.i - 1 + options.length) % options.length;
      else if (key.name === "down" || key.name === "j" || key.name === "tab") s.i = (s.i + 1) % options.length;
      else if (key.name === "return") return "submit";
    },
  });
  return options[st.i].value;
}

export async function confirm({ title, initial = true }) {
  const st = await prompt({
    state: { yes: initial },
    render(s, active) {
      if (!active) return [head(title, false, s), `${bar}  ${dim(s.yes ? "はい" : "いいえ")}`, bar];
      const opt = (on, label) => (on ? `${accent(S.radioOn)} ${bold(label)}` : `${gray(S.radioOff)} ${dim(label)}`);
      return [head(title, true, s), `${accent(S.bar)}  ${opt(s.yes, "はい")} ${gray("/")} ${opt(!s.yes, "いいえ")}`, accent(S.end)];
    },
    onKey(str, key, s) {
      if (["left", "right", "up", "down", "tab", "h", "l"].includes(key.name)) s.yes = !s.yes;
      else if (str === "y" || str === "Y") s.yes = true;
      else if (str === "n" || str === "N") s.yes = false;
      else if (key.name === "return") return "submit";
    },
  });
  return st.yes;
}

// ---------- 進行中の表示 ----------

const SPIN = unicode ? ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] : ["-", "\\", "|", "/"];

/**
 * 長い処理の間、色の流れるスピナーと経過時間を出す。
 * tips を渡すと、数秒ごとに豆知識をタイプライター風に入れ替える
 */
export async function task(label, fn, { tips = [], done } = {}) {
  const start = Date.now();
  const secs = () => ((Date.now() - start) / 1000).toFixed(1);
  if (!animated) {
    console.log(`${S.bar}  ${label}…`);
    try {
      const r = await fn(() => {});
      console.log(`${green(S.check)}  ${done?.(r) ?? label}`);
      return r;
    } catch (e) {
      console.log(`${red(S.error)}  ${label}：失敗しました`);
      throw e;
    }
  }
  const frame = new Frame();
  let tick = 0;
  let detail = "";
  let tipIndex = Math.floor(Math.random() * Math.max(tips.length, 1));
  let tipStart = Date.now();
  hideCursor();
  const draw = () => {
    tick++;
    const spinner = rgb(...paletteAt(tick / 30))(SPIN[tick % SPIN.length]);
    const sweep = ((tick * 0.6) % (width(label) + 16)) - 8;
    const lines = [`${spinner}  ${gradient(label, { offset: tick / 60, span: 0.35, highlight: sweep, glow: 4 })}  ${gray(secs() + "s")}`];
    if (detail) lines.push(`${bar}  ${dim(detail)}`);
    if (tips.length) {
      if (Date.now() - tipStart > 4200) {
        tipIndex++;
        tipStart = Date.now();
      }
      const tip = tips[tipIndex % tips.length];
      const shown = [...tip].slice(0, Math.floor((Date.now() - tipStart) / 22)).join("");
      lines.push(`${bar}  ${yellow("💡")} ${italic(gray(shown))}`);
    }
    frame.render(lines);
  };
  const timer = setInterval(draw, 70);
  draw();
  try {
    const r = await fn((d) => (detail = d));
    clearInterval(timer);
    frame.render([`${green(S.check)}  ${done?.(r) ?? label}  ${gray(secs() + "s")}`]);
    return r;
  } catch (e) {
    clearInterval(timer);
    frame.render([`${red(S.error)}  ${label}：${red("失敗しました")}`]);
    throw e;
  }
}

// ---------- 演出 ----------

/** 3 行の太字フォント */
const FONT = {
  M: ["█▄ ▄█", "█ ▀ █", "▀   ▀"],
  O: ["▄▀▀▀▄", "█   █", " ▀▀▀ "],
  A: ["▄▀▀▀▄", "█▀▀▀█", "▀   ▀"],
  D: ["█▀▀▀▄", "█   █", "▀▀▀▀ "],
  R: ["█▀▀▀▄", "█▀▀█▀", "▀   ▀"],
  U: ["█   █", "█   █", " ▀▀▀ "],
  T: ["▀▀█▀▀", "  █  ", "  ▀  "],
  E: ["█▀▀▀▀", "█▀▀▀ ", "▀▀▀▀▀"],
  " ": ["  ", "  ", "  "],
};

function bigText(word) {
  return [0, 1, 2].map((row) => [...word].map((ch) => FONT[ch][row]).join(" "));
}

/** ロゴを左から描き出し、光の帯を走らせてから、キャッチコピーを打ち出す */
export async function banner({ version, tagline }) {
  const cols = out.columns || 80;
  const art = cols >= 72 ? bigText("MOADA ROUTER") : cols >= 34 ? bigText("MOADA") : null;
  const sub = `${gray("v" + version)}  ${gray("·")}  ${dim("React × Rust")}`;
  console.log();
  if (!art || !animated) {
    if (art) for (const l of art) console.log("  " + gradient(l, { span: 0.8 }));
    else console.log("  " + bold(gradient("MoadaRouter")));
    console.log(`\n  ${sub}\n\n  ${tagline}\n`);
    return;
  }
  hideCursor();
  const frame = new Frame();
  const w = width(art[0]);
  const frames = 34;
  for (let f = 0; f <= frames; f++) {
    // 下の行ほど遅れて描くので、最後のコマで全部の行が描き終わるよう、行のずれ（最大 4）の分だけ先まで進める
    const reveal = Math.min(w + 4, Math.round((f / (frames * 0.55)) * w));
    const shine = (f / frames) * (w + 24) - 12;
    const offset = f / 45;
    frame.render(
      art.map((line, row) => {
        // 行ごとに少しずらして、斜めに描かれていくように見せる
        const r = Math.max(0, reveal - row * 2);
        const head = [...line].slice(0, r).join("");
        const cursor = r < w ? rgb(255, 255, 255)("▌") : "";
        return "  " + gradient(head, { offset, span: 0.8 * (r / w || 1), highlight: shine - row, glow: 5 }) + cursor;
      }),
    );
    await sleep(28);
  }
  console.log();
  console.log("  " + sub);
  console.log();
  // タイプライター
  const chars = [...tagline];
  const line = new Frame();
  for (let i = 0; i <= chars.length; i++) {
    line.render(["  " + bold(gradient(chars.slice(0, i).join(""), { span: 0.6 })) + (i < chars.length ? accent("▌") : "")]);
    await sleep(i % 4 === 0 ? 34 : 18);
  }
  console.log();
}

/** 紙吹雪を一瞬だけ降らせて消す */
export async function confetti() {
  if (!animated) return;
  const cols = Math.min(out.columns || 80, 72);
  const rows = 7;
  const glyphs = unicode ? ["✦", "✧", "•", "⋆", "✶", "▪", "◆", "❖"] : ["*", "+", ".", "o"];
  const parts = Array.from({ length: 46 }, () => ({
    x: cols / 2 + (Math.random() - 0.5) * 10,
    y: rows - 0.5,
    vx: (Math.random() - 0.5) * 3.4,
    vy: -(Math.random() * 1.1 + 0.9),
    g: glyphs[Math.floor(Math.random() * glyphs.length)],
    c: paletteAt(Math.random()),
  }));
  const frame = new Frame();
  hideCursor();
  for (let f = 0; f < 30; f++) {
    const grid = Array.from({ length: rows }, () => Array(cols).fill(" "));
    for (const p of parts) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.12;
      p.vx *= 0.97;
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      if (y >= 0 && y < rows && x >= 0 && x < cols) grid[y][x] = rgb(...p.c)(p.g);
    }
    frame.render(grid.map((r) => r.join("")));
    await sleep(33);
  }
  frame.clear();
}

/** 角の丸い枠。枠線はグラデーション */
export function box(lines, { padding = 2 } = {}) {
  const inner = Math.max(...lines.map(width)) + padding * 2;
  const h = unicode ? { tl: "╭", tr: "╮", bl: "╰", br: "╯", h: "─", v: "│" } : { tl: "+", tr: "+", bl: "+", br: "+", h: "-", v: "|" };
  const total = inner + 2;
  const edge = (l, r) => gradient(l + h.h.repeat(inner) + r, { span: 1 });
  const side = (i, s) => {
    const left = rgb(...paletteAt(0))(h.v);
    const right = rgb(...paletteAt((total - 1) / total))(h.v);
    return left + " ".repeat(padding) + padEnd(s, inner - padding * 2) + " ".repeat(padding) + right;
  };
  return [edge(h.tl, h.tr), side(0, ""), ...lines.map((l, i) => side(i, l)), side(0, ""), edge(h.bl, h.br)];
}
