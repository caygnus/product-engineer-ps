from typing import Any, Literal
from pydantic import BaseModel, Field


# -----------------------------
# Tool input schemas
# -----------------------------


class SearchLogsInput(BaseModel):
    service: str
    query: str = ""
    limit: int = Field(default=5, ge=1, le=20)


class GetMetricsInput(BaseModel):
    service: str
    window_minutes: int = Field(default=15, ge=1, le=60)


class ReadServiceStatusInput(BaseModel):
    service: str


# -----------------------------
# Tool result schemas
# -----------------------------


class SearchLogsResult(BaseModel):
    logs: list[dict]


class MetricsResult(BaseModel):
    error_rate: float
    baseline_error_rate: float
    p95_latency_ms: int
    window_minutes: int


class ServiceStatusResult(BaseModel):
    status: str
    version: str
    deployment_time: str
    healthy_instances: int
    total_instances: int


# -----------------------------
# Agent decision schema
# -----------------------------


class ToolCall(BaseModel):
    action: Literal["tool", "final"]

    tool_name: str | None = None

    arguments: dict[str, Any] = Field(default_factory=dict)

    summary: str = ""

    final_answer: str | None = None

    evidence_refs: list[str] = Field(default_factory=list)


# -----------------------------
# Evidence
# -----------------------------


class Evidence(BaseModel):
    evidence_id: str
    source: str
    content: Any


# -----------------------------
# Trace
# -----------------------------


class TraceEvent(BaseModel):
    step: int

    event_type: Literal[
        "model_decision",
        "tool_call",
        "tool_result",
        "tool_error",
        "model_error",
        "final",
        "limit",
    ]

    message: str

    data: dict[str, Any] = Field(default_factory=dict)
