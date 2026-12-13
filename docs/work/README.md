# Work items

Use one `docs/work/<id>.md` per tracked change to record its scope, decisions and outcome.
Proceed on approved work when the owner and current state are clear and consistent. An owner or
operator confirmation can resolve a gap. Record useful history in the existing item. Historical
commission details are optional. Keep checks for current authority, native queue bindings, transfers,
protected prompts and delivery receipts. Live claims, blocks, receipts and acceptance stay in the
state root. Browse by area in the [design index](../design/README.md) or return to the
[documentation index](../README.md).

| Front matter | Content                                                                            |
| ------------ | ---------------------------------------------------------------------------------- |
| `id`         | `gk-` and a zero-padded sequence (`gk-0001`), allocated in order of recording.     |
| `title`      | A short imperative title.                                                          |
| `status`     | `proposed`, `approved`, `declined`, `done`, `cancelled` or `superseded`.           |
| `approved`   | A short reference to current authority or disposition, such as `user, 2026-11-18`. |
| `design`     | The design area in `docs/design/`.                                                 |
| `related`    | A list of related work IDs.                                                        |
| `supersedes` | The ID of the item this one replaces; omitted otherwise.                           |
| `shipment`   | Approved boundary for new work, `source`, `release` or `deployment`.               |

For new items, include Scope, Criteria, Decisions, References, Verification and Outcome. Link the design and
related work in References. Summarize each decision and its reason in Decisions.
At intake, confirm the work ID, owner, approval and shipment boundary against the
current work record. Before implementation, name the checks, expected results and
evidence in Verification.
Use the coordinator-installed CLI. Set `COORDINATION_KIT_ROOT` to the coordinator
checkout and pass this repository as `--root` for work commands. Run `work check`
to validate the index and work files.

- Only `main` edits design index tables and approved scope. Approval commits the work-file stub
  and its index row on `main`, and that commit allocates the ID.
- Workers edit only their own work file and the design prose that ships with their feature.
- Before closing, match the exact shipped revision and required checks against the
  evidence for the approved boundary. For source work, verify that revision on
  published `main`. For release or deployment work, verify the corresponding
  release or deploy receipt. Track game adoption separately from Kit publication.
  Preserve the receipts and use `work evidence` to link them to the work item.
  Record the revision and outcome, set `status: done` on `main`, then run
  `coordination-kit work finish <id> --root .`.
- A changed or reverted decision is a new work item with `supersedes`. A finished item's outcome
  is never rewritten.
- Work files are public: no session IDs, hostnames, local home-directory paths or quoted
  conversation, only short approval references.
- Earlier work may be recorded in the [migration and release notes](../reference/migrations.md)
  or Git history. An existing approval ledger key can be kept when useful.
- Local docs-only checks cover attribution and lint ([gk-0001](gk-0001.md)). Hosted CI skips
  runtime jobs on classified changes confined to `docs/`. Root `README.md` changes run the normal
  [verification jobs](../guides/development.md#standalone-verification).
- Work files are not part of the release archive.
