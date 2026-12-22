/**
 * Gameface CSS Function Probe — standalone spec.
 *
 * Runs second, after probe-selectors.spec.js and before probe-runner.spec.js, which reads
 * the data this spec leaves in results/intermediate/.
 *
 * This spec:
 *   1. Generates css-function-probe.html
 *   2. Navigates the Player to it — Gameface emits parse-time warnings for
 *      unsupported values
 *   3. Sleeps to let Gameface flush its async log, then after() parses and writes:
 *      - results/intermediate/function-data.json  (raw data for probe-runner)
 *      probe-runner.spec.js writes results/functions/ with the other surfaces, so a run
 *      that fails later leaves the last complete results as they were.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { CSS_FUNCTIONS } from '../static/css-functions';
import type { CssFunctionEntry } from '../static/css-functions';

import { parseLogSync, findActiveLogPath } from '../log/log-parser';
import { writeJsonFile } from '../write/catalog-writer';
import { assertNoStageErrors, recordFailedTest, stageFailed } from './stage-errors';

// ── Configuration ─────────────────────────────────────────────────────────────

const CONFIG_PATH = path.resolve(__dirname, '../../gameface-e2e-config.js');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const config: {
    gamefacePath?: string;
    logPath?: string;
    outputDir?: string;
    dtsPath?: string;
} = fs.existsSync(CONFIG_PATH) ? require(CONFIG_PATH) : {};

const OUTPUT_DIR = config.outputDir
    ? path.resolve(config.outputDir)
    : path.resolve(__dirname, '../../results');

const INTERMEDIATE_DIR = path.resolve(OUTPUT_DIR, 'intermediate');
/** Path to the JSON written by this spec and read by probe-runner.spec.js. */
export const FUNCTION_INTERMEDIATE_PATH = path.resolve(INTERMEDIATE_DIR, 'function-data.json');

function resolveLogPath(): string {
    let preferred = '';
    if (config.logPath) {
        preferred = path.resolve(config.logPath);
    } else if (config.gamefacePath) {
        preferred = path.resolve(path.dirname(config.gamefacePath), 'CohtmlApplication.log');
    }
    return findActiveLogPath(preferred);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    return Promise.race([
        promise,
        new Promise<T>((_, reject) =>
            setTimeout(() => reject(new Error(`[${label}] Timed out after ${ms}ms`)), ms),
        ),
    ]);
}

function generateCssFunctionProbePage(): string {
    const rules: string[] = [];
    CSS_FUNCTIONS.forEach((entry: CssFunctionEntry, i: number) => {
        if (entry.skipProbe) return;
        rules.push(
            `  .gf-fn-${i}-canonical { ${entry.testProperty}: ${entry.canonicalValue}; }`,
        );
        if (entry.mixedUnitsValue !== undefined) {
            rules.push(
                `  .gf-fn-${i}-mixed { ${entry.testProperty}: ${entry.mixedUnitsValue}; }`,
            );
        }
    });

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Gameface CSS Function Probe Page</title>
  <!--
    "-mixed" rules are INTENTIONAL negative tests: each one probes a known
    "canonical form works, this variant doesn't" gap (unit mixing inside
    math/sizing functions, two-position color-stop shorthand inside
    gradients, …), and the reconciler relies on those rules failing to mark
    a function as 'partial'.  Do not consolidate them away.

    Resource-fetching functions (url, image-set, cross-fade) are
    deliberately skipped — see CssFunctionEntry.skipProbe.
  -->
  <style>
${rules.join('\n')}
  </style>
</head>
<body></body>
</html>
`;

    const outDir = path.resolve(__dirname, '../../probe-page');
    fs.mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, 'css-function-probe.html');
    fs.writeFileSync(outPath, html, 'utf-8');
    return outPath.replace(/\\/g, '/');
}

// ── Spec ──────────────────────────────────────────────────────────────────────

describe('Gameface CSS Function Probe', function () {
    afterEach(recordFailedTest);

    this.timeout(120_000);

    it('CSS functions: function probe page (parse-time log capture)', async function () {
        const gf = (global as any).gf;
        if (!gf) {
            stageFailed('css-function-probe', 'gf global not available');
            return;
        }

        try {
            const probedCount = CSS_FUNCTIONS.filter((e) => !e.skipProbe).length;
            const skippedCount = CSS_FUNCTIONS.length - probedCount;
            const cssFunctionPage = generateCssFunctionProbePage();
            console.log(
                `[css-function-probe] Generated probe page — ` +
                `${probedCount} functions probed, ${skippedCount} skipped (resource-fetching): ` +
                cssFunctionPage,
            );

            console.log('[css-function-probe] Navigating to function probe page…');
            await withTimeout(gf.navigate(cssFunctionPage), 30_000, 'css-function-probe navigate');
            console.log('[css-function-probe] Navigation complete (log warnings collected in after()).');
        } catch (e) {
            stageFailed('css-function-probe', e);
        }

        // Give Gameface time to flush its async log writes before after() parses the log.
        await gf.sleep(3000);
    });

    after(async function () {
        const logPath = resolveLogPath();

        // Player overwrites the log on each launch, so this log contains ONLY
        // function-probe warnings.
        const logResults = parseLogSync(logPath);
        if (logResults.logFound) {
            console.log(
                `[css-function-probe] Log parsed — ` +
                `${logResults.propertiesWithInvalidValues.size} properties with rejected values, ` +
                `${logResults.unsupportedCalcExpressions.size} unsupported calc expressions.`,
            );
        } else {
            stageFailed('css-function-probe', `log not found at "${logPath}"`);
        }

        assertNoStageErrors();
        const write = (filePath: string, data: unknown): void => {
            writeJsonFile(filePath, data);
            console.log(`[writer] Wrote ${filePath}`);
        };

        // Write intermediate data for probe-runner.spec.js.
        fs.mkdirSync(INTERMEDIATE_DIR, { recursive: true });
        const intermediate = {
            propertiesWithInvalidValues: Object.fromEntries(
                [...logResults.propertiesWithInvalidValues.entries()].map(([k, v]) => [k, [...v]]),
            ),
            unsupportedCalcExpressions: [...logResults.unsupportedCalcExpressions],
            engineVersion: logResults.engineVersion,
        };
        write(FUNCTION_INTERMEDIATE_PATH, intermediate);
    });
});
