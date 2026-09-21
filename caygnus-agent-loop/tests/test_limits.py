from agent.loop import AgentLoop
from agent.registry import registry
from agent.schemas import ToolCall
from agent.scripted import ScriptedModel


def status_call():
    return ToolCall(
        action="tool",
        tool_name="read_service_status",
        arguments={"service": "checkout-api"},
        summary="Read the service status.",
    )


def test_loop_stops_at_the_step_limit():
    # A model that would keep calling tools for 10 steps if allowed.
    model = ScriptedModel([status_call() for _ in range(10)])

    agent = AgentLoop(model=model, registry=registry, max_steps=3)
    result = agent.run("Investigate checkout-api.")

    tool_calls = [e for e in result["trace"] if e.event_type == "tool_call"]

    # Exactly 3 model calls and 3 tool calls: nothing after the limit.
    assert model.call_count == 3
    assert len(tool_calls) == 3
    assert len(result["evidence"]) == 3


def test_limit_is_reported_in_trace_and_answer():
    model = ScriptedModel([status_call() for _ in range(10)])

    agent = AgentLoop(model=model, registry=registry, max_steps=3)
    result = agent.run("Investigate checkout-api.")

    assert result["trace"][-1].event_type == "limit"
    assert "3-step" in result["answer"]


def test_limit_of_one_allows_a_single_decision():
    model = ScriptedModel([status_call() for _ in range(10)])

    agent = AgentLoop(model=model, registry=registry, max_steps=1)
    result = agent.run("Investigate checkout-api.")

    assert model.call_count == 1
    assert result["trace"][-1].event_type == "limit"
