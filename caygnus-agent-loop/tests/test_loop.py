from agent.loop import AgentLoop
from agent.registry import registry
from agent.schemas import ToolCall
from agent.scripted import ScriptedModel
import agent.tools as tools


def test_multi_step_loop():

    model = ScriptedModel(
        [
            ToolCall(
                action="tool",
                tool_name="search_application_logs",
                arguments={
                    "service": "checkout-api",
                    "query": "",
                    "limit": 5,
                },
                summary="Search application logs for checkout errors.",
            ),
            ToolCall(
                action="tool",
                tool_name="get_service_metrics",
                arguments={
                    "service": "checkout-api",
                    "window_minutes": 15,
                },
                summary="Check whether the error rate is elevated.",
            ),
            ToolCall(
                action="final",
                final_answer=(
                    "Checkout-api is experiencing elevated errors. "
                    "The collected evidence indicates the latest "
                    "deployment may be associated with the incident."
                ),
                evidence_refs=["EV1", "EV2"],
                summary="Enough evidence has been collected.",
            ),
        ]
    )

    agent = AgentLoop(
        model=model,
        registry=registry,
        max_steps=5,
    )

    result = agent.run("Investigate why checkout-api is failing.")

    assert len(result["evidence"]) == 2
    assert model.call_count == 3
    assert result["evidence"][0].content["logs"]


def test_tool_failure_then_retry(monkeypatch):
    monkeypatch.setattr(tools, "FAIL_METRICS_ONCE", True)

    metrics_call = ToolCall(
        action="tool",
        tool_name="get_service_metrics",
        arguments={"service": "checkout-api", "window_minutes": 15},
        summary="Check the error rate.",
    )

    model = ScriptedModel(
        [
            ToolCall(
                action="tool",
                tool_name="search_application_logs",
                arguments={"service": "checkout-api", "query": ""},
                summary="Search logs.",
            ),
            metrics_call,  # this one fails
            metrics_call,  # retry succeeds
            ToolCall(
                action="final",
                final_answer="Done.",
                evidence_refs=["EV1", "EV2"],
                summary="Enough evidence.",
            ),
        ]
    )

    agent = AgentLoop(model=model, registry=registry, max_steps=6)
    result = agent.run("Investigate checkout-api.")

    ids = [item.evidence_id for item in result["evidence"]]
    assert ids == ["EV1", "ERR1", "EV2"]

    event_types = [event.event_type for event in result["trace"]]
    assert "tool_error" in event_types
