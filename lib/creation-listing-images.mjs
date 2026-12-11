import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";

import { readStudioRaster, resolveGalleryImageAsset } from "./gallery-thumbnail.mjs";

const LISTING_IMAGE_MAX_EDGE = 512;

export async function loadCreationListingImages({ outputDir, imageItems, signal }) {
  if (!outputDir || !imageItems.length) return [];
  const outputRoot = await realpath(outputDir).catch(() => null);
  if (!outputRoot) return [];

  const images = [];
  for (const item of imageItems) {
    signal?.throwIfAborted();
    const asset = resolveGalleryImageAsset({ outputDir: outputRoot, relativeImagePath: item.relativePath });
    if (!asset) continue;
    try {
      const path = await realpath(asset.sourcePath);
      const offset = relative(outputRoot, path);
      if (!offset || isAbsolute(offset) || offset === ".." || offset.startsWith(".." + sep)) continue;
      if (!(await stat(path)).isFile()) continue;
      const image = await readStudioRaster(await readFile(path, { signal }));
      if (Math.max(image.width, image.height) > LISTING_IMAGE_MAX_EDGE) {
        image.scaleToFit({ w: LISTING_IMAGE_MAX_EDGE, h: LISTING_IMAGE_MAX_EDGE });
      }
      const jpeg = await image.getBuffer("image/jpeg", { quality: 78 });
      images.push({ item, url: "data:image/jpeg;base64," + jpeg.toString("base64") });
    } catch {
      signal?.throwIfAborted();
    }
  }
  return images;
}
