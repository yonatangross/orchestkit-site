// CI installs the analytics stub after a 401, and that install is not frozen.
// So a package.json that no longer fits bun.lock would pass CI and stop the
// production install. This compares the two files themselves.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");
// bun.lock is JSON with trailing commas.
const lock = JSON.parse(read("bun.lock").replace(/,(\s*[}\]])/g, "$1"));
const pkg = JSON.parse(read("package.json"));

describe("bun.lock", () => {
	it.each(["dependencies", "devDependencies", "optionalDependencies"])("has the %s of package.json", (key) => {
		expect(lock.workspaces[""][key]).toEqual(pkg[key]);
	});

	it("has the overrides of package.json", () => {
		// The lock writes an override with a version in its name as { ".": range }.
		const flat = Object.fromEntries(
			Object.entries<string | { ".": string }>(lock.overrides).map(([name, range]) => [
				name,
				typeof range === "string" ? range : range["."],
			]),
		);
		expect(flat).toEqual(pkg.overrides);
	});

	it("is installed by the same Bun in CI and on Vercel", () => {
		const vercel = /^pin=([\d.]+)$/m.exec(read("scripts/vercel-install.sh"))?.[1];
		const ci = /bun-version: ([\d.]+)/.exec(read(".github/workflows/ci.yml"))?.[1];
		expect(vercel).toBeDefined();
		expect(ci).toBe(vercel);
	});
});
