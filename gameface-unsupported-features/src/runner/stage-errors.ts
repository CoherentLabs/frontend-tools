/**
 * Stage failures of one probe run.
 *
 * A probe stage that fails (a page that doesn't load, a readback that times
 * out, a missing log) used to be logged and skipped, and the run still wrote
 * its results. Missing evidence then read as support: a property the value
 * readback never reached was reconciled as "log-silent-no-readback" and
 * marked supported. So every stage failure is recorded here, and each spec's
 * after() calls assertNoStageErrors() before writing anything: an incomplete
 * run writes no results at all.
 *
 * Failures of one item inside a stage (one HTML tag that hangs) are data about
 * that item and are not recorded here.
 */
const errors: string[] = [];

export function stageFailed(stage: string, error: unknown): void {
    const message = `[${stage}] ${error instanceof Error ? error.message : String(error)}`;
    errors.push(message);
    console.error(`${message} — the run will write no results.`);
}

/** afterEach hook: a test that failed is a failed stage, so the run writes nothing. */
export function recordFailedTest(this: Mocha.Context): void {
    const test = this.currentTest;
    if (test?.state === 'failed') stageFailed(test.title, test.err ?? 'the test failed');
}

export function assertNoStageErrors(): void {
    if (errors.length === 0) return;
    throw new Error(
        `The probe run is incomplete, so no results were written. Failed stages:\n  ${errors.join('\n  ')}`,
    );
}
