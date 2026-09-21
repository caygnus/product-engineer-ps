# Submission

## Candidate

* Name: `Jatin Thapa`
* Email: `thapajatin700@gmail.com`
* GitHub: `https://github.com/JatinThapa`
* Selected problem: Problem 4, Observable Agent Loop
* Demo video: `https://drive.google.com/file/d/1GM-UNocHveyJzU6FYkNu8iKsPaYO7fW8/view?usp=drivesdk`

## Run the project

**Prerequisites**

* Python 3.10 or newer
* Nothing else: no API keys, no accounts, and no environment variables are required. The app never calls a model API, and all data is synthetic and read from `fixtures/incident_data.py`.

**Setup and run** (from the repository root)

```
git clone <repository-url>
cd <repository-folder>

python -m venv .venv
# Windows PowerShell:  .\.venv\Scripts\Activate.ps1
# macOS / Linux:       source .venv/bin/activate

pip install -r requirements.txt
python app.py
```

`python app.py` prints a local address (by default `http://127.0.0.1:7860`). Open it in a browser.

**How a reviewer triggers each scenario in the UI**

| Scenario | Objective | Maximum execution steps | Inject metrics tool failure |
|---|---|---|---|
| Successful multi-tool investigation | default text | 5 | off |
| **Failure and recovery** | default text | 5 | **on** |
| Stopped by the execution limit | default text | **2** | off |
| Single appropriate tool | `Which version of checkout-api is running?` | 5 | off |

Click **Run Investigation** after setting the controls. The page shows the final answer, why the run stopped, the ordered execution trace and the collected evidence.

## Run the tests

```
pytest -v
```

25 deterministic tests. None needs a network connection, an API key or a paid model: they use a scripted fake model and the deterministic planner.

## Acceptance scenarios and verification

All six acceptance scenarios are implemented.

| Criterion | How it is met | Automated tests | Demo |
|---|---|---|---|
| AC1 Appropriate tool selection | The planner picks tools from the objective. A narrow question uses only `read_service_status`. Arguments are validated. | `test_planner_uses_a_single_tool_for_a_narrow_question`, registry tests | Single-tool run |
| AC2 Multi-step investigation | The default objective uses logs, metrics and status, then combines them. | `test_planner_uses_all_sources_for_an_investigation`, `test_multi_step_loop` | Default run |
| AC3 Observable trace | Ordered, typed events for decisions, tool calls, results, errors and the final response. | Exercised across the loop tests | Trace panel |
| AC4 Tool failure | The failure is traced, stored as `ERRn`, and the planner retries once. Bad arguments and malformed results are also visible errors. | `test_tool_failure_then_retry`, `test_planner_recovers_from_a_tool_failure`, `test_malformed_tool_result_becomes_a_visible_error`, `test_loop_records_invalid_arguments_as_a_tool_error` | Failure box on |
| AC5 Execution limit | The loop stops at `max_steps` with no further calls and reports why. | `tests/test_limits.py` (3 tests), `test_stop_reason_is_step_limit_when_the_limit_is_hit` | Slider set to 2 |
| AC6 Evidence vs conclusions | The answer has separate Evidence, Assessment and Recommendations sections. Cited evidence IDs are checked. | `test_answer_citing_missing_evidence_is_flagged`, assessment check in the planner test | Final answer |

**Interpretations and gaps**

* The "model" is a deterministic, evidence-driven planner rather than an LLM (see Important decisions). Each decision depends on the objective and on the evidence so far, including failures.
* AC4 is met by recovery: the planner retries a failed tool once. If it fails again, the planner stops using that tool and the final answer lists it under Limitations.
* A "step" is one model decision, and the final answer counts as a step. A normal three-tool investigation takes 4 steps. The failure and recovery run takes 5.
* AC3 has no dedicated test asserting the exact order of trace events. Ordering is covered indirectly and visible in the demo.
* The optional items (model-provider portability, durable resumable execution, human approval steps, parallel tool calls) are not implemented. See Production and scale.

**Problem-specific verification benchmark**

The Problem 4 description does not define a separate benchmark, and evaluation over a large benchmark dataset is explicitly out of scope. My verification is therefore the automated suite plus the four scripted UI scenarios above:

