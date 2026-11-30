import { Input } from './Input';

export function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ background: '#f4f4f5', borderRadius: '12px', padding: '20px', transition: 'opacity 300ms ease' }}>
      <h2 style={{ fontSize: '18px', color: 'var(--color-text-subtle)' }}>{title}</h2>
      <p style={{ transitionDuration: 'var(--motion-duration-base)' }}>{children}</p>
      <Input label="Note" />
    </section>
  );
}
