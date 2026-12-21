// Writes apps/docs/.article-dates ("path<TAB>date" per article, from git) for the Docker
// build, which has no git history: Coolify builds with the repo's root .dockerignore,
// which leaves .git out. Run `bun run --filter @todalo/docs dates` after editing an article;
// content.test.ts fails while the committed file is out of date.
import { execFileSync } from "node:child_process";
import { readdirSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { docsDirectory } from "./content-loader";

export function articleDates(): string {
  const content = join(docsDirectory(), "content");
  const files = readdirSync(content, { recursive: true, encoding: "utf8" })
    .map((file) => file.split(sep).join("/")).filter((file) => /\.mdx?$/.test(file)).sort();
  return files.map((file) => {
    const date = execFileSync("git", ["log", "-1", "--follow", "--format=%aI", "--", file], { cwd: content, encoding: "utf8" }).trim();
    return `${file}\t${date}\n`;
  }).join("");
}

export const articleDatesPath = () => join(docsDirectory(), ".article-dates");

// Run directly (the `dates` script), not when the test imports it.
if (process.argv[1]?.endsWith("article-dates.ts")) {
  writeFileSync(articleDatesPath(), articleDates());
  console.log(`Wrote ${relative(process.cwd(), articleDatesPath())}`);
}
