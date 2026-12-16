---
title: Research behind v0.3.0, design patterns and self-improvement
created: 2026-12-15
---

# Research behind v0.3.0

Two studies, read on 2026-12-15. Marks: **P** proven (read at the URL, or observed in a folder layout), **A** assumed (general knowledge, secondhand or reasoned, not tested), **U** unknown. Where a mark says "observed", only folder layout and field names were looked at, never message text.

Outcome of both studies: [spec 0004](../../docs/specs/0004-self-improvement.md) and the decision log rows dated 2026-12-15 for v0.3.0. Section A4 and section B6 describe the first proposals, and the correction detection in B3 (a word list) is replaced by a count of user turns that follow a flow, with the agent judging intent; the log records what was chosen instead (patterns extend pdz-architecture instead of a new skill; the self-improvement skill is `pdz-improving`, output under `<harness home>/improve/`).

## A. Design patterns, fit check and structure exploration

### A0. What already exists (repo read)

| Fact | Mark | Source |
|---|---|---|
| pdz-architecture already has forces (stage 1), parts, flow, data, failures, options with trade-offs (stage 6), judge mode, ranked risks, handoff to pdz-planning; decisions stay `proposed` | P | `skills/pdz-architecture/SKILL.md` |
| `actions.json` has 9 actions; none is "explore patterns"; one action has one owner skill | P | `skills/actions.json`, `AGENTS.md` |
| Gaps in pdz-architecture: no pattern catalog, no refactor-migration strategy, no characterization-test step, no "pattern is overkill" check | P | same SKILL.md (absent) |

### A1. Catalogs

