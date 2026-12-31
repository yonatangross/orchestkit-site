#!/usr/bin/env bash
# Vercel "Ignored Build Step" (vercel.json -> ignoreCommand).
# Exit 1 = build, exit 0 = skip.
#
#   main            always builds: everything in this repository is the site.
#   unknown ref     builds: when Vercel does not expose VERCEL_GIT_COMMIT_REF
#                   to this step, failing toward a build is the safe answer.
#   other branches  skipped, unless the head commit message contains [preview].
#
# release-please--** and dependabot/** never reach this script:
# vercel.json git.deploymentEnabled turns their deployments off.
set -euo pipefail

ref="${VERCEL_GIT_COMMIT_REF:-}"

if [ -z "$ref" ] || [ "$ref" = "main" ]; then
	echo "vercel-ignore: build (${ref:-ref unknown, fails toward building})"
	exit 1
fi

case "${VERCEL_GIT_COMMIT_MESSAGE:-}" in
*"[preview]"*)
	echo "vercel-ignore: build ($ref, [preview] requested)"
	exit 1
	;;
esac
echo "vercel-ignore: skip $ref (add [preview] to the commit message to build a preview)"
exit 0
