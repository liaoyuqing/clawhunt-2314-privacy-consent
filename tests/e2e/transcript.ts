import * as fs from "fs";
import * as path from "path";

/** 确定性文本记录：只写 PASS 行，不含时间戳、随机数或运行环境信息。 */
const LOG_PATH = path.resolve(__dirname, "..", "..", "docs", "checks", "e2e-transcript.log");

export function resetTranscript(): void {
  fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true });
  fs.writeFileSync(LOG_PATH, "", "utf8");
}

export function pass(id: string, detail: string): void {
  const line = "PASS " + id + " " + detail;
  fs.appendFileSync(LOG_PATH, line + "\n", "utf8");
}

export function transcriptPath(): string {
  return LOG_PATH;
}