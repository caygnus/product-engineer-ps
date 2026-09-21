import re

from agent.model import PlannerModel
from agent.schemas import ToolCall

# Which words in the objective make each tool relevant.
TOOL_KEYWORDS = {
    "search_application_logs": [
        "why",
        "investigate",
        "failing",
        "log",
        "error",
    ],
    "get_service_metrics": [
        "why",
        "investigate",
        "failing",
        "metric",
        "latency",
    ],
    "read_service_status": [
        "why",
        "investigate",
        "failing",
        "deploy",
        "version",
        "status",
        "healthy",
        "instance",
    ],
}

# A failed tool is retried this many times before the planner gives up on it.
MAX_RETRIES = 1


def _minutes(timestamp: str) -> int:
    """'10:42:13' or '10:31 UTC' -> minutes since midnight."""
    return int(timestamp[0:2]) * 60 + int(timestamp[3:5])


class RuleBasedPlanner(PlannerModel):
    """Deterministic planner: every decision depends on the evidence so far."""

    def decide(
        self,
        objective: str,
        evidence: list,
        available_tools: list,
    ) -> ToolCall:

        service = self._find_service(objective)

        succeeded = {e.source for e in evidence if e.evidence_id.startswith("EV")}

        failures: dict[str, int] = {}
        for e in evidence:
            if e.evidence_id.startswith("ERR"):
                failures[e.source] = failures.get(e.source, 0) + 1

        for tool in self._needed_tools(objective, available_tools):
            if tool in succeeded:
                continue

            failed_before = failures.get(tool, 0)

            if failed_before > MAX_RETRIES:
                continue  # gave up on this tool

            if failed_before:
                summary = f"Retrying {tool} after a previous failure."
            else:
                summary = f"Collect evidence using {tool}."

            return ToolCall(
                action="tool",
                tool_name=tool,
                arguments=self._arguments(tool, service),
                summary=summary,
            )

        return self._final(evidence)

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    def _find_service(self, objective: str) -> str:
        match = re.search(r"\b[a-z0-9]+(?:-[a-z0-9]+)+\b", objective.lower())
        return match.group(0) if match else "checkout-api"

    def _needed_tools(self, objective: str, available_tools: list) -> list:
        text = objective.lower()
        available = [tool["name"] for tool in available_tools]

        needed = [
            name
            for name, words in TOOL_KEYWORDS.items()
            if name in available and any(word in text for word in words)
        ]

        return needed or available

    def _arguments(self, tool: str, service: str) -> dict:
        if tool == "search_application_logs":
            return {"service": service, "query": "", "limit": 5}
        if tool == "get_service_metrics":
            return {"service": service, "window_minutes": 15}
        return {"service": service}

    def _final(self, evidence: list) -> ToolCall:
        ok = {e.source: e for e in evidence if e.evidence_id.startswith("EV")}
        failed = {e.source for e in evidence if e.evidence_id.startswith("ERR")} - set(
            ok
        )

        logs = ok.get("search_application_logs")
        metrics = ok.get("get_service_metrics")
        status = ok.get("read_service_status")

        entries = logs.content["logs"] if logs else []

        # ---------------- Evidence: what the tools returned ----------------
        lines = ["### Evidence (returned by tools)"]

        if logs:
            if entries:
                messages = "; ".join(item["message"] for item in entries)
                lines.append(
                    f"- [{logs.evidence_id}] {len(entries)} matching log "
                    f"entries, first at {entries[0]['timestamp']}: {messages}."
                )
            else:
                lines.append(f"- [{logs.evidence_id}] No matching log entries.")

        if metrics:
            m = metrics.content
            lines.append(
                f"- [{metrics.evidence_id}] Error rate {m['error_rate']} "
                f"(baseline {m['baseline_error_rate']}), p95 latency "
                f"{m['p95_latency_ms']} ms over {m['window_minutes']} minutes."
            )

        if status:
            s = status.content
            lines.append(
                f"- [{status.evidence_id}] Status {s['status']}, version "
                f"{s['version']}, deployed {s['deployment_time']}, "
                f"{s['healthy_instances']}/{s['total_instances']} instances healthy."
            )

        if not ok:
            lines.append("- No tool evidence could be collected.")

        # ---------------- Assessment: the agent's inference ----------------
        assessment = []
        recommendations = []

        if metrics:
            m = metrics.content
            if m["error_rate"] > 3 * m["baseline_error_rate"]:
                assessment.append("The error rate is far above its baseline.")

        deployment_implicated = False
        if entries and status:
            s = status.content
            first_error = _minutes(entries[0]["timestamp"])
            deployed = _minutes(s["deployment_time"])
            same_version = all(item.get("version") == s["version"] for item in entries)
            if first_error >= deployed and same_version:
                deployment_implicated = True
                assessment.append(
                    "The errors started after the latest deployment and all "
                    f"occur on the deployed version ({s['version']}), so the "
                    "deployment is a likely cause."
                )

        if deployment_implicated:
            recommendations.append("Review or roll back the latest deployment.")

        if any("connection" in item["message"].lower() for item in entries):
            recommendations.append(
                "Check database connection pool limits and timeouts."
            )

        if not assessment:
            assessment.append("There is not enough evidence to draw a conclusion.")

        lines += ["", "### Assessment (inference, not tool output)"]
        lines += [f"- {text}" for text in assessment]

        if recommendations:
            lines += ["", "### Recommendations"]
            lines += [f"- {text}" for text in recommendations]

        if failed:
            lines += ["", "### Limitations"]
            lines += [
                f"- {tool} failed and could not be retrieved."
                for tool in sorted(failed)
            ]

        return ToolCall(
            action="final",
            final_answer="\n".join(lines),
            evidence_refs=[e.evidence_id for e in ok.values()],
            summary="Enough evidence has been collected.",
        )
