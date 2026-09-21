import re

REDACTED = "[REDACTED]"

# Words that mark a value as sensitive, e.g. "api_key=abc" or "password: abc".
_SECRET_WORDS = r"api[_-]?key|token|secret|password|passwd|authorization"

_KEY_VALUE = re.compile(rf"(?i)\b({_SECRET_WORDS})\b(\s*[=:]\s*)([^\s,;\"']+)")
_SECRET_KEY = re.compile(rf"(?i)^({_SECRET_WORDS})$")
_BEARER = re.compile(r"(?i)\bBearer\s+[A-Za-z0-9._\-]+")
_SK_KEY = re.compile(r"\bsk-[A-Za-z0-9_\-]{8,}")


def redact(value):
    """Return a copy of value with likely secrets masked.

    Works on strings, and recursively on dicts and lists.
    """
    if isinstance(value, str):
        value = _BEARER.sub(f"Bearer {REDACTED}", value)
        value = _SK_KEY.sub(REDACTED, value)
        value = _KEY_VALUE.sub(lambda m: f"{m.group(1)}{m.group(2)}{REDACTED}", value)
        return value

    if isinstance(value, dict):
        return {
            key: (
                REDACTED
                if isinstance(item, str) and _SECRET_KEY.match(str(key))
                else redact(item)
            )
            for key, item in value.items()
        }

    if isinstance(value, (list, tuple)):
        return [redact(item) for item in value]

    return value
