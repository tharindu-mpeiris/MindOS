"""The dependency rules from the architecture doc (§4.1), enforced as a test."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def test_import_contracts_hold() -> None:
    executable = shutil.which("lint-imports")
    assert executable, "import-linter is not installed (uv sync --group dev)."
    result = subprocess.run(  # noqa: S603 - fixed executable, no user input
        [executable], cwd=PROJECT_ROOT, capture_output=True, text=True, check=False
    )
    assert result.returncode == 0, result.stdout + result.stderr
