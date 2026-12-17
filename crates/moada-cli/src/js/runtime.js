// MoadaRouter の V8 isolate 用ランタイム。
// サーバーバンドルより先に実行し、React SSR と loader/action に必要な最小限の Web API を用意する。
((g) => {
  const core = Deno.core;

  // ---- タイマー ----
  g.setTimeout = (cb, ms = 0, ...args) => core.createTimer(() => cb(...args), ms, undefined, false, true);
  g.setInterval = (cb, ms = 0, ...args) => core.createTimer(() => cb(...args), ms, undefined, true, true);
  g.clearTimeout = g.clearInterval = (id) => id != null && core.cancelTimer(id);
  // setImmediate は同じ周回のぶんを 1 つのタイマーでまとめて実行する
  let immediates = [];
  let immediateTimer = null;
  const runImmediates = () => {
    immediateTimer = null;
    const batch = immediates;
    immediates = [];
    for (const im of batch) if (!im.cleared) im.cb(...im.args);
  };
  g.setImmediate = (cb, ...args) => {
    const im = { cb, args, cleared: false };
    immediates.push(im);
    immediateTimer ??= core.createTimer(runImmediates, 0, undefined, false, true);
    return im;
  };
  g.clearImmediate = (im) => { if (im) im.cleared = true; };
  const start = Date.now();
  g.performance ??= { now: () => Date.now() - start, timeOrigin: start };
  g.structuredClone ??= (v) => core.structuredClone(v);
  // React のサーバー描画が作業の予約に使う。タイマーを通すとイベントループを 1 周待つことになり、
  // 同時接続が多いときに isolate が遊んでしまうので、microtask で配送する
  class MessagePort {
    constructor() { this.onmessage = null; this._other = null; }
    postMessage(data) {
      const target = this._other;
      queueMicrotask(() => target.onmessage?.({ data }));
    }
    start() {}
    close() {}
    addEventListener(type, fn) { if (type === "message") this.onmessage = fn; }
    removeEventListener() { this.onmessage = null; }
  }
  g.MessageChannel ??= class MessageChannel {
    constructor() {
      this.port1 = new MessagePort();
      this.port2 = new MessagePort();
      this.port1._other = this.port2;
      this.port2._other = this.port1;
    }
  };
  g.self = g;
  g.window = undefined;

  // ---- TextEncoder / TextDecoder ----
  // React はサーバー描画中に文字列ごとに encode() を呼ぶ。短い文字列を op に渡すと
  // 呼び出しと外部 ArrayBuffer の確保が重いので、JS で V8 のヒープ上に変換する
  const utf8Length = (s, n) => {
    let len = 0;
    for (let i = 0; i < n; i++) {
      const c = s.charCodeAt(i);
      if (c < 0x80) len += 1;
      else if (c < 0x800) len += 2;
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < n && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { len += 4; i++; }
      else len += 3;
    }
    return len;
  };
  const utf8Write = (s, n, out, pos, limit) => {
    let i = 0;
    for (; i < n; i++) {
      let c = s.charCodeAt(i);
      if (c < 0x80) {
        if (pos >= limit) break;
        out[pos++] = c;
      } else if (c < 0x800) {
        if (pos + 2 > limit) break;
        out[pos++] = 0xc0 | (c >> 6);
        out[pos++] = 0x80 | (c & 63);
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < n && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
        if (pos + 4 > limit) break;
        c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(i + 1) - 0xdc00);
        out[pos++] = 0xf0 | (c >> 18);
        out[pos++] = 0x80 | ((c >> 12) & 63);
        out[pos++] = 0x80 | ((c >> 6) & 63);
        out[pos++] = 0x80 | (c & 63);
        i++;
      } else {
        if (pos + 3 > limit) break;
        if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd; // 対になっていないサロゲート
        out[pos++] = 0xe0 | (c >> 12);
        out[pos++] = 0x80 | ((c >> 6) & 63);
        out[pos++] = 0x80 | (c & 63);
      }
    }
    return [i, pos];
  };
  class TextEncoder {
    get encoding() { return "utf-8"; }
    encode(s = "") {
      s = String(s);
      const n = s.length;
      if (n > 1024) return core.encode(s);
      const out = new Uint8Array(utf8Length(s, n));
      utf8Write(s, n, out, 0, out.length);
      return out;
    }
    encodeInto(s, dest) {
      s = String(s);
      const n = s.length;
      // 長い文字列は Rust 側で変換して書き込む（必ず収まるときだけ）
      if (n >= 64 && n * 3 <= dest.length) {
        const bytes = core.encode(s);
        dest.set(bytes);
        return { read: n, written: bytes.length };
      }
      const [read, written] = utf8Write(s, n, dest, 0, dest.length);
      return { read, written };
    }
  }
  class TextDecoder {
    constructor(label = "utf-8") { this.encoding = label; }
    decode(buf) {
      if (buf == null) return "";
      const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf.buffer ?? buf, buf.byteOffset ?? 0, buf.byteLength);
      return core.decode(u8);
    }
  }
  g.TextEncoder = TextEncoder;
  g.TextDecoder = TextDecoder;

  // ---- URLSearchParams / URL ----
  const dec = (s) => { try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch { return s; } };
  const enc = (s) => encodeURIComponent(s).replace(/%20/g, "+");
  class URLSearchParams {
    constructor(init) {
      this._l = [];
      if (init == null) return;
      if (typeof init === "string") {
        for (const part of init.replace(/^\?/, "").split("&")) {
          if (!part) continue;
          const i = part.indexOf("=");
          this._l.push(i < 0 ? [dec(part), ""] : [dec(part.slice(0, i)), dec(part.slice(i + 1))]);
        }
      } else if (typeof init[Symbol.iterator] === "function") {
        for (const [k, v] of init) this._l.push([String(k), String(v)]);
      } else {
        for (const k of Object.keys(init)) this._l.push([k, String(init[k])]);
      }
    }
    get size() { return this._l.length; }
    append(k, v) { this._l.push([String(k), String(v)]); }
    delete(k) { this._l = this._l.filter(([x]) => x !== k); }
    get(k) { const e = this._l.find(([x]) => x === k); return e ? e[1] : null; }
    getAll(k) { return this._l.filter(([x]) => x === k).map(([, v]) => v); }
    has(k) { return this._l.some(([x]) => x === k); }
    set(k, v) { this.delete(k); this.append(k, v); }
    forEach(cb) { for (const [k, v] of this._l) cb(v, k, this); }
    entries() { return this._l.map((e) => [...e])[Symbol.iterator](); }
    keys() { return this._l.map(([k]) => k)[Symbol.iterator](); }
    values() { return this._l.map(([, v]) => v)[Symbol.iterator](); }
    [Symbol.iterator]() { return this.entries(); }
    toString() { return this._l.map(([k, v]) => `${enc(k)}=${enc(v)}`).join("&"); }
  }

  const ABS = /^([a-zA-Z][a-zA-Z\d+\-.]*:)\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/;
  function normalizePath(p) {
    const out = [];
    for (const seg of p.split("/").slice(1)) {
      if (seg === "..") out.pop();
      else if (seg !== ".") out.push(seg);
    }
    const last = p.split("/").pop();
    if (last === "." || last === "..") out.push("");
    return "/" + out.join("/");
  }
  class URL {
    constructor(input, base) {
      input = String(input).trim();
      let m = ABS.exec(input);
      if (!m) {
        if (base === undefined) throw new TypeError(`Invalid URL: ${input}`);
        const b = base instanceof URL ? base : new URL(base);
        let abs;
        if (input.startsWith("//")) abs = b.protocol + input;
        else if (input.startsWith("/")) abs = b.origin + input;
        else if (input.startsWith("?")) abs = b.origin + b.pathname + input;
        else if (input.startsWith("#")) abs = b.origin + b.pathname + b.search + input;
        else if (input === "") abs = b.origin + b.pathname + b.search;
        else abs = b.origin + b.pathname.replace(/[^/]*$/, "") + input;
        m = ABS.exec(abs);
        if (!m) throw new TypeError(`Invalid URL: ${input}`);
      }
      this.protocol = m[1].toLowerCase();
      this.host = m[2].toLowerCase();
      this.pathname = normalizePath(m[3] || "/");
      this.searchParams = new URLSearchParams(m[4] || "");
      this.hash = m[5] && m[5] !== "#" ? m[5] : "";
      this.username = "";
      this.password = "";
    }
    get hostname() { return this.host.replace(/:\d+$/, ""); }
    get port() { const m = /:(\d+)$/.exec(this.host); return m ? m[1] : ""; }
    get origin() { return `${this.protocol}//${this.host}`; }
    get search() { const s = this.searchParams.toString(); return s ? `?${s}` : ""; }
    set search(v) { this.searchParams = new URLSearchParams(String(v)); }
    get href() { return this.origin + this.pathname + this.search + this.hash; }
    toString() { return this.href; }
    toJSON() { return this.href; }
  }
  g.URL = URL;
  g.URLSearchParams = URLSearchParams;

  // ---- Headers ----
  // Set-Cookie だけは結合せずに 1 つずつ持つ（fetch の仕様と同じ）
  class Headers {
    constructor(init) {
      this._m = new Map();
      this._cookies = [];
      if (init == null) return;
      if (init instanceof Headers || Array.isArray(init) || typeof init[Symbol.iterator] === "function") {
        for (const [k, v] of init) this.append(k, v);
      } else {
        for (const k of Object.keys(init)) this.append(k, init[k]);
      }
    }
    append(k, v) {
      k = String(k).toLowerCase();
      if (k === "set-cookie") { this._cookies.push(String(v)); return; }
      const cur = this._m.get(k);
      this._m.set(k, cur === undefined ? String(v) : `${cur}, ${v}`);
    }
    delete(k) {
      k = String(k).toLowerCase();
      if (k === "set-cookie") this._cookies = [];
      else this._m.delete(k);
    }
    get(k) {
      k = String(k).toLowerCase();
      if (k === "set-cookie") return this._cookies.length ? this._cookies.join(", ") : null;
      const v = this._m.get(k);
      return v === undefined ? null : v;
    }
    getSetCookie() { return [...this._cookies]; }
    has(k) { k = String(k).toLowerCase(); return k === "set-cookie" ? this._cookies.length > 0 : this._m.has(k); }
    set(k, v) {
      k = String(k).toLowerCase();
      if (k === "set-cookie") this._cookies = [String(v)];
      else this._m.set(k, String(v));
    }
    forEach(cb) { for (const [k, v] of this) cb(v, k, this); }
    *entries() {
      yield* [...this._m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
      for (const c of this._cookies) yield ["set-cookie", c];
    }
    *keys() { for (const [k] of this.entries()) yield k; }
    *values() { for (const [, v] of this.entries()) yield v; }
    [Symbol.iterator]() { return this.entries(); }
  }
  g.Headers = Headers;

  // ---- Blob / File ----
  const toBytes = (part) => {
    if (part instanceof Uint8Array) return part;
    if (part instanceof ArrayBuffer) return new Uint8Array(part);
    if (ArrayBuffer.isView(part)) return new Uint8Array(part.buffer, part.byteOffset, part.byteLength);
    if (part instanceof Blob) return part._bytes;
    return new TextEncoder().encode(String(part));
  };
  class Blob {
    constructor(parts = [], opts = {}) {
      const chunks = parts.map(toBytes);
      let total = 0;
      for (const c of chunks) total += c.byteLength;
      const out = new Uint8Array(total);
      let pos = 0;
      for (const c of chunks) { out.set(c, pos); pos += c.byteLength; }
      this._bytes = out;
      this.type = String(opts.type ?? "").toLowerCase();
    }
    get size() { return this._bytes.byteLength; }
    async text() { return new TextDecoder().decode(this._bytes); }
    async arrayBuffer() { return this._bytes.slice().buffer; }
    async bytes() { return this._bytes.slice(); }
    slice(start = 0, end = this.size, type = "") {
      const b = new Blob([], { type });
      b._bytes = this._bytes.slice(start, end);
      return b;
    }
    stream() { const bytes = this._bytes; return new ReadableStream({ start(c) { c.enqueue(bytes); c.close(); } }); }
    get [Symbol.toStringTag]() { return "Blob"; }
  }
  class File extends Blob {
    constructor(parts, name, opts = {}) {
      super(parts, opts);
      this.name = String(name);
      this.lastModified = opts.lastModified ?? Date.now();
      this.webkitRelativePath = "";
    }
    get [Symbol.toStringTag]() { return "File"; }
  }
  g.Blob = Blob;
  g.File = File;

  // ---- FormData ----
  class FormData {
    constructor() { this._e = []; }
    static _value(v, filename) {
      if (v instanceof Blob) {
        if (v instanceof File && filename === undefined) return v;
        return new File([v], filename ?? (v instanceof File ? v.name : "blob"), { type: v.type });
      }
      return String(v);
    }
    append(k, v, filename) { this._e.push([String(k), FormData._value(v, filename)]); }
    set(k, v, filename) {
      k = String(k);
      const i = this._e.findIndex(([n]) => n === k);
      const val = FormData._value(v, filename);
      if (i < 0) { this._e.push([k, val]); return; }
      this._e[i] = [k, val];
      this._e = this._e.filter(([n], j) => n !== k || j === i);
    }
    get(k) { const e = this._e.find(([n]) => n === String(k)); return e ? e[1] : null; }
    getAll(k) { return this._e.filter(([n]) => n === String(k)).map(([, v]) => v); }
    has(k) { return this._e.some(([n]) => n === String(k)); }
    delete(k) { this._e = this._e.filter(([n]) => n !== String(k)); }
    forEach(cb) { for (const [k, v] of this._e) cb(v, k, this); }
    *entries() { yield* this._e.map(([k, v]) => [k, v]); }
    *keys() { for (const [k] of this._e) yield k; }
    *values() { for (const [, v] of this._e) yield v; }
    [Symbol.iterator]() { return this.entries(); }
  }
  g.FormData = FormData;

  /** multipart/form-data の本文を FormData にする */
  const parseMultipart = (bytes, contentType) => {
    const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
    if (!m) throw new TypeError("multipart の boundary がありません");
    const boundary = new TextEncoder().encode("--" + (m[1] ?? m[2]).trim());
    const fd = new FormData();
    const indexOf = (needle, from) => {
      outer: for (let i = from; i <= bytes.length - needle.length; i++) {
        for (let j = 0; j < needle.length; j++) if (bytes[i + j] !== needle[j]) continue outer;
        return i;
      }
      return -1;
    };
    const CRLFCRLF = new Uint8Array([13, 10, 13, 10]);
    let pos = indexOf(boundary, 0);
    while (pos >= 0) {
      let start = pos + boundary.length;
      // 終端（--boundary--）
      if (bytes[start] === 45 && bytes[start + 1] === 45) break;
      if (bytes[start] === 13 && bytes[start + 1] === 10) start += 2;
      const headerEnd = indexOf(CRLFCRLF, start);
      if (headerEnd < 0) break;
      const head = new TextDecoder().decode(bytes.subarray(start, headerEnd));
      const next = indexOf(boundary, headerEnd + 4);
      if (next < 0) break;
      // 本文の末尾の CRLF を除く
      const body = bytes.slice(headerEnd + 4, next - 2);
      const headers = {};
      for (const line of head.split("\r\n")) {
        const i = line.indexOf(":");
        if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
      }
      const disp = headers["content-disposition"] ?? "";
      const name = /\bname="([^"]*)"/i.exec(disp)?.[1];
      const filename = /\bfilename="([^"]*)"/i.exec(disp)?.[1];
      if (name !== undefined) {
        if (filename !== undefined) fd.append(name, new File([body], filename, { type: headers["content-type"] ?? "application/octet-stream" }));
        else fd.append(name, new TextDecoder().decode(body));
      }
      pos = next;
    }
    return fd;
  };

  // ---- AbortController ----
  class AbortSignal {
    constructor() { this.aborted = false; this.reason = undefined; this._l = []; this.onabort = null; }
    addEventListener(type, fn) { if (type === "abort") this._l.push(fn); }
    removeEventListener(type, fn) { this._l = this._l.filter((f) => f !== fn); }
    throwIfAborted() { if (this.aborted) throw this.reason; }
    _abort(reason) {
      if (this.aborted) return;
      this.aborted = true;
      this.reason = reason ?? new Error("This operation was aborted");
      const ev = { type: "abort", target: this };
      this.onabort?.(ev);
      for (const fn of this._l.splice(0)) fn(ev);
    }
    static timeout(ms) { const c = new AbortController(); g.setTimeout(() => c.abort(new Error("timeout")), ms); return c.signal; }
  }
  class AbortController {
    constructor() { this.signal = new AbortSignal(); }
    abort(reason) { this.signal._abort(reason); }
  }
  g.AbortSignal = AbortSignal;
  g.AbortController = AbortController;

  // ---- ReadableStream（Response.body などが使う最小限のもの）----
  class ReadableStreamDefaultController {
    constructor(s) { this._s = s; }
    enqueue(chunk) { this._s._push(chunk); }
    close() { this._s._close(); }
    error(e) { this._s._fail(e); }
    get desiredSize() { return this._s._queue.length ? 0 : 1; }
    get byobRequest() { return null; }
  }
  class ReadableStream {
    constructor(source = {}) {
      this._source = source;
      this._queue = [];
      this._waiters = [];
      this._done = false;
      this._err = undefined;
      this._started = false;
      this._pulling = false;
      this._pullAgain = false;
      this._ctrl = new ReadableStreamDefaultController(this);
      Promise.resolve(source.start?.(this._ctrl)).then(
        () => { this._started = true; if (this._waiters.length) this._pull(); },
        (e) => this._fail(e),
      );
    }
    _pull() {
      if (!this._started || this._done || this._err !== undefined || !this._source.pull) return;
      if (this._pulling) { this._pullAgain = true; return; }
      this._pulling = true;
      Promise.resolve()
        .then(() => this._source.pull(this._ctrl))
        .then(() => {
          this._pulling = false;
          if (this._pullAgain) { this._pullAgain = false; if (this._waiters.length) this._pull(); }
        }, (e) => this._fail(e));
    }
    _push(chunk) {
      if (this._done) return;
      const w = this._waiters.shift();
      if (w) w.resolve({ value: chunk, done: false });
      else this._queue.push(chunk);
    }
    _close() {
      this._done = true;
      if (!this._queue.length) for (const w of this._waiters.splice(0)) w.resolve({ value: undefined, done: true });
    }
    _fail(e) {
      this._err = e ?? new Error("stream error");
      for (const w of this._waiters.splice(0)) w.reject(this._err);
    }
    _read() {
      if (this._queue.length) {
        const value = this._queue.shift();
        if (!this._queue.length && this._done) {
          for (const w of this._waiters.splice(0)) w.resolve({ value: undefined, done: true });
        }
        return Promise.resolve({ value, done: false });
      }
      if (this._err !== undefined) return Promise.reject(this._err);
      if (this._done) return Promise.resolve({ value: undefined, done: true });
      const p = new Promise((resolve, reject) => this._waiters.push({ resolve, reject }));
      this._pull();
      return p;
    }
    get locked() { return !!this._reader; }
    getReader() {
      if (this._reader) throw new TypeError("ReadableStream is locked");
      const stream = this;
      this._reader = {
        read: () => stream._read(),
        releaseLock() { stream._reader = null; },
        cancel: (r) => stream.cancel(r),
        // 同期的に読める断片が残っているか（MoadaRouter 独自）
        get hasQueued() { return stream._queue.length > 0; },
      };
      return this._reader;
    }
    cancel(reason) {
      this._done = true;
      this._queue = [];
      return Promise.resolve(this._source.cancel?.(reason));
    }
    async *[Symbol.asyncIterator]() {
      const r = this.getReader();
      for (;;) {
        const { value, done } = await r.read();
        if (done) return;
        yield value;
      }
    }
  }
  g.ReadableStream = ReadableStream;

  // ---- Body / Request / Response ----
  // 本文は文字列か Uint8Array で持つ
  const normalizeBody = (body) => {
    if (body == null) return null;
    if (typeof body === "string" || body instanceof Uint8Array) return body;
    if (body instanceof URLSearchParams) return body.toString();
    if (body instanceof Blob) return body._bytes;
    if (body instanceof FormData) return encodeMultipart(body).bytes;
    if (body instanceof ArrayBuffer) return new Uint8Array(body);
    if (ArrayBuffer.isView(body)) return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
    return String(body);
  };
  class Body {
    _initBody(body, headers) {
      this._body = normalizeBody(body);
      this.bodyUsed = false;
      if (body instanceof FormData && !headers.has("content-type")) {
        headers.set("content-type", `multipart/form-data; boundary=${this._boundary ?? MULTIPART_BOUNDARY}`);
      } else if (body instanceof Blob && body.type && !headers.has("content-type")) {
        headers.set("content-type", body.type);
      } else if (body instanceof URLSearchParams && !headers.has("content-type")) {
        headers.set("content-type", "application/x-www-form-urlencoded;charset=UTF-8");
      } else if (typeof body === "string" && !headers.has("content-type")) {
        headers.set("content-type", "text/plain;charset=UTF-8");
      }
    }
    get body() {
      if (this._body == null) return null;
      const bytes = typeof this._body === "string" ? new TextEncoder().encode(this._body) : this._body;
      return new ReadableStream({ start(c) { c.enqueue(bytes); c.close(); } });
    }
    async text() {
      this.bodyUsed = true;
      if (this._body == null) return "";
      return typeof this._body === "string" ? this._body : new TextDecoder().decode(this._body);
    }
    async json() { return JSON.parse(await this.text()); }
    async arrayBuffer() {
      this.bodyUsed = true;
      const b = this._body == null ? new Uint8Array() : typeof this._body === "string" ? new TextEncoder().encode(this._body) : this._body;
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    }
    async bytes() { return new Uint8Array(await this.arrayBuffer()); }
    async formData() {
      const ct = this.headers.get("content-type") || "";
      if (ct.includes("multipart/form-data")) {
        this.bodyUsed = true;
        const b = this._body == null ? new Uint8Array() : typeof this._body === "string" ? new TextEncoder().encode(this._body) : this._body;
        return parseMultipart(b, ct);
      }
      const fd = new FormData();
      for (const [k, v] of new URLSearchParams(await this.text())) fd.append(k, v);
      return fd;
    }
    async blob() {
      const b = await this.bytes();
      return new Blob([b], { type: this.headers.get("content-type") ?? "" });
    }
  }

  // FormData を送るとき（fetch など）の multipart 形式
  const MULTIPART_BOUNDARY = "----MoadaFormBoundary" + Math.random().toString(36).slice(2);
  const encodeMultipart = (fd) => {
    const enc = new TextEncoder();
    const parts = [];
    const esc = (s) => s.replace(/"/g, "%22").replace(/\r?\n/g, "%0A");
    for (const [k, v] of fd) {
      if (typeof v === "string") {
        parts.push(enc.encode(`--${MULTIPART_BOUNDARY}\r\nContent-Disposition: form-data; name="${esc(k)}"\r\n\r\n${v}\r\n`));
      } else {
        parts.push(enc.encode(`--${MULTIPART_BOUNDARY}\r\nContent-Disposition: form-data; name="${esc(k)}"; filename="${esc(v.name)}"\r\nContent-Type: ${v.type || "application/octet-stream"}\r\n\r\n`));
        parts.push(v._bytes, enc.encode("\r\n"));
      }
    }
    parts.push(enc.encode(`--${MULTIPART_BOUNDARY}--\r\n`));
    return { bytes: new Blob(parts)._bytes };
  };

  class Request extends Body {
    constructor(input, init = {}) {
      super();
      const src = input instanceof Request ? input : null;
      this.url = src ? src.url : new URL(String(input)).href;
      this.method = String(init.method ?? src?.method ?? "GET").toUpperCase();
      this.headers = new Headers(init.headers ?? src?.headers);
      this.signal = init.signal ?? src?.signal ?? new AbortSignal();
      this.redirect = init.redirect ?? src?.redirect ?? "follow";
      this._initBody(init.body !== undefined ? init.body : src?._body ?? null, this.headers);
    }
    clone() { return new Request(this); }
  }
  class Response extends Body {
    constructor(body = null, init = {}) {
      super();
      this.status = init.status ?? 200;
      this.statusText = init.statusText ?? "";
      this.headers = new Headers(init.headers);
      this.type = "default";
      this.redirected = false;
      this.url = "";
      this._initBody(body, this.headers);
    }
    get ok() { return this.status >= 200 && this.status < 300; }
    clone() { const r = new Response(this._body, this); r.url = this.url; return r; }
    static json(data, init = {}) {
      const headers = new Headers(init.headers);
      if (!headers.has("content-type")) headers.set("content-type", "application/json; charset=utf-8");
      return new Response(JSON.stringify(data), { ...init, headers });
    }
    static redirect(url, status = 302) {
      return new Response(null, { status, headers: { location: String(url) } });
    }
    static error() { return new Response(null, { status: 0 }); }
  }
  g.Request = Request;
  g.Response = Response;

  // ---- fetch（Rust の reqwest で実行）----
  g.fetch = async (input, init = {}) => {
    const req = new Request(input, init);
    req.signal.throwIfAborted();
    let body = null;
    if (req._body != null && req.method !== "GET" && req.method !== "HEAD") body = typeof req._body === "string" ? new TextEncoder().encode(req._body) : req._body;
    const op = core.ops.op_moada_fetch({ url: req.url, method: req.method, headers: [...req.headers], body });
    const res = await (req.signal.aborted
      ? Promise.reject(req.signal.reason)
      : new Promise((resolve, reject) => {
          req.signal.addEventListener("abort", () => reject(req.signal.reason));
          op.then(resolve, reject);
        }));
    const r = new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
    r.url = res.url;
    r.redirected = res.redirected;
    return r;
  };

  // 未処理の Promise 拒否でイベントループ（＝同じ isolate の他のリクエスト）を止めない
  core.setUnhandledPromiseRejectionHandler((_promise, reason) => {
    console.error("Unhandled promise rejection:", reason?.stack ?? reason);
    return true;
  });

  // ---- Rust への応答 ----
  g.__moada_head = (id, status, headers) => core.ops.op_moada_head(id, JSON.stringify({ status, headers }));
  g.__moada_write = (id, chunk) =>
    typeof chunk === "string" ? core.ops.op_moada_chunk_str(id, chunk) : core.ops.op_moada_chunk(id, chunk);
  g.__moada_end = (id) => core.ops.op_moada_end(id);
  // リクエスト本文（バイト列）。本文がなければ null
  g.__moada_body = (id) => {
    const b = core.ops.op_moada_body(id);
    return b.byteLength ? b : null;
  };
  g.__moada_pump = () => {
    for (let s; (s = core.ops.op_moada_next()) !== ""; ) {
      const i = s.indexOf("\n");
      g.__moada_handle(+s.slice(0, i), s.slice(i + 1));
    }
  };
  g.__moada_respond = (id, res) => {
    g.__moada_head(id, res.status, res.headers);
    if (res.body) g.__moada_write(id, res.body);
    g.__moada_end(id);
  };
})(globalThis);
