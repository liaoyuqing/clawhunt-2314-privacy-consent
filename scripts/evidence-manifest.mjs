import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 汇总证据：把 docs/checks 与 docs/screenshots 下的文件清单与行数写进
 * docs/checks/evidence-manifest.json，方便评审直接核对每个证据文件的规模。
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else {
      const stat = fs.statSync(full);
      out.push({
        path: path.relative(root, full).replace(/\\/g, "/"),
        bytes: stat.size,
        lines: fs.readFileSync(full, "utf8").split("\n").length,
      });
    }
  }
  return out;
}

const checks = walk(path.join(root, "docs/checks")).filter((f) => f.path !== "docs/checks/evidence-manifest.json");
const screenshots = walk(path.join(root, "docs/screenshots"));

const manifest = {
  generatedBy: "scripts/evidence-manifest.mjs",
  checks,
  screenshots,
};

const outFile = path.join(root, "docs/checks/evidence-manifest.json");
fs.writeFileSync(outFile, JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log("evidence manifest written: " + checks.length + " checks, " + screenshots.length + " screenshots");