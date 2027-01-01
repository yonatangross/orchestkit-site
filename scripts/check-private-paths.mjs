#!/usr/bin/env node
// This repository and the site built from it are public. No tracked text file may
// hold a real home path or a path of a private desk folder.
//
//   node scripts/check-private-paths.mjs [REPO]
//
// Exit 0: every text file was read and is clean. 1: a path was found. 2: the
// check could not look (not the top of a git repository, no page, an unreadable file). It never passes
// without having looked. scripts/check-private-paths.test.mjs tries the main forms.
//
// The CI log is public too, so a hit prints file, line and rule, never the text.
//
// Not seen: text in pictures and other files listed in BINARY; git history;
// lower case "/users/name" without a drive letter (an API route on many pages);
// a name split by HTML tags, or written in \x2f or other rare escapes; "/home/"
// right after a letter, digit or one of . _ ~ ) @ - ("/var/home/name",
// "-I/home/name") or after "$"; a real name spelled like a placeholder. A site
// link that starts with "/home/" is a false alarm: write it with its host name.
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BINARY = /\.(?:png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|mp4|webm|mp3|pdf|zip|gz)$/i;
const PLACEHOLDER = new Set(
	(
		"me you your yourname your-name op someone dev u user username name ubuntu example foo x alice bob john " +
		"runner home app node vscode ec2-user linuxbrew shared"
	).split(" "),
);

/** One spelling for what pages write in many: slashes, escapes, colours, accents. */
function plain(line) {
	return line
		.replace(/(?:\x1b|\\u001b|\\x1b|\\e|\\033)\[[\d;]*m/gi, " ")
		.replace(/\\u00([2-7][\da-f])/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
		.replace(/&(?:sol|bsol);/gi, "/")
		.replace(/&#(x[\da-f]{1,6}|\d{1,7});/gi, (_, code) => {
			const n = Number(/^x/i.test(code) ? `0${code}` : code);
			return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ";
		})
		.replace(/&([a-z])(?:uml|acute|grave|circ|tilde|ring|slash|cedil|caron);/gi, "$1")
		.replace(/%(?:25)+(?=[\da-f]{2})/gi, "%")
		.replace(/(?:%[\da-f]{2})+/gi, (run) => Buffer.from(run.replaceAll("%", ""), "hex").toString("utf8"))
		// A "\n" written out in JSON or code, where a path follows it.
		.replace(/\\[nrt](?<!(?:Users|home)[\\/]*\\[nrt])(?=[/.-]|desks)/gi, " ")
		.replace(/[\\/]+/g, "/");
}

// Up to the next separator. At most 64 signs, so a long line stays cheap.
const NAME = String.raw`([^\s/"'\x60<>()\[\]{},;:|*?&#=!%“”‘’–—]{1,64})`;
const homes = [
	new RegExp(String.raw`/(?:Users|USERS)/${NAME}`, "gu"),
	new RegExp(String.raw`(?<![\p{L}\p{N}])[a-z]:/users/${NAME}`, "giu"),
	new RegExp(String.raw`(?<![\p{L}\p{N}._~)@-]|\$\{[^{}]{0,64}\})/home/${NAME}`, "gu"),
	// Folder names some tools build from a path.
	/(?:(?<![\p{L}\p{N}-])|(?<=(?<![\p{L}\p{N}])[A-Z]-))-Users-([\p{L}\p{N}_]+)/gu,
	/(?<![\p{L}\p{N}-])-home-([\p{L}\p{N}_]+)/gu,
];
// A slash on one side: ".floor {" alone is a CSS class.
const desks = /(?<![\p{L}\p{N}])(?:[.]floor|desks)\/|\/(?:[.]floor(?![\p{L}\p{N}_-])|desks(?![\p{L}\p{N}]))/iu;

/** "..." and <name> are no names. U+FFFD stands for a letter in another encoding. */
function realName(raw) {
	const name = raw.replace(/[.…]+$/u, "").toLowerCase();
	return /^[\p{L}\p{N}_\uFFFD]/u.test(name) && !PLACEHOLDER.has(name);
}

/** The rules a line breaks. */
function broken(line) {
	const text = plain(line);
	const rules = [];
	if (homes.some((re) => [...text.matchAll(re)].some((m) => realName(m[1])))) rules.push("home path");
	if (desks.test(text)) rules.push("private desk path");
	return rules;
}

/** NUL bytes go first: they hide text from some tools, and UTF-16 is ASCII plus NULs. */
const lines = (bytes) => bytes.toString("utf8").replaceAll("\0", "").split("\n");

function main() {
	const root = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
	// A git hook sets GIT_DIR and friends: they would point at another repository.
	const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
	const git = (...args) =>
		execFileSync("git", ["-C", root, ...args], { env, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
	// New files nobody added yet count as well; ignored ones do not.
	const files = git("ls-files", "-z", "--cached", "--others", "--exclude-standard", "--full-name", "--", ":/")
		.toString("utf8").split("\0").filter(Boolean);
	const top = git("rev-parse", "--show-toplevel").toString("utf8").replace(/\n$/, "");
	// Without an own .git, git answers for the repository around this folder.
	if (realpathSync(top) !== realpathSync(root)) throw new Error("own: not the top of a repository");
	let read = 0;
	let pages = 0;
	const hits = [];
	for (const [i, file] of [...new Set(files)].entries()) {
		const nameHit = broken(`/${file}`).length > 0;
		const shown = nameHit ? `file #${i + 1}` : JSON.stringify(file);
		if (nameHit) hits.push(`${shown}: its own name`);
		const full = path.join(top, file);
		let text;
		try {
			const link = lstatSync(full).isSymbolicLink();
			if (!link && BINARY.test(file)) continue;
			text = link ? [readlinkSync(full)] : lines(readFileSync(full));
		} catch (err) {
			throw new Error(`own: ${err?.code} at ${shown}`);
		}
		read += 1;
		if (/^public\/.*\.html$/.test(file)) pages += 1;
		text.forEach((line, n) => {
			for (const rule of broken(line)) hits.push(`${shown}:${n + 1}: ${rule}`);
		});
	}
	if (!pages) throw new Error("own: no public page found, run it on a full checkout of the site");
	if (hits.length) {
		console.error(`check-private-paths: ${hits.length} found (text not shown, this log is public)`);
		for (const hit of hits.slice(0, 50)) console.error(`  ${hit}`);
		if (hits.length > 50) console.error(`  and ${hits.length - 50} more`);
		return 1;
	}
	console.log(`check-private-paths: OK, ${read} text files read, ${pages} of them public pages`);
	return 0;
}

// Always runs: a "was I started directly" test is false through a symlinked
// folder, and the check would then exit 0 without having looked.
try {
	process.exitCode = main();
} catch (err) {
	// Only the kind of error: a message from git or the file system can hold a path.
	const own = /^own: (.*)$/s.exec(err?.message)?.[1];
	console.error(`check-private-paths: COULD NOT LOOK: ${own ?? err?.code ?? err?.name ?? "error"}`);
	process.exitCode = 2;
}
