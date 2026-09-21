from fixtures.incident_data import LOGS, METRICS, SERVICE_STATUS

from agent.schemas import (
    SearchLogsResult,
    MetricsResult,
    ServiceStatusResult,
)


def search_application_logs(
    service: str,
    query: str = "",
    limit: int = 5,
) -> SearchLogsResult:

    matches = []

    for log in LOGS:
        if log["service"] != service:
            continue

        if not query or query.lower() in log["message"].lower():
            matches.append(log)

    return SearchLogsResult(logs=matches[:limit])


FAIL_METRICS_ONCE = False


def get_service_metrics(
    service: str,
    window_minutes: int = 15,
) -> MetricsResult:

    global FAIL_METRICS_ONCE

    # Deliberately simulate a backend failure
    # for the assignment's failure-handling scenario.
    if FAIL_METRICS_ONCE:
        FAIL_METRICS_ONCE = False
        raise RuntimeError("Synthetic metrics backend unavailable")

    data = METRICS[service]

    return MetricsResult(
        error_rate=data["error_rate"],
        baseline_error_rate=data["baseline_error_rate"],
        p95_latency_ms=data["p95_latency_ms"],
        window_minutes=window_minutes,
    )


def read_service_status(
    service: str,
) -> ServiceStatusResult:

    data = SERVICE_STATUS[service]

    return ServiceStatusResult(**data)
