const assert = require('assert');

// Absolute rotate and scale (decision doc §3, option A; spec F-211). Fixture bases:
// a1 rotate 12deg, e1 scale 0.8, d1 a skew matrix. Boxes are 80 px wide when drawn straight.
describe('Absolute tracks', () => {
    before(async () => {
        await gf.navigate('http://localhost:54322/tests/');
        await gf.retryIfFails(async () => {
            await gf.executeScript(() => setupMotion());
        });
    });

    beforeEach(async () => {
        await gf.executeScript(() => setupMotion());
    });

    afterEach(async () => {
        await gf.executeScript(() => cleanTestPage());
    });

    it('Should end an absolute rotate at the given angle on an element with a rotated base', async () => {
        const result = await gf.executeScript(async () => {
            const done = await motion.play(el('a1'), 'straighten');   // rotate to 0deg, absolute
            await frames(2);
            return { done, rotate: composed('a1').rotate, width: rect('a1').width, straight: rect('c1').width };
        });

        assert.strictEqual(result.done, true);
        // The base's 12deg is undone by the animated part, so the element is drawn straight.
        assert.strictEqual(result.rotate, -12);
        assert.strictEqual(result.width, result.straight);
    });

    it('Should start an absolute rotate from the angle the element shows', async () => {
        const rotate = await gf.executeScript(() => {
            motion.seek({ animation: 'straighten', el: el('a1') }, 100);
            return composed('a1').rotate;
        });

        // Halfway from 12deg (the base) to 0deg is 6deg, written as -6 on top of the base.
        assert.strictEqual(rotate, -6);
    });

    it('Should read relative: false on the first keyframe as an absolute track', async () => {
        const result = await gf.executeScript(async () => {
            await motion.play(el('a1'), 'straighten-spec');
            await frames(2);
            return { width: rect('a1').width, straight: rect('c1').width };
        });

        assert.strictEqual(result.width, result.straight);
    });

    it('Should end an absolute scale at the given value on an element with a scaled base', async () => {
        const result = await gf.executeScript(async () => {
            await motion.play(el('e1'), 'grow-to-1');
            await frames(2);
            return { scale: composed('e1').scale, width: rect('e1').width, normal: rect('c1').width };
        });

        // scale(0.8) from the base, then 1.25: drawn at exactly its normal size.
        assert.strictEqual(result.scale, 1.25);
        assert.strictEqual(result.width, result.normal);
    });

    it('Should play an absolute rotate as relative on a skewed element, with a warning', async () => {
        const result = await gf.executeScript(async () => {
            const warnings = [];
            const warn = console.warn;
            console.warn = (message) => warnings.push(String(message));
            try {
                const done = await motion.play(el('d1'), 'straighten');
                return { done, rotate: composed('d1').rotate, warned: warnings.some((w) => w.indexOf('Absolute rotate') > -1) };
            } finally {
                console.warn = warn;
            }
        });

        assert.strictEqual(result.done, true);
        assert.strictEqual(result.rotate, 0);
        assert.strictEqual(result.warned, true);
    });
});
