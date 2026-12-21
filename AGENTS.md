# Agent Instructions

## Pull Request Review Requirement

Every pull request opened by an agent in this repository must be reviewed by **two independent reviewing sub-agents** before the authoring agent completes its work or reports completion.

### 1. Spawning Reviewing Sub-Agents

- Once a pull request is opened, immediately spawn **two independent sub-agents** to review it. Automated or external bot reviews do not count toward these two sub-agents.
- Both reviewing sub-agents must run on the **same model class and reasoning/effort level** as the authoring agent (do not downgrade reviewers to a smaller, faster, or lower-effort model). If the runtime cannot match the model class or effort level (or a reviewer is unavailable), pause and surface that constraint to the user rather than silently downgrading or skipping a reviewer.
- Provide each reviewer with the PR number/URL and the indicated requirements for the pull request (the user request, any linked issue/ticket, the PR description, and applicable repository constraints).
- Reviewers must remain **read-only** with respect to repository files and git state (no file edits, commits, or pushes) and must form their findings independently without reading the other reviewer's PR review first.

### 2. Review Scope and Severity

Each reviewing sub-agent must independently review the pull request against the indicated requirements and classify every finding by priority:

- **P0**: Critical defects, broken behavior, security/data-loss risks, or direct violations of explicit requirements.
- **P1**: High-priority bugs, missing or partially satisfied requirements, edge-case failures, or significant correctness/maintainability gaps.
- **P2 / Lower**: Non-blocking suggestions, minor clarity or style improvements, or optional refinements.

### 3. Posting Reviews and Surfacing Findings

- Both reviewing sub-agents must **post their reviews directly on the opened pull request** (using a comment review such as `gh pr review --comment` when operating under the same GitHub account as the PR author, where GitHub disallows self-approval or self-request-changes). Label each review distinctly (e.g., `Reviewer 1` / `Reviewer 2`) and include the reviewer's model/effort identifier when exposed.
- If a reviewer finds no issues, it must still post its review confirming the check against the indicated requirements and report that result to the authoring agent.
- If a reviewer fails to complete or cannot post its review to GitHub, do not silently skip it—report the failure and escalate to the user if it cannot be resolved.
- Both reviewing sub-agents must also **surface all findings and proposed changes directly to the authoring agent**, including the posted PR review URL/ID, severity (`P0`, `P1`, `P2`, or lower), affected files/lines, and the specific requirement or issue involved.

### 4. Authoring Agent Remediation

- Before finishing work or reporting completion, the authoring agent must **repair all P0 and P1 requirements or findings** surfaced by the reviewing sub-agents. If a `P0`/`P1` finding is blocked, factually invalid, or directly conflicts with an explicit user requirement, escalate it explicitly to the user with evidence rather than silently skipping it or making a harmful change.
- Lower-priority (`P2` and lower) findings may be accepted or rejected based on whether they are worth making.
- If any fixes are made, commit and push file changes to the pull request branch (or update PR metadata as needed), re-running relevant verification checks after the edits.

### 5. Required Reporting

When reporting completed work to the user, the authoring agent must include a review summary covering:

- **Surfaced findings**: What each reviewing sub-agent raised (with severities and references to the posted PR reviews).
- **Accepted changes**: Which findings were accepted and how they were resolved.
- **Rejected changes**: Which `P2` and lower findings were rejected as not worth making and why (or explicitly state `None` if no findings were raised or all findings were accepted).
