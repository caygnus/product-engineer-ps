import pytest
from pydantic import ValidationError

from agent.loop import AgentLoop
from agent.registry import registry
from agent.schemas import ToolCall
from agent.scripted import ScriptedModel


def test_all_tools_are_registered():
    names = {tool["name"] for tool in registry.describe()}

    assert names == {
        "search_application_logs",
        "get_service_metrics",
        "read_service_status",
    }


def test_every_tool_describes_its_input_schema():
    for tool in registry.describe():
        assert tool["description"]
        assert "properties" in tool["input_schema"]


def test_unknown_tool_is_rejected():
    with pytest.raises(ValueError, match="Unknown tool"):
        registry.execute("delete_everything", {})


def test_out_of_range_argument_is_rejected():
    with pytest.raises(ValidationError):
        registry.execute(
            "get_service_metrics",
            {"service": "checkout-api", "window_minutes": 999},
        )


def test_missing_required_argument_is_rejected():
    with pytest.raises(ValidationError):
        registry.execute("read_service_status", {})


def test_valid_arguments_return_a_typed_result():
    result = registry.execute(
        "read_service_status",
        {"service": "checkout-api"},
    )

    assert result.version == "v2.4.0"


def test_defaults_are_applied_to_optional_arguments():
    result = registry.execute(
        "search_application_logs",
        {"service": "checkout-api"},
    )

    assert len(result.logs) == 3


def test_loop_records_invalid_arguments_as_a_tool_error():
    model = ScriptedModel(
        [
            ToolCall(
                action="tool",
                tool_name="get_service_metrics",
                arguments={"service": "checkout-api", "window_minutes": 999},
                summary="Ask for an invalid time window.",
            ),
            ToolCall(
                action="final",
                final_answer="Could not collect metrics.",
                summary="Stopping after the failure.",
            ),
        ]
    )

    agent = AgentLoop(model=model, registry=registry, max_steps=5)
    result = agent.run("Investigate checkout-api.")

    errors = [e for e in result["trace"] if e.event_type == "tool_error"]

    assert len(errors) == 1
    assert "window_minutes" in errors[0].data["error"]
    assert result["evidence"][0].evidence_id == "ERR1"
    assert result["trace"][-1].event_type == "final"
