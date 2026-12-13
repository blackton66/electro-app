import { useEffect, useState } from 'react';

interface Props {
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  placeholder?: string;
  title?: string;
  style?: React.CSSProperties;
  className?: string;
}

/* Числовое поле без «прилипания» к минимуму при вводе:
   сырое значение применяется сразу, клампится только при потере фокуса. */
export default function NumInput({ value, onCommit, min, max, step, integer, placeholder, title, style, className }: Props) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setDraft(String(value)); }, [value, focused]);
  const parse = (s: string) => Number(s.replace(',', '.'));
  return (
    <input
      type="number"
      className={className}
      style={style}
      step={step ?? 1}
      placeholder={placeholder}
      title={title}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = parse(e.target.value);
        if (e.target.value !== '' && Number.isFinite(n)) onCommit(n);
      }}
      onBlur={() => {
        setFocused(false);
        let n = parse(draft);
        if (!Number.isFinite(n)) n = value;
        if (min !== undefined) n = Math.max(min, n);
        if (max !== undefined) n = Math.min(max, n);
        if (integer) n = Math.round(n);
        onCommit(n);
        setDraft(String(n));
      }}
    />
  );
}