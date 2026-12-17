// useActionState のキーを作るためだけに使われる。暗号学的な強さは要らないので FNV-1a で代用する
export function createHash() {
  let data = "";
  return {
    update(s) { data += String(s); return this; },
    digest() {
      let h1 = 0x811c9dc5, h2 = 0x01000193;
      for (let i = 0; i < data.length; i++) {
        const c = data.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 0x01000193);
        h2 = Math.imul(h2 ^ c, 0x5bd1e995);
      }
      return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
    },
  };
}
export default { createHash };