```
pytest -v
python app.py      # then run the four scenarios from the table above
```

**Observed results**

Filled in from runs on my machine (Windows, Python 3.11.8, pytest 9.1.1). Cells below are completed from the final dry run.

| Run | Settings | Observed |
|---|---|---|
| Automated tests | `pytest -v` | 25 passed |
| Multi-tool | default, 5 steps, failure off | Evidence `EV1`, `EV2`, `EV3` (logs, metrics, status); answer has Evidence, Assessment and Recommendations sections. Stop reason: `final`. Trace events: `11` |
| Failure and recovery | default, 5 steps, failure **on** | `tool_error` at step 2 ("Synthetic metrics backend unavailable"); retry at step 3 succeeded; status tool at step 4; `final` at step 5 citing `EV1`, `EV2`, `EV3`. 14 trace events. Evidence panel: `EV1`,`EV2`,`ERR1`,`EV2`, `EV3` |
| Execution limit | default, **2** steps | Answer "Investigation stopped after reaching the 2-step execution limit."; last trace event is `limit`. This was observed with the failure box ticked (step 1 logs succeeded, step 2 metrics failed, then `limit`). Re-run with it unticked: the trace completes both evidence-collection steps successfully—EV1 shows DB/payment timeouts and pool exhaustion, while EV2 shows an 18.4% error rate vs 1.2% baseline and 2140 ms p95 latency—but the 2-step execution limit prevents the final answer |
| Single tool | `Which version of checkout-api is running?`, 5 steps | The tool confirms checkout-api is running v2.4.0 (4/6 instances healthy), but there is not enough evidence to determine the cause of its degraded status. |

Mismatches between expected and observed behavior: `none`

**Failure and recovery scenario shown in the video, and how to reproduce it**

1. Start the app, keep the default objective and 5 steps, and tick **Inject metrics tool failure**.
2. Click **Run Investigation**.
3. In the trace, find the `tool_error` at step 2 (the metrics backend fails once). The failure is also stored in the evidence as `ERR1`.
4. At step 3 the planner sees `ERR1` in the evidence and retries. The retry succeeds and becomes `EV2`, and the investigation completes.

The same behavior is reproducible without the UI in `test_planner_recovers_from_a_tool_failure`.

## Architecture and data flow

I built an incident investigator for a synthetic `checkout-api` outage. The user gives an objective, and a control loop repeatedly asks a planner for the next step. The planner either calls a tool or gives a final answer. Tools return synthetic logs, metrics and service status. Everything that happens is recorded in an ordered trace, tool failures are handled deliberately, and a configurable step limit bounds execution.

One honest note on the "model": the planner used by the app is a **deterministic, evidence-driven planner**, not an LLM. I chose this so that runs, tests and the demo are reproducible without a paid API. The planner sits behind a `PlannerModel` interface, so an LLM-backed planner would be one more subclass, and the loop, tools, validation and trace would not change.

```mermaid
flowchart LR
    UI["app.py<br/>Gradio UI"] --> LOOP["AgentLoop"]
    LOOP -->|"decide(objective, evidence, tools)"| MODEL["PlannerModel interface"]
    MODEL --- RB["RuleBasedPlanner<br/>used by the app"]
    MODEL --- SC["ScriptedModel<br/>used by tests"]
    LOOP -->|"execute(tool, arguments)"| REG["ToolRegistry<br/>validates input and output"]
    REG --> TOOLS["3 tools"] --> FIX["synthetic fixtures"]
    LOOP --> RED["redact()"]
    LOOP --> OUT["answer, stop_reason,<br/>trace, evidence"]
```

**Components and responsibilities**

| Concern | Component | Responsibility |
|---|---|---|
| Presentation | `app.py` | Gradio page: collects the objective, step limit and failure toggle, and shows answer, stop reason, trace and evidence |
| Orchestration | `agent/loop.py` | The control loop: asks the model, runs tools, records evidence and trace, enforces the limit, redacts |
| Model | `agent/model.py`, `agent/planner.py`, `agent/scripted.py` | `PlannerModel` interface; the deterministic planner used by the app; a scripted fake used by tests |
| Tools | `agent/tools.py`, `agent/registry.py` | Three tool implementations; registry that validates arguments and results |
| Data shapes | `agent/schemas.py` | Pydantic models for tool inputs and results, decisions, evidence and trace events |
| Safety | `agent/redact.py` | Masks likely secrets before anything is traced or stored |
| Data | `fixtures/incident_data.py` | Synthetic logs, metrics and service status |

