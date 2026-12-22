const assert = require('assert');

const PORT = process.env.PORT || 54321;

describe('Player', function () {
    it('A page that writes a lot of log output keeps answering', async () => {
        await gf.navigate(`http://localhost:${PORT}/log-output.html`);
        assert.equal(await gf.executeScript(() => document.getElementById('status').textContent), 'done');
        assert.equal(await gf.executeScript(() => 1 + 1), 2);
    });

    it('navigate resolves once the page has been parsed and its scripts have run', async () => {
        await gf.navigate(`http://localhost:${PORT}/slow-stylesheet.html`);
        assert.equal(await gf.executeScript(() => window.__setUpDone === true), true);
    });
});
