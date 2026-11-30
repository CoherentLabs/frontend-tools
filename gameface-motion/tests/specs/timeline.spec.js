const assert = require('assert');

// Timelines and seek (§16, §23.3, 20 View §5.7, spike S3).
describe('Timeline', () => {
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

    it('Should report the duration of a 3-clip timeline', async () => {
        const duration = await gf.executeScript(() => motion.timeline('three-clips').duration);

        assert.strictEqual(duration, 700);
    });

    it('Should seek a 3-clip timeline to the values at any time', async () => {
        const result = await gf.executeScript(() => {
            const at = (t) => {
                motion.seek({ timeline: 'three-clips' }, t);
                return { a1: composed('a1'), b1: composed('b1'), c1: composed('c1') };
            };
            return { t150: at(150), t500: at(500), t600: at(600), back: at(100) };
        });

        assert.deepStrictEqual([result.t150.a1.y, result.t150.a1.opacity], [10, 0.5]);
        // hold "both": spin's first value applies before it starts
        assert.strictEqual(result.t150.b1.rotate, 0);
        assert.strictEqual(result.t500.b1.rotate, 45);
        assert.strictEqual(result.t600.c1.x, 20);
        // scrubbing backwards
        assert.deepStrictEqual([result.back.a1.y, result.back.c1.x], [13.333, 0]);
    });

    it('Should end on the same values when played and when seeked to the end', async () => {
        const result = await gf.executeScript(async () => {
            await motion.timeline('three-clips').play();
            const played = { a1: composed('a1'), b1: composed('b1'), c1: composed('c1') };
            motion.clearMotion();
            motion.seek({ timeline: 'three-clips' }, 700);
            const seeked = { a1: composed('a1'), b1: composed('b1'), c1: composed('c1') };
            return { played, seeked };
        });

        assert.deepStrictEqual(result.played, result.seeked);
    });

    it('Should resolve play and unlock its elements when skipped to the end', async () => {
        const result = await gf.executeScript(async () => {
            const timeline = motion.timeline('three-clips');
            const played = timeline.play().then(() => 'resolved');
            await new Promise((resolve) => setTimeout(resolve, 100));
            timeline.finish();
            const outcome = await Promise.race([played, new Promise((resolve) => setTimeout(() => resolve('pending'), 1000))]);
            const skipped = { a1: composed('a1'), c1: composed('c1') };
            const slotRan = await motion.trigger('onDamage', 'a1');
            return { outcome, skipped, slotRan };
        });

        assert.strictEqual(result.outcome, 'resolved');
        assert.deepStrictEqual([result.skipped.a1.y, result.skipped.c1.x], [0, 40]);
        assert.strictEqual(result.slotRan, true);
    });

    it('Should block slots on its elements while it plays', async () => {
        const result = await gf.executeScript(async () => {
            const playing = motion.timeline('three-clips').play();
            const slotRan = motion.trigger('onDamage', 'a1');
            let popEnded = false;
            motion.onEnd('pop', () => (popEnded = true));
            await slotRan;
            await playing;
            return popEnded;
        });

        assert.strictEqual(result, false);
    });

    it('Should stagger the children of the target', async () => {
        const xs = await gf.executeScript(() => {
            motion.seek({ timeline: 'stagger' }, 100);
            const dots = el('g1').children;
            const xs = [];
            for (let i = 0; i < dots.length; i++) {
                const v = gamefaceMotion.getWriter(dots[i]).current('x');
                xs.push(Math.round(v.num));
            }
            return xs;
        });

        assert.deepStrictEqual(xs, [20, 10, 0]);
    });

    it('Should play only the trimmed range and hold the value at the cut', async () => {
        const result = await gf.executeScript(() => {
            const tl = motion.timeline('trim-end');
            const duration = tl.duration;
            motion.seek({ timeline: 'trim-end' }, 50);
            const mid = composed('c1').x;
            motion.seek({ timeline: 'trim-end' }, 300);
            return { duration, mid, after: composed('c1').x };
        });

        assert.deepStrictEqual(result, { duration: 100, mid: 10, after: 20 });
    });

    it('Should play a split clip as two halves, with the gap between them', async () => {
        const result = await gf.executeScript(() => {
            const at = (t) => {
                motion.seek({ timeline: 'split' }, t);
                return composed('c1').x;
            };
            return { duration: motion.timeline('split').duration, t50: at(50), t200: at(200), t350: at(350), t400: at(400) };
        });

        assert.deepStrictEqual(result, { duration: 400, t50: 10, t200: 20, t350: 30, t400: 40 });
    });

    it('Should read trim in the animation own time on a stretched clip', async () => {
        const result = await gf.executeScript(() => {
            const at = (t) => {
                motion.seek({ timeline: 'trim-stretched' }, t);
                return composed('c1').x;
            };
            return { duration: motion.timeline('trim-stretched').duration, t0: at(0), t100: at(100), t200: at(200) };
        });

        // move-right stretched to 400 ms; trim.start 100 (animation ms) = 200 ms of the clip, x = 20
        assert.deepStrictEqual(result, { duration: 200, t0: 20, t100: 30, t200: 40 });
    });

    it('Should put the clip that started most recently on top', async () => {
        const result = await gf.executeScript(() => {
            const at = (t) => {
                motion.seek({ timeline: 'newest-wins' }, t);
                return composed('c1').x;
            };
            return { t100: at(100), t400: at(400), back: at(250) };
        });

        assert.deepStrictEqual(result, { t100: -20, t400: 20, back: -40 });
    });

    it('Should read "from current" when the clip starts', async () => {
        const result = await gf.executeScript(() => {
            const at = (t) => {
                motion.seek({ timeline: 'from-current' }, t);
                return composed('c1').x;
            };
            return { t300: at(300), t400: at(400), t500: at(500) };
        });

        assert.deepStrictEqual(result, { t300: 40, t400: 20, t500: 0 });
    });

    it('Should cancel only the clips of a released element', async () => {
        const result = await gf.executeScript(async () => {
            const playing = motion.timeline('three-clips').play();
            const c1 = el('c1');
            await frames(2);
            const writer = gamefaceMotion.getWriter(c1);
            const before = writer.channels.length;
            motion.release(c1);
            c1.remove();
            await playing;
            return { a1: composed('a1').y, before, after: writer.channels.length, forgotten: gamefaceMotion.getWriter(c1) !== writer };
        });

        // the rest of the timeline played to its end
        assert.strictEqual(result.a1, 0);
        assert.deepStrictEqual([result.before > 0, result.after, result.forgotten], [true, 0, true]);
    });

    it('Should end a slot animation on a released element as interrupted', async () => {
        const result = await gf.executeScript(async () => {
            const shown = motion.slot(el('a1'), 'show');
            await frames(2);
            motion.release(el('a1'));
            return shown;
        });

        assert.strictEqual(result, false);
    });

    it('Should clear its inline values on stop', async () => {
        const result = await gf.executeScript(() => {
            motion.seek({ timeline: 'three-clips' }, 150);
            motion.timeline('three-clips').stop();
            return inline('a1');
        });

        assert.strictEqual(result.hasTransform, false);
        assert.strictEqual(result.hasOpacity, false);
    });
});
