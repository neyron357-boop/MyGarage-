import { TextInput } from '@mantine/core';
import { IconMinus, IconPlus } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { haptic } from './haptics';

/**
 * A quantity with − and + (and typed when it is not a whole number) — v1.22.2: one control, as the iPhone's stepper: a grey pill,
 * − | the figure | +, each half a full touch (two loose grey circles before). v1.24: shared — the part's sheet and the stock's.
 */
/** `min` (v1.79): the least it goes down to — 1 by default; 0 for a count (the stocktaking: none on the shelf). */
export function QtyStepper({ value, onChange, label, min = 1 }: { value: number; onChange: (n: number) => void; label: string; min?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const step = (d: number) => {
    haptic('selection');
    onChange(Math.max(min, Math.round((value + d) * 100) / 100));
  };
  return (
    <div className="qty-stepper">
      <button type="button" className="qty-step" aria-label="−" disabled={value <= min} onClick={() => step(-1)}>
        <IconMinus size={18} stroke={2.2} />
      </button>
      <TextInput
        aria-label={label}
        inputMode="decimal"
        value={text}
        w={44}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setText(e.currentTarget.value);
          const n = Number(e.currentTarget.value.replace(',', '.'));
          if (n > 0 || (min === 0 && n === 0 && e.currentTarget.value.trim() !== '')) onChange(n);
        }}
        onBlur={() => setText(String(value))}
        styles={{ input: { textAlign: 'center', fontVariantNumeric: 'tabular-nums' } }}
      />
      <button type="button" className="qty-step" aria-label="+" onClick={() => step(1)}>
        <IconPlus size={18} stroke={2.2} />
      </button>
    </div>
  );
}
