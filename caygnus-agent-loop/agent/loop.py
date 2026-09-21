from agent.redact import redact
from agent.schemas import Evidence, TraceEvent


class AgentLoop:
    def __init__(
        self,
        model,
        registry,
        max_steps=6,
    ):
        self.model = model
        self.registry = registry
        self.max_steps = max_steps

    def run(self, objective):

        evidence = []
        trace = []
        success_count = 0
        error_count = 0

        def add(step, event_type, message, data=None):
            # Everything that enters the trace is redacted first.
            trace.append(
                TraceEvent(
                    step=step,
                    event_type=event_type,
                    message=redact(message),
                    data=redact(data or {}),
                )
            )

        def finish(answer, stop_reason):
            return {
                "answer": answer,
                "evidence": evidence,
                "trace": trace,
                "stop_reason": stop_reason,
            }

        for step in range(1, self.max_steps + 1):
            # --------------------------------
            # Ask the model what to do next
            # --------------------------------
            try:
                decision = self.model.decide(
                    objective=objective,
                    evidence=evidence,
                    available_tools=self.registry.describe(),
                )
            except Exception as exc:
                error_text = redact(str(exc))

                add(
                    step,
                    "model_error",
                    "The model failed to produce a decision.",
                    {"error": error_text},
                )

                return finish(
                    "Investigation stopped because the model failed to "
                    f"produce a valid decision: {error_text}",
                    "model_error",
                )

            add(
                step,
                "model_decision",
                decision.summary,
                {
                    "action": decision.action,
                    "tool_name": decision.tool_name,
                },
            )

            # --------------------------------
            # Model says investigation is done
            # --------------------------------
            if decision.action == "final":
                known_ids = {item.evidence_id for item in evidence}
                unknown_refs = [
                    ref for ref in decision.evidence_refs if ref not in known_ids
                ]

                data = {"evidence_refs": decision.evidence_refs}
                if unknown_refs:
                    data["unknown_evidence_refs"] = unknown_refs

                add(step, "final", "Investigation completed.", data)

                answer = redact(
                    decision.final_answer or "No final answer was provided."
                )

                if unknown_refs:
                    answer += (
                        "\n\n> Warning: the answer cites evidence that "
                        f"does not exist: {', '.join(unknown_refs)}"
                    )

                return finish(answer, "final")

            # --------------------------------
            # Model selected a tool
            # --------------------------------
            tool_name = decision.tool_name or "unknown"

            add(
                step,
                "tool_call",
                f"Calling {tool_name}",
                {"arguments": decision.arguments},
            )

            try:
                # Validates the arguments and the result.
                result = self.registry.execute(
                    decision.tool_name,
                    decision.arguments,
                )

                payload = redact(result.model_dump())

                success_count += 1
                evidence_id = f"EV{success_count}"

                evidence.append(
                    Evidence(
                        evidence_id=evidence_id,
                        source=tool_name,
                        content=payload,
                    )
                )

                add(
                    step,
                    "tool_result",
                    f"{tool_name} succeeded.",
                    {"evidence_id": evidence_id, "result": payload},
                )

            except Exception as exc:
                error_count += 1
                error_text = redact(str(exc))

                add(
                    step,
                    "tool_error",
                    f"{tool_name} failed.",
                    {"error": error_text},
                )

                # Keep the failure visible to the next model call.
                evidence.append(
                    Evidence(
                        evidence_id=f"ERR{error_count}",
                        source=tool_name,
                        content={"error": error_text},
                    )
                )

        # --------------------------------
        # Execution limit reached
        # --------------------------------
        add(
            self.max_steps,
            "limit",
            "Execution limit reached before a final answer.",
        )

        return finish(
            "Investigation stopped after reaching the "
            f"{self.max_steps}-step execution limit.",
            "step_limit",
        )
