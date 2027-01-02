/** A call to the garage's server that did not end well: its status (0 — no answer). */
export class SyncError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** What the commercial server says of it: `code` — a word for a program (docs/production/server.md), and what it is of. */
    readonly body: { code?: string; t?: string; k?: string; d?: Record<string, unknown> | null; wait?: number; waits?: { t: string; k: string }[] } = {},
  ) {
    super(message);
    this.name = 'SyncError';
  }
}
