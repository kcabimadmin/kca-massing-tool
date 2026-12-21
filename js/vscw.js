// Worker for the neighbour VSC (vsc.js): works out its share of the points and sends back their VSC
import { vscAll } from './vsc.js';
onmessage = e => {
  const { bvh, pts, sky } = e.data;
  const res = vscAll(bvh, pts, sky, p => postMessage({ progress: p }));
  postMessage({ res }, [res.buffer]);
};
