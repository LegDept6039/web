"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
} from "react";
import {
  dateInputError,
  formatDateInput,
  parseDateInput,
} from "@/lib/admin/date-input";

type DateInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "defaultValue" | "onChange" | "min" | "max"
> & {
  value?: string;
  defaultValue?: string;
  min?: string;
  max?: string;
  onChange?: (isoDate: string) => void;
};

/** Display named months while submitting the existing ISO date-only value. */
export function DateInput({
  name,
  value,
  defaultValue = "",
  min,
  max,
  onChange,
  disabled,
  "aria-describedby": describedBy,
  ...props
}: DateInputProps) {
  const helpId = useId();
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(() => ({
    iso: value ?? defaultValue,
    text: formatDateInput(value ?? defaultValue),
  }));
  const [showError, setShowError] = useState(false);
  const text =
    value !== undefined && value !== draft.iso
      ? formatDateInput(value)
      : draft.text;
  const iso = parseDateInput(text);
  const error = dateInputError(text, min, max);

  useEffect(() => {
    input.current?.setCustomValidity(error);
  }, [error]);

  useEffect(() => {
    const form = input.current?.form;
    if (!form || value !== undefined) return;
    const reset = (event: Event) => {
      // Respect forms that preserve entered values after a validation error.
      queueMicrotask(() => {
        if (event.defaultPrevented) return;
        setDraft({ iso: defaultValue, text: formatDateInput(defaultValue) });
        setShowError(false);
        onChange?.(defaultValue);
      });
    };
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [defaultValue, onChange, value]);

  return (
    <span className="date-input-field">
      <input type="hidden" name={name} value={iso} disabled={disabled} />
      <input
        {...props}
        ref={input}
        type="text"
        data-date-field={name}
        disabled={disabled}
        value={text}
        placeholder="Month day, year"
        autoComplete="off"
        spellCheck={false}
        aria-describedby={[
          describedBy,
          helpId,
          showError && error ? errorId : "",
        ]
          .filter(Boolean)
          .join(" ")}
        aria-invalid={showError && error ? true : undefined}
        onChange={(event) => {
          const next = event.target.value;
          const nextIso = parseDateInput(next);
          event.currentTarget.setCustomValidity(dateInputError(next, min, max));
          setDraft({ iso: nextIso, text: next });
          onChange?.(nextIso);
        }}
        onBlur={() => {
          setShowError(true);
          if (iso) setDraft({ iso, text: formatDateInput(iso) });
        }}
        onInvalid={() => setShowError(true)}
      />
      <span id={helpId} className="staff-note">
        Example: December 28, 2026.
      </span>
      {showError && error && (
        <span id={errorId} className="staff-note staff-error">
          {error}
        </span>
      )}
    </span>
  );
}
