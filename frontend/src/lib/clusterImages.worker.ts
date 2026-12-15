import { clusterImages } from "./clusterImages";
import type { ImageClusterRequest, ImageClusterResponse } from "./clusterImages";

const ctx = self as unknown as Worker;

ctx.onmessage = (event: MessageEvent<ImageClusterRequest>) => {
  const { requestId, files, criteria } = event.data;
  const response: ImageClusterResponse = { requestId, groups: clusterImages(files, criteria) };
  ctx.postMessage(response);
};
