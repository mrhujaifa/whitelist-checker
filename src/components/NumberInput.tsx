"use client";

import { useEffect, useState } from "react";

interface Props {
  value: number | undefined;
  onCommit: (value: number | undefined) => void;
  min?: number;
  max?: number;
  integer?: boolean;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
}

/**
 * Number field that keeps the raw text locally (so "0." or "" can be typed)
 * and only commits values that parse and fall inside [min, max].
 */
export function NumberInput({
  value,
  onCommit,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
  integer = false,
  placeholder,
  disabled,
  id,
  ariaLabel,
}: Props) {
  const [text, setText] = useState(value === undefined ? "" : String(value));

  // Re-sync when the committed value changes from outside (e.g. settings load).
  useEffect(() => {
    setText((current) => {
      const parsed = current.trim() === "" ? undefined : Number(current);
      return parsed === value ? current : value === undefined ? "" : String(value);
    });
  }, [value]);

  return (
    <input
      id={id}
      aria-label={ariaLabel}
      className="input"
      type="text"
      inputMode={integer ? "numeric" : "decimal"}
      autoComplete="off"
      placeholder={placeholder}
      disabled={disabled}
      value={text}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        if (next.trim() === "") {
          onCommit(undefined);
          return;
        }
        const parsed = Number(next);
        if (!Number.isFinite(parsed) || parsed < min || parsed > max) return;
        onCommit(integer ? Math.floor(parsed) : parsed);
      }}
    />
  );
}
