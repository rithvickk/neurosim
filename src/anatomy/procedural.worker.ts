/// <reference lib="webworker" />
import { buildProceduralData, transferables } from './proceduralData';

/** Builds the procedural anatomy off the main thread so the page stays responsive. */
self.onmessage = () => {
  const data = buildProceduralData();
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(data, transferables(data));
};
