import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

/** Answers of routes depend on the store, the person or the moment: never made during the build, never kept. */
it("every route that can be read says so", () => {
  const routes = readdirSync("src/app", { recursive: true, encoding: "utf8" }).filter((f) => /route\.tsx?$/.test(f));
  expect(routes.length).toBeGreaterThan(20);
  expect(routes.filter((f) => {
    const code = readFileSync(path.join("src/app", f), "utf8");
    return /\bGET\b/.test(code) && !/export const dynamic = "force-dynamic";/.test(code);
  })).toEqual([]);
});
