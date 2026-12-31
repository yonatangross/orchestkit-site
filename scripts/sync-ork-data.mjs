// Copy what the site shows about OrchestKit out of one commit of
// yonatangross/orchestkit. The result is an ordinary diff to review and commit:
// the site build reads only files of this repository and needs no network.
//
//   node scripts/sync-ork-data.mjs <orchestkit checkout> <full commit id>
//
// Use a commit AFTER the stable pin of a release ("chore(release): pin stable
// channel to vX"). At the release tag itself the marketplace file still names
// the version before.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [repo, commit] = process.argv.slice(2);
if (!repo || !/^[0-9a-f]{40}$/.test(commit ?? "")) {
	console.error("usage: node scripts/sync-ork-data.mjs <orchestkit checkout> <full commit id>");
	process.exit(2);
}
const git = (...args) =>
	execFileSync("git", ["-C", repo, ...args], { maxBuffer: 256 * 1024 * 1024 });

// Kept at the same path under ork-data/.
const MIRROR = [
	".agents/plugins/marketplace.json",
	".claude-plugin/marketplace.json",
	".cursor-plugin/marketplace.json",
	"CHANGELOG.md",
	"manifests/ork.json",
	"packages/cli/package.json",
	"packages/cli/src/cli-core.ts",
	"packages/cli/src/hosts.ts",
	"plugins/ork-codex/skills",
	"release-notes",
	"server.json",
	"src/agents",
	"src/skills",
];
// Made by orchestkit's generators, at their place in the site.
const GENERATED = [
	"content/docs/reference/agents",
	"content/docs/reference/meta.json",
	"content/docs/reference/skills",
	"content/docs/skills/by-category",
	"content/docs/skills/command-skills.mdx",
	"content/docs/skills/reference-skills.mdx",
	"lib/generated",
	"lib/playground-data.ts",
];
// Made here: by this repository's own scripts, or by hand (the gallery).
const OWN = new Set([
	"lib/generated/docs-search-index.ts",
	"lib/generated/lab-data.ts",
	"lib/generated/mcp-app-sources.ts",
	"lib/generated/mcp-ui-tokens.ts",
	"lib/generated/pipeline-gallery-data.ts",
	"lib/generated/related-graph.ts",
	"lib/generated/search-suggest-index.ts",
]);

/** Regular files under `spec` at the commit, as [path, blob id]. */
function files(spec) {
	const out = git("ls-tree", "-r", "-z", commit, "--", spec).toString("utf8");
	const list = out.split("\0").filter(Boolean).map((line) => {
		const [meta, file] = line.split("\t");
		const [mode, , blob] = meta.split(" ");
		if (!mode.startsWith("100")) throw new Error(`${file} is not a regular file (${mode})`);
		return [file, blob];
	});
	if (!list.length) throw new Error(`${spec} is not in ${commit}`);
	return list;
}

// This replaces whole folders: refuse to run over edits nobody committed
// (files git ignores are not seen here and go too).
const dirty = execFileSync(
	"git",
	["-C", SITE, "status", "--porcelain", "--", "ork-data", ...GENERATED],
	{ encoding: "utf8" },
);
if (dirty) {
	console.error(`sync-ork-data: commit or undo these first, nothing was changed:\n${dirty}`);
	process.exit(1);
}

// Read everything before the first write: a missing path leaves the site as it was.
const writes = [];
for (const spec of MIRROR) {
	for (const [file, blob] of files(spec)) writes.push([path.join("ork-data", file), blob]);
}
for (const spec of GENERATED) {
	for (const [file, blob] of files(`docs/site/${spec}`)) {
		const own = file.slice("docs/site/".length);
		if (!OWN.has(own)) writes.push([own, blob]);
	}
}
const contents = writes.map(([file, blob]) => [file, git("cat-file", "blob", blob)]);
const { version } = JSON.parse(git("show", `${commit}:manifests/ork.json`).toString("utf8"));

for (const dir of ["ork-data", ...GENERATED.filter((d) => d.startsWith("content/"))]) {
	fs.rmSync(path.join(SITE, dir), { recursive: true, force: true });
}
for (const name of fs.readdirSync(path.join(SITE, "lib/generated"))) {
	const own = `lib/generated/${name}`;
	if (!OWN.has(own)) fs.rmSync(path.join(SITE, own), { recursive: true });
}
for (const [file, bytes] of contents) {
	const to = path.join(SITE, file);
	fs.mkdirSync(path.dirname(to), { recursive: true });
	fs.writeFileSync(to, bytes);
}
fs.writeFileSync(
	path.join(SITE, "ork-data", "source.json"),
	`${JSON.stringify({ repository: "yonatangross/orchestkit", commit, version }, null, 2)}\n`,
);
console.log(`sync-ork-data: ${contents.length} files of orchestkit ${version} (${commit.slice(0, 8)})`);
