// node --test scripts/check-private-paths.test.mjs
// Runs the real script on small repositories with invented names. Needs git, no install.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./check-private-paths.mjs", import.meta.url));
const base = mkdtempSync(path.join(tmpdir(), "private-paths-"));
after(() => rmSync(base, { recursive: true, force: true }));

// Split, so this file is clean under the rules it tests.
const U = "User" + "s";
const u = "user" + "s";
const H = "ho" + "me";
const D = "desk" + "s";
const F = "." + "floor";

// Own git settings off, and no GIT_DIR of a calling hook: "git add" must only see these folders.
const ENV = {
	...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_NOSYSTEM: "1",
};
const git = (...args) => execFileSync("git", args, { env: ENV });

let n = 0;
/** A repository with one clean page and the given files, all added. */
function repo(files = {}) {
	const dir = path.join(base, `r${(n += 1)}`);
	for (const [file, body] of Object.entries({ "public/lab/page.html": "<p>ok</p>\n", ...files })) {
		mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
		writeFileSync(path.join(dir, file), body);
	}
	git("init", "-q", dir);
	git("-C", dir, "add", "-A");
	return dir;
}
function run(dir, script = SCRIPT, env = ENV) {
	const r = spawnSync(process.execPath, [script, dir], { encoding: "utf8", env });
	return { code: r.status, out: r.stdout + r.stderr };
}

const ESCAPED = [
	`\\033[1;32m/${H}/carol`, `\\x1b[32m/${H}/carol`, `\\e[32m/${H}/carol`, `a\\r/${H}/carol`, `a\\n-${U}-carol`, `a\\n~/${U}/carol`,
	`%25252F${U}%25252Fcarol`, `%2f${U}%2fcarol`, `\\u003ccode\\u003e/${H}/carol`, `{" "}/${H}/carol`, `C:\\${U}\\t.carol\\x`,
	...["uml", "acute", "grave", "circ", "tilde", "ring", "slash", "cedil", "caron"].map((mark) => `/${U}/&a${mark};lva/x`),
	`/${U}/&#228;lva/x`, `/${U}/&#xe4;lva/x`, `"-${H}-carol"`, `"-${H}-carol-code"`, `projects/-${H}-carol`,
];
const FOUND = {
	"home path": [
		`<p>/${U}/carol/notes</p>`, `/${U.toUpperCase()}/CAROL/x`, `/${U}//carol`, `/${H}/carol/notes`, `file:///${H}/carol`,
		`%2F${U}%2Fcarol`, `%252F${U}%252Fcarol`, `%5C${U}%5Ccarol`, `file%3A%2F%2F%2F${H}%2Fcarol`, `\\/${U}\\/carol`,
		`\\u002f${U}\\u002fcarol`, `\\u005c${U}\\u005ccarol`,
		`&#47;${U}&#47;carol`, `&#x2f;${U}&#x2f;carol`, `&#92;${U}&#92;carol`, `&#x5c;${U}&#x5c;carol`,
		`&sol;${U}&sol;carol`, `&bsol;${U}&bsol;carol`,
		`C:\\${U}\\carol\\x`, `C:\\\\${U}\\\\carol`, `c:\\${u}\\carol`, `d:/${u}/carol`, `D:/${u}/carol`,
		`{"a":"cd x\\n/${H}/carol/notes"}`, `a\\t/${H}/carol`, `\x1b[32m/${H}/carol\x1b[0m`, `\\u001b[32m/${H}/carol`,
		`projects/-${U}-carol-code/`, `"-${U}-carol"`, `C--${U}-carol-x`, `projects/-${H}-carol-code/`,
		`/${U}/älva/x`, `/${U}/%C3%A4lva/x`, `/${U}/&auml;lva/x`, `/${U}/4carol/x`, `/${U}/_carol/x`,
		`/${U}/meg/x`, `/${U}/a\0lva/x`, `/${U}/you/a and /${U}/carol/b`, `/${H}/carol.`,
		Buffer.concat([Buffer.from(`/${U}/`), Buffer.from([0xe4]), Buffer.from("lva/x")]),
		Buffer.from(`/${U}/carol/x`, "utf16le"), Buffer.from(`/${U}/älva/x`, "utf16le"),
		`ok\nok\r\n/${U}/carol/x\nok`, `/${U}/carol\r\n`,
	],
	"home path ": ESCAPED,
	"private desk path": [
		`~/${F}/x`, `x ${F}/y`, `cd ~/${F} && ls`, `a\\n${F}/x`, `work/${D}/x`, `see ${D.toUpperCase()}/x`, `a\\n${D}/x`, `in my/${D} folder`,
	],
};
const CLEAN = [
	`/${U}/you/app and /${H}/runner.`, `/${U}/you.`, `/${U}/YOU/x`, `/${U}/<name>/x /${U}/... /${U}/…`, `C:\\${U}\\%USERNAME%\\x`,
	`/${U}/you’s /${U}/you\u2014or /${U}/you%20x`, `/${H}/node/app /${H}/vscode /${H}/ec2-user /${U}/Shared/x /${U}/your-name/x`,
	`https://example.com/${H}/index.html`, `docs/fix--${H}-search-shortcut/x`, "app/(m)/" + `${H}/page.tsx`, `@/${H}/hero`, "${base}" + `/${H}/docs`,
	`GET /${u}/octocat`, `help${D}/list and help${D}`, `x${F}y ${F}plan a${F}/b ~/${F}plan`, `.bar ${F} { x: y }`, `a%zz %`,
];