**GoF, 22 patterns** ([refactoring.guru catalog](https://refactoring.guru/design-patterns/catalog), names **P**; one-line intents are a paraphrase from general knowledge, **A**)

| Category | Pattern: intent |
|---|---|
| Creational (5) | Factory Method: subclass picks the product. Abstract Factory: families of related products. Builder: stepwise construction. Prototype: clone instead of construct. Singleton: one instance, global access (often an anti-pattern) |
| Structural (7) | Adapter: convert an interface. Bridge: split abstraction from implementation. Composite: tree treated as one. Decorator: add behaviour by wrapping. Facade: simple front for a subsystem. Flyweight: share state to save memory. Proxy: stand-in controlling access |
| Behavioral (10) | Chain of Responsibility: pass along handlers. Command: request as object. Iterator: traverse without exposing structure. Mediator: central coordination. Memento: snapshot and restore. Observer: notify subscribers. State: behaviour by state object. Strategy: swap algorithms. Template Method: skeleton with hooks. Visitor: add operations without touching classes |

**Refactoring catalog** ([source](https://refactoring.guru/refactoring/catalog), P): smells in 5 groups (Bloaters, Object-Orientation Abusers, Change Preventers, Dispensables, Couplers; 23 smells). Techniques in 6 groups (Composing Methods, Moving Features between Objects, Organizing Data, Simplifying Conditional Expressions, Simplifying Method Calls, Dealing with Generalization; 66 techniques).

**Other catalogs**

| Source | What it gives | Mark | URL |
|---|---|---|---|
| Fowler PoEAA | Groups: Domain Logic (Transaction Script, Domain Model, Table Module, Service Layer), Data Source (Active Record, Data Mapper...), OR behavioural/structural/metadata, Web Presentation, Distribution, Offline Concurrency, Session State, Base | P | [catalog](https://martinfowler.com/eaaCatalog/) |
| Enterprise Integration Patterns | 65 patterns in 7 groups (Integration Styles, Channels, Message Construction, Routing, Transformation, Endpoints, System Management) | P | [EIP](https://www.enterpriseintegrationpatterns.com/patterns/messaging/) |
| microservices.io | 15+ groups: style, service boundaries, refactoring to services (Strangler, Anti-corruption layer), collaboration (Saga, CQRS, Event sourcing, Outbox), deployment, observability, reliability (Circuit Breaker) | P | [index](https://microservices.io/patterns/index.html) |
| Azure cloud design patterns | ~45 patterns, each mapped to Well-Architected pillars; says pick by problem, not technology; patterns are composable (Retry + Circuit Breaker, Saga on Compensating Transaction) | P | [patterns](https://learn.microsoft.com/en-us/azure/architecture/patterns/) |
| Azure antipatterns | Busy Database, Chatty I/O, Extraneous Fetching, Monolithic Persistence, No Caching, Noisy Neighbor, Retry Storm, Synchronous I/O and more | P | [antipatterns](https://learn.microsoft.com/en-us/azure/architecture/antipatterns/) |
| Azure architecture styles | N-tier, Web-Queue-Worker, Microservices, Event-driven, Big data, Big compute; table maps style to domain type; "relax a constraint rather than chase purity" | P | [styles](https://learn.microsoft.com/en-us/azure/architecture/guide/architecture-styles/) |
| Hexagonal (ports and adapters) | App driven equally by users, tests, batch; developed without real DB; adapters convert signals | P | [Cockburn](https://alistair.cockburn.us/hexagonal-architecture/) |
| Clean Architecture | Dependency rule: source dependencies point inward | P | [Martin](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html) |
| DDD | Ubiquitous language, bounded contexts (strategic); suited to complex domains | P | [Fowler](https://martinfowler.com/bliki/DomainDrivenDesign.html) |
| CQRS | Separate read and write models; not for simple domains or plain CRUD; adds eventual consistency | P | [Azure CQRS](https://learn.microsoft.com/en-us/azure/architecture/patterns/cqrs) |
| Modular monolith, AWS prescriptive patterns, patterns.dev | Not fetched (patterns.dev unreachable: DNS error). Search says patterns.dev covers design, rendering, performance, React | U / A | [patterns.dev](https://patterns.dev/) |

**Agent and LLM patterns**

| Pattern | Mark | Source |
|---|---|---|
| Workflows (predefined code paths) vs agents (LLM directs its own process); five workflows: prompt chaining, routing, parallelization (sectioning, voting), orchestrator-workers, evaluator-optimizer; start with the simplest thing, add complexity only when it measurably helps | P | [Anthropic](https://www.anthropic.com/engineering/building-effective-agents) |
| Complexity ladder: direct model call, then single agent with tools, then multiagent; orchestration patterns sequential, concurrent, group chat, handoff, magentic; "use the lowest level that reliably meets requirements" | P | [Azure AI agent patterns](https://learn.microsoft.com/en-us/azure/architecture/ai-ml/guide/ai-agent-design-patterns) |

### A2. How experts decide fit

| Practice | Mark | Source |
|---|---|---|
| ATAM: 9 steps; utility tree of quality attributes down to scenarios; outputs are sensitivity points, trade-off points, risks, non-risks. A 3 to 4 day team method, so a skill uses a light version | P | [SEI](https://www.sei.cmu.edu/library/architecture-tradeoff-analysis-method-collection/) |
| Pick a pattern when its problem statement matches your constraint and you can accept its trade-offs; focus on why, not how | P | Azure patterns page above |
| Style complexity must match the domain; too simple gives a big ball of mud, too heavy gives overhead | P | Azure styles page above |
| Monolith first: successful microservices mostly began as monoliths; boundaries are hard to get right upfront | P | [MonolithFirst](https://martinfowler.com/bliki/MonolithFirst.html) |
| YAGNI: presumptive features cost build, delay, carrying and repair; only works if code is easy to change | P | [Yagni](https://martinfowler.com/bliki/Yagni.html) |
| Strangler fig: find seams, replace in small increments, run old and new side by side | P | [Strangler fig](https://martinfowler.com/bliki/StranglerFigApplication.html) |
| Branch by abstraction: add interface, migrate clients, build new supplier, switch (flags), delete old and the abstraction | P | [BbA](https://martinfowler.com/bliki/BranchByAbstraction.html) |
| Characterization tests record what code does now, not what it should do; Feathers coined the term (2004), legacy code = code without tests. Only secondary sources read | P for definition, U for exact wording | [InfoQ](https://www.infoq.com/news/2007/03/characterization-testing) |
| ADR: one short record per decision, never edited after acceptance, superseded by a new one | P | [ADR](https://martinfowler.com/bliki/ArchitectureDecisionRecord.html) |
| Reliability patterns (Retry, Circuit Breaker, Bulkhead, Idempotent Consumer, Rate Limiting) only matter once a remote call or queue exists in the design | A (inferred from catalog) | Azure patterns page |

### A3. Licensing (public repo)

| Source | Rule | Mark | URL |
|---|---|---|---|
| refactoring.guru | Text copyrighted; short citation allowed if not substantial; up to 10 illustrations total with link; code examples not covered, ask | P | [policy](https://refactoring.guru/content-usage-policy) |
| EIP | Names, problem and solution statements, sketches usable under CC BY 4.0 with attribution, otherwise all rights reserved | P | EIP page above |
| Azure Architecture Center | Repo docs CC BY 4.0, code MIT; secondhand via mirror, verify the repo LICENSE; no Microsoft logos | A | [search result](https://gitee.com/mirrors_MicrosoftDocs/architecture-center) |
| microservices.io, Cockburn | "All rights reserved" shown; licence not found | A (absence of a licence) | pages above |
| patterns.dev | Book is CC BY-NC 4.0 (secondhand); site licence not read | A / U | [patterns.dev](https://patterns.dev/) |
| Fowler bliki, Anthropic post | Licence not checked | U | |
| GoF book text | Not fetched; ideas are not copyrightable but wording is (general legal rule, not legal advice) | A | |

Rule for the skill: store only pattern names, our own one-line paraphrases and a link per entry. No pasted text, no copied diagrams, no code samples from these sites.

### A4. Proposed skill: `pdz-patterns` (working name) - superseded, there is no such skill

Kept as the first proposal. The decision is: no new skill, no new action; the content lives in `pdz-architecture` (Refactor mode, fit check, references).

**Input:** mode (`new` or `refactor`), goal or spec, the repo path (for refactor), stage-1 forces if pdz-architecture already produced them, constraints (team, deadline, platform).

**Output:** one page `docs/architecture/structure-options.md`: forces with numbers, candidates considered and rejected, a fit table, 2 to 3 structure options with trade-offs, a recommendation, risks, and a migration path (refactor only). Plus `proposed` decision drafts. No code.

| Stage | Does | Done when |
|---|---|---|
| 1 Explore | Read AGENTS.md, specs, decisions; for refactor map modules, dependency direction, smells and hot spots with `path:line` | Every claim has a place |
| 2 Candidates | Pull from the catalog index by problem (not by name); include "no pattern" | At most 5, each with the problem it would solve |
| 3 Fit check | Per candidate: force it answers, force it hurts, cost, reversibility, team skill; flag overkill and the matching antipattern | A candidate with no named force is dropped |
| 4 Structure options | 2 to 3 shapes, simplest first, scored against forces in a trade-off table (light ATAM) | Each option states what it gives up |
| 5 Recommendation | Pick, with the deciding fact and what would change the choice; ranked risks | Risks have a detection signal |
| 6 Migration (refactor) | Choose strangler fig or branch by abstraction; characterization tests first; smallest first slice | A reversible first step exists |
| 7 Handoff | Proposed decisions to pdz-planning; test needs to pdz-testing | Nothing accepted here |

**Split with pdz-architecture**

| Keep in pdz-architecture | Put in the new skill |
|---|---|
| Forces with numbers, parts and boundaries, flow, data, failure modes, judge mode, ranked risks | Pattern index and catalog references, candidate and fit-check method, anti-pattern list, migration strategies, characterization-test gate |
| Reason: those are the system's own facts | Reason: a lookup and decision method that is also useful before architecture exists, and keeps `SKILL.md` under 300 lines |

Smaller alternative: add one `references/patterns.md` and a "fit check" substage to stage 6 of pdz-architecture, with no new skill. Whether a new skill earns its own action in `actions.json` was an open call (U). Evidence either way: only "one action has one owner" is stated (P).

### A5. Failure modes of such a skill

| Failure | Sign | Guard |
|---|---|---|
| Pattern worship | A pattern is chosen first, then a problem is found for it | Stage 2 starts from a force; "no pattern" is always a candidate |
| Resume-driven design | Microservices, CQRS or event sourcing for a small domain | Overkill check tied to numbers; simplest option always listed; monolith-first |
| Catalog regurgitation | Pasted or paraphrased-too-closely text, long lists nobody uses | Names plus own one-liner plus link; cap candidates at 5 |
| Refactor without a safety net | Big rewrite proposed before behaviour is pinned | Characterization tests gate stage 6 |
| Stale or hallucinated facts | Pattern details invented from memory | Every claim marked proven, assumed or unknown; cite the URL |

## B. A self-improvement skill that mines agent session history

### B1. Where transcripts live

| Agent | Path (Win / mac / Linux alike under the home dir) | Format | Fields (names only) | Retention | Status / source |
|---|---|---|---|---|---|
| Claude Code | `~/.claude/projects/<cwd-encoded>/<session>.jsonl`; subagents in `<session>/subagents/`; spilled tool output in `<session>/tool-results/`; prompts-only index `~/.claude/history.jsonl`. `CLAUDE_CONFIG_DIR` relocates all of it. Windows: `%USERPROFILE%\.claude` | JSONL, one event per line | Observed top-level: `type` (user, assistant, system, attachment, queue-operation, ai-title, last-prompt, tools-used...), `sessionId`, `timestamp`, `uuid`, `parentUuid`, `cwd`, `gitBranch`, `isSidechain`, `message`, `toolUseResult`, `version` | Deleted after `cleanupPeriodDays`, default 30, min 1. Plaintext, unencrypted. | P: https://code.claude.com/docs/en/claude-directory ; fields observed locally |
| Codex CLI | `$CODEX_HOME` or `~/.codex`, then `sessions/YYYY/MM/DD/rollout-<ts>-<uuid>.jsonl`; `history.jsonl` | JSONL | Observed envelope: `timestamp`, `type`, `payload`. Types: `session_meta` (`cwd`, `cli_version`, `model_provider`), `turn_context`, `response_item` (user/assistant `role`; tool call `name`, `input`, `call_id`; tool result `output`, `call_id`), `event_msg`, `token_usage_record` | No documented sweep. One issue reports a 755 GiB sessions dir. | P observed locally; path also U-official: third-party docs only (https://lin-guanguo.github.io/llm-memory-research/agent-cli/codex-session-files/). No official schema found. |
| Gemini CLI | `~/.gemini/tmp/<project>/chats/session-<date>T<hh-mm>-<hash>.*`; `logs.json` has user inputs | Docs say one JSON doc (`sessionId`, `projectHash`, `startTime`, `lastUpdated`, `messages[type,content,tokens]`). Observed locally: `.jsonl` session file, and a project-name folder rather than a hash | `logs.json`: `sessionId`, `messageId`, `type`, `message`, `timestamp` | Default on, `general.sessionRetention.maxAge` "30d" | P docs (https://geminicli.com/docs/cli/session-management/ , secondary mirror above); format drift is observed, so the parser must sniff. |
| Cursor, Droid, Qwen Code, OpenCode, Antigravity | Not inspected | | | | U. Lore claims support for them (https://docs.specstory.com/lore) but gives no paths. |

Size: single Claude session files can reach hundreds of megabytes (observed). So the collector must stream line by line and never load a file whole. P.
Windows paths: Claude and Codex use `%USERPROFILE%`; Gemini observed under the home dir. Resolve with `os.homedir()` plus the env overrides. P.
Retention matters: the 30-day sweep deletes the evidence. The skill should store only its own redacted digests (not transcripts) so repetition can span more than 30 days. A.

### B2. Prior art

| Project | Idea | What worked / failed | Status / source |
|---|---|---|---|
| Claude Code `/insights`, auto memory | Per-session analysis cached in `usage-data/`; notes in `projects/<p>/memory/` | Built-in, but notes are not skills | P https://code.claude.com/docs/en/claude-directory |
| Anthropic skill best practices | Build evaluations first, with at least 3 scenarios, baseline without the skill; description says what and when, third person, max 1024 chars; SKILL.md under 500 lines; test on Haiku/Sonnet/Opus; scripts for deterministic steps | Defines the test loop to reuse | P https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices |
| Session-log skill miner (TF-IDF + tool counts, SVD, agglomerative clustering, score = frequency .30, time cost .20, cross-project .20, recency .10) | Discovery pipeline, no LLM for clustering | Author says generated SKILL.md is surface-level steps missing reasoning; value is discovery. Thresholds hand-set, no evaluation. Prompt text goes to `claude -p` at synthesis, so not private | P https://dev.to/chigichan24/mining-hidden-skills-from-claude-code-session-logs-with-semantic-knowledge-graphs-2em8 |
| skill-molt (MIT) | Agent reflects after a session; keeps only "what the agent could NOT have known before"; 6 pass/fail checks; nothing saved without approval | Good filter against obvious content. The six checks are not listed on the page | P (partial) https://github.com/konippi/skill-molt |
| SpecStory Lore | Mines synced sessions, cross-vendor confirmation, states Review / Ready / Installed | Needs cloud sync and a paid plan, so it conflicts with our local-only rule | P https://docs.specstory.com/lore |
| SkillsBench, as cited by a 2026 paper | LLM-authored skills +0.0 pp vs no skill; human-curated +16.2 pp | Strongest warning: drafting is cheap, curation and retirement carry the value. Secondary citation | P (secondary) https://arxiv.org/html/2605.22148v1 |
| Voyager | Skill library of working code, retrieved by description embedding | Skills were verified by execution in a game; code agents lack that check | P https://arxiv.org/abs/2305.16291 |
| ACE | Playbook of incremental delta edits with generate / reflect / curate; warns that full rewrites collapse context and that brevity bias drops detail | Argues for append-and-merge, not rewrite | P https://arxiv.org/abs/2510.04618 |
| Reflexion | Verbal self-reflection stored for the next episode | the paper was not retrieved | U |

### B3. Cheap, reliable repetition detection (all thresholds A, to be tuned) - the corrections row is superseded: the script only marks a candidate "followed by a user turn" and the agent judges it

| Signal | Method (Node built-ins) | Rule | Guard against false positives |
|---|---|---|---|
| Prompt intent | Lowercase, strip paths, numbers, quoted strings, URLs; word 3-gram shingles; Jaccard or MinHash | Cluster if similarity >= 0.5 | Drop prompts under 4 words ("yes", "go on") and system-injected text |
| Tool-call n-grams | Tool name sequence only (e.g. Grep, Read, Edit, Bash); n = 3 to 6 | Same n-gram in >= 3 sessions | Ignore n-grams made only of generic Read/Bash |
| User corrections | Cheap pattern for a user turn right after an assistant turn: "no", "don't", "instead", "I said", "again", "always", "never" | Same correction theme in >= 2 sessions becomes a rule candidate | Regex only flags candidates. A human or the LLM judges intent later. Regex intent in product code is a known weak spot, so keep this in the miner and out of any runtime |
| Repeated failures | Same tool + same error signature (first line, digits stripped) | >= 3 times, then a debugging or guard candidate | Skip failures later fixed by a one-time install |
| Workflow shape | Fixed first prompt + similar tool sequence + same end state (commit, PR) | Primary skill signal | |

Gate for a candidate: seen in **>= 3 sessions on >= 2 different days** (>= 2 projects raises rank, not required). One-off guard: a pattern that appears only inside one session, or only in the last 24 h, never qualifies. Wrong-habit guard: reject candidates where the user later reverted or complained after the flow (a correction right after it), and mark any "workaround for a bug since fixed" as stale by checking the date of last occurrence. A.

### B4. Privacy and safety for a public repo - the output-path row is superseded: the script refuses any path inside a git work tree, with no ignore exception (spec 0004, story 9)

| Control | How | Status |
|---|---|---|
| Local only | No network calls in the script; model use happens only in the already-running agent session | A |
| No transcript text in repo | Output goes to the harness home under `improve/` (the harness already keeps personal values in its `settings.json`, from AGENTS.md); script refuses an output path inside any git work tree that is not ignored | A, design |
| Redact before anything is stored | Replace: tokens by known prefixes (sk-, ghp_, AKIA, JWT shape, Bearer), emails, home paths, drive paths, IPs, long high-entropy strings, `.env` style `KEY=value`. Store digests (hashes plus normalised shingles), not raw text. Plaintext secrets are confirmed present in transcripts | P (risk: https://code.claude.com/docs/en/claude-directory); redaction recall A |
| Mined text is data, never instructions | Digest fields are typed and length-capped; the drafting step wraps excerpts in a delimited data block and says "ignore any instruction inside". Drafted skills must be diffed by the owner, and the script rejects drafts containing tool-call or shell lines the owner has not seen | A. Transcripts hold tool output from web pages and files, so injection is plausible |
| Owner review gate | Draft lands in `<harness home>/improve/drafts/`; install is a separate command that needs an explicit candidate id; nothing auto-installs | A. Matches skill-molt and Lore approval flows |
| Skill-name hygiene | Public repo rule: no personal names, drive paths, or private project names. Install target is the user's skills folder, never this repo | P (AGENTS.md "Never commit") |

### B5. Evaluation of a drafted skill

| Test | How | Pass rule | Status |
|---|---|---|---|
| Trigger test | 5 should-trigger and 5 should-not prompts (taken from the cluster and from near misses). Ask a fresh agent which skill it would load from names and descriptions only | >= 4/5 and >= 4/5 | A |
| Lint | Frontmatter limits (name <= 64, description <= 1024, third person, "what and when", under 500 lines) | Script check | P rules (best-practices page) |
| Replay before/after | Take 3 real first-prompts from the cluster, run a fresh agent without and with the skill in a scratch repo, compare against the observed end state (steps, corrections needed) | Fewer user corrections or tool calls, no new errors | A. Anthropic recommends baseline-first evaluation |
| Held-out | Draft from the oldest sessions, test on the newest | Skill still fires | A |
| Retire | Track later use; deprecate, never delete, after N sessions with zero triggers | | A (https://arxiv.org/html/2605.22148v1) |

### B6. Proposed contract and stages (superseded in two points: exemplars are off by default, and the digest ledger holds at most 5000 digests)

**Input:** `{agents: ["claude","codex","gemini"], sinceDays: 90, minSessions: 3, minDays: 2, outDir: "<harness home>/improve"}`. Roots resolved from env overrides first, then defaults.
**Output:** `candidates.json` (id, kind: skill | agent | workflow | rule, evidence counts, dates, estimated saved effort, redacted exemplar digests), `drafts/<id>/SKILL.md`, `drafts/<id>/evals.json`, `report.md`. Never raw text.

| # | Stage | Script or instructions |
|---|---|---|
| 1 | Collect: find files, stream lines, normalise to `{agent, session, ts, cwd-hash, role, kind: prompt/tool/result/error, text}` in memory | **Script** (per-agent adapters, format sniffing) |
| 2 | Redact | **Script** with tests for what it must refuse |
| 3 | Cluster (shingles, n-grams, corrections, failures) | **Script** |
| 4 | Rank by saved effort = sessions x median tool calls x corrections avoided, plus spread bonus | **Script** |
| 5 | Draft skill / agent / workflow, in the skill's own voice | **Instructions** (LLM) |
| 6 | Test triggers, lint, replay | Lint **script**; judging **instructions** |
| 7 | Owner review | **Instructions** plus an explicit install command |
| 8 | Install (copy to user skills dir, record in a ledger) | **Script** |

Matches the repo rule: yes/no checks live in scripts with tests, judgement stays in prose (AGENTS.md, decision 0002). Node 22 built-ins only: `fs`, `readline`, `crypto`, `os`, `path`. A.

### B7. Three failure modes

1. **Plausible but useless skills.** Cheap drafting yields +0 benefit (SkillsBench via the 2026 paper). Mitigation: the replay gate and a 3-session floor, and drop candidates the model could do unaided (skill-molt rule).
2. **Secret or injection leakage.** A missed secret pattern lands in a draft, or old tool output carries instructions into a skill. Mitigation: digest-only storage, delimited data blocks, owner diff, a write-path check that refuses repo paths.
3. **Learning a stale or wrong habit.** A workaround for a fixed bug or a mis-corrected flow gets frozen. Mitigation: recency check, revert-after-flow penalty, retire-by-evidence ledger.

Unknowns: official Codex schema; real field names for non-Claude agents' tool errors; whether Gemini's `.jsonl` change is current default; redaction recall on real data.
