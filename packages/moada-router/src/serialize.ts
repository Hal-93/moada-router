// loader / action のデータを JSON に載せるためのエンコード（React Router v7 の turbo-stream に相当）。
// JSON にない値は { "$t": 種類, "v": 値 } に置き換える。
//   U undefined / N NaN・±Infinity・-0 / B BigInt / D Date / R RegExp / L URL
//   M Map / S Set / E Error / P Promise（結果は後から別の行で届く）/ O "$t" キーを持つ普通のオブジェクト

type Tagged = { $t: string; v?: unknown };

/** Promise を見つけたときに呼ばれ、その Promise の id を返す */
export type PromiseSink = (p: PromiseLike<unknown>) => string;
/** id から Promise を返す（ブラウザ側） */
export type PromiseSource = (id: string) => Promise<unknown>;

export function encode(value: unknown, onPromise?: PromiseSink): unknown {
  const seen = new Set<object>();
  const walk = (v: unknown): unknown => {
    switch (typeof v) {
      case "string":
      case "boolean":
        return v;
      case "number":
        if (Number.isFinite(v) && !Object.is(v, -0)) return v;
        return { $t: "N", v: Object.is(v, -0) ? "-0" : String(v) };
      case "undefined":
        return { $t: "U" };
      case "bigint":
        return { $t: "B", v: v.toString() };
      case "function":
      case "symbol":
        return { $t: "U" };
    }
    if (v === null) return null;
    const o = v as object;
    if (typeof (o as any).then === "function") {
      if (!onPromise) throw new TypeError("この場所では Promise を返せません");
      return { $t: "P", v: onPromise(o as PromiseLike<unknown>) };
    }
    if (o instanceof Date) return { $t: "D", v: Number.isNaN(o.getTime()) ? null : o.toISOString() };
    if (o instanceof RegExp) return { $t: "R", v: [o.source, o.flags] };
    if (typeof URL !== "undefined" && o instanceof URL) return { $t: "L", v: o.href };
    if (o instanceof Error) return { $t: "E", v: { name: o.name, message: o.message, stack: o.stack } };
    if (seen.has(o)) throw new TypeError("循環参照のあるデータは送れません");
    seen.add(o);
    try {
      if (Array.isArray(o)) return o.map(walk);
      if (o instanceof Map) return { $t: "M", v: [...o].map(([k, x]) => [walk(k), walk(x)]) };
      if (o instanceof Set) return { $t: "S", v: [...o].map(walk) };
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(o)) {
        const x = (o as any)[k];
        if (typeof x === "function" || typeof x === "symbol") continue;
        out[k] = walk(x);
      }
      return "$t" in out ? { $t: "O", v: out } : out;
    } finally {
      seen.delete(o);
    }
  };
  return walk(value);
}

export function decode(value: unknown, getPromise?: PromiseSource): unknown {
  const walk = (v: unknown): unknown => {
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(walk);
    const t = (v as Tagged).$t;
    if (typeof t === "string") {
      const x = (v as Tagged).v as any;
      switch (t) {
        case "U":
          return undefined;
        case "N":
          return x === "-0" ? -0 : Number(x);
        case "B":
          return BigInt(x);
        case "D":
          return new Date(x ?? NaN);
        case "R":
          return new RegExp(x[0], x[1]);
        case "L":
          return new URL(x);
        case "M":
          return new Map(x.map(([k, y]: [unknown, unknown]) => [walk(k), walk(y)]));
        case "S":
          return new Set(x.map(walk));
        case "E": {
          const Ctor = ({ TypeError, RangeError, SyntaxError, ReferenceError } as Record<string, ErrorConstructor>)[x.name] ?? Error;
          const e = new Ctor(x.message);
          if (x.stack) e.stack = x.stack;
          return e;
        }
        case "P":
          if (!getPromise) throw new TypeError("Promise を受け取れない場所です");
          return getPromise(x);
        case "O":
          return walkObject(x);
      }
    }
    return walkObject(v as Record<string, unknown>);
  };
  const walkObject = (o: Record<string, unknown>) => {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o)) out[k] = walk(o[k]);
    return out;
  };
  return walk(value);
}
