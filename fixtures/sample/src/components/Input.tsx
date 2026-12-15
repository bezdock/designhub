import type { InputHTMLAttributes } from 'react';

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; 'data-dh'?: string };

export function Input({ label, 'data-dh': dh, ...rest }: Props) {
  return (
    <label data-dh={dh} style={{ font: 'var(--type-label-md)' }}>
      {label}
      <input style={{ font: 'var(--type-body-md)' }} {...rest} />
    </label>
  );
}
