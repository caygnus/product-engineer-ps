import agent.tools as tools
from agent.loop import AgentLoop
from agent.planner import RuleBasedPlanner
from agent.registry import registry

INVESTIGATE = (
    "Investigate why checkout-api is failing "
    "and determine whether the latest deployment is related."
)


def run(objective, max_steps=6):
    agent = AgentLoop(
        model=RuleBasedPlanner(),
        registry=registry,
        max_steps=max_steps,
    )
    return agent.run(objective)


def test_planner_uses_all_sources_for_an_investigation():
    result = run(INVESTIGATE)

    sources = [e.source for e in result["evidence"]]
    assert sources == [
        "search_application_logs",
        "get_service_metrics",
        "read_service_status",
    ]
    assert "EV1" in result["answer"]
    assert "Assessment" in result["answer"]


def test_planner_uses_a_single_tool_for_a_narrow_question():
    result = run("Which version of checkout-api is running?")

    assert [e.source for e in result["evidence"]] == ["read_service_status"]


def test_planner_recovers_from_a_tool_failure(monkeypatch):
    monkeypatch.setattr(tools, "FAIL_METRICS_ONCE", True)

    result = run(INVESTIGATE)

    event_types = [event.event_type for event in result["trace"]]
    assert "tool_error" in event_types

    ids = [e.evidence_id for e in result["evidence"]]
    assert ids == ["EV1", "ERR1", "EV2", "EV3"]
    assert event_types[-1] == "final"
