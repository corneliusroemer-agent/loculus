#!/usr/bin/env python3
"""Wait until a PR preview serves a given commit and answers on its public endpoints.

Reads the preview's Argo CD application with a read-only token (ARGOCD_TOKEN) to learn which
commit it runs: a preview recreates its databases on every new commit, so seeding the old
deployment would be wasted. Prints the website URL on success. Exit codes: 0 ready, 1 timeout,
2 the PR has no preview application.
"""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

ARGOCD_URL = "https://argocd.loculus.org"


def short_branch(branch: str, collapse_double_dashes: bool) -> str:
    """Mirror the Go template of the pp-preview ApplicationSet (Sprig replace/trimSuffix)."""
    name = branch[:25].replace("_", "-").replace("/", "-").replace(".", "-")
    if collapse_double_dashes:
        name = name.replace("--", "-")
    name = name.removesuffix("-")
    return name.lower()


def get(url: str, token: str | None = None) -> tuple[int, bytes]:
    # Cloudflare in front of the preview hosts refuses the default Python-urllib user agent.
    request = urllib.request.Request(url, headers={"User-Agent": "loculus-seed-preview"})
    if token:
        request.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, b""
    except (urllib.error.URLError, TimeoutError) as error:
        print(f"  {url}: {error}", file=sys.stderr)
        return 0, b""


def app_status(app: str, token: str) -> dict | None:
    code, body = get(f"{ARGOCD_URL}/api/v1/applications/{app}", token)
    if code in {403, 404}:
        # Argo CD answers 403 for an application that does not exist.
        return None
    if code != 200:
        return {}
    status = json.loads(body).get("status", {})
    operation = status.get("operationState", {})
    return {
        "revision": status.get("sync", {}).get("revision"),
        "sync": status.get("sync", {}).get("status"),
        "health": status.get("health", {}).get("status"),
        "operation": operation.get("phase"),
        "finished": operation.get("finishedAt"),
    }


def endpoints_ready(host: str) -> bool:
    urls = [
        f"https://{host}/",
        f"https://{host}/ebola-sudan/search",
        f"https://authentication-{host}/realms/loculus/.well-known/openid-configuration",
        f"https://lapis-{host}/ebola-sudan/sample/aggregated",
    ]
    codes = {url: get(url)[0] for url in urls}
    not_ready = {url: code for url, code in codes.items() if code != 200}
    for url, code in not_ready.items():
        print(f"  not ready: {url} -> {code}")
    return not not_ready


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--branch", required=True)
    parser.add_argument("--pr-number", required=True)
    parser.add_argument("--sha", required=True, help="full head commit SHA")
    parser.add_argument("--timeout", type=int, default=2700, help="seconds")
    parser.add_argument(
        "--unhealthy-grace",
        type=int,
        default=900,
        help="seconds after sync to proceed although Argo CD does not report Healthy, "
        "as long as the public endpoints answer (one broken optional pod, e.g. ingest, "
        "should not stop seeding)",
    )
    parser.add_argument("--interval", type=int, default=30)
    args = parser.parse_args()

    token = os.environ.get("ARGOCD_TOKEN")
    if not token:
        print("ARGOCD_TOKEN is not set", file=sys.stderr)
        return 1

    app = f"pp-{short_branch(args.branch, False)}-{args.pr_number}"
    host = f"{short_branch(args.branch, True)}.loculus.org"
    print(f"Waiting for Argo CD app {app} ({host}) to run {args.sha}")

    deadline = time.time() + args.timeout
    synced_since = None
    missing_polls = 0
    while time.time() < deadline:
        status = app_status(app, token)
        if status is None:
            missing_polls += 1
            # The ApplicationSet polls GitHub every 60 s, so a freshly labelled PR needs a moment.
            if missing_polls > 10:
                print(f"No Argo CD application {app}: is the PR labelled 'preview'?")
                return 2
        elif status:
            print(f"  {status}")
            on_head = status["revision"] == args.sha and status["operation"] == "Succeeded"
            if on_head:
                synced_since = synced_since or time.time()
                waited = time.time() - synced_since
                healthy = status["health"] == "Healthy"
                if (healthy or waited > args.unhealthy_grace) and endpoints_ready(host):
                    if not healthy:
                        print(f"::warning::{app} is {status['health']}; seeding anyway")
                    print(f"Ready: https://{host}")
                    if "GITHUB_OUTPUT" in os.environ:
                        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
                            output.write(f"url=https://{host}\n")
                    return 0
            else:
                synced_since = None
        time.sleep(args.interval)

    print(f"Timed out waiting for {app} to run {args.sha}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
