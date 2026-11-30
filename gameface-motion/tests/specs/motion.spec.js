const assert = require('assert');

// Slots, triggers and state transitions (§13.6, §14.3, §23.2).
describe('Motion', () => {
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

    it('Should resolve play when the animation ends, on its last values', async () => {
        const result = await gf.executeScript(async () => {
            const start = performance.now();
            await motion.play(el('a1'), 'slide-up');
            return { elapsed: performance.now() - start, values: composed('a1') };
        });

        assert(result.elapsed >= 250, `ended after ${result.elapsed} ms`);
        assert.strictEqual(result.values.y, 0);
        assert.strictEqual(result.values.opacity, 1);
    });

    it('Should apply a slot entry duration override', async () => {
        const elapsed = await gf.executeScript(async () => {
            const start = performance.now();
            await motion.play(el('a1'), { animation: 'slide-up', duration: 100 });
            return performance.now() - start;
        });

        assert(elapsed < 250, `ended after ${elapsed} ms`);
    });

    it('Should start "from: current" at the value the element shows', async () => {
        const opacity = await gf.executeScript(() => {
            motion.seek({ animation: 'slide-up', el: el('a1') }, 150); // opacity 0.5
            motion.stop(el('a1'));
            motion.play(el('a1'), 'fade-out');
            return composed('a1').opacity;
        });

        assert.strictEqual(opacity, 0.5);
    });

    it('Should reverse a running hide when the element is shown again', async () => {
        const result = await gf.executeScript(async () => {
            await motion.slot(el('a1'), 'show');
            const hiding = motion.hide(el('a1'));
            await new Promise((resolve) => setTimeout(resolve, 80));
            const showing = motion.show(el('a1'));
            const hideCompleted = await hiding;
            const showCompleted = await showing;
            return { display: el('a1').style.display, values: composed('a1'), hideCompleted, showCompleted };
        });

        // MotionShow keeps the child mounted when the hide resolves false.
        assert.strictEqual(result.hideCompleted, false);
        assert.strictEqual(result.showCompleted, true);
        assert.notStrictEqual(result.display, 'none');
        assert.strictEqual(result.values.opacity, 1);
    });

    it('Should hide the element after its hide animation', async () => {
        const result = await gf.executeScript(async () => {
            const completed = await motion.hide(el('a1'));
            return { completed, display: el('a1').style.display, opacity: composed('a1').opacity };
        });

        assert.strictEqual(result.completed, true);
        assert.strictEqual(result.display, 'none');
        assert.strictEqual(result.opacity, 0);
    });

    it('Should play a custom trigger', async () => {
        const ended = await gf.executeScript(async () => {
            let ended = false;
            motion.onEnd('pop', () => (ended = true));
            await motion.trigger('onDamage', 'a1');
            return ended;
        });

        assert.strictEqual(ended, true);
    });

    it('Should tween a state change and clear the inline values at the end', async () => {
        const result = await gf.executeScript(async () => {
            const running = motion.transition('Tabs', 'Audio', 'Video');
            await new Promise((resolve) => setTimeout(resolve, 100));
            const during = inline('b1');
            await running;
            return { during, after: inline('b1') };
        });

        assert.strictEqual(result.during.hasOpacity, true);
        assert(result.during.opacity < 1 && result.during.opacity > 0.5, `opacity ${result.during.opacity}`);
        assert.strictEqual(result.after.hasOpacity, false);
        assert.strictEqual(result.after.hasTransform, false);
    });
});
