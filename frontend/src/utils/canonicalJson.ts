/**
 * Canonical JSON Serialization according to RFC 8785 (JSON Canonicalization Scheme / JCS).
 */

function escapeString(str: string): string {
  let result = '"';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    const char = str[i];
    switch (char) {
      case '"':
        result += '\\"';
        break;
      case '\\':
        result += '\\\\';
        break;
      case '\b':
        result += '\\b';
        break;
      case '\f':
        result += '\\f';
        break;
      case '\n':
        result += '\\n';
        break;
      case '\r':
        result += '\\r';
        break;
      case '\t':
        result += '\\t';
        break;
      default:
        if (code < 0x20) {
          result += '\\u' + code.toString(16).padStart(4, '0');
        } else {
          result += char;
        }
    }
  }
  result += '"';
  return result;
}

export function canonicalJsonStringify(value: unknown): string {
  if (value === null) {
    return "null";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("Cannot serialize non-finite numbers to canonical JSON");
    }
    // Handle -0
    if (Object.is(value, -0) || value === 0) {
      return "0";
    }
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    return escapeString(value);
  }
  if (Array.isArray(value)) {
    const items = value.map((item) =>
      item === undefined || typeof item === "function" || typeof item === "symbol"
        ? "null"
        : canonicalJsonStringify(item)
    );
    return "[" + items.join(",") + "]";
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    // UTF-16 code unit ordering of keys
    const keys = Object.keys(obj).sort((a, b) => {
      const len = Math.min(a.length, b.length);
      for (let i = 0; i < len; i++) {
        const ca = a.charCodeAt(i);
        const cb = b.charCodeAt(i);
        if (ca !== cb) return ca - cb;
      }
      return a.length - b.length;
    });

    const entries: string[] = [];
    for (const key of keys) {
      const v = obj[key];
      // RFC 8785: undefined properties are omitted
      if (v === undefined || typeof v === "function" || typeof v === "symbol") {
        continue;
      }
      entries.push(`${escapeString(key)}:${canonicalJsonStringify(v)}`);
    }
    return "{" + entries.join(",") + "}";
  }
  throw new TypeError(`Cannot serialize type ${typeof value} to canonical JSON`);
}
