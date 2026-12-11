const assert = require('assert');

// Slots, triggers and state transitions.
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

        // A caller keeps the element mounted when the hide resolves false.
        assert.strictEqual(result.hideCompleted, false);
        assert.strictEqual(result.showCompleted, true);
        assert.notStrictEqual(result.display, 'none');
        assert.strictEqual(result.values.opacity, 1);
    });

    it('Should finish the show when it is shown again after a hide that interrupted it', async () => {
        const result = await gf.executeScript(async () => {
            const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
            const showing = motion.show(el('a1'));
            await wait(100);
            const hiding = motion.hide(el('a1'));
            await wait(50);
            const shownAgain = await motion.show(el('a1'));
            return { values: composed('a1'), showCompleted: await showing, hideCompleted: await hiding, shownAgain };
        });

        assert.strictEqual(result.showCompleted, false);
        assert.strictEqual(result.hideCompleted, false);
        assert.strictEqual(result.shownAgain, true);
        assert.strictEqual(result.values.opacity, 1);
        assert.strictEqual(result.values.y, 0);
    });

    it('Should come back without a jump when shown, hidden and shown again during a hide', async () => {
        const result = await gf.executeScript(async () => {
            // Slow animations and waits on the value, so frame times in the Player don't matter.
            motion.destroy();
            const library = {
                schemaVersion: 1,
                animations: {
                    'slow-in': { duration: 1500, ease: 'linear', tracks: { opacity: [{ at: 0, to: 0 }, { at: 1500, to: 1 }] } },
                    'slow-out': { duration: 1500, ease: 'linear', tracks: { opacity: [{ at: 0, from: 'current' }, { at: 1500, to: 0 }] } },
                },
            };
            const data = { schemaVersion: 1, elements: { a1: { show: ['slow-in'], hide: ['slow-out'] } } };
            window.motion = gamefaceMotion.createMotion({ root: container(), data, library });
            const opacity = () => composed('a1').opacity;
            const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
            const until = async (test) => {
                for (let i = 0; i < 200 && !test(opacity()); i++) await frame();
            };

            motion.show(el('a1'));
            await until((o) => o >= 0.8);
            motion.hide(el('a1')); // cuts the show short
            await until((o) => o <= 0.3);
            motion.show(el('a1')); // reverses the hide
            await until((o) => o >= 0.4);
            motion.hide(el('a1')); // cuts the reversal short
            await frame();
            await frame();

            let done = false;
            const samples = [opacity()];
            const shown = motion.show(el('a1')).then((completed) => { done = true; return completed; });
            while (!done) {
                await frame();
                samples.push(opacity());
            }
            let biggestStep = 0;
            for (let i = 1; i < samples.length; i++) biggestStep = Math.max(biggestStep, Math.abs(samples[i] - samples[i - 1]));
            return { shown: await shown, biggestStep, samples, opacity: opacity() };
        });

        assert.strictEqual(result.shown, true);
        assert(result.samples[0] < 0.5, `the last show started at ${result.samples[0]}`);
        assert(result.biggestStep < 0.2, `opacity jumped by ${result.biggestStep} in one frame: ${result.samples.join(' ')}`);
        assert.strictEqual(result.opacity, 1);
    });

    it('Should reverse every animation of the hide when the element is shown again', async () => {
        const result = await gf.executeScript(async () => {
            motion.destroy();
            const library = {
                schemaVersion: 1,
                animations: {
                    'fade-in': { duration: 300, ease: 'linear', tracks: { opacity: [{ at: 0, to: 0 }, { at: 300, to: 1 }] } },
                    'fade-out': { duration: 600, ease: 'linear', tracks: { opacity: [{ at: 0, from: 'current' }, { at: 600, to: 0 }] } },
                    'drop': { duration: 600, ease: 'linear', tracks: { y: [{ at: 0, to: '0px' }, { at: 600, to: '40px' }] } },
                },
            };
            const data = { schemaVersion: 1, elements: { a1: { show: ['fade-in'], hide: ['fade-out', 'drop'] } } };
            window.motion = gamefaceMotion.createMotion({ root: container(), data, library });
            await motion.show(el('a1'));
            const hiding = motion.hide(el('a1'));
            await new Promise((resolve) => setTimeout(resolve, 150));
            const shown = await motion.show(el('a1'));
            return { hidden: await hiding, shown, values: composed('a1') };
        });

        assert.strictEqual(result.hidden, false);
        assert.strictEqual(result.shown, true);
        assert.strictEqual(result.values.opacity, 1);
        assert.strictEqual(result.values.y, 0);
    });

    it('Should come back without a jump after five show and hide switches', async () => {
        const result = await gf.executeScript(async () => {
            // Slow animations and waits on the value, so frame times in the Player don't matter.
            motion.destroy();
            const library = {
                schemaVersion: 1,
                animations: {
                    'slow-in': { duration: 1500, ease: 'linear', tracks: { opacity: [{ at: 0, to: 0 }, { at: 1500, to: 1 }] } },
                    'slow-out': { duration: 1500, ease: 'linear', tracks: { opacity: [{ at: 0, from: 'current' }, { at: 1500, to: 0 }] } },
                },
            };
            const data = { schemaVersion: 1, elements: { a1: { show: ['slow-in'], hide: ['slow-out'] } } };
            window.motion = gamefaceMotion.createMotion({ root: container(), data, library });
            const opacity = () => composed('a1').opacity;
            const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
            const until = async (test) => {
                for (let i = 0; i < 200 && !test(opacity()); i++) await frame();
            };

            motion.show(el('a1'));
            await until((o) => o >= 0.8);
            motion.hide(el('a1'));
            await until((o) => o <= 0.3);
            motion.show(el('a1')); // reverses the first hide
            await until((o) => o >= 0.4);
            motion.hide(el('a1')); // pauses that reversal
            await frame();
            await frame();
            const low = opacity();
            motion.show(el('a1')); // reverses the second hide, then plays the paused reversal on
            await until((o) => o >= low + 0.1);
            motion.hide(el('a1')); // pauses it again, while that show is still waiting on it
            await frame();
            await frame();

            let done = false;
            const samples = [opacity()];
            const shown = motion.show(el('a1')).then((completed) => { done = true; return completed; });
            while (!done) {
                await frame();
                samples.push(opacity());
            }
            let biggestStep = 0;
            for (let i = 1; i < samples.length; i++) biggestStep = Math.max(biggestStep, Math.abs(samples[i] - samples[i - 1]));
            return { shown: await shown, biggestStep, samples, opacity: opacity() };
        });

        assert.strictEqual(result.shown, true);
        assert(result.biggestStep < 0.2, `opacity jumped by ${result.biggestStep} in one frame: ${result.samples.join(' ')}`);
        assert.strictEqual(result.opacity, 1);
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
        const result = await gf.executeScript(async () => {
            let ended = false;
            motion.onEnd('pop', () => (ended = true));
            const completed = await motion.trigger('onDamage', 'a1');
            return { ended, completed };
        });

        assert.deepStrictEqual(result, { ended: true, completed: true });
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
