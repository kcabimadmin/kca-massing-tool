// Worker: reads the DXF away from the interface so the page never freezes
import { decode, parseDxf } from './dxf.js';

onmessage = e => {
  try {
    const d = parseDxf(decode(e.data));
    postMessage({ ok: d }, [d.segs.buffer, d.segLayer.buffer, d.segColour.buffer]);
  } catch (err) {
    postMessage({ error: err.message || 'This DXF could not be read.' });
  }
};
