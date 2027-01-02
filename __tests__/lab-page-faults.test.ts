// @vitest-environment node
// Fixed faults in hand-written Lab pages must not come back. Every check reads
// the served copy in public/lab and, where it can, runs the page's own code.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, test } from "vitest";

const page = (slug: string): string =>
	readFileSync(join(process.cwd(), "public/lab", `${slug}.html`), "utf8");

// CodeQL js/incomplete-html-attribute-sanitization: a quote in a card value
// closed an attribute early and injected markup.
describe("chrono-board-release escaping", () => {
	const html = page("chrono-board-release");
	for (const name of ["esc", "escapeAttr"]) {
		test(`${name} escapes all five attribute-significant characters`, () => {
			const decl = html.match(new RegExp(`const ${name} =\\s*([^\\n]+)`));
			assert.ok(decl, `${name} is not defined in the page`);
			const fn = runInNewContext(`(${decl[1].replace(/;\s*$/, "")})`, { String });
			assert.equal(fn(`a&b"c'd<e>f`), "a&amp;b&quot;c&#39;d&lt;e&gt;f");
			assert.equal(fn(7), "7");
		});
	}
	test("no attribute value is interpolated through esc()", () => {
		assert.deepEqual(html.match(/="[^">]*\$\{esc\(/g) ?? [], []);
	});
});

// CodeQL alert on a page that built tabs with innerHTML and a partial esc().
describe("fix--ork-split-followups has no HTML string sink", () => {
	const html = page("fix--ork-split-followups");
	const banned: [string, RegExp][] = [
		["innerHTML assignment", /\.innerHTML\s*\+?=/],
		["outerHTML assignment", /\.outerHTML\s*\+?=/],
		["insertAdjacentHTML", /insertAdjacentHTML\s*\(/],
		["document.write", /document\.write(ln)?\s*\(/],
		["interpolated attribute", /="[^">]*\$\{/],
		["partial esc() helper", /function esc\(|const esc\s*=/],
	];
	for (const [label, re] of banned) {
		test(`no ${label}`, () => {
			const hits = html.split("\n").filter((line) => re.test(line)).map((l) => l.trim().slice(0, 100));
			assert.deepEqual(hits, []);
		});
	}
	test("the copy button is still wired", () => {
		assert.match(html, /getElementById\(["']copy["']\)/);
	});
});

// In Japanese, Chinese or Korean input the Enter that confirms a composition
// is also a keydown "Enter". It must not send.
describe("prompt-enhancer-mod Enter handling", () => {
	function load(draftText: string) {
		const html = page("prompt-enhancer-mod");
		const afterMain = html.slice(html.indexOf("</main>"));
		const start = afterMain.indexOf("<script>");
		const end = afterMain.indexOf("</script>", start);
		assert.ok(start !== -1 && end !== -1, "the page lost its inline script after </main>");
		const elements = new Map<string, any>();
		const element = (id: string) => {
			if (!elements.has(id)) {
				elements.set(id, {
					value: id === "draft" ? draftText : "",
					textContent: "",
					hidden: false,
					listeners: {} as Record<string, (event: unknown) => void>,
					addEventListener(type: string, fn: (event: unknown) => void) {
						this.listeners[type] = fn;
					},
					setAttribute() {},
					focus() {},
				});
			}
			return elements.get(id);
		};
		runInNewContext(afterMain.slice(start + "<script>".length, end), {
			document: { getElementById: element },
			String,
		});
		const draft = element("draft");
		const status = element("status");
		const enter = (init: Record<string, unknown> = {}) => {
			let prevented = false;
			draft.listeners.keydown({
				key: "Enter", shiftKey: false, isComposing: false, keyCode: 13, ...init,
				preventDefault: () => { prevented = true; },
			});
			return prevented;
		};
		return { status, enter };
	}

	test("a plain Enter sends", () => {
		const p = load("hello");
		assert.equal(p.enter(), true);
		assert.equal(p.status.textContent, "Mock sent: hello");
	});
	for (const [label, init] of [
		["isComposing", { isComposing: true }],
		["keyCode 229", { keyCode: 229 }],
		["Shift+Enter", { shiftKey: true }],
	] as const) {
		test(`${label} does not send`, () => {
			const p = load("こんにちは");
			assert.equal(p.enter(init), false);
			assert.equal(p.status.textContent, "");
		});
	}
});
