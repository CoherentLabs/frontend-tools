const assert = require('assert');

// Timelines and seek.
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

    it('Should show the right values when a timeline is seeked backwards across a keyframe', async () => {
        const scales = await gf.executeScript(() => {
            const timeline = motion.createTimeline().add(el('a1'), 'pop');
            const at = (t) => {
                timeline.seek(t);
                return composed('a1').scale;
            };
            return [at(150), at(25), at(200), at(50)];
        });

        // pop: scale 1 → 1.5 at 100 ms → 1 at 200 ms
        assert.deepStrictEqual(scales, [1.25, 1.125, 1, 1.25]);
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

    it('Should end a playing timeline that is seeked to its end', async () => {
        const result = await gf.executeScript(async () => {
            const timeline = motion.timeline('three-clips');
            const played = timeline.play();
            await new Promise((resolve) => setTimeout(resolve, 100));
            timeline.seek(timeline.duration);
            const outcome = await Promise.race([played, new Promise((resolve) => setTimeout(() => resolve('pending'), 1000))]);
            const slotRan = await motion.trigger('onDamage', 'a1');
            return { outcome, slotRan };
        });

        assert.strictEqual(result.outcome, true);
        assert.strictEqual(result.slotRan, true);
    });

    it("Should not keep a finished timeline's values when a newer timeline plays on the same element", async () => {
        const result = await gf.executeScript(async () => {
            const channels = (id) => gamefaceMotion.getWriter(el(id)).channels.length;
            // A new timeline per click.
            for (let i = 0; i < 5; i++) {
                await motion.createTimeline().add('c1', 'move-right', { duration: 50 }).add('b1', 'spin', { duration: 50 }).play();
            }
            const perClick = [channels('c1'), channels('b1')];
            // A named timeline leaves x at 20px; a newer one animates only rotate.
            await motion.timeline('trim-end').play();
            await motion.createTimeline().add('c1', 'spin', { duration: 50 }).play();
            return { perClick, channels: channels('c1'), values: composed('c1') };
        });

        assert.deepStrictEqual(result.perClick, [1, 1]);
        assert.strictEqual(result.channels, 1);
        assert.strictEqual(result.values.x, 0);
        assert.strictEqual(result.values.rotate, 90);
    });

    it('Should play a paused timeline backwards from where it was paused', async () => {
        const result = await gf.executeScript(async () => {
            const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
            const timeline = motion.timeline('three-clips');
            let done = null;
            timeline.play().then((completed) => (done = completed));
            timeline.seek(210); // 30%: a1 is at y 6 on its way from 20 to 0
            timeline.pause();
            const atPause = composed('a1').y;
            timeline.reverse();
            const samples = [];
            for (let i = 0; i < 200 && done === null; i++) {
                await frame();
                samples.push(composed('a1').y);
            }
            await frame();
            return { atPause, samples, done, slotRan: await motion.trigger('onDamage', 'a1') };
        });

        assert.strictEqual(result.atPause, 6);
        assert(result.samples.every((y) => y >= result.atPause), `went forwards: ${result.samples.join(' ')}`);
        assert.strictEqual(result.samples[result.samples.length - 1], 20);
        // Back at its start: the play didn't end, and the elements are free again.
        assert.strictEqual(result.done, false);
        assert.strictEqual(result.slotRan, true);
    });

    it('Should play a timeline backwards from its end when reversed before it plays', async () => {
        const result = await gf.executeScript(async () => {
            const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
            const timeline = motion.timeline('three-clips');
            timeline.reverse();
            await frame();
            const early = composed('c1').x;
            for (let i = 0; i < 200 && composed('a1').y !== 20; i++) await frame();
            return { early, end: composed('a1').y };
        });

        // c1 moves 0 → 40 at the end of the timeline: reversed, it starts there and moves back.
        assert(result.early > 0, `c1 at ${result.early}`);
        assert.strictEqual(result.end, 20);
    });

    it('Should block slots on its elements while it plays', async () => {
        const result = await gf.executeScript(async () => {
            const playing = motion.timeline('three-clips').play();
            const slotRan = motion.trigger('onDamage', 'a1');
            let popEnded = false;
            motion.onEnd('pop', () => (popEnded = true));
            const completed = await slotRan;
            await playing;
            return { popEnded, completed };
        });

        assert.deepStrictEqual(result, { popEnded: false, completed: false });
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

    it('Should hold the first frame on staggered children that have not started', async () => {
        const result = await gf.executeScript(() => {
            const read = (t) => {
                motion.seek({ timeline: 'stagger-hold' }, t);
                const dots = el('g1').children;
                const out = [];
                for (let i = 0; i < dots.length; i++) {
                    const w = gamefaceMotion.getWriter(dots[i]);
                    // What is on the element, not only what the writer composed.
                    out.push([Math.round(w.current('y').num), Math.round(w.current('opacity').num * 10) / 10, dots[i].style.transform.indexOf('20px') >= 0]);
                }
                return out;
            };
            return { atZero: read(0), mid: read(250), back: read(0) };
        });

        assert.deepStrictEqual(result.atZero, [[20, 0, true], [20, 0, true], [20, 0, true]]);
        assert.deepStrictEqual(result.mid.slice(1), [[17, 0.2, false], [20, 0, true]]);
        assert.deepStrictEqual(result.back, result.atZero);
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
            const shown = motion.playSlot(el('a1'), 'show');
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
    it('Should resolve play true at its end, and false when stopped or played again first', async () => {
        const result = await gf.executeScript(async () => {
            const timeline = motion.timeline('trim-end');
            const ended = await timeline.play();
            const first = timeline.play();
            const second = timeline.play();   // played again before the first ended
            timeline.stop();
            return { ended, first: await first, second: await second };
        });

        assert.deepStrictEqual(result, { ended: true, first: false, second: false });
    });

    it('Should wait for a timeline in a show slot', async () => {
        const result = await gf.executeScript(async () => {
            const t0 = performance.now();
            const shown = await motion.show(el('h1'));   // h1-in: move-right stretched to 300 ms
            return { shown, ms: performance.now() - t0, x: composed('h1').x };
        });

        assert.strictEqual(result.shown, true);
        assert(result.ms >= 250, `waited ${result.ms} ms`);
        assert.strictEqual(result.x, 40);
    });

    it('Should hide an element only after its hide timeline ends', async () => {
        const result = await gf.executeScript(async () => {
            await motion.show(el('h1'));
            const hiding = motion.hide(el('h1'));
            await frames(2);
            const during = el('h1').style.display;
            const hidden = await hiding;
            return { during, hidden, display: el('h1').style.display, x: composed('h1').x };
        });

        assert.strictEqual(result.during, '');
        assert.strictEqual(result.hidden, true);
        assert.strictEqual(result.display, 'none');
        assert.strictEqual(result.x, -40);
    });

    it('Should stop the hide timeline when the element is shown again', async () => {
        const result = await gf.executeScript(async () => {
            await motion.show(el('h1'));
            const hiding = motion.hide(el('h1'));
            await frames(2);
            const showing = motion.show(el('h1'));
            const hidden = await hiding;
            const shown = await showing;
            return { hidden, shown, display: el('h1').style.display, x: composed('h1').x };
        });

        assert.deepStrictEqual(result, { hidden: false, shown: true, display: '', x: 40 });
    });

    it('Should play a hide over the values a finished timeline left', async () => {
        const result = await gf.executeScript(async () => {
            await motion.timeline('three-clips').play(); // a1 ends on slide-up's opacity 1, held
            const hiding = motion.hide(el('a1'));
            await new Promise((resolve) => setTimeout(resolve, 100));
            const mid = composed('a1').opacity;
            const hidden = await hiding;
            return { mid, hidden, opacity: composed('a1').opacity, display: el('a1').style.display };
        });

        assert(result.mid < 1 && result.mid > 0, `opacity mid-hide ${result.mid}`);
        assert.deepStrictEqual([result.hidden, result.opacity, result.display], [true, 0, 'none']);
    });

    it('Should hide an element right away while a timeline plays on it', async () => {
        const result = await gf.executeScript(async () => {
            const playing = motion.timeline('three-clips').play();
            const withSlot = await motion.hide(el('a1'));      // a1 has a hide slot
            const withoutSlot = await motion.hide(el('b1'));   // b1 has none
            const display = [el('a1').style.display, el('b1').style.display];
            await playing;
            return { withSlot, withoutSlot, display };
        });

        assert.deepStrictEqual(result, { withSlot: true, withoutSlot: true, display: ['none', 'none'] });
    });

    it('Should start the loop again when a timeline that stopped it ends', async () => {
        const result = await gf.executeScript(async () => {
            motion.destroy();
            const library = {
                schemaVersion: 1,
                animations: {
                    'pulse': { duration: 400, ease: 'linear', repeat: 'infinite', tracks: { scale: [{ at: 0, to: 1 }, { at: 200, to: 1.2 }, { at: 400, to: 1 }] } },
                    'move': { duration: 300, ease: 'linear', tracks: { x: [{ at: 0, to: '0px' }, { at: 300, to: '40px' }] } },
                },
            };
            const data = {
                schemaVersion: 1,
                elements: { a1: { loop: ['pulse'] } },
                timelines: { slide: { tracks: [{ target: 'a1', clips: [{ id: 'k1', animation: 'move', start: 0 }] }] } },
            };
            window.motion = gamefaceMotion.createMotion({ root: container(), data, library });
            await motion.show(el('a1'));
            await new Promise((resolve) => setTimeout(resolve, 100));
            await motion.timeline('slide').play();
            const scales = [];
            for (let i = 0; i < 4; i++) {
                await new Promise((resolve) => setTimeout(resolve, 70));
                scales.push(composed('a1').scale);
            }
            return { scales, x: composed('a1').x };
        });

        assert.strictEqual(result.x, 40);
        assert(new Set(result.scales).size > 1, `scale after the timeline: ${result.scales}`);
    });

    it('Should place clips added in code one after another', async () => {
        const result = await gf.executeScript(() => {
            const timeline = motion.createTimeline()
                .add('c1', 'move-right')                                // 0 to 200
                .add(() => el('b1'), 'spin', { at: '+=0', hold: 'both' })  // 200 to 600
                .add(el('a1'), 'slide-up', { at: '-=100', ease: 'outQuad' }); // 500 to 800
            return { duration: timeline.duration, json: timeline.toJSON() };
        });

        assert.strictEqual(result.duration, 800);
        assert.deepStrictEqual(result.json, {
            tracks: [
                { target: 'c1', clips: [{ id: 'c1', animation: 'move-right', start: 0 }] },
                { target: 'b1', clips: [{ id: 'c2', animation: 'spin', start: 200, hold: 'both' }] },
                { target: 'a1', clips: [{ id: 'c3', animation: 'slide-up', start: 500, ease: 'outQuad' }] },
            ],
        });
    });

    it('Should warn about an at value it cannot read and place the clip after the previous one', async () => {
        const result = await gf.executeScript(() => {
            const warnings = [];
            const warn = console.warn;
            console.warn = (message) => warnings.push(String(message));
            try {
                const starts = ['-150', '-=abc'].map((at) => motion.createTimeline()
                    .add('c1', 'move-right')
                    .add('b1', 'spin', { at })
                    .toJSON().tracks[1].clips[0].start);
                return { starts, warned: warnings.filter((w) => w.indexOf('is not a number, "+=N" or "-=N"') > -1).length };
            } finally {
                console.warn = warn;
            }
        });

        assert.deepStrictEqual(result, { starts: [200, 200], warned: 2 });
    });

    it('Should play a code timeline with an inline animation, which motion data cannot hold', async () => {
        const result = await gf.executeScript(async () => {
            const timeline = motion.createTimeline().add(() => el('c1'), { duration: 100, ease: 'linear', tracks: { x: [0, '30px'] } });
            const done = await timeline.play();
            let error = '';
            try {
                timeline.toJSON();
            } catch (e) {
                error = e.message;
            }
            return { done, x: composed('c1').x, error };
        });

        assert.strictEqual(result.done, true);
        assert.strictEqual(result.x, 30);
        assert(result.error.indexOf('inline animation') > -1, result.error);
    });

    it('Should show a code timeline the same as the same timeline from motion data', async () => {
        const result = await gf.executeScript(() => {
            const at = (t) => ({ a1: composed('a1'), b1: composed('b1'), c1: composed('c1') });
            const code = motion.createTimeline()
                .add('a1', 'slide-up', { at: 0, hold: 'after' })
                .add('b1', 'spin', { at: 300, hold: 'both' })
                .add('c1', 'move-right', { at: 500, hold: 'after' });
            const times = [0, 150, 400, 600, 700];
            const fromCode = times.map((t) => (code.seek(t), at()));
            motion.clearMotion();
            const fromFile = times.map((t) => (motion.seek({ timeline: 'three-clips' }, t), at()));
            return { fromCode, fromFile };
        });

        assert.deepStrictEqual(result.fromCode, result.fromFile);
    });
});
