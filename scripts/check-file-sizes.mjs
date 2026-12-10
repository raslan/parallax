// File size limit for backend source (Mechanical 7.1). ESLint's max-lines covers the frontend.
//
//   node scripts/check-file-sizes.mjs            check (exit 1 if a file is over the limit and larger than its baseline)
//   node scripts/check-file-sizes.mjs --update   write the baseline (refuses to raise a line count or add a file)
//
// The limit is what the best files here stay under. A file already over it is listed with its size in
// file-sizes-baseline.json and may shrink but not grow; fixing one means splitting it by responsibility.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const LIMIT = 800;
const SCOPE = /^backend\/app\/.*\.py$/;
const BASELINE = new URL("./file-sizes-baseline.json", import.meta.url);

const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8", maxBuffer: 1 << 28 })
  .split("\n")
  .filter((f) => SCOPE.test(f) && existsSync(f));

const now = {};
for (const file of tracked) {
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
  if (lines > LIMIT) now[file] = lines;
}

const old = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : null;
const rose = Object.keys(now).filter((f) => old && (old[f] === undefined || now[f] > old[f]));
const fell = Object.keys(old ?? {}).filter((f) => now[f] === undefined || now[f] < old[f]);

if (process.argv.includes("--update")) {
  if (rose.length) {
    console.error(`Refusing to raise the baseline: ${rose.map((f) => `${f} ${old[f] ?? "new"} -> ${now[f]}`).join(", ")}`);
    process.exit(1);
  }
  writeFileSync(BASELINE, JSON.stringify(now, null, 2) + "\n");
  console.log(`Wrote scripts/file-sizes-baseline.json: ${Object.keys(now).length} files over ${LIMIT} lines.`);
} else if (rose.length) {
  console.error(`Backend files over ${LIMIT} lines (split them; do not raise the baseline):`);
  for (const f of rose) console.error(`  ${f}: ${old[f] ?? `new, limit ${LIMIT}`} -> ${now[f]}`);
  process.exit(1);
} else if (fell.length) {
  console.log("Smaller than the baseline: run with --update to lock that in.");
  for (const f of fell) console.log(`  ${f}: ${old[f]} -> ${now[f] ?? `under ${LIMIT}`}`);
}
