// renderToPipeableStream 以外の API が使う。MoadaRouter からは呼ばない
export class Readable {
  constructor() { throw new Error("MoadaRouter: stream.Readable は使えません"); }
}
export default { Readable };
