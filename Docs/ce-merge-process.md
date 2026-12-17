# Merge pipeline

A collaborator with Write access or higher comments `/integrate` on an
open PR. During pipeline iteration, approval is optional for source and
conflict-resolution PRs. Unresolved review conversations and change requests
from collaborators with Write access or higher still block integration.
The collaborator who applied `OCA Verified` must also have Write access or higher.
The PR must target `8.0`, `8.4`, `9.7`, or `trunk`. Target the oldest applicable version;
the pipeline always continues through trunk.

One GitHub Actions run does three things:

1. **Prepare:** validate the maintainer and source review, then prepare local
   candidates for the source version and every later version. A conflict fails
   this job before any version branch changes.
2. **Demo check:** acknowledge each affected version and report that CI was
   skipped. Restore build, MTR, unit, and formatting
   checks before using this workflow for regular integration.
3. **Publish:** preserve the original PR commits in a merge commit on the
   target branch, then carry that commit through the newer branches. Push the
   prepared commits in one atomic Git transaction. Each update requires the
   branch tip used for testing. The source PR receives links to the published
   commits. GitHub can mark the PR merged once its head is reachable from the
   target branch.

| PR target | Versions prepared and published atomically |
| --- | --- |
| `8.0` | `8.0` → `8.4` → `9.7` → `trunk` |
| `8.4` | `8.4` → `9.7` → `trunk` |
| `9.7` | `9.7` → `trunk` |
| `trunk` | `trunk` |

PR checks read the MTR profile from the target branch's trusted merge policy.
The integration plan uses the default branch's policy for each candidate. Keep both
copies aligned. The 8.0 and 8.4 profiles exclude the newer
`component_connection_control`, `jdv` and `router` suites.
The source PR links to the workflow run, where Actions shows progress and failures.

## Enabling 8.0 on a fork

Create the protected `8.0` branch from the reviewed 8.0 baseline and install
the trusted PR workflows, merge policy and executable `scripts/ci` helpers
on that branch. The version jobs read those helpers from the target base.
Merge the baseline forward through 8.4, 9.7 and trunk, resolving differences
without replacing newer version-specific code. Verify each adjacent pair
with `git merge-base --is-ancestor <older> <newer>` before integrating an
8.0 PR. A PR targeting a newer version only checks its own forward chain.

## No persistent coordinator

Actions serializes merge pipeline runs with one repository concurrency group.
Each run reads the original PR and any resolution PRs named in the maintainer
comment. The temporary candidate
bundle and test plan are artifacts of that run, retained for one day. They are
not committed or pushed to the repository. Each test runner imports the candidates
without receiving the merge credential.

The publish job verifies each candidate's parents and file tree before pushing.
The workflow rechecks the PR and maintainer authorization. Each branch update
is a fast-forward and uses the original tested tip as an explicit lease.

## Resolve a merge conflict

If the conflict is on the original PR's target, resolve it on the original PR
and rerun `/integrate`. For a conflict on a later branch, the failed
run's summary lists the files, the destination tip, the proposed incoming
commit, and the ref to fetch from the `merge-conflict` artifact.

For example, to resolve a conflict on `9.7`, download and extract
`conflict.bundle` and use the ref and destination SHA from the summary:

```sh
git fetch origin
git fetch ./conflict.bundle refs/ce-candidates/0
git switch -c resolve/123-9.7 9.7_DESTINATION_SHA
git merge --no-ff --no-commit FETCH_HEAD
# Resolve the files and stage the fixes, then create the merge commit.
git commit
git push -u origin resolve/123-9.7
```

Open a PR from the temporary branch into `9.7`.
Keep it open for `/integrate` to use. On the **original** PR, comment
`/integrate #456`, where `456` is the resolution PR number. If a later
merge also conflicts, create another resolution PR and pass both numbers,
for example `/integrate #456 #457`.

The resolution commit must have exactly two parents in order. The first
must be the destination tip and the second must be the proposed incoming
commit. If either input changes, use the new inputs from the failed run to
refresh the resolution. The pipeline rechecks the resolution PRs for review
objections before publishing all tested commits together.

## Failure handling

A test failure or preparation conflict leaves all release branches unchanged.
A changed branch tip or a rejected ref update rejects the entire atomic push.
After a fix, rerun `/integrate` with any resolution PR numbers. If a push
response is lost, compare every remote tip with the tested plan before restarting. GitHub's PR status and the workflow's publication
comment are recorded separately from the branch updates.

## Configuration and cutover

`.github/ce-merge-policy.json` supplies the repository, ordered branch chain,
OCA label, automation account ID, private-content restrictions,
and optional per-version MTR suite lists. The fixed job structure lives in
`.github/workflows/ce-merge.yml` and `merge-version-tests.yml`.

Keep `CE_MERGE_TOKEN` as the configured automation account's repository-scoped
secret. The account needs direct-push permission to the version branches and
access to read PRs, reviews, and issue events and to publish PR comments and
commit statuses. Configure the rulesets so only the automation account can
update these branches and the rules allow its atomic fast-forward push. The
workflow checks for review objections, OCA, and the configured test jobs
before publishing. Restore required reviewer approval before production
by reverting the temporary approval change. Test jobs receive no secret. The workflow leaves ruleset configuration to repository
administrators.
Every supported version must contain the trusted shared `scripts/ci` commands.

Before publishing this replacement, finish or reconcile any old coordinator
operation and disable its scheduled workflow. Deploy the reviewed replacement
on the default branch. An existing state branch can remain as historical data;
the replacement never reads or writes it. On the fork, confirm the rulesets
accept a multi-branch atomic push, a stale tip prevents every update, and an
original PR targeting a non-default release branch shows **Merged** after
publication.

Local regression checks:

```sh
python3 -W error::ResourceWarning -m unittest discover -s scripts/ce_merge/tests -v
```
