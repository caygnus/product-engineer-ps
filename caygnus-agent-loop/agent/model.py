from abc import ABC, abstractmethod
from agent.schemas import ToolCall


class PlannerModel(ABC):
    @abstractmethod
    def decide(
        self,
        objective: str,
        evidence: list,
        available_tools: list,
    ) -> ToolCall:
        raise NotImplementedError
