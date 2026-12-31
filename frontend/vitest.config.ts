import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// TESTS=fast leaves out every file that asks for jsdom, TESTS=dom runs only those (npm run test:fast
// and test:dom). Without it, everything runs.
const root = fileURLToPath(new URL(".", import.meta.url));
const wanted = process.env.TESTS;
const usesDom = (file: string) =>
  readFileSync(`${root}${file}`, "utf8").startsWith("// @vitest-environment jsdom");
const include = globSync("src/**/*.test.{ts,tsx}", { cwd: root }).filter(
  (file) => !wanted || usesDom(file) === (wanted === "dom"),
);

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    include,
    environment: "node",
    // Loads jsdom once per worker, not once per file: less than half the time and CPU. Each file
    // still gets its own context; a worker is replaced when its memory passes the limit.
    pool: "vmForks",
    vmMemoryLimit: "1GB",
    // theme tests read the stylesheets as raw text
    css: { include: [/src\/themes\/.*\.css/] },
    setupFiles: ["./src/test-setup.ts"],
    // Headroom for a loaded machine; a hung test still fails, just after 15 s instead of 5 s.
    testTimeout: 15000,
  },
});
