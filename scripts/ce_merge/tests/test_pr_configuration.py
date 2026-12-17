# Copyright (c) 2026, Oracle and/or its affiliates.
"""Check the PR branch filters and execute the MTR selection step offline."""
import os
from pathlib import Path
import re
import subprocess
import tempfile
import textwrap
import unittest

from scripts.ce_merge.pipeline import SUITES
from scripts.ce_merge.policy import load

ROOT = Path(__file__).resolve().parents[3]
WORKFLOWS = ROOT / ".github/workflows"
POLICY = load(ROOT / ".github/ce-merge-policy.json")


class PrConfigurationTests(unittest.TestCase):
    def test_pr_targets_match_policy(self):
        for name in ("assign-codeowners", "clang-format", "labeler", "mtr",
                     "pr-build", "reset-pr-head-state"):
            with self.subTest(workflow=name):
                workflow = (WORKFLOWS / (name + ".yml")).read_text()
                branches = re.search(r"branches: \[(.+)\]", workflow).group(1)
                self.assertEqual([b.strip(" '") for b in branches.split(",")],
                                 POLICY["branches"])

    def test_pr_mtr_selects_the_merge_profile_for_each_branch(self):
        workflow = (WORKFLOWS / "mtr.yml").read_text()
        step = workflow.split("- name: Verify MTR suites", 1)[1].split("- name:", 1)[0]
        command = textwrap.dedent(step.split("run: |", 1)[1])
        self.assertIn("MTR_SUITES: ${{ steps.suites.outputs.names }}", workflow)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "trusted").symlink_to(ROOT, target_is_directory=True)
            source = root / "source"
            source.mkdir()
            output = root / "outputs"
            for branch in POLICY["branches"]:
                expected = POLICY["ci_suites"].get(branch, SUITES)
                for shard, names in expected.items():
                    with self.subTest(branch=branch, shard=shard):
                        for name in names.split(","):
                            (source / "mysql-test/suite" / name).mkdir(parents=True, exist_ok=True)
                        output.write_text("")
                        subprocess.run(["bash", "-ec", command], cwd=source, check=True,
                                       stdout=subprocess.DEVNULL,
                                       env=dict(os.environ, TARGET_BRANCH=branch, SHARD=shard,
                                                DEFAULT_SUITES=SUITES[shard], GITHUB_OUTPUT=str(output)))
                        self.assertEqual(output.read_text(), f"names={names}\n")
