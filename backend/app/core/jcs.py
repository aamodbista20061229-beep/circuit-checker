"""
RFC 8785 JSON Canonicalization Scheme (JCS).

Implements deterministic canonical JSON serialization as defined in RFC 8785:
- UTF-8 encoding.
- Strict key sorting by UTF-16 code units.
- Whitespace removed outside string literals.
- Numbers serialized per ECMAScript Number::toString(x) in radix 10.
- Standard JSON string escaping with control characters escaped as \\u00XX.
"""

from __future__ import annotations

import json
import math
from typing import Any


def _format_ecmascript_number(val: float | int) -> str:
    """Format an integer or float according to ECMAScript Number.prototype.toString()."""
    if isinstance(val, bool):  # bool is subclass of int in Python
        raise TypeError("Boolean value passed to number formatter")

    if math.isnan(val) or math.isinf(val):
        raise ValueError(f"Non-finite number cannot be serialized in JCS: {val}")

    # Check for zero (including -0.0)
    if val == 0.0:
        return "0"

    # For Python integers within IEEE 754 non-exponential range (< 10^21)
    if isinstance(val, int) and abs(val) < 10**21:
        return str(val)

    sign = "-" if val < 0 else ""
    abs_val = abs(float(val))

    # Use Python's repr() which uses the David Gay / Ryū algorithm for shortest
    # representation that round-trips in IEEE 754 double precision.
    s = repr(abs_val)

    # Parse significand and exponent from repr
    if "e" in s or "E" in s:
        mantissa_str, exp_str = s.lower().split("e")
        exp_int = int(exp_str)
    else:
        mantissa_str = s
        exp_int = 0

    # Extract digits without decimal point
    if "." in mantissa_str:
        integer_part, fraction_part = mantissa_str.split(".")
        digits = integer_part + fraction_part
        # The decimal point was after integer_part
        dec_pos = len(integer_part)
    else:
        digits = mantissa_str
        dec_pos = len(mantissa_str)

    # Strip trailing zeros from digits
    digits_stripped = digits.rstrip("0")
    if not digits_stripped:
        return "0"

    # Scientific notation n such that abs_val = digits_stripped * 10^(n - len(digits_stripped))
    # dec_pos + exp_int is the exponent n in ECMA-262 7.1.12.1
    n = dec_pos + exp_int
    k = len(digits_stripped)

    # Rule 1: k <= n <= 21
    if k <= n <= 21:
        return sign + digits_stripped + ("0" * (n - k))

    # Rule 2: 0 < n <= 21
    if 0 < n <= 21:
        return sign + digits_stripped[:n] + "." + digits_stripped[n:]

    # Rule 3: -6 < n <= 0
    if -6 < n <= 0:
        return sign + "0." + ("0" * (-n)) + digits_stripped

    # Rule 4 & 5: n <= -6 or n > 21 (Exponential notation)
    exp_val = n - 1
    exp_sign = "+" if exp_val >= 0 else "-"
    formatted_exp = f"e{exp_sign}{abs(exp_val)}"

    if k == 1:
        return sign + digits_stripped + formatted_exp
    else:
        return sign + digits_stripped[0] + "." + digits_stripped[1:] + formatted_exp


def _escape_string(s: str) -> str:
    """Escape string according to RFC 8785 / JSON rules."""
    out = ['"']
    for char in s:
        code = ord(char)
        if char == '"':
            out.append('\\"')
        elif char == "\\":
            out.append("\\\\")
        elif char == "\b":
            out.append("\\b")
        elif char == "\f":
            out.append("\\f")
        elif char == "\n":
            out.append("\\n")
        elif char == "\r":
            out.append("\\r")
        elif char == "\t":
            out.append("\\t")
        elif code < 0x20:
            out.append(f"\\u{code:04x}")
        else:
            out.append(char)
    out.append('"')
    return "".join(out)


def canonicalize_jcs(val: Any) -> str:
    """
    Serialize any JSON-serializable structure to RFC 8785 canonical JSON string.
    """
    if val is None:
        return "null"
    elif isinstance(val, bool):
        return "true" if val else "false"
    elif isinstance(val, (int, float)):
        return _format_ecmascript_number(val)
    elif isinstance(val, str):
        return _escape_string(val)
    elif isinstance(val, (list, tuple)):
        items = [canonicalize_jcs(item) for item in val]
        return "[" + ",".join(items) + "]"
    elif isinstance(val, dict):
        # RFC 8785: Keys must be sorted by UTF-16 code units
        # In Python, UTF-16 BE byte comparison provides exact UTF-16 code unit ordering
        sorted_keys = sorted(val.keys(), key=lambda k: k.encode("utf-16be"))
        entries = []
        for k in sorted_keys:
            if not isinstance(k, str):
                raise TypeError(f"Dictionary key must be string, got {type(k).__name__}")
            k_str = _escape_string(k)
            v_str = canonicalize_jcs(val[k])
            entries.append(f"{k_str}:{v_str}")
        return "{" + ",".join(entries) + "}"
    else:
        raise TypeError(f"Unsupported type for JCS canonicalization: {type(val).__name__}")
