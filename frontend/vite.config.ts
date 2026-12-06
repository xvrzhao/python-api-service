import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      // 开发环境走同源代理，避免为 localhost:5173 额外配置后端 CORS。
      "/api": {
        target: "http://localhost:8000",
        changeOrigin: true,
      },
    },
  },
});
