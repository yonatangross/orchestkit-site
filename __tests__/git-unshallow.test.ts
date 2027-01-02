// @vitest-environment node
// scripts/git-unshallow.mjs: a stalled fetch must not hang the build, leave
// shallow.lock behind, or leave helper processes running.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";

test(
	"stalled fetches release the lock and stop helpers before falling back",
	{ timeout: 60_000, skip: process.platform === "win32" },
	async () => {
		const cwd = mkdtempSync(join(tmpdir(), "unshallow-"));
		try {
			const source = readFileSync(join(process.cwd(), "scripts/git-unshallow.mjs"), "utf8");
			assert.ok(source.includes("240_000"), "the fetch timeout moved; this test would wait it out");
			writeFileSync(join(cwd, "check.mjs"), source.replace("240_000", "2000"));
			writeFileSync(join(cwd, "git"), `#!/bin/bash
if [ "$1" = rev-parse ]; then echo true; exit 0; fi
test ! -e shallow.lock || exit 2
echo "$4" >> attempts
trap 'mv shallow.lock released; exit 1' TERM
: > shallow.lock
# A transport that ignores TERM and inherits the stderr pipe.
(trap '' TERM; for i in {1..400}; do echo x >> beats; sleep 0.05; done) &
if [ -f cancel ]; then kill -TERM "$PPID"; fi
wait
`, { mode: 0o755 });
			const run = () => spawnSync(process.execPath, ["check.mjs"], {
				cwd, env: { PATH: `${cwd}:/bin:/usr/bin` }, encoding: "utf8", timeout: 20_000,
			});
			const attempts = () => readFileSync(join(cwd, "attempts"), "utf8").trim().split("\n");
			const result = run();
			assert.equal(result.status, 0, result.stderr);
			assert.deepEqual(attempts(), ["origin", "https://github.com/yonatangross/orchestkit-site.git"]);
			assert.equal(result.stderr.match(/timed out/g)?.length, 2);
			assert.match(result.stderr, /clone is still shallow/);
			writeFileSync(join(cwd, "cancel"), "");
			const cancelled = run();
			assert.equal(cancelled.status, 143, cancelled.stderr);
			assert.deepEqual(attempts().slice(2), ["origin"]);
			assert.throws(() => statSync(join(cwd, "shallow.lock")), { code: "ENOENT" });
			const beats = () => statSync(join(cwd, "beats")).size;
			const count = beats();
			await new Promise((resolve) => setTimeout(resolve, 200));
			assert.equal(beats(), count);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	},
);
