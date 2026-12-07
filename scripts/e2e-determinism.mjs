#!/usr/bin/env node
/**
 * `npm run e2e`：把平台级确定性 E2E 跑两遍，并把可复核的确定性记录写进 docs/checks。
 *
 * - tests/e2e 只替换 wx 全局，其余加载真实页面/组件/服务模块；
 * - 记录 `e2e-transcript.log`（只含 PASS 行，无时间戳）、`e2e.log`（第一遍完整输出）、
 *   `e2e-determinism.log`（两遍 transcript 的 sha256；相同则 identical=true）。
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const checksDir = path.join(root, "docs", "checks");
const transcriptPath = path.join(checksDir, "e2e-transcript.log");
const vitestBin = path.join(root, "node_modules", "vitest", "vitest.mjs");

function runE2E() {
  if (!fs.existsSync(vitestBin)) {
    throw new Error("找不到 vitest 可执行文件：" + vitestBin);
  }
  const result = spawnSync(process.execPath, [vitestBin, "run", "tests/e2e"], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", CI: "1" },
  });
  if (result.error) throw result.error;
  const output = (result.stdout || "") + (result.stderr || "");
  return { status: result.status ?? 1, output: output.trimEnd() };
}

function transcriptDigest() {
  const text = fs.readFileSync(transcriptPath, "utf8");
  return {
    sha256: createHash("sha256").update(text, "utf8").digest("hex").toUpperCase(),
    lines: text.split("\n").filter((line) => line.length > 0).length,
  };
}

function statLine(lines, prefix) {
  const found = lines.find((line) => line.trimStart().startsWith(prefix));
  return found ? found.trim().replace(/\s+/g, " ") : prefix + " 缺失";
}

function statCount(line, digitsIndex) {
  const numbers = line.match(/\d+/g) || [];
  return numbers.length > digitsIndex ? numbers[digitsIndex] : "?";
}

fs.mkdirSync(checksDir, { recursive: true });

const run1 = runE2E();
const digest1 = transcriptDigest();
const firstTranscript = fs.readFileSync(transcriptPath, "utf8");

const run2 = runE2E();
const digest2 = transcriptDigest();
const secondTranscript = fs.readFileSync(transcriptPath, "utf8");

const identical = digest1.sha256 === digest2.sha256 && firstTranscript === secondTranscript;
const outputLines = run1.output.split("\n");
const testFiles = statLine(outputLines, "Test Files");
const tests = statLine(outputLines, "Tests ");

const logLines = [
  "$ npm run e2e  (node scripts/e2e-determinism.mjs -> npx vitest run tests/e2e x2)",
  "",
  run1.output,
  "EXIT=" + run1.status,
  "",
  "determinism: 第二遍 " + (identical ? "与第一遍逐字节一致" : "与第一遍不一致"),
  "run2 " + testFiles + " / " + tests + " EXIT=" + run2.status,
  "",
];
fs.writeFileSync(path.join(checksDir, "e2e.log"), logLines.join("\n"), "utf8");

const determinismLines = [
  "e2e transcript determinism check",
  "run1 sha256=" + digest1.sha256,
  "run2 sha256=" + digest2.sha256,
  "identical=" + (identical ? "true" : "false"),
  "lines=" + digest2.lines,
  "testfiles=" + statCount(testFiles, 0) + " tests=" + statCount(tests, 0),
];
fs.writeFileSync(path.join(checksDir, "e2e-determinism.log"), determinismLines.join("\n") + "\n", "utf8");

process.stdout.write(testFiles + "\n" + tests + "\n");
process.stdout.write("transcript sha256=" + digest2.sha256 + " identical=" + (identical ? "true" : "false") + " lines=" + digest2.lines + "\n");

const failed = !identical || run1.status !== 0 || run2.status !== 0;
process.exit(failed ? 1 : 0);