for (const [rule, cases] of Object.entries(FOUND)) {
	test(`finds the spellings: ${rule}`, () => {
		// One file for each case: every one must be hit by itself, with the right rule.
		const files = Object.fromEntries(cases.map((body, i) => [`content/c${i}.mdx`, body]));
		const { code, out } = run(repo(files), SCRIPT);
		assert.equal(code, 1);
		// The list stops at 50 lines, so there must never be more cases than that.
		assert.ok(cases.length <= 50);
		const missed = cases.map((_, i) => i).filter((i) => !new RegExp(`"content/c${i}\\.mdx":\\d+: ${rule.trim()}`).test(out));
		assert.deepEqual(missed, []);
		assert.doesNotMatch(out, /carol|lva|meg/i);
	});
}
test("leaves ordinary text alone", () => {
	const r = run(repo(Object.fromEntries(CLEAN.map((body, i) => [`content/c${i}.mdx`, body]))));
	assert.equal(r.code, 0, r.out);
});
test("names both rules on one line", () => assert.match(run(repo({ "content/a.mdx": `~/${F}/x /${U}/carol/x` })).out, /2 found/));
test("a hook's GIT_DIR points nowhere else", () => {
	const other = repo();
	const r = run(repo({ "a.md": `/${U}/carol/x` }), SCRIPT, { ...ENV, GIT_DIR: path.join(other, ".git"), GIT_WORK_TREE: other });
	assert.equal(r.code, 1);
});
test("these tests leave the repository of a calling hook alone", () => {
	// This file again, one test of it, with git settings that point at another repository.
	const other = repo({ "staged.md": "x" });
	const index = path.join(other, ".git/index");
	const before = readFileSync(index);
	const env = { ...process.env, GIT_DIR: path.join(other, ".git"), GIT_WORK_TREE: other, GIT_INDEX_FILE: index };
	delete env.NODE_TEST_CONTEXT;
	const r = spawnSync(process.execPath, ["--test", "--test-name-pattern=^names the line$", fileURLToPath(import.meta.url)], { encoding: "utf8", env });
	assert.equal(r.status, 0, r.stdout);
	assert.match(r.stdout, /pass 1\b/);
	assert.ok(before.equals(readFileSync(index)), "the other index changed");
});
test("names the line", () => assert.match(run(repo({ "content/a.mdx": `a\nb\n/${U}/carol/x` })).out, /"content\/a\.mdx":3: home path/));
test("reads every kind of text file and skips pictures", () => {
	const files = ["public/x.json", "public/x.svg", "public/y.HTML", "lab-manifest/x.json", "lib/generated/x.ts", "ork-data/a.md", "noext"];
	const { out } = run(repo(Object.fromEntries(files.map((file) => [file, `/${U}/carol/x`]))));
	assert.deepEqual(files.filter((file) => !out.includes(`"${file}":1: home path`)), []);
	assert.equal(run(repo({ "public/x.PNG": `/${U}/carol/x` })).code, 0);
});
test("sees a file nobody added, and not an ignored one", () => {
	const dir = repo({ ".gitignore": "skip.md\n" });
	writeFileSync(path.join(dir, "skip.md"), `/${U}/carol/x`);
	assert.equal(run(dir).code, 0);
	writeFileSync(path.join(dir, "new.md"), `/${U}/carol/x`);
	assert.equal(run(dir).code, 1);
});
test("sees file names and link targets, and prints neither", () => {
	const named = run(repo({ [`public/${U}/carol/a.html`]: "x" }));
	assert.equal(named.code, 1);
	assert.doesNotMatch(named.out, /carol/);
	const dir = repo();
	symlinkSync(`/${U}/carol/x`, path.join(dir, "public/l"));
	const linked = run(dir);
	assert.equal(linked.code, 1);
	assert.doesNotMatch(linked.out, /carol/);
});
test("says how many hits it did not list", () => {
	const r = run(repo({ "content/a.mdx": `/${U}/carol/x\n`.repeat(53) }));
	assert.equal(r.code, 1);
	assert.match(r.out, /53 found[\s\S]*and 3 more/);
});
test("never passes when it could not look", () => {
	const noGit = repo();
	renameSync(path.join(noGit, ".git"), path.join(noGit, "notgit"));
	const noPage = repo();
	git("-C", noPage, "rm", "-q", "--cached", "public/lab/page.html");
	renameSync(path.join(noPage, "public/lab/page.html"), path.join(noPage, "a.txt"));
	const gone = repo({ "a.md": "x" });
	rmSync(path.join(gone, "a.md"));
	// A copy without .git inside another repository, which ignores it: git would answer for the outer one.
	const outer = repo({ ".gitignore": "copy/\n" });
	const nested = path.join(outer, "copy");
	mkdirSync(path.join(nested, "public"), { recursive: true });
	writeFileSync(path.join(nested, "public/p.html"), `/${U}/carol/x`);
	const subfolder = path.join(repo({ "sub/public/p.html": "x" }), "sub");
	const cases = { noGit, noPage, gone, nested, subfolder, missing: path.join(base, "none") };
	if (process.getuid?.() !== 0) {
		cases.locked = repo({ "a.md": "x" });
		chmodSync(path.join(cases.locked, "a.md"), 0);
	}
	for (const [name, dir] of Object.entries(cases)) {
		const r = run(dir);
		assert.deepEqual([name, r.code], [name, 2]);
		assert.match(r.out, /COULD NOT LOOK/);
		assert.ok(!r.out.includes(base), "the message holds no path");
	}
	assert.match(run(gone).out, /ENOENT at "a\.md"/);
	assert.equal(run(repo(), SCRIPT, { ...ENV, PATH: "" }).code, 2);
});
test("runs through a symlinked folder too", () => {
	const link = path.join(base, "scripts-link");
	symlinkSync(path.dirname(SCRIPT), link);
	const r = run(repo({ "a.md": `/${U}/carol/x` }), path.join(link, "check-private-paths.mjs"));
	assert.equal(r.code, 1);
});
test("a very long line stays quick", () => {
	const t = Date.now();
	assert.equal(run(repo({ "a.md": `/${U}/${".".repeat(3e6)}a ${"%41".repeat(3e5)} ${"/".repeat(1e6)} ${"\\".repeat(1e6)}` })).code, 0);
	assert.ok(Date.now() - t < 10_000);
});
