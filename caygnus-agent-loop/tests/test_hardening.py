from pydantic import BaseModel

from agent.loop import AgentLoop
from agent.redact import redact
from agent.registry import ToolDefinition, ToolRegistry, registry
from agent.schemas import SearchLogsInput, SearchLogsResult, ToolCall
from agent.scripted import ScriptedModel


def final_call(refs=None):
    return ToolCall(
        action="final",
        final_answer="Done.",
        evidence_refs=refs or [],
        summary="Finished.",
    )


def make_registry(handler, output_model):
    reg = ToolRegistry()
    reg.register(
        ToolDefinition(
            name="test_tool",
            description="A tool used only by tests.",
            input_model=SearchLogsInput,
            handler=handler,
            output_model=output_model,
        )
    )
    return reg


def call_test_tool():
    return ToolCall(
        action="tool",
        tool_name="test_tool",
        arguments={"service": "checkout-api"},
        summary="Call the test tool.",
    )


# ----------------------------------------------------------------
# Stop reasons
# ----------------------------------------------------------------


def test_stop_reason_is_final_when_the_model_finishes():
    model = ScriptedModel([final_call()])

    result = AgentLoop(model, registry, max_steps=3).run("Investigate.")

    assert result["stop_reason"] == "final"


def test_stop_reason_is_step_limit_when_the_limit_is_hit():
    call = ToolCall(
        action="tool",
        tool_name="read_service_status",
        arguments={"service": "checkout-api"},
        summary="Read status.",
    )
    model = ScriptedModel([call, call, call])

    result = AgentLoop(model, registry, max_steps=2).run("Investigate.")

    assert result["stop_reason"] == "step_limit"


def test_model_failure_is_recorded_and_stops_cleanly():
    # An empty script makes the model raise on its first call.
    model = ScriptedModel([])

    result = AgentLoop(model, registry, max_steps=3).run("Investigate.")

    assert result["stop_reason"] == "model_error"
    assert result["trace"][-1].event_type == "model_error"
    assert "model failed" in result["answer"]


# ----------------------------------------------------------------
# Malformed tool results
# ----------------------------------------------------------------


def test_malformed_tool_result_becomes_a_visible_error():
    def bad_handler(service, query, limit):
        return {"logs": "this should be a list"}

    reg = make_registry(bad_handler, SearchLogsResult)
    model = ScriptedModel([call_test_tool(), final_call()])

    result = AgentLoop(model, reg, max_steps=4).run("Investigate.")

    errors = [e for e in result["trace"] if e.event_type == "tool_error"]

    assert len(errors) == 1
    assert "malformed" in errors[0].data["error"]
    assert result["evidence"][0].evidence_id == "ERR1"


# ----------------------------------------------------------------
# Evidence references
# ----------------------------------------------------------------


def test_answer_citing_missing_evidence_is_flagged():
    model = ScriptedModel([final_call(refs=["EV9"])])

    result = AgentLoop(model, registry, max_steps=3).run("Investigate.")

    assert "EV9" in result["answer"]
    assert "Warning" in result["answer"]
    assert result["trace"][-1].data["unknown_evidence_refs"] == ["EV9"]


# ----------------------------------------------------------------
# Secret redaction
# ----------------------------------------------------------------


def test_redact_masks_key_value_secrets():
    text = redact("connected with api_key=sk-12345secret to the backend")

    assert "sk-12345secret" not in text
    assert "[REDACTED]" in text


def test_redact_masks_bearer_tokens():
    text = redact("Authorization: Bearer abc.def.ghi")

    assert "abc.def.ghi" not in text


def test_redact_masks_secret_dictionary_keys():
    cleaned = redact({"password": "hunter2", "user": "bob"})

    assert cleaned == {"password": "[REDACTED]", "user": "bob"}


class LeakyResult(BaseModel):
    logs: list[dict]


def test_secrets_never_reach_the_trace_or_evidence():
    def leaky_handler(service, query, limit):
        return LeakyResult(logs=[{"message": "retrying with api_key=sk-12345secret"}])

    reg = make_registry(leaky_handler, LeakyResult)
    model = ScriptedModel([call_test_tool(), final_call(refs=["EV1"])])

    result = AgentLoop(model, reg, max_steps=4).run("Investigate.")

    everything = str(
        [e.model_dump() for e in result["trace"]]
        + [e.model_dump() for e in result["evidence"]]
    )

    assert "sk-12345secret" not in everything
    assert "[REDACTED]" in everything
