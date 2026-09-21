LOGS = [
    {
        "timestamp": "10:42:13",
        "service": "checkout-api",
        "level": "ERROR",
        "message": "Database connection timeout",
        "version": "v2.4.0",
    },
    {
        "timestamp": "10:42:17",
        "service": "checkout-api",
        "level": "ERROR",
        "message": "Payment provider request timed out",
        "version": "v2.4.0",
    },
    {
        "timestamp": "10:43:02",
        "service": "checkout-api",
        "level": "ERROR",
        "message": "Database connection pool exhausted",
        "version": "v2.4.0",
    },
]


METRICS = {
    "checkout-api": {
        "error_rate": 18.4,
        "baseline_error_rate": 1.2,
        "p95_latency_ms": 2140,
        "window_minutes": 15,
    }
}


SERVICE_STATUS = {
    "checkout-api": {
        "status": "degraded",
        "version": "v2.4.0",
        "deployment_time": "10:31 UTC",
        "healthy_instances": 4,
        "total_instances": 6,
    }
}