**Data flow for one run**

```mermaid
flowchart TD
    A([Start run]) --> B{"step <= max_steps?"}
    B -- no --> L["Trace: limit<br/>stop_reason = step_limit<br/>no more model or tool calls"]
    B -- yes --> C["model.decide(objective, evidence, tools)"]
    C -- exception --> E["Trace: model_error<br/>stop_reason = model_error"]
    C --> D["Trace: model_decision<br/>(short summary only)"]
    D --> F{"action?"}
    F -- final --> G["Check cited evidence exists<br/>Trace: final<br/>stop_reason = final"]
    F -- tool --> H["Trace: tool_call"]
    H --> I["registry.execute<br/>1. validate arguments<br/>2. run the tool<br/>3. validate the result"]
    I -- ok --> J["redact result<br/>save as EVn<br/>Trace: tool_result"]
    I -- error --> K["Trace: tool_error<br/>save as ERRn"]
    J --> B
    K --> B
```

The `evidence` list, failures included, is passed back to the planner on every step. That is how the planner knows a tool failed and can retry.

## Technology choices

* **Python 3.10+.** The fastest route to a small, readable control loop, with strong support for validation and testing.
* **Pydantic v2.** One definition per data shape gives validation, JSON-friendly `model_dump()` for the trace, and JSON Schema for tool descriptions (what a real model would be shown). Alternatives: plain dataclasses with hand-written checks, or the `jsonschema` package. Trade-off: an extra dependency, and validation error messages are verbose (they appear in the trace).
* **Gradio.** The brief says a CLI or basic interface is enough and a polished chat UI is out of scope. Gradio gives a browsable page with JSON panels for the trace and evidence in very little code, which makes the demo easy to follow. Alternatives: a CLI (simplest, but harder to show), Streamlit, or FastAPI with a separate front end. Trade-off: results appear when a run completes rather than streaming step by step, and the UI is coupled to a Python process.
* **pytest.** Plain asserts and `monkeypatch` for the failure-injection flag.
* **No agent framework and no live LLM.** The exercise is about the control loop, so I wrote it directly to keep it explicit and testable, and used a deterministic planner so that tests never depend on live model behavior. Trade-offs: the agent is less autonomous than an LLM-driven one, retries are hand-written, and tool choice is keyword-based.

## Important decisions

### Decisions that shaped the solution

1. **A real evidence-driven loop behind a `PlannerModel` interface, with a deterministic planner.** A hard-coded sequence would have been quicker, but it would not react to failures or to what was found. Making each decision a function of the objective and the evidence collected so far gives a real loop, and keeping the model behind an interface means an LLM can replace the planner without touching the loop, tools, validation or trace. Cost: less autonomy than an LLM.
2. **Validate at both ends of every tool call, and treat failures as evidence.** Arguments are checked before a tool runs and results after it, so malformed data never becomes evidence. Failures are stored as `ERRn` and passed back to the planner, which is what makes recovery possible, and separate counters mean `EV` numbers never skip, so citations stay accurate.
3. **Keep evidence and inference apart in the final answer.** The answer is built from the collected evidence, with `[EVn]` citations, and the agent's conclusions appear in a separate section labelled as inference. The loop also checks that cited evidence IDs exist. This is what lets a reviewer see what a tool returned versus what the agent concluded.

### The six required design decisions

#### 1. How models and tools are represented behind interfaces

- **Model:** `PlannerModel` is an abstract class with one method, `decide(objective, evidence, available_tools) -> ToolCall`. The loop only knows this interface. Implementations: `RuleBasedPlanner` (the app) and `ScriptedModel` (tests, replays a fixed list of decisions).
- **Decision:** the model's output is a `ToolCall` pydantic object with `action` (`tool` or `final`), tool name, arguments, a short `summary`, and for final answers the text and the evidence IDs it cites.
- **Tools:** each tool is a `ToolDefinition` holding its name, description, an input model, an output model and a handler function. `ToolRegistry` registers them, describes them (JSON schemas, which is what a real model would be shown) and executes them. The loop never calls a tool function directly.

