// Ratchet on lint and type suppressions: the number of each kind may go down, never up.
//
//   node scripts/check-suppressions.mjs            check (exit 1 if a count rose)
//   node scripts/check-suppressions.mjs --update   write lower counts (refuses if one rose)
//
// A suppression is a deliberate hole in a gate, so adding one needs a reason (the linters check that)
// and a reviewer's eye on the baseline file in the diff. Counts are lines in tracked source files.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const KINDS = {
  "python noqa": { pattern: /#\s*noqa\b/, files: /^backend\/(app|tools|tests)\/.*\.py$/ },
  "python type ignore": {
    pattern: /#\s*(type:\s*ignore|pyright:\s*ignore)/,
    files: /^backend\/(app|tools|tests)\/.*\.py$/,
  },
  "eslint disable": {
    pattern: /(eslint|oxlint)-disable/,
    files: /^(frontend|site)\/(src|app|lib|components|scripts)\/.*\.(ts|tsx|mjs|js)$/,
  },
  "typescript suppression": {
    pattern: /@ts-(ignore|expect-error|nocheck)/,
    files: /^(frontend|site)\/(src|app|lib|components|scripts)\/.*\.(ts|tsx)$/,
  },
};
const BASELINE = new URL("./suppressions-baseline.json", import.meta.url);

const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8", maxBuffer: 1 << 28 })
  .split("\n")
  .filter(Boolean);

const now = {};
for (const [kind, { pattern, files }] of Object.entries(KINDS)) {
  let n = 0;
  for (const file of tracked) {
    if (!files.test(file) || !existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split("\n")) if (pattern.test(line)) n++;
  }
  now[kind] = n;
}

const old = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : null;
const rose = Object.keys(now).filter((k) => old && now[k] > (old[k] ?? 0));
const fell = Object.keys(now).filter((k) => old && now[k] < (old[k] ?? 0));

if (process.argv.includes("--update")) {
  if (rose.length) {
    console.error(`Refusing to raise the baseline: ${rose.map((k) => `${k} ${old[k]} -> ${now[k]}`).join(", ")}`);
    process.exit(1);
  }
  writeFileSync(BASELINE, JSON.stringify(now, null, 2) + "\n");
  console.log("Wrote scripts/suppressions-baseline.json", now);
} else if (rose.length) {
  console.error("More suppressions than the baseline allows (fix the cause, do not raise the baseline):");
  for (const k of rose) console.error(`  ${k}: ${old[k]} -> ${now[k]}`);
  process.exit(1);
} else if (fell.length) {
  console.log("Fewer suppressions than the baseline: run with --update to lock that in.");
  for (const k of fell) console.log(`  ${k}: ${old[k]} -> ${now[k]}`);
}
