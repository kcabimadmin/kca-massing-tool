// Worker for the sun hours (hours.js): casts its share of the rays and sends back the suns each point sees
import { castAll } from './sunpos.js';
onmessage = e => {
  const { bvh, pts, suns } = e.data;
  const res = castAll(bvh, pts, suns, p => postMessage({ progress: p }));
  postMessage({ res }, [res.buffer]);
};
