import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const { SERVER_PORT = "3000" } = loadEnv(mode, "..", "SERVER_");
  const target = `http://127.0.0.1:${SERVER_PORT}`;
  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { "/api": target, "/ws": { target, ws: true } },
    },
  };
});
