import { defineConfig } from "vite";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [
    tailwindcss(),
    reactRouter(),
    {
      name: "loopback-request-headers",
      apply: "serve",
      configureServer({ config, httpServer }) {
        // Localhost cookies are shared across ports on a developer's machine.
        if (
          config.server.host === "localhost" &&
          httpServer &&
          "maxHeaderSize" in httpServer
        ) {
          httpServer.maxHeaderSize = 64 * 1024;
        }
      },
    },
  ],
  server: {
    host: "localhost",
    port: 5175,
    strictPort: true,
    watch: { ignored: ["**/.local/**", "**/my-react-router-app/**"] },
    fs: {
      deny: [
        ".env",
        ".env.*",
        "**/.local/**",
        "**/my-react-router-app/**",
        "**/.git/**",
        "**/supabase/**",
        "**/scripts/**",
        "**/*.{crt,pem}",
      ],
    },
  },
});
