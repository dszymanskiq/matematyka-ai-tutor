import { copyFile, mkdir } from "node:fs/promises";

const assets = new URL("../public/vad/", import.meta.url);
const packages = new URL("../node_modules/", import.meta.url);

const files = [
  ["@ricky0123/vad-web/dist/", "silero_vad_v5.onnx"],
  ["@ricky0123/vad-web/dist/", "vad.worklet.bundle.min.js"],
  ["onnxruntime-web/dist/", "ort-wasm-simd-threaded.mjs"],
  ["onnxruntime-web/dist/", "ort-wasm-simd-threaded.wasm"],
];

await mkdir(assets, { recursive: true });
await Promise.all(
  files.map(([folder, name]) =>
    copyFile(new URL(folder + name, packages), new URL(name, assets)),
  ),
);
