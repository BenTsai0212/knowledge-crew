import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// README 與研究文件的用詞（knowledge-crew #226，crew ADR 0009）：介面改用新用詞後，README 的「AI 員工」與研究主張不寫回舊用詞。
// 介面字串的檢查在 app/src/crew/i18n.test.ts；RFC 0001、ADR 0007、ADR 0008、設計規格 v3 保留原本的用詞（ADR 0009 已加註記），不在範圍內。
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RESEARCH = "docs/crew/research";
const FILES = ["README.md", ...readdirSync(join(ROOT, RESEARCH)).filter((f) => f.endsWith(".md")).map((f) => `${RESEARCH}/${f}`)];

// 舊用詞 → 新用詞（ADR 0009 第一節）
const OLD_WORDS = ["逐項看", "看重點", "事後更正", "信任時間軸", "工作帳本"];

// 例外：{ file, text, reason }，該行含 text 時不算。目前沒有例外：
// 專家檢視（expert-review.md）提到當時的畫面名稱時改寫成「帳本（現在的「紀錄」）」，不寫舊名。
const EXCEPTIONS = [];

function oldWords(file, text) {
  const found = [];
  text.split("\n").forEach((line, i) => {
    if (EXCEPTIONS.some((e) => e.file === file && line.includes(e.text))) return;
    for (const word of OLD_WORDS) if (line.includes(word)) found.push(`${file}:${i + 1}: ${word}`);
  });
  return found;
}

// 相對連結 ](path) 與 <img src="path">：網址、錨點與 mailto 不算；去掉 #錨點後檢查檔案存在
function brokenLinks(file, text) {
  const found = [];
  const targets = [...text.matchAll(/\]\(([^)\s]+)\)/g), ...text.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
  for (const target of targets) {
    if (/^[a-z]+:/i.test(target) || target.startsWith("#")) continue;
    const path = decodeURIComponent(target.split("#")[0]);
    const full = join(ROOT, dirname(file), path);
    if (!existsSync(full)) found.push(`${file}: ${target}（${relative(ROOT, full)}）`);
  }
  return found;
}

const read = (file) => readFileSync(join(ROOT, file), "utf8");

describe("README 與研究文件的用詞（ADR 0009）", () => {
  it("不出現舊用詞", () => {
    expect(FILES.flatMap((f) => oldWords(f, read(f)))).toEqual([]);
  });

  it("相對連結都存在", () => {
    expect(FILES.flatMap((f) => brokenLinks(f, read(f)))).toEqual([]);
  });

  it("檢查本身認得舊用詞與不存在的連結", () => {
    expect(oldWords("README.md", "改回逐項看\n只看標記處")).toEqual(["README.md:1: 逐項看"]);
    expect(brokenLinks("README.md", "[a](docs/nope.md) [b](docs/testing.md#x) [c](https://example.com) [d](#top)")).toEqual([
      "README.md: docs/nope.md（docs/nope.md）",
    ]);
  });
});
