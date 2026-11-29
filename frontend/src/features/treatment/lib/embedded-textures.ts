import * as THREE from "three";
import type { GLTFLoader, GLTFLoaderPlugin, GLTFParser } from "three-stdlib";

// GLTFLoader turns every image packed inside a .glb into a blob: URL and loads it
// through an image loader, so each texture shows up as its own request in the
// network panel. The bytes are already in memory, so decode them straight into an
// ImageBitmap instead — same texture, no request. Images referenced by URI, and
// browsers without createImageBitmap, fall through to the loader's own path.

interface ImageDef {
  bufferView?: number;
  mimeType?: string;
  extras?: Record<string, unknown>;
}

// The work happens by patching the parser below; the plugin itself only has to exist.
const plugin = { name: "PREDENT_embedded_textures", beforeRoot: () => null };

function decodeEmbeddedImages(parser: GLTFParser): GLTFLoaderPlugin {
  if (typeof createImageBitmap === "undefined") return plugin;

  const original = parser.loadImageSource.bind(parser);
  const cache = new Map<number, Promise<THREE.Texture>>();

  parser.loadImageSource = (sourceIndex, loader) => {
    const sourceDef: ImageDef = parser.json.images[sourceIndex];
    if (sourceDef.bufferView === undefined) return original(sourceIndex, loader);

    const cached = cache.get(sourceIndex);
    // Same as GLTFLoader: a second texture using one image gets its own clone.
    if (cached) return cached.then((texture) => texture.clone());

    const promise = parser
      .getDependency("bufferView", sourceDef.bufferView)
      .then((data: ArrayBuffer) =>
        createImageBitmap(new Blob([data], { type: sourceDef.mimeType }), {
          premultiplyAlpha: "none",
        }),
      )
      .then((bitmap) => {
        const texture = new THREE.Texture(bitmap);
        texture.needsUpdate = true;
        if (sourceDef.extras) Object.assign(texture.userData, sourceDef.extras);
        texture.userData.mimeType = sourceDef.mimeType;
        return texture;
      });
    cache.set(sourceIndex, promise);
    return promise;
  };

  return plugin;
}

/** Pass to useGLTF / useGLTF.preload as `extendLoader`. */
export function extendGLTFLoader(loader: GLTFLoader) {
  loader.register(decodeEmbeddedImages);
}
