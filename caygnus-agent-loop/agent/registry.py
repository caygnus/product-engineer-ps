from dataclasses import dataclass
from typing import Callable, Type

from pydantic import BaseModel, ValidationError

from agent.schemas import (
    SearchLogsInput,
    SearchLogsResult,
    GetMetricsInput,
    MetricsResult,
    ReadServiceStatusInput,
    ServiceStatusResult,
)

from agent.tools import (
    search_application_logs,
    get_service_metrics,
    read_service_status,
)


@dataclass
class ToolDefinition:
    name: str
    description: str
    input_model: Type[BaseModel]
    handler: Callable
    output_model: Type[BaseModel]


class ToolRegistry:
    def __init__(self):
        self.tools: dict[str, ToolDefinition] = {}

    def register(self, tool: ToolDefinition):
        self.tools[tool.name] = tool

    def get(self, name: str) -> ToolDefinition:
        if name not in self.tools:
            raise ValueError(f"Unknown tool: {name}")

        return self.tools[name]

    def execute(self, name: str, arguments: dict):
        tool = self.get(name)

        # Validate arguments before executing the tool
        validated_args = tool.input_model.model_validate(arguments)

        # Run the actual Python function
        raw_result = tool.handler(**validated_args.model_dump())

        # Validate the result before it can become evidence
        try:
            return tool.output_model.model_validate(raw_result)
        except ValidationError as exc:
            raise ValueError(f"{name} returned a malformed result: {exc}") from exc

    def describe(self):
        return [
            {
                "name": tool.name,
                "description": tool.description,
                "input_schema": tool.input_model.model_json_schema(),
            }
            for tool in self.tools.values()
        ]


# -----------------------------------
# Create and register available tools
# -----------------------------------

registry = ToolRegistry()

registry.register(
    ToolDefinition(
        name="search_application_logs",
        description="Search application logs for a service and optional query.",
        input_model=SearchLogsInput,
        handler=search_application_logs,
        output_model=SearchLogsResult,
    )
)

registry.register(
    ToolDefinition(
        name="get_service_metrics",
        description="Retrieve recent service metrics.",
        input_model=GetMetricsInput,
        handler=get_service_metrics,
        output_model=MetricsResult,
    )
)

registry.register(
    ToolDefinition(
        name="read_service_status",
        description="Read the current deployment and health status.",
        input_model=ReadServiceStatusInput,
        handler=read_service_status,
        output_model=ServiceStatusResult,
    )
)
