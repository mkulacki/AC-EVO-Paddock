// Worker thread: decodes car thumbnails (BC7, ~250 ms each) and draws cars from above (~500 ms each) off the main thread, so telemetry recording
// and the web server never stall while the garage loads.
import { parentPort } from 'node:worker_threads';
import { renderThumb } from './bc7.js';
import { renderTop } from './cartop.js';

parentPort.on('message', ({ id, data, shape, W, H, tw, th }) => {
  try {
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const png = shape ? renderTop(bytes, shape) : renderThumb(bytes, W, H, tw, th);
    parentPort.postMessage({ id, png });
  } catch (e) {
    parentPort.postMessage({ id, error: e.message });
  }
});
