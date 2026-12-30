/** A call to the garage's server that did not end well: its status (0 — no answer). */
export class SyncError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'SyncError';
  }
}
