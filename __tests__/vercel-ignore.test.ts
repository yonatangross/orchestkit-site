// @vitest-environment node
// scripts/vercel-ignore.sh: exit 1 = build, exit 0 = skip. main always builds,
// because everything in this repository is the site.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "vitest";

const SCRIPT = join(process.cwd(), "scripts/vercel-ignore.sh");

function run(ref?: string, message?: string) {
	const env: Record<string, string> = { PATH: process.env.PATH ?? "" };
	if (ref !== undefined) env.VERCEL_GIT_COMMIT_REF = ref;
	if (message !== undefined) env.VERCEL_GIT_COMMIT_MESSAGE = message;
	const result = spawnSync("bash", [SCRIPT], { env, encoding: "utf8" });
	return { code: result.status, out: result.stdout + result.stderr };
}

describe("vercel-ignore.sh", () => {
	// [name, ref, message, exit code, text that names the branch taken]
	const cases: [string, string | undefined, string | undefined, number, string][] = [
		["main, ordinary commit", "main", "fix: x (#1)", 1, "build (main)"],
		["main, release commit", "main", "chore(main): release 1.2.3", 1, "build (main)"],
		["main, no message from Vercel", "main", undefined, 1, "build (main)"],
		["main, a message that says skip", "main", "docs: x [skip]", 1, "build (main)"],
		["ref not exposed", undefined, "fix: x", 1, "ref unknown"],
		["ref empty", "", "fix: x", 1, "ref unknown"],
		["other branch", "feat/x", "fix: x", 0, "skip feat/x"],
		["a name that only starts with main", "main-2", "fix: x", 0, "skip main-2"],
		["other branch with no message", "feat/x", undefined, 0, "skip feat/x"],
		["other branch asking for a preview", "feat/x", "docs: y [preview]", 1, "[preview] requested"],
	];
	for (const [name, ref, message, code, text] of cases) {
		test(name, () => {
			const result = run(ref, message);
			assert.equal(result.code, code, result.out);
			assert.ok(result.out.includes(text), result.out);
		});
	}
	test("Vercel runs this script and deploys main", () => {
		const config = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8"));
		assert.equal(config.ignoreCommand, "bash scripts/vercel-ignore.sh");
		assert.equal(config.git.deploymentEnabled.main, true);
	});
});
