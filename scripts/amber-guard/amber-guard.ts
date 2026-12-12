export type Finding = { file: string; kind: 'weak' | 'unresolved'; signature: string };
export type Exception = Finding & { reason: string };
export function inspectSource(_file: string, _source: string): Finding[] { return []; }
export function validateFindings(_findings: Finding[], _exceptions: Exception[]): string[] { return []; }
