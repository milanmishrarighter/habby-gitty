import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import pkg from "./package.json";

export default defineConfig({
  plugins: [react()],
  // Relative asset paths, so the bundle loads from inside the Android app.
  base: "./",
  // The speech model runs on the plain CPU runtime, half the size of the GPU one.
  resolve: { alias: { "onnxruntime-web/webgpu": "onnxruntime-web/wasm" } },
  worker: { format: "es" },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
});
