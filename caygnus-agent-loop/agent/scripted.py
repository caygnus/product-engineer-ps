from agent.model import PlannerModel
from agent.schemas import ToolCall


class ScriptedModel(PlannerModel):
    def __init__(self, decisions: list[ToolCall]):
        self.decisions = decisions
        self.index = 0
        self.call_count = 0

    def decide(
        self,
        objective: str,
        evidence: list,
        available_tools: list,
    ) -> ToolCall:

        self.call_count += 1

        if self.index >= len(self.decisions):
            raise RuntimeError("ScriptedModel has no more scripted decisions.")

        decision = self.decisions[self.index]

        self.index += 1

        return decision
