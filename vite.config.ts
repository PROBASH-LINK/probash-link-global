import { defineConfig } from "vite";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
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
