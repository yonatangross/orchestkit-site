// Where a reader edits a docs page. Hand-written pages live in this repository.
// The reference pages are generated in orchestkit, so their link goes to the
// source there: an edit made here would be lost at the next data sync.

import { SITE } from "./constants";

export function editUrl(pagePath: string): string {
	const skill = /^reference\/skills\/([^/]+?)(?:\.mdx|\/.+)$/.exec(pagePath)?.[1];
	if (skill && skill !== "index") return `${SITE.github}/edit/main/src/skills/${skill}/SKILL.md`;
	const agent = /^reference\/agents\/([^/]+)\.mdx$/.exec(pagePath)?.[1];
	if (agent && agent !== "index") return `${SITE.github}/edit/main/src/agents/${agent}.md`;
	if (/^(?:reference\/(?:skills|agents)\/|skills\/(?:by-category\/|command-skills\.mdx|reference-skills\.mdx))/.test(pagePath)) {
		return `${SITE.github}/edit/main/scripts/_build-docs-generate.py`;
	}
	return `${SITE.siteGithub}/edit/main/content/docs/${pagePath}`;
}
