#!/usr/bin/env python3
"""Run the site tests and syntax-check the calculator and workspace scripts."""

from pathlib import Path
import subprocess


ROOT = Path(__file__).resolve().parents[1]


def main():
    tests = sorted(str(path.relative_to(ROOT)) for path in (ROOT / "tests").glob("*.test.cjs"))
    if not tests:
        raise SystemExit("No site tests found.")
    subprocess.run(["node", "--test", *tests], cwd=ROOT, check=True)

    # Node syntax-checks one script per invocation.
    for script in ("site-contact.js", "openflow-core.js", "book-core.js", "book-workbench.js", "portal-brief.js",
                   "workspace-bus.js", "sandbox-studio.js", "calibration-lab/calibration-engine.js",
                   "calibration-lab/calibration-lab.js"):
        subprocess.run(["node", "--check", script], cwd=ROOT, check=True)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        raise SystemExit(error.returncode or 1) from error