#### 2. How tool arguments and results are validated

- **Arguments:** validated by the tool's pydantic input model before the handler runs, including types and ranges (for example `limit` 1-20 and `window_minutes` 1-60). Invalid arguments never reach a tool. An unknown tool name is rejected by the registry.
- **Results:** the handler's return value is validated against the tool's output model before it can become evidence. A malformed result raises a clear error (`<tool> returned a malformed result`) and is handled exactly like any other tool failure.
- **Decisions:** the model's output is itself a validated `ToolCall`. If the model raises while deciding, the loop records a `model_error` and stops cleanly.
- **Evidence references:** when the model gives a final answer, the loop checks that every evidence ID it cites exists. A dangling reference is flagged in the trace and in the answer.

#### 3. What state is retained between loop steps

Only three things, all local to one `run()` call:

- the **evidence list**: successful results as `EV1`, `EV2`, ... and failures as `ERR1`, ... (separate counters, so IDs never skip);
- the **trace**: an ordered list of typed events;
- the **step counter**.

The evidence list, including failures, is passed to the model on every step. That is how the planner knows a tool failed and can retry. The planner itself is stateless: it derives what to do purely from the evidence it is given.

#### 4. How limits are enforced

The loop is a bounded `for` over `max_steps` (configurable, 1-8 in the UI). One iteration is one model decision, and the final answer counts as a step. When the iterations run out, the loop appends a `limit` trace event and returns with `stop_reason = "step_limit"` and an explanation. No model call or tool call happens after that. The planner adds a second guard: it retries a failed tool at most once and then reports the tool under "Limitations" instead of trying again.

#### 5. How logs and traces avoid exposing secrets

- `redact()` masks likely secrets (`api_key=...`, `token`, `password`, `Authorization`, `Bearer ...`, `sk-...` style keys, and sensitive dictionary keys) in strings and, recursively, in dicts and lists.
- It is applied at the boundary: to every trace event, to tool results **before** they are stored as evidence (so the model never sees them either), to error text, and to the final answer.
- The trace holds operational events and short decision summaries only. It never records hidden reasoning.
- The fixtures are fully synthetic, and there are no credentials or environment variables in the code.
- Redaction is pattern-based, so it is a safety net, not a guarantee (see limitations).

#### 6. How the same harness could run remotely without changing core agent behavior

`AgentLoop` performs no I/O except through its two dependencies, the planner and the registry. Its inputs (objective, `max_steps`) and outputs (answer, stop reason, trace, evidence) are plain data that serialize to JSON. A remote worker would therefore run the identical `AgentLoop` with different adapters: a planner that calls a hosted model, and tool handlers that call real backends instead of fixtures. Everything that defines behavior (validation, retries by evidence, limits, redaction, trace format) lives in the loop, registry and schemas, not in the adapters, so it is preserved. Because runs are data in and data out, a remote run can also be reproduced locally by recording the planner's decisions and tool results and replaying them through `ScriptedModel`.

## Assumptions and limitations

**Assumptions**

* The synthetic data stands in for a real incident: one service (`checkout-api`), three log entries, one metrics window, one status record.
* Clock times in logs and deployment status are compared as times on the same day and in the same time zone, which holds for the fixtures.
* Objectives are in English, and the planner routes to tools by keywords in the objective.
* Only local, single-process execution is required and implemented.

**Known limitations**

- The planner is rule-based, and tool choice is keyword matching on the objective. An LLM planner is the natural next step and would be another `PlannerModel` subclass.
- `FAIL_METRICS_ONCE` is a module-level global used to inject the demo failure. It should be a fault-injection object passed to the tools, so that concurrent runs cannot interfere.
- The retry policy lives in the planner rather than the loop, so a different planner could choose not to retry.
- `ToolCall` does not itself enforce that `tool_name` is set when `action` is `tool`. The registry rejects it at run time and it appears as a tool error.
- There is no dedicated test asserting the exact ordering of trace events. Ordering is covered indirectly and visible in the demo.
- Redaction is regex-based and only knows common patterns.
- Only step limits are implemented, not time or token budgets.
- Results are returned when a run completes, not streamed step by step.
- Nothing is persisted between runs.

