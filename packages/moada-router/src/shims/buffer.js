// react-dom/server.node は文字列の UTF-8 バイト数を Buffer.byteLength で数える。
// サーバーバンドルにだけ注入する（Node の Buffer の他の機能はない）。
// moada start（Rust）では Deno.core の高速な関数を、それ以外（Cloudflare Workers など）では TextEncoder を使う
const core = globalThis.Deno?.core;
const encoder = core ? null : new TextEncoder();

export const Buffer = {
  byteLength(value) {
    if (typeof value !== "string") return value.byteLength;
    return core ? core.byteLength(value) : encoder.encode(value).byteLength;
  },
};
