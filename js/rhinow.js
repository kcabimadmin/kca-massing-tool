// Worker: writes the Rhino file away from the page. rhino3dm builds its bindings at run time, which the page's
// security rules do not allow; a worker has rules of its own.
import { make3dm } from './rhino.js';

let rh = null;
onmessage = async e => {
  try {
    if (!rh) { const { default: rhino3dm } = await import('../lib/rhino3dm.js'); rh = await rhino3dm(); }
    const { bytes, problems } = make3dm(rh, e.data);
    postMessage({ ok: bytes, problems }, [bytes.buffer]);
  } catch (err) {
    postMessage({ error: err?.message || String(err) || 'The Rhino file could not be written.' });
  }
};