**Deliberately unfinished**

Model-provider portability, durable resumable execution, human approval steps and parallel tool calls are optional in the brief and are not implemented. Approval and persistence are discussed below.

## Production and scale

**What the submission does now:** a local, single-process run with in-memory state, a step limit as the only budget, a deterministic planner, synthetic fixtures, and no persistence. **What follows is proposed, not implemented.**

**What I would change first, and why**

1. **Remove shared state and persist runs.** Replace the global failure flag with an injected fault object, and store every run (see the persistence answer below). Without this, concurrent runs can interfere, and nothing can be debugged after the fact.
2. **Add an LLM planner adapter with defensive parsing.** The loop already turns a bad model reply into a `model_error`. I would add validation retries, timeouts and cost budgets, and keep the deterministic planner for reproducible tests.
3. **Add time and cost budgets to the loop**, because a step limit alone does not bound wall-clock time or spend.
4. **Move execution onto queued, stateless workers**, so many runs can be processed safely in parallel (see the concurrency answer below).

### Written questions

#### What prevents the agent from calling tools indefinitely?

The limit lives in the loop, not in the model, so no planner can bypass it: the loop is a bounded `for` over `max_steps`, and once the bound is hit it stops without another model or tool call. The planner also retries a failed tool only once. Not implemented but the natural next guards: a wall-clock timeout, per-tool call budgets, and detection of repeated identical calls, all enforced in the loop.

#### How would you add a consequential tool requiring human approval?

Add a `requires_approval` flag to `ToolDefinition`. Before executing such a tool, the loop would emit an `approval_required` event and stop with a new stop reason such as `awaiting_approval`, returning its state as plain data (evidence, trace, step number and the pending call). A separate `resume(state, approved)` step would then execute the tool if approved, or record an `approval_denied` result as evidence so the planner can adapt. The approver would see the redacted arguments, the approval would be bound to those exact arguments so they cannot be swapped afterwards, pending requests would time out to "denied", and the approver's identity and time would be logged. This works because the loop already returns serializable state.

#### How would you run concurrent agent jobs in a cloud environment?

Treat each run as an independent, stateless job. Requests go onto a queue, and workers (containers or Kubernetes Jobs) each take one job and run an `AgentLoop` with its own run ID. The loop holds no shared state, apart from the demo failure-injection flag, which would become configuration passed into the tools. Around that: per-tenant concurrency limits, rate limiting and backoff on the model API, per-run timeouts and step limits, idempotency keys so retried jobs do not run twice, least-privilege credentials per job for real tool backends, and autoscaling on queue depth. Trace events would stream from the persisted store to the UI.

#### Which run data would you persist for debugging, cost analysis and evaluation?

- **Debugging:** run ID and timestamps, the objective, configuration (`max_steps`, planner and model version, tool schema versions, code commit), the full redacted trace with per-event timestamps and durations, the evidence, the stop reason and the final answer with its cited evidence.
- **Cost analysis:** token counts and cost per model call, per-step and per-tool latency, retry counts, and total steps per run.
- **Evaluation:** whether the answer cited the right evidence, whether the run stopped for the right reason, expected outcomes for known scenarios, scores and human feedback. Recorded decisions and tool results also allow deterministic replay of any run.

Everything persisted would be the redacted form, with a retention policy.

## AI usage

**Tool:** Claude (Anthropic's AI assistant), used in a chat interface throughout the project. The task encouraged the use of AI tools, so I want to be transparent about how I used it.

**How it contributed**

* Planning the architecture and talking through design trade-offs.
* Drafting code, including [the rule-based planner, the loop hardening (stop reasons, result validation, redaction), and the test suite].
* Drafting this document and the README, and a personal study guide of the design.

[What I did myself: e.g. built the initial tools, schemas, registry and loop, ran everything locally, iterated on failures (for example a `loop.py` that had not been replaced correctly), tidied the repository and recorded the demo.]

**How I reviewed and tested the output**

* I ran the full test suite locally (25 passing) and exercised the demo scenarios in the UI.
* I fixed issues found along the way, for example evidence numbering after a failure and a log search whose query matched nothing.
* I reviewed the design so that I can explain and defend each part of it. [Add anything specific you changed or rejected from the suggestions.]