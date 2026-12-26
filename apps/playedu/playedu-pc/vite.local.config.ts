// MODIFIED: v0.0.2 本地快速构建配置：跳过面向 chrome 52 的 legacy 包与 polyfill（仅用于本机预览/验收）
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import gzipPlugin from "rollup-plugin-gzip";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: { plugins: [gzipPlugin()] },
  },
});
