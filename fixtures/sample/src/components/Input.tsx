export function Input(props: { label: string }) {
  return <label style={{ font: 'var(--type-label-md)' }}>{props.label}<input style={{ font: 'var(--type-body-md)' }} /></label>;
}
