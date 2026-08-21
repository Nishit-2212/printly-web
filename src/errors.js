/**
 * Every failure this client raises, so a caller can `catch (e) { if (e instanceof PrintlyError) }`
 * without matching on message text.
 */
export class PrintlyError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, jobId?: string|null, printer?: string|null }} [detail]
   */
  constructor(message, { status = 0, jobId = null, printer = null } = {}) {
    super(message);
    this.name = "PrintlyError";
    /** HTTP status, or 0 when the service could not be reached at all. */
    this.status = status;
    /** Job id when the service got far enough to mint one. */
    this.jobId = jobId;
    /** Printer the job was aimed at, when known. */
    this.printer = printer;
  }

  /** True when Printly is not running — the case worth telling an operator about. */
  get isOffline() {
    return this.status === 0;
  }

  /**
   * True when the job was accepted but never confirmed as printed.
   *
   * Distinct from a refusal: the label may still come out. It is reported as an error anyway,
   * because a caller that waited asked to be told, and "probably printed" is not an answer a
   * packing flow can mark an order on.
   */
  get isUnconfirmed() {
    return this.status === 202;
  }
}
