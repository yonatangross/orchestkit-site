// @vitest-environment node
// Dead same-site /docs links in the content, found without a network: every
// link is resolved the way a browser resolves it from the page's URL. Also no
// install command may name an unclaimed package under a trusted scope.
// SITE_CONTENT_DIR points the test at another content tree.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, test } from "vitest";

const DOCS = process.env.SITE_CONTENT_DIR || join(process.cwd(), "content/docs");
const APP_DOCS = join(process.cwd(), "app/docs");

function walk(dir: string, suffix: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) walk(path, suffix, out);
		else if (name.endsWith(suffix)) out.push(path);
	}
	return out;
}
const slashed = (from: string, to: string) => relative(from, to).split(sep).join("/");
const route = (rel: string) => (rel ? `/docs/${rel}` : "/docs");
const pageUrl = (file: string) =>
	route(slashed(DOCS, file).replace(/\.mdx$/, "").replace(/(^|\/)index$/, ""));

// Blank fenced code, and hide inline code behind one placeholder per text, so
// that a reference label in backticks still finds its definition.
function prose(text: string): string {
	let fence = "";
	const spans = new Map<string, number>();
	return text.split(/\r?\n/).map((line) => {
		const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
		if (fence) {
			if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = "";
			return "";
		}
		if (marker && !(marker[1][0] === "`" && marker[2].includes("`"))) {
			fence = marker[1];
			return "";
		}
		return line.replace(/(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g, (span) => {
			if (!spans.has(span)) spans.set(span, spans.size);
			return `\0${spans.get(span)}\0`;
		});
	}).join("\n");
}

const destination = /(?:<([^<>\n]+)>|((?:[^\s()<>]|\([^()\s]*\))+))/.source;
const title = /(?:(?:[ \t]+|[ \t]*\n[ \t]*)(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\((?:\\.|[^()\\\n])*\)))?/.source;
const inline = new RegExp(/\]\(\s*/.source + destination + title + /\s*\)/.source, "g");
const definition = new RegExp(
	/^ {0,3}\[(?!\^)([^\]\n]+)\]:[ \t]*(?:\n[ \t]*)?(?!\[)/.source + destination + title + /[ \t]*$/.source,
	"gm",
);
const label = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

function targets(text: string): string[] {
	const out: string[] = [];
	const refs = new Map<string, string>();
	const body = prose(text).replace(definition, (_m, id, angled, bare) => {
		if (!refs.has(label(id))) refs.set(label(id), angled ?? bare);
		return "";
	});
	const rest = body.replace(inline, (_m, angled, bare) => {
		out.push(angled ?? bare);
		return "]()";
	});
	for (const m of rest.matchAll(/\shref\s*=\s*"([^"]+)"/g)) out.push(m[1]);
	for (const m of rest.matchAll(/\[([^\[\]\n]+)\](?:\[([^\]\n]*)\]|(?!\())/g)) {
		const target = refs.get(label(m[2] || m[1]));
		if (target) out.push(target);
	}
	return out;
}

// A browser path, null for a link that is not ours to judge.
function resolveTarget(from: string, target: string): string | null {
	if (!target || /^(#|\/\/|[a-z][a-z0-9+.-]*:)/i.test(target) || /[{$]/.test(target)) return null;
	const { pathname } = new URL(target, `https://x.test${from}`);
	try {
		return decodeURIComponent(pathname);
	} catch {
		return pathname; // bad escape: no page has this name, so it reads as dead
	}
}

// Static app routes under /docs have no .mdx.
const appRoutes = walk(APP_DOCS, "page.tsx")
	.filter((f) => f.endsWith(`${sep}page.tsx`))
	.map((f) => slashed(APP_DOCS, f).replace(/\/?page\.tsx$/, ""))
	.filter((rel) => !/[[\]]/.test(rel))
	.map(route);

function dead(from: string, text: string, urls: Set<string>): string[] {
	return targets(text).filter((target) => {
		const path = resolveTarget(from, target);
		if (!path || !/^\/docs(\/|$)/.test(path)) return false;
		return !urls.has(path.replace(/(?<=.)\/$/, ""));
	});
}

describe("the link reader", () => {
	const urls = new Set(["/docs/a", "/docs/a/b"]);
	test("flags a relative file link from a flat page", () => {
		assert.deepEqual(dead("/docs/a", "[x](references/x.md) [y](a/b#h) [z](/docs/a)", urls), ["references/x.md"]);
	});
	test("reads reference links and href, skips code and external links", () => {
		const text = '```\n[c](d.md)\n```\n`[e](f.md)` [w](https://example.com) [a][ID] <a href="h.md">h</a>\n\n[id]: g.md';
		assert.deepEqual(targets(text).filter((t) => !t.startsWith("https")), ["h.md", "g.md"]);
	});
	test("sees the static app routes", () => {
		assert.ok(appRoutes.includes("/docs/commands"));
	});
});

describe("site content", () => {
	const files = walk(DOCS, ".mdx");
	test("no dead same-site /docs link", () => {
		assert.ok(files.length > 100, `only ${files.length} content files read`);
		const urls = new Set([...files.map(pageUrl), ...appRoutes]);
		const broken = files.flatMap((file) =>
			dead(pageUrl(file), readFileSync(file, "utf8"), urls).map((t) => `${slashed(DOCS, file)} -> ${t}`),
		);
		assert.deepEqual(broken.slice(0, 40), []);
	});
	test("no unclaimed package name in the content", () => {
		// The real package is @anthropic-ai/claude-code; the bare name is not ours.
		const bare = /@anthropic-ai\/claude($|[^-\w.])/m;
		assert.match("npm install @anthropic-ai/claude@latest", bare);
		assert.doesNotMatch("npm install @anthropic-ai/claude-code@latest", bare);
		assert.deepEqual(files.filter((f) => bare.test(readFileSync(f, "utf8"))).map((f) => slashed(DOCS, f)), []);
	});
});
