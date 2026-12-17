// React はリクエストごとの状態を描画中に同期的に読むだけなので、run の間だけ値を持てば足りる
export class AsyncLocalStorage {
  constructor() { this._store = undefined; }
  getStore() { return this._store; }
  run(store, fn, ...args) {
    const prev = this._store;
    this._store = store;
    try { return fn(...args); } finally { this._store = prev; }
  }
  enterWith(store) { this._store = store; }
  disable() { this._store = undefined; }
}
export default { AsyncLocalStorage };
