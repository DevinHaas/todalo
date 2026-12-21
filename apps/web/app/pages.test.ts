import { globSync } from "node:fs";
import { expect, test } from "vitest";

// todalo.app is the marketing site. App screens live only in apps/client, the one build
// the browser (app.todalo.app), Mac and iOS share; next.config.ts redirects old app paths there.
// A second copy of a screen here is how web drifted from the native apps. Don't add one.
test("todalo.app serves only marketing and legal pages", () => {
  const pages = globSync("**/page.tsx", { cwd: import.meta.dirname }).sort();
  expect(pages).toEqual(["page.tsx", "privacy/page.tsx", "terms/page.tsx"]);
});
