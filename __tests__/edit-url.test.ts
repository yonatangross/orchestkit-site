import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { editUrl } from "@/lib/edit-url";

const HERE = "https://github.com/yonatangross/orchestkit-site/edit/main/content/docs/";
const GENERATOR = "https://github.com/yonatangross/orchestkit/edit/main/scripts/_build-docs-generate.py";
const ORK = "https://github.com/yonatangross/orchestkit/edit/main/src/";

describe("edit links", () => {
	it.each([
		["getting-started/installation.mdx", `${HERE}getting-started/installation.mdx`],
		["skills/index.mdx", `${HERE}skills/index.mdx`],
		["reference/index.mdx", `${HERE}reference/index.mdx`],
		["reference/skills/index.mdx", GENERATOR],
		["reference/agents/index.mdx", GENERATOR],
		["skills/command-skills.mdx", GENERATOR],
		["reference/skills/commit.mdx", `${ORK}skills/commit/SKILL.md`],
		["reference/skills/brainstorm/index.mdx", `${ORK}skills/brainstorm/SKILL.md`],
		["reference/agents/security-auditor.mdx", `${ORK}agents/security-auditor.md`],
	])("%s", (page, url) => {
		expect(editUrl(page)).toBe(url);
	});

	it("every skill reference page points at a skill that exists", () => {
		const pages = readdirSync(join(process.cwd(), "content/docs/reference/skills"), { recursive: true })
			.map(String)
			.filter((f) => f.endsWith(".mdx") && f !== "index.mdx");
		expect(pages.length).toBeGreaterThan(30);
		for (const page of pages) {
			const file = editUrl(`reference/skills/${page}`).split("/edit/main/")[1];
			expect(existsSync(join(process.cwd(), "ork-data", file)), page).toBe(true);
		}
	});
});
