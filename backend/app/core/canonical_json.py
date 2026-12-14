"""Canonical JSON Serialization according to RFC 8785 (JSON Canonicalization Scheme / JCS)."""

import math
from typing import Any


def utf16_code_units(s: str) -> list[int]:
    """Return the UTF-16 code units for string s."""
    raw = s.encode("utf-16-le")
    return [raw[i] | (raw[i + 1] << 8) for i in range(0, len(raw), 2)]


def canonical_json_dumps(obj: Any) -> str:
    """Serialize an object to a canonical JSON string per RFC 8785."""
    if obj is None:
        return "null"
    if isinstance(obj, bool):
        return "true" if obj else "false"
    if isinstance(obj, int):
        return str(obj)
    if isinstance(obj, float):
        if math.isnan(obj) or math.isinf(obj):
            raise ValueError(f"Non-finite float value {obj} cannot be canonicalized to JSON.")
        if obj == 0.0:
            return "0"
        # Format float in ECMAScript / JCS compatible way
        # If float represents an integer, serialize with dot or format
        s = repr(obj)
        return s
    if isinstance(obj, str):
        escaped = []
        for ch in obj:
            cp = ord(ch)
            if ch == '"':
                escaped.append('\\"')
            elif ch == '\\':
                escaped.append('\\\\')
            elif ch == '\b':
                escaped.append('\\b')
            elif ch == '\f':
                escaped.append('\\f')
            elif ch == '\n':
                escaped.append('\\n')
            elif ch == '\r':
                escaped.append('\\r')
            elif ch == '\t':
                escaped.append('\\t')
            elif cp < 0x20:
                escaped.append(f"\\u{cp:04x}")
            else:
                escaped.append(ch)
        return '"' + "".join(escaped) + '"'
    if isinstance(obj, (list, tuple)):
        return "[" + ",".join(canonical_json_dumps(item) for item in obj) + "]"
    if isinstance(obj, dict):
        sorted_keys = sorted(obj.keys(), key=utf16_code_units)
        parts = [
            f"{canonical_json_dumps(str(k))}:{canonical_json_dumps(obj[k])}"
            for k in sorted_keys
        ]
        return "{" + ",".join(parts) + "}"
    raise TypeError(f"Object of type {type(obj)} is not JSON serializable")
