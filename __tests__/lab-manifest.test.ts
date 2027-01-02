// @vitest-environment node
// scripts/lab-manifest.mjs on fixture trees: every published page gets the site
// frame exactly once, and a bad fragment stops the build. A copy that was not
// committed is caught by the CI step "Generated files are committed", not here.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, test } from "vitest";
import {
	check,
	generate,
	injectLabChrome,
	maskInert,
	resolvePaths,
} from "../scripts/lab-manifest.mjs";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const count = (text: string, part: string) => text.split(part).length - 1;

function tree(pages: Record<string, string>) {
	const root = mkdtempSync(join(tmpdir(), "lab-manifest-"));
	roots.push(root);
	const put = (file: string, text: string) => {
		mkdirSync(dirname(join(root, file)), { recursive: true });
		writeFileSync(join(root, file), text);
	};
	put("lab-manifest/.keep", "");
	for (const [slug, html] of Object.entries(pages)) {
		put(`src/${slug}.html`, html);
		put(`lab-manifest/${slug}.json`, JSON.stringify({ slug, source: `src/${slug}.html`, date: "2026-09-14" }));
	}
	const read = (file: string) => readFileSync(join(root, file), "utf8");
	return { root, put, read, paths: resolvePaths(root) };
}

const FULL = '<!doctype html><html><head><meta charset="utf-8"><title>Full</title></head><body><p>x</p></body></html>';
const PAGES = {
	full: FULL,
	bare: "<!doctype html><title>Bare</title><p>bare",
	decoy: '<!doctype html><html><head><title>Decoy "quoted" & page</title></head><body><script>var s="<body>x</body>";</script><p>after</p></body></html>',
	"own-og": '<!doctype html><html><head><title>Own</title><meta property="og:image" content="https://example.com/own.png"></head><body></body></html>',
};

describe("lab chrome", () => {
	const t = tree(PAGES);
	generate(t.paths);
	const out = (slug: string) => t.read(`public/lab/${slug}.html`);

	for (const slug of Object.keys(PAGES)) {
		test(`${slug}: head block, footer and og:image land once`, () => {
			for (const part of [
				"<!-- ork-lab-head:start -->",
				"<!-- ork-lab-chrome:start -->",
				'id="ork-lab-chrome"',
				'property="og:image"',
				'href="/docs/getting-started/installation"',
			]) assert.equal(count(out(slug), part), 1, part);
		});
	}

	test("the footer goes before the last </body>, not the one in a script", () => {
		const html = out("decoy");
		assert.ok(html.indexOf("<!-- ork-lab-chrome:end -->") < html.lastIndexOf("</body>"));
		assert.ok(html.indexOf("<!-- ork-lab-chrome:start -->") > html.indexOf("x</body>"));
	});
	test("title text is attribute-escaped", () => {
		assert.equal(count(out("decoy"), 'content="Decoy &quot;quoted&quot; &amp; page"'), 2);
	});
	test("an author's own og:image wins", () => {
		assert.equal(count(out("own-og"), "https://example.com/own.png"), 1);
	});
	test("a second run writes the same bytes and leaves the source alone", () => {
		const before = Object.keys(PAGES).map(out);
		generate(t.paths);
		assert.deepEqual(Object.keys(PAGES).map(out), before);
		assert.equal(t.read("src/full.html"), FULL);
		// Source gone: the committed, already framed copy is the input.
		rmSync(join(t.root, "src/full.html"));
		generate(t.paths);
		assert.deepEqual(Object.keys(PAGES).map(out), before);
	});
});

describe("tag-shaped text in scripts and comments does not steer the injection", () => {
	const meta = { title: "Real", description: "d", url: "https://x/lab/t.html" };
	const head = '<!doctype html><html><head><script>var s="</head>";</script><title>T</title></head><body></body></html>';
	const fake = `<!doctype html><html><head><script>var m='<meta property="og:title" content="fake">';</script></head><body></body></html>`;
	const comment = "<!doctype html><html><head></head><body></body><!-- </body> --></html>";

	test("</head> inside a head script", () => {
		const out = injectLabChrome(head, meta);
		assert.ok(out.includes('<script>var s="</head>";</script>'));
		assert.ok(out.indexOf("<!-- ork-lab-head:start -->") > out.indexOf("</script>"));
	});
	test("a quoted og:title does not suppress the real one", () => {
		assert.ok(injectLabChrome(fake, meta).includes('<meta property="og:title" content="Real">'));
	});
	test("</body> inside a trailing comment", () => {
		const out = injectLabChrome(comment, meta);
		assert.ok(out.includes("<!-- </body> -->"));
		assert.ok(out.indexOf("<!-- ork-lab-chrome:end -->") < out.indexOf("</body>"));
	});
	test("the footer goes before the last </body>, not one quoted in an attribute", () => {
		const out = injectLabChrome('<html><body><p data-x="</body>">x</p></body></html>', meta);
		assert.ok(out.includes('<p data-x="</body>">x</p>'));
	});
	test("re-injection is identical and the mask keeps the length", () => {
		for (const html of [head, fake, comment]) {
			const once = injectLabChrome(html, meta);
			assert.equal(injectLabChrome(once, meta), once);
		}
		const open = "<!-- open \u{1F600} comment";
		assert.equal(maskInert(open).length, open.length);
	});
});

describe("lab manifest fragments", () => {
	function fresh() {
		const t = tree({ one: FULL, two: FULL });
		generate(t.paths);
		return t;
	}
	const problems = (t: ReturnType<typeof fresh>) => check(t.paths).join("\n");
	const fragment = (extra: Record<string, unknown>) =>
		JSON.stringify({ slug: "one", source: "src/one.html", date: "2026-09-14", ...extra });

	test("a clean tree has no problem", () => {
		assert.equal(problems(fresh()), "");
	});
	const faults: [string, (t: ReturnType<typeof fresh>) => void, RegExp][] = [
		["slug differs from the file name", (t) => t.put("lab-manifest/one.json", fragment({ slug: "other" })), /must equal the file name stem/],
		["misspelled key", (t) => t.put("lab-manifest/one.json", fragment({ tag: [] })), /unknown key "tag"/],
		["source outside the repo", (t) => t.put("lab-manifest/one.json", fragment({ source: "../x.html" })), /must stay inside the repo/],
		["the old single manifest", (t) => t.put("lab-manifest.json", "{}"), /lab-manifest\.json exists/],
		["a page with no fragment", (t) => t.put("public/lab/ghost.html", "<p>"), /ghost\.html has no fragment/],
		["a page copied in without the frame", (t) => t.put("public/lab/one.html", FULL), /missing the lab chrome/],
		["no generated data", (t) => rmSync(t.paths.labData), /is absent/],
	];
	for (const [name, fault, message] of faults) {
		test(`check fails on ${name}`, () => {
			const t = fresh();
			fault(t);
			assert.match(problems(t), message);
		});
	}
	test("generate removes the page of a removed fragment", () => {
		const t = fresh();
		rmSync(join(t.root, "lab-manifest/two.json"));
		generate(t.paths);
		assert.throws(() => t.read("public/lab/two.html"), { code: "ENOENT" });
		assert.equal(problems(t), "");
	});
});
