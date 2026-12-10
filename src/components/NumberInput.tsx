import React, { useEffect, useState } from 'react';
import { formatHandicapIndex, parseHandicapInput } from '@shared/golfEngine';

interface NumberInputProps {
  value: number | null | undefined;
  onChange: (val: number | null) => void;
  allowDecimal?: boolean;
  allowNegative?: boolean;
  min?: number;
  max?: number;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}

/**
 * Clean numeric input that allows clearing to a blank string without snapping to "0"
 * while typing, avoiding leading-zero issues across the entire application.
 */
export const NumberInput: React.FC<NumberInputProps> = ({
  value,
  onChange,
  allowDecimal = false,
  allowNegative = false,
  min,
  max,
  placeholder,
  className,
  disabled,
}) => {
  const [text, setText] = useState<string>(
    value === null || value === undefined || Number.isNaN(value) ? '' : String(value)
  );
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(value === null || value === undefined || Number.isNaN(value) ? '' : String(value));
    }
  }, [value, focused]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const pattern = allowDecimal
      ? allowNegative
        ? /^-?\d*\.?\d*$/
        : /^\d*\.?\d*$/
      : allowNegative
      ? /^-?\d*$/
      : /^\d*$/;

    if (!pattern.test(raw)) return;
    setText(raw);

    if (raw === '' || raw === '-' || raw === '.' || raw === '-.') {
      onChange(null);
      return;
    }
    const parsed = Number(raw);
    if (!Number.isNaN(parsed)) {
      onChange(parsed);
    }
  };

  const handleBlur = () => {
    setFocused(false);
    if (text === '' || text === '-' || text === '.' || text === '-.') {
      setText('');
      onChange(null);
      return;
    }
    let parsed = Number(text);
    if (Number.isNaN(parsed)) {
      setText('');
      onChange(null);
      return;
    }
    if (min !== undefined && parsed < min) parsed = min;
    if (max !== undefined && parsed > max) parsed = max;
    setText(String(parsed));
    onChange(parsed);
  };

  return (
    <input
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      value={text}
      disabled={disabled}
      placeholder={placeholder}
      className={className}
      onFocus={() => setFocused(true)}
      onChange={handleChange}
      onBlur={handleBlur}
    />
  );
};

interface HandicapInputProps {
  value: number | null | undefined;
  onChange: (val: number | null) => void;
  integerOnly?: boolean;
  placeholder?: string;
  className?: string;
}

/**
 * Golf handicap input supporting both regular handicaps (e.g. "12.4") and
 * plus handicaps (e.g. "+1.2" or "-1.2", stored internally as -1.2 and displayed as "+1.2").
 */
export const HandicapInput: React.FC<HandicapInputProps> = ({
  value,
  onChange,
  integerOnly = false,
  placeholder,
  className,
}) => {
  const formatVal = (v: number | null | undefined) => {
    if (v === null || v === undefined || Number.isNaN(v)) return '';
    if (integerOnly) return v < 0 ? `+${Math.abs(Math.round(v))}` : String(Math.round(v));
    return formatHandicapIndex(v, '');
  };

  const [text, setText] = useState<string>(formatVal(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(formatVal(value));
    }
  }, [value, focused]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const pattern = integerOnly ? /^[+-]?\d*$/ : /^[+-]?\d*\.?\d*$/;
    if (!pattern.test(raw)) return;
    setText(raw);

    if (raw === '' || raw === '+' || raw === '-' || raw === '.' || raw === '+.' || raw === '-.') {
      onChange(null);
      return;
    }
    const parsed = parseHandicapInput(raw);
    if (parsed !== null) {
      onChange(integerOnly ? Math.round(parsed) : parsed);
    }
  };

  const handleBlur = () => {
    setFocused(false);
    const parsed = parseHandicapInput(text);
    if (parsed === null) {
      setText('');
      onChange(null);
      return;
    }
    const finalVal = integerOnly ? Math.round(parsed) : parsed;
    onChange(finalVal);
    setText(formatVal(finalVal));
  };

  return (
    <input
      type="text"
      inputMode={integerOnly ? 'numeric' : 'decimal'}
      value={text}
      placeholder={placeholder}
      className={className}
      onFocus={() => setFocused(true)}
      onChange={handleChange}
      onBlur={handleBlur}
    />
  );
};
