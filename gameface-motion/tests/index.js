/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Coherent Labs AD. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Serves the package and runs the specs in Gameface with gameface-e2e (../e2e).
// Needs GAMEFACE_PATH (the Player.exe) in the environment or in frontend-tools/.env.
//
// The server is started here rather than with start-server-and-test, whose process
// cleanup calls wmic.exe, which Windows 11 no longer ships.
const fs = require('fs');
const path = require('path');
const { execSync, spawn } = require('child_process');
const httpServer = require('http-server');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });

const ROOT_FOLDER = path.join(__dirname, '..');
const E2E_FOLDER = path.join(ROOT_FOLDER, '..', 'e2e');

const portArg = process.argv.slice(2).find((arg) => arg.startsWith('--port='));
const PORT = Number(portArg ? portArg.split('=')[1] : 54322);

/** Runs a command without blocking the event loop (the test server lives in this process). */
function run(command, cwd) {
    return new Promise((resolve) => {
        const child = spawn(command, { cwd, shell: true, stdio: 'inherit' });
        child.on('exit', (code) => resolve(code ?? 1));
    });
}

async function main() {
    let gamefacePath = process.env.GAMEFACE_PATH;
    if (!gamefacePath) {
        console.error('Gameface path is not specified. Please set the GAMEFACE_PATH environment variable.');
        process.exit(1);
    }
    if (!path.isAbsolute(gamefacePath)) gamefacePath = path.resolve(ROOT_FOLDER, gamefacePath);

    if (!fs.existsSync(path.join(ROOT_FOLDER, 'tests', 'dist', 'gameface-motion.js'))) {
        console.error('Missing tests/dist/gameface-motion.js. Run `npm test`, which builds it.');
        process.exit(1);
    }

    execSync('npm i', { stdio: 'inherit', shell: true, cwd: E2E_FOLDER });
    if (!fs.existsSync(path.join(E2E_FOLDER, 'dist'))) execSync('npm run build', { stdio: 'inherit', shell: true, cwd: E2E_FOLDER });

    const server = httpServer.createServer({ root: ROOT_FOLDER, cache: -1, showDir: true });
    await new Promise((resolve) => server.listen(PORT, resolve));

    try {
        process.exitCode = await run(`node ../e2e/bin/run.js --config=./tests/gameface-e2e-config.js --gamefacePath="${gamefacePath}"`, ROOT_FOLDER);
    } finally {
        server.close();
    }
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
