# Agent Instructions

<!-- agent-harness:clauses (generated: edit repo-instructions/ in agent-harness) -->

## Pull Request Review Requirement

Every pull request opened by an agent in this repository must be reviewed by **two independent reviewing sub-agents** before the authoring agent completes its work or reports completion.

### 1. Spawning Reviewing Sub-Agents

- Once a pull request is opened, immediately spawn **two independent sub-agents** to review it. Automated or external bot reviews do not count toward these two sub-agents.
- Both reviewing sub-agents must run on the **same model class and reasoning/effort level** as the authoring agent (do not downgrade reviewers to a smaller, faster, or lower-effort model). If the runtime cannot match the model class or effort level (or a reviewer is unavailable), pause and surface that constraint to the user rather than silently downgrading or skipping a reviewer.
- Provide each reviewer with the PR number/URL, the PR head ref or worktree path (when working in a linked worktree), and the indicated requirements for the pull request (the user request, including any acceptance criteria and later clarifications, any linked issue/ticket, the PR description, and applicable repository constraints).
- Reviewers must keep repository files and git state unmodified (no file edits, branch switches, commits, or pushes), while still having the shell/GitHub access needed to inspect the PR and post their review directly on GitHub (do not place them in a network-disabled or no-shell read-only mode that blocks posting).
- Reviewers must form their findings independently: inspect the PR diff/metadata and repository files at the PR head without reading existing PR reviews or comments until after posting their own review.

### 2. Review Scope and Severity

Each reviewing sub-agent must independently review the pull request against the indicated requirements and classify every finding by priority:

- **P0**: Critical defects, broken behavior, security/data-loss risks, or direct violations of explicit requirements.
- **P1**: High-priority bugs, missing or partially satisfied requirements, edge-case failures, or significant correctness/maintainability gaps.
- **P2 / Lower**: Non-blocking suggestions, minor clarity or style improvements, or optional refinements.

### 3. Posting Reviews and Surfacing Findings

- Both reviewing sub-agents must **post their reviews directly on the opened pull request**, passing the explicit PR number/URL (using a comment review such as `gh pr review <PR> --comment --body-file <file>` or `gh api repos/{owner}/{repo}/pulls/{number}/reviews -f event=COMMENT -F body=@<file>` when operating under the same GitHub account as the PR author, where GitHub disallows self-approval or self-request-changes). Label each review distinctly (e.g., `Reviewer 1` / `Reviewer 2`) and include the reviewer's model/effort identifier when exposed.
- If a reviewer finds no issues, it must still post its review confirming the check against the indicated requirements and report that result to the authoring agent.
- If a reviewer fails to complete or cannot post its review to GitHub, do not silently skip it—report the failure and escalate to the user if it cannot be resolved.
- Both reviewing sub-agents must also **surface all findings and proposed changes directly to the authoring agent**, including the posted PR review URL/ID (returned directly by the REST API, or queried from the PR's reviews endpoint after `gh pr review`), severity (`P0`, `P1`, `P2`, or lower), affected files/lines, and the specific requirement or issue involved.

### 4. Authoring Agent Remediation

- Before finishing work or reporting completion, the authoring agent must **fix every P0 and P1 finding** surfaced by the reviewing sub-agents. Fixing is the default. The only exceptions are a finding that is **blocked** (it cannot be fixed, or the fix would conflict with an explicit user requirement) or **invalid** (factually wrong): escalate it to the user for review, with evidence. The authoring agent must not defer or reject a P0 or P1 finding on its own.
- Lower-priority (`P2` and lower) findings may be accepted or rejected based on whether they are worth making.
- If any fixes are made, commit and push file changes to the pull request branch (or update PR metadata as needed), re-running relevant verification checks after the edits. One review round is enough: fixes do not need a new review.

### 5. Merge into main

- Unless the user asks to leave the PR open, **merge your PR into `main` without asking for confirmation** once both independent reviews are posted, every P0/P1 is resolved (including any escalations decided by the user), and verification, required checks and approvals have passed. No findings also qualifies. Escalating a finding does not resolve it.
- Confirm the base is `main` and the head is the commit you verified. Use `gh pr merge` with `--match-head-commit <verified-sha>`. Never bypass branch protections. If the base or head changed unexpectedly, or a gate remains blocked, leave the PR open and report why.
- Verify GitHub shows the PR as merged. Report the PR URL and merge commit, or the outstanding blocker or queue status if not merged.

### 6. Required Reporting

When reporting completed work to the user, the authoring agent must include a review summary covering:

- **Surfaced findings**: What each reviewing sub-agent raised (with severities and references to the posted PR reviews).
- **Accepted changes**: Which findings were accepted, how they were resolved, and how the fixes were verified.
- **Escalated findings**: Which `P0`/`P1` findings were blocked or invalid, with the evidence (or explicitly state `None`).
- **Rejected changes**: Which `P2` and lower findings were rejected as not worth making and why (or explicitly state `None`).

<!-- /agent-harness:clauses -->

## Site Style Guide

### Code Blocks

- **Shiki themes**: Use `vitesse-light` (light mode) and `vitesse-dark` (dark mode) in `src/astro.config.mjs`.
- **Surfaces & chrome**: Keep code-block surfaces aligned to the site's warm-neutral palette in `src/public/styles/global.css` (`--code-block-bg: #f5f2ef` in light mode, `#1e1e1e` in dark mode) with the floating `.code-block-copy` button and thin custom scrollbar tokens. Do not add per-post `--shiki-dark-bg` overrides; `global.css` owns `.astro-code` dark-mode token toggling site-wide.
- **When to use code fences**: Use fenced code blocks for source code, shell commands, configs, diffs, and raw logs/trajectories. Always specify a language tag when known. Do **not** fence Markdown prompts, rubrics, or prose excerpts in ```` ```markdown ```` blocks.

### Quoted Prompts & Rendered Markdown Excerpts

- **Convention (Style B)**: Render quoted prompts, rubrics, and plan excerpts as real Markdown inside an editorial left-rule excerpt block (crimson `--accent` left border, subtle `--prompt-bg` tint, uppercase monospace header label, optional Copy button, and scrollable body).
- **In `.mdx` posts**: Import and use `src/src/components/PromptExcerpt.astro`:
  ```mdx
  import PromptExcerpt from '../../components/PromptExcerpt.astro';

  <PromptExcerpt label="Opening prompt · example-task" maxHeight="22rem">

  Rendered Markdown content here (escape raw `<placeholders>` as `&lt;placeholders&gt;` or inline code in MDX).

  </PromptExcerpt>
  ```
- **In `.md` posts**: Use the same `.prompt-excerpt` markup directly (styled globally in `src/public/styles/global.css`), keeping blank lines around the Markdown body inside `.prompt-excerpt-body` so CommonMark parses it as Markdown rather than raw HTML:
  ```markdown
  <aside class="prompt-excerpt" aria-label="Opening prompt · example-task">
    <div class="prompt-excerpt-header">
      <span>Opening prompt · example-task</span>
      <button type="button" class="prompt-excerpt-copy" aria-label="Copy Opening prompt · example-task">Copy</button>
    </div>
    <div class="prompt-excerpt-body" tabindex="0">

  Rendered Markdown content here (unindented, with blank lines above and below).

    </div>
  </aside>
  ```
- **Heading hierarchy**: Prefer `####` / `#####` (or bold lead-ins) for subheadings inside excerpts so they do not pollute the post's top-level `h2`/`h3` outline; `global.css` also scales down headings inside `.prompt-excerpt-body`.
