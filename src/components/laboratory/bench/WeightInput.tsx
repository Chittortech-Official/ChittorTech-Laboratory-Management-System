'use client';

import React, { useEffect, useState } from 'react';

export interface DecimalInputProps {
  value: number | null;
  onChange: (val: number | null) => void;
  dataField: string;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  maxDecimals?: number;
  formatDecimals?: number;
}

export function formatWeight4(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return Number(val).toFixed(4);
}

function formatDisplayValue(val: number | null, formatDecimals?: number): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '';
  return formatDecimals !== undefined ? val.toFixed(formatDecimals) : String(val);
}

/**
 * Controlled string-backed numerical input.
 * Preserves intermediate typing states ("29.", "29.0", "29.00", "29.000") and cursor position
 * without premature Number() coercion or rounding during onChange.
 */
export const DecimalInput: React.FC<DecimalInputProps> = ({
  value,
  onChange,
  dataField,
  disabled = false,
  className = '',
  placeholder,
  maxDecimals,
  formatDecimals,
}) => {
  const [focused, setFocused] = useState(false);
  const [draftText, setDraftText] = useState<string>(() =>
    formatDisplayValue(value, formatDecimals)
  );

  useEffect(() => {
    if (!focused) {
      setDraftText(formatDisplayValue(value, formatDecimals));
    }
  }, [value, focused, formatDecimals]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (raw === '') {
      setDraftText('');
      onChange(null);
      return;
    }

    const pattern =
      maxDecimals !== undefined ? new RegExp(`^\\d*\\.?\\d{0,${maxDecimals}}$`) : /^\d*\.?\d*$/;
    if (!pattern.test(raw)) {
      return;
    }

    setDraftText(raw);
    if (raw === '.') {
      return;
    }
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      onChange(parsed);
    }
  };

  const handleBlur = () => {
    setFocused(false);
    if (draftText.trim() === '' || draftText === '.') {
      setDraftText('');
      onChange(null);
      return;
    }
    const parsed = Number(draftText);
    if (!Number.isFinite(parsed)) {
      setDraftText('');
      onChange(null);
      return;
    }
    if (formatDecimals !== undefined) {
      const normalized = Number(parsed.toFixed(formatDecimals));
      setDraftText(normalized.toFixed(formatDecimals));
      onChange(normalized);
    } else {
      setDraftText(String(parsed));
      onChange(parsed);
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      data-field={dataField}
      disabled={disabled}
      placeholder={placeholder}
      value={focused ? draftText : formatDisplayValue(value, formatDecimals)}
      onFocus={() => {
        setFocused(true);
        setDraftText(formatDisplayValue(value, formatDecimals));
      }}
      onChange={handleChange}
      onBlur={handleBlur}
      className={className}
    />
  );
};

/**
 * 4-decimal laboratory weighing input (0.0001 g precision).
 */
export const WeightInput: React.FC<Omit<DecimalInputProps, 'maxDecimals' | 'formatDecimals'>> = (
  props
) => <DecimalInput {...props} maxDecimals={4} formatDecimals={4} placeholder={props.placeholder ?? '0.0000'} />;
