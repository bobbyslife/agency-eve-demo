import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    setupFiles: ["./tests/setup.ts"],
    pool: "forks",
    exclude: ["**/.omo/session-work/**", "**/.eve/**", "**/node_modules/**"],
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },
  },
})
