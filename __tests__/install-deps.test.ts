// @vitest-environment node
// scripts/install-deps.sh: when may the analytics stub replace the private
// package? vercel-install.test.ts covers preview and production; this covers
// the other environments and errors, and the stub itself.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "vitest";

const SCRIPT = join(process.cwd(), "scripts/install-deps.sh");
const private401 = "error: GET https://npm.pkg.github.com/download/@yonatan-hq/analytics/1.2.0/x - 401";
const preview = { VERCEL_ENV: "preview" };
const actions = { CI: "true", GITHUB_ACTIONS: "true" };
const local = { ORK_DOCS_LOCAL: "1" };

// [name, env, install output, first exit, stub swapped in, fallback exit]
const cases: [string, Record<string, string>, string, number, boolean, number?][] = [
	["registry success in production", { VERCEL_ENV: "production" }, "", 0, false],
	["development", { VERCEL_ENV: "development" }, private401, 1, true],
	["GitHub Actions", actions, private401, 1, true],
	["local opt-in", local, private401, 1, true],
	["unidentified environment", {}, private401, 7, false],
	["unidentified CI", { CI: "true", ...local }, private401, 7, false],
	["unknown Vercel environment", { ...actions, VERCEL_ENV: "other" }, private401, 7, false],
	["production target", { ...preview, VERCEL_TARGET_ENV: "production" }, private401, 7, false],
	["production overrides opt-ins", { ...local, ...actions, VERCEL_ENV: "production" }, private401, 7, false],
	["production node build", { ...local, NODE_ENV: "production" }, private401, 7, false],
	["public registry 401", preview, private401.replace("npm.pkg.github.com", "registry.npmjs.org"), 3, false],
	["another private package", actions, private401.replace("analytics/", "analytics-extra/"), 3, false],
	["401 without the GET line", preview, "E401 Unauthorized", 3, false],
	["401 on another line", preview, private401.replace(" - 401", "\nerror: GET https://registry.npmjs.org/x - 401"), 3, false],
	["4010 is not 401", preview, `${private401}0`, 1, false],
	["failure that is not auth", local, "network error", 42, false],
	["fallback install fails", preview, private401, 1, true, 17],
];

describe("install-deps.sh stub fallback", () => {
	for (const [name, env, message, firstExit, swap, fallbackExit = 0] of cases) {
		test(name, () => {
			// The script rewrites files in the folder above itself, so run a copy.
			const dir = mkdtempSync(join(tmpdir(), "install-deps-"));
			try {
				mkdirSync(join(dir, "scripts"));
				mkdirSync(join(dir, "bin"));
				copyFileSync(SCRIPT, join(dir, "scripts/install-deps.sh"));
				for (const file of ["package.json", "bun.lock"]) writeFileSync(join(dir, file), "{}\n");
				writeFileSync(join(dir, "bin/bun"), `#!/usr/bin/env bash
[[ "$1" == --version ]] && { echo 1.4.5; exit 0; }
echo "$*" >> calls
if [[ ! -f attempted ]]; then
  touch attempted
  echo '${message}'
  exit ${firstExit}
fi
echo mutated > package.json
echo mutated > bun.lock
[[ "$1" == pm ]] && exit 0
exit ${fallbackExit}
`, { mode: 0o755 });
				const result = spawnSync("bash", [join(dir, "scripts/install-deps.sh")], {
					env: { ...env, PATH: `${join(dir, "bin")}:${process.env.PATH}` },
					encoding: "utf8",
				});
				assert.equal(result.status, swap ? fallbackExit : firstExit, result.stdout + result.stderr);
				for (const file of ["package.json", "bun.lock"]) assert.equal(readFileSync(join(dir, file), "utf8"), "{}\n");
				assert.equal(readFileSync(join(dir, "calls"), "utf8").includes("pkg set"), swap);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		});
	}
});

describe("the analytics stub", () => {
	test("is the package the script swaps in, with every export the site imports", async () => {
		const stub = join(process.cwd(), "stubs/analytics-stub");
		const pkg = JSON.parse(readFileSync(join(stub, "package.json"), "utf8"));
		assert.equal(pkg.name, "@yonatan-hq/analytics");
		assert.equal(pkg.type, "module");
		assert.match(readFileSync(SCRIPT, "utf8"), /file:\.\/stubs\/analytics-stub/);
		const main = await import(/* @vite-ignore */ join(stub, pkg.exports["."].default));
		const edge = await import(/* @vite-ignore */ join(stub, pkg.exports["./edge"].default));
		assert.equal(main.HQAnalytics(), null);
		assert.equal(typeof edge.POST, "function");
		assert.equal(typeof edge.OPTIONS, "function");
	});
});
