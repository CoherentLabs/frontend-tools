const assert = require('assert');

// Writing animations in code: defineLibrary and the shorthand,
// inline animations in play, animate(), createMotion without data, slots in the markup.
describe('Authoring in code', () => {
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

    it('Should expand the shorthand into full keyframes', async () => {
        const result = await gf.executeScript(() => JSON.parse(JSON.stringify(gamefaceMotion.defineLibrary({
            'slide-up': { duration: 300, ease: 'outQuad', tracks: { y: ['20px', '0px'], opacity: [0, 1] } },
            'pop': { duration: 200, tracks: { scale: [1, 1.2, 1] } },
            'from-here': { duration: 300, tracks: { y: ['current', '0px'] } },
            'eased': { duration: 400, tracks: { x: [0, { to: '10px', ease: 'outBack' }, 0] } },
            'tilt-to-0': { duration: 200, tracks: { rotate: { absolute: true, keyframes: ['current', '0deg'] } } },
        }))));

        assert.strictEqual(result.schemaVersion, 1);
        assert.deepStrictEqual(result.animations['slide-up'], {
            duration: 300, ease: 'outQuad',
            tracks: { y: [{ at: 0, to: '20px' }, { at: 300, to: '0px' }], opacity: [{ at: 0, to: 0 }, { at: 300, to: 1 }] },
        });
        assert.deepStrictEqual(result.animations.pop.tracks.scale, [{ at: 0, to: 1 }, { at: 100, to: 1.2 }, { at: 200, to: 1 }]);
        assert.deepStrictEqual(result.animations['from-here'].tracks.y, [{ at: 0, from: 'current' }, { at: 300, to: '0px' }]);
        assert.deepStrictEqual(result.animations.eased.tracks.x, [{ at: 0, to: 0 }, { at: 200, to: '10px', ease: 'outBack' }, { at: 400, to: 0 }]);
        assert.deepStrictEqual(result.animations['tilt-to-0'].tracks.rotate, { absolute: true, keyframes: [{ at: 0, from: 'current' }, { at: 200, to: '0deg' }] });
    });

    it('Should warn about an unknown property and a value that is not a length', async () => {
        const warnings = await gf.executeScript(() => {
            const out = [];
            const warn = console.warn;
            console.warn = (message) => out.push(String(message));
            try {
                gamefaceMotion.defineLibrary({ typo: { duration: 100, tracks: { opactiy: [0, 1], y: ['20 px', 0] } } });
            } finally {
                console.warn = warn;
            }
            return out;
        });

        assert(warnings.some((w) => w.indexOf('unknown property "opactiy"') > -1), warnings.join('\n'));
        assert(warnings.some((w) => w.indexOf('"20 px"') > -1), warnings.join('\n'));
    });

    it('Should warn about a library animation without a duration', async () => {
        const result = await gf.executeScript(() => {
            const out = [];
            const warn = console.warn;
            console.warn = (message) => out.push(String(message));
            try {
                // A JSON library, never seen by TypeScript, passed straight to createMotion.
                const json = { schemaVersion: 1, animations: { 'no-duration': { tracks: { opacity: [{ at: 0, to: 0 }, { at: 100, to: 1 }] } } } };
                gamefaceMotion.createMotion({ root: container(), library: json }).destroy();
                const fromJson = out.splice(0);
                // A library from defineLibrary warns there, not again in createMotion.
                const library = gamefaceMotion.defineLibrary({ zero: { duration: 0, tracks: { opacity: [0, 1] } } });
                gamefaceMotion.createMotion({ root: container(), library }).destroy();
                return { fromJson, fromCode: out };
            } finally {
                console.warn = warn;
            }
        });

        assert.strictEqual(result.fromJson.length, 1, result.fromJson.join('\n'));
        assert(result.fromJson[0].indexOf('"no-duration"') > -1, result.fromJson[0]);
        assert.strictEqual(result.fromCode.length, 1, result.fromCode.join('\n'));
        assert(result.fromCode[0].indexOf('"zero"') > -1, result.fromCode[0]);
    });

    it('Should play data without a schemaVersion and warn about one it cannot read', async () => {
        const result = await gf.executeScript(async () => {
            const out = [];
            const warn = console.warn;
            console.warn = (message) => out.push(String(message));
            try {
                const tracks = { x: [{ at: 0, to: '0px' }, { at: 100, to: '30px' }] };
                const bare = gamefaceMotion.createMotion({
                    root: container(),
                    library: { animations: { move: { duration: 100, ease: 'linear', tracks } } },
                    data: { elements: { c1: { custom: { go: ['move'] } } } },
                });
                const done = await bare.trigger('go');
                const x = composed('c1').x;
                bare.destroy();
                const withoutVersion = out.splice(0);
                const newer = { schemaVersion: 2, animations: { move: { duration: 100, tracks } } };
                const newerData = { schemaVersion: 2 };
                gamefaceMotion.createMotion({ root: container(), library: newer, data: newerData }).destroy();
                // The same objects again: not warned about twice.
                gamefaceMotion.createMotion({ root: container(), library: newer, data: newerData }).destroy();
                return { done, x, withoutVersion, newer: out };
            } finally {
                console.warn = warn;
            }
        });

        assert.strictEqual(result.done, true);
        assert.strictEqual(result.x, 30);
        assert.deepStrictEqual(result.withoutVersion, []);
        assert.strictEqual(result.newer.length, 2, result.newer.join('\n'));
        assert(result.newer.some((w) => /library/.test(w) && /schemaVersion 2/.test(w)), result.newer.join('\n'));
        assert(result.newer.some((w) => /motion data/.test(w) && /schemaVersion 2/.test(w)), result.newer.join('\n'));
    });

    it('Should play an inline animation written with the shorthand', async () => {
        const result = await gf.executeScript(async () => {
            const done = await motion.play(el('c1'), { duration: 100, ease: 'linear', tracks: { x: [0, '30px'] } });
            return { done, x: composed('c1').x };
        });

        assert.deepStrictEqual(result, { done: true, x: 30 });
    });

    it('Should play animations without motion data', async () => {
        const result = await gf.executeScript(async () => {
            const bare = gamefaceMotion.createMotion({ root: container(), library });
            try {
                const done = await bare.play(el('c1'), 'move-right');
                return { done, x: composed('c1').x };
            } finally {
                bare.destroy();
            }
        });

        assert.deepStrictEqual(result, { done: true, x: 40 });
    });

    it('Should resolve animate() when it ends, on its last values', async () => {
        const result = await gf.executeScript(async () => {
            const done = await gamefaceMotion.animate(el('c1'), { x: [0, '25px'] }, { duration: 100, ease: 'linear' });
            return { done, x: composed('c1').x };
        });

        assert.deepStrictEqual(result, { done: true, x: 25 });
    });

    it('Should take animate() as one object', async () => {
        const result = await gf.executeScript(async () => {
            const done = await motion.animate(el('c1'), { duration: 100, ease: 'linear', tracks: { opacity: [1, 0.5] } });
            return { done, opacity: composed('c1').opacity };
        });

        assert.deepStrictEqual(result, { done: true, opacity: 0.5 });
    });

    it('Should clear what animate() wrote when it is stopped', async () => {
        const result = await gf.executeScript(async () => {
            const handle = motion.animate(el('c1'), { x: [0, '40px'] }, { duration: 1000 });
            await frames(3);
            const moving = inline('c1').hasTransform;
            handle.stop();
            const done = await handle;
            return { moving, done, after: inline('c1').hasTransform };
        });

        assert.deepStrictEqual(result, { moving: true, done: false, after: false });
    });

    it('Should start each target of a staggered animate() later than the one before', async () => {
        const result = await gf.executeScript(async () => {
            const dots = Array.from(document.querySelectorAll('.dot'));
            const lefts = () => dots.map((d) => d.getBoundingClientRect().left);
            const home = lefts();
            const run = motion.animate(dots, { x: [0, '30px'] }, { duration: 300, ease: 'linear', stagger: 100 });
            do await frames(1); while (lefts()[0] === home[0]);
            await frames(1);
            const mid = lefts().map((v, i) => v - home[i]);
            const done = await run;
            await frames(2);
            return { mid, done, end: lefts().map((v, i) => Math.round(v - home[i])) };
        });

        assert(result.mid[0] > result.mid[1] && result.mid[1] >= result.mid[2], `first ahead: ${result.mid}`);
        assert.strictEqual(result.done, true);
        assert.deepStrictEqual(result.end, [30, 30, 30]);
    });

    it('Should keep the staggered targets that have not started on their first value', async () => {
        const result = await gf.executeScript(async () => {
            const dots = Array.from(document.querySelectorAll('.dot'));
            const lefts = () => dots.map((d) => d.getBoundingClientRect().left);
            const home = lefts();
            // Starts at 10px, not 0: a target that was never written also reads 0.
            const run = motion.animate(dots, { x: ['10px', '30px', '10px'] }, { duration: 300, ease: 'linear', stagger: 200 });
            do await frames(1); while (lefts()[0] === home[0] || lefts()[2] === home[2]);
            await frames(1);
            const early = lefts().map((v, i) => Math.round(v - home[i]));
            await run;
            return early;
        });

        assert(result[0] > 10, `first moving: ${result}`);
        assert.strictEqual(result[2], 10, `last still waiting on its first value: ${result}`);
    });

    it('Should keep staggered loops in step', async () => {
        const xs = await gf.executeScript(() => {
            const dots = Array.from(document.querySelectorAll('.dot'));
            const run = motion.animate(dots, { x: [0, '30px'] }, { duration: 200, ease: 'linear', repeat: 'infinite', stagger: 100, autoplay: false });
            // Dot i started 100·i ms late and loops every 200 ms: at 1050 ms it is 50, 150 and 50 ms into a loop.
            run.seek(1050);
            const out = dots.map((d) => Math.round(gamefaceMotion.getWriter(d).current('x').num * 10) / 10);
            run.stop();
            return out;
        });

        assert.deepStrictEqual(xs, [7.5, 22.5, 7.5]);
    });

    it('Should write the first value of every keyframed target before the first frame', async () => {
        const result = await gf.executeScript(async () => {
            const dots = Array.from(document.querySelectorAll('.dot'));
            const run = motion.animate(dots, { x: ['10px', '30px', '10px'] }, { duration: 300, ease: 'linear', stagger: 200 });
            // The first write happens in a microtask; read what it composed, before any frame.
            // (Gameface updates the layout only on the next frame, so the box can't show it yet.)
            await Promise.resolve();
            const first = dots.map((d) => Math.round(gamefaceMotion.getWriter(d).current('x').num));
            await run;
            return first;
        });

        assert.deepStrictEqual(result, result.map(() => 10), `first write: ${result}`);
    });

    it('Should take the unit from the first keyframe that has one', async () => {
        const result = await gf.executeScript(async () => {
            const done = await motion.animate(el('c1'), { x: [0, '50%'] }, { duration: 100, ease: 'linear' });
            const x = gamefaceMotion.getWriter(el('c1')).current('x');
            return { done, num: x.num, unit: x.unit };
        });

        assert.deepStrictEqual(result, { done: true, num: 50, unit: '%' });
    });

    it('Should play slots written in the markup', async () => {
        const result = await gf.executeScript(async () => {
            const shown = await motion.show(el('m1'));
            const afterShow = composed('m1');
            const hidden = await motion.hide(el('m1'));
            return { shown, afterShow, hidden, display: el('m1').style.display };
        });

        assert.strictEqual(result.shown, true);
        assert.deepStrictEqual([result.afterShow.y, result.afterShow.opacity], [0, 1]);
        assert.strictEqual(result.hidden, true);
        assert.strictEqual(result.display, 'none');
    });
});
