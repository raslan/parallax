// Oxlint with a per-file, per-rule baseline (oxlint-suppressions.json), which Oxlint lacks.
//
//   node scripts/lint.mjs [--fix] [files]   fail on anything above the baseline
//   node scripts/lint.mjs --update          lower the baseline to today's counts
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const baselinePath = path.join(root, "oxlint-suppressions.json");
const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
const args = process.argv.slice(2);
const update = args.includes("--update");

const run = spawnSync(
  path.join(root, "node_modules/.bin/oxlint"),
  ["--format", "json", ...(update ? [] : args)],
  { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 },
);
let diagnostics;
try {
  ({ diagnostics } = JSON.parse(run.stdout));
} catch {
  console.error(run.stdout || run.stderr || run.error);
  process.exit(1);
}

const groups = new Map();
for (const d of diagnostics) {
  const file = d.filename ? path.relative(root, path.resolve(root, d.filename)) : "";
  const key = `${file}\n${d.code}`;
  if (!groups.has(key)) groups.set(key, { file, code: d.code, found: [] });
  groups.get(key).found.push(d);
}

if (update) {
  const lowered = {};
  for (const [file, rules] of Object.entries(baseline)) {
    for (const [code, count] of Object.entries(rules)) {
      const now = groups.get(`${file}\n${code}`)?.found.length ?? 0;
      if (now) (lowered[file] ??= {})[code] = Math.min(count, now);
    }
  }
  writeFileSync(baselinePath, JSON.stringify(lowered, null, 2) + "\n");
  process.exit(0);
}

let errors = 0;
for (const { file, code, found } of groups.values()) {
  const allowed = baseline[file]?.[code] ?? 0;
  if (found.length <= allowed) continue;
  for (const d of found) {
    const at = d.labels?.[0]?.span;
    console.log(
      `${file}:${at?.line ?? 0}:${at?.column ?? 0} ${d.severity} ${code ?? "directive"}: ${d.message}`,
    );
    if (d.severity === "error") errors++;
  }
  if (allowed) console.log(`  ${file} allows ${allowed} of ${code}, found ${found.length}`);
}
process.exit(errors ? 1 : 0);
