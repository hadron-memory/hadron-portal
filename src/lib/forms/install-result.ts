/** Match the validation object shape consumed by Superforms 2.30.2 for this form id. */
export function isExpectedInstallForm(value: unknown, id: string): boolean {
  return !!value && typeof value === 'object' && 'id' in value && value.id === id &&
    'valid' in value && typeof value.valid === 'boolean' && 'errors' in value;
}
