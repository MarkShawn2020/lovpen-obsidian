# Test Plan and Results — lovpen-cli

## Test inventory plan

- `tests/test_core.py`: built-in help, doctor, capabilities, and JSON envelope.
- `tests/test_e2e.py`: installed command resolution and one real project workflow.

## Unit test plan

- Verify source invocation for help, doctor, capabilities, and JSON envelopes.
- Verify project-root override and missing-root diagnostics.
- Verify the self-contained HTML composer preserves the real renderer fragment
  and stylesheet while escaping document metadata.
- Verify resource postconditions reject empty project catalogs.
- Verify missing Markdown inputs return nonzero parseable diagnostics.

## E2E workflow plan

Run the installed `lovpen-cli` from a neutral temporary directory and:

1. confirm `doctor` resolves Node.js, Chrome/Chromium, the Lovpen project, its
   standalone and shared clipboard sources, Vite, and the built-in catalogs;
2. call `resources` and assert that real theme, highlight, template, and
   template-kit catalogs are non-empty;
3. render a Markdown file through the standalone path and verify the Lovpen
   article root, highlighted code, embedded CSS, byte count, and SHA-256;
4. render headings, links, images, tables, and code with
   `--format wechat --template-kit typora-newsprint`;
5. verify the kit resolves to `typora-newsprint + github`, the shared clipboard
   source is reported, browser preview plugins run, styles are inline, and no
   `<style>` tag remains;
6. reject a template kit combined with individual resource flags;
7. verify dry-run and missing-input diagnostics.

The E2E backend uses the project's real standalone renderer. WeChat format also
executes `packages/shared/src/article-transforms.ts` and
`packages/shared/src/wechat-clipboard.ts` inside Chromium; standalone format
retains the explicit DOM-free limitation.

## Results

Status: ready.

- Install: Python 3.9 pip 21.2.4 used the documented compatibility path,
  `python setup.py develop`, without a network upgrade.
- Installed command:
  `/private/tmp/lovpen-cli-acceptance.sjfLKx/venv/bin/lovpen-cli`.
- Test command: `PATH="<venv>/bin:$PATH" <venv>/bin/python -m unittest
  discover -s agent-harness/tests -v`.
- Result: 14/14 passed (100%) in 7.616 seconds.
- Covered results: source help/doctor/capabilities, JSON envelopes, dependency
  failures, resource postconditions, installed-command resolution, real asset
  catalogs, atomic template-kit resolution, standalone compatibility, shared
  Chromium WeChat extraction, inline-style postconditions, conflict handling,
  artifact readback, dry-run, and parseable missing-input diagnostics.
- Retained WeChat acceptance artifact:
  `/private/tmp/lovpen-cli-acceptance-wechat.html`, 173,311 bytes, SHA-256
  `85d00a183b88e4c59506f2279aa8629780011b1cf43f1dce4875032e7fd1a4d6`.
- Standalone compatibility artifact remained byte-identical to the 0.1.0
  Typora-theme baseline: 23,781 bytes, SHA-256
  `f2ad59e6c80df7573eb31a05de73851afb3744aaa86e9ffd39b466e5910410c7`.
- Project check: `pnpm check` completed 4/4 Turbo tasks successfully.
- Skill validation: `validate_cli.py --run-tests --require-installed` passed
  source help, capabilities JSON, doctor JSON, installed-command neutral-cwd,
  and all 14 tests.
- Scope: WeChat parity covers the same Markdown, built-in resource kit, Lovpen
  defaults, and compatible Chromium engine. Persisted UI settings not provided
  to the CLI are not claimed as reproduced; standalone mode still reports its
  disabled browser plugins.
