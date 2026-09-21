# Caygnus Incident Investigator

A small, observable agent loop for incident investigation (Problem 4). Given an objective such as *"Investigate why checkout-api is failing and determine whether the latest deployment is related"*, the agent chooses tools, collects evidence from synthetic operational data, and produces an answer that keeps **evidence** (what tools returned) separate from **assessment** (its inference).

Every run produces an ordered trace of model decisions, tool calls, tool results, errors and the final response. Failures are handled deliberately, and execution is bounded by a configurable step limit.

For design decisions and answers to the written questions, see [SUBMISSION.md](SUBMISSION.md).

## Quickstart

Requires Python 3.10 or newer.

```bash
pip install -r requirements.txt

pytest -v          # 25 deterministic tests, no API key or network needed
python app.py      # starts the Gradio UI (prints a local URL)
```

## What you can try in the UI

| Scenario | Objective | Max steps | Inject failure |
|---|---|---|---|
| Multi-tool investigation | default | 5 | off |
| Single appropriate tool | `Which version of checkout-api is running?` | 5 | off |
| Tool failure and recovery | default | 5 | **on** |
| Stopped by the step limit | default | **2** | off |

The UI shows the final answer, why the run stopped (`final`, `step_limit` or `model_error`), the ordered execution trace, and the collected evidence.

## Available tools

| Tool | Returns |
|---|---|
| `search_application_logs` | Log entries for a service, optionally filtered by a query |
| `get_service_metrics` | Error rate, baseline error rate and p95 latency |
| `read_service_status` | Status, version, deployment time and instance health |

All tools read static synthetic data from `fixtures/incident_data.py`. No real systems or credentials are involved.

## Project layout

```
.
├── app.py                  Gradio UI
├── agent/
│   ├── loop.py             AgentLoop: the control loop, trace, evidence, limits
│   ├── model.py            PlannerModel: abstract interface for the decision maker
│   ├── planner.py          RuleBasedPlanner: deterministic, evidence-driven planner used by the app
│   ├── scripted.py         ScriptedModel: replays fixed decisions (used by tests)
│   ├── registry.py         ToolRegistry: registers tools, validates arguments and results
│   ├── tools.py            The three tool implementations
│   ├── schemas.py          Pydantic models: tool inputs/results, decisions, evidence, trace events
│   └── redact.py           Masks likely secrets before anything is traced or stored
├── fixtures/
│   └── incident_data.py    Synthetic logs, metrics and service status
├── tests/                  25 deterministic tests
├── SUBMISSION.md           Design decisions and written answers
└── requirements.txt
```

## How a run works

1. The loop asks the planner what to do next, passing the objective, the evidence so far and the tool descriptions.
2. The planner returns either a tool call (with structured arguments) or a final answer.
3. For a tool call, the registry validates the arguments, runs the tool and validates the result.
4. A success becomes evidence (`EV1`, `EV2`, ...). A failure is traced and stored as `ERR1`, ... so the planner can react, for example by retrying once.
5. The loop repeats until a final answer is produced or the step limit is reached.

## Tests

```bash
pytest -v
```

Tests use a scripted fake model and the deterministic planner. They cover tool registration and argument validation, multi-step loops, tool failures (including malformed results), the execution limit, secret redaction, and evidence-reference checking.