// react-dom/server.node 用の最小限の shim（V8 isolate には Node の組み込みモジュールがない）
export const TextEncoder = globalThis.TextEncoder;
export const TextDecoder = globalThis.TextDecoder;
export default { TextEncoder, TextDecoder };
