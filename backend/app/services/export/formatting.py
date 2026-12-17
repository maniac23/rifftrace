from __future__ import annotations


def format_number(value: float) -> str:
    if float(value).is_integer():
        return str(int(value))
    formatted = f"{value:.6f}".rstrip("0").rstrip(".")
    return formatted or "0"
