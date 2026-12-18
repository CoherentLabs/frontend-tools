const assert = require('assert');

// The write layer in the engine: values must land in the element's Typed OM styles.
const round3 = (n) => Math.round(n * 1000) / 1000;

describe('Write layer', () => {
    before(async () => {
        await gf.navigate('http://localhost:54322/tests/');
        // The page is loaded before its scripts run; wait for them.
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

    it('Should write the transform through the Typed OM, with the base between the animated parts', async () => {
        const result = await gf.executeScript(() => {
            motion.seek({ animation: 'slide-up', el: el('a1') }, 150);
            return inline('a1');
        });

        assert.strictEqual(result.hasTransform, true);
        assert.strictEqual(result.isTransformValue, true);
        // translate(x, y), base rotate(12deg), animated rotate, animated scale
        assert.deepStrictEqual(result.parts, [
            ['translate', 0, 10],
            ['rotate', 12],
            ['rotate', 0],
            ['scale', 1, 1],
        ]);
    });

    it('Should write scale in place', async () => {
        const result = await gf.executeScript(() => {
            motion.seek({ animation: 'slide-up', el: el('b1') }, 150); // translate first: see the (0, 0) bug test
            motion.seek({ animation: 'pop', el: el('b1') }, 100);
            return inline('b1');
        });

        assert.deepStrictEqual(result.parts[result.parts.length - 1], ['scale', 1.5, 1.5]);
    });

    it('Should write opacity as a unit value', async () => {
        const result = await gf.executeScript(() => {
            motion.seek({ animation: 'slide-up', el: el('a1') }, 150);
            return inline('a1');
        });

        assert.strictEqual(result.hasOpacity, true);
        assert.strictEqual(result.opacity, 0.5);
    });

    it('Should write the right translate after a first write at (0, 0)', async () => {
        // Gameface bug: a CSSTransformValue first set with translate (0, 0) stays broken.
        const result = await gf.executeScript(() => {
            motion.seek({ animation: 'slide-up', el: el('a1') }, 300);
            motion.seek({ animation: 'slide-up', el: el('a1') }, 150);
            return inline('a1');
        });

        assert.deepStrictEqual(result.parts[0], ['translate', 0, 10]);
    });

    it('Should move the rendered element', async () => {
        const moved = await gf.executeScript(async () => {
            // b1 has no base rotation, so its bounding box moves by exactly the translate.
            const before = el('b1').getBoundingClientRect().top;
            motion.seek({ animation: 'slide-up', el: el('b1') }, 0);
            await frames(3);
            return el('b1').getBoundingClientRect().top - before;
        });

        assert.strictEqual(Math.round(moved), 20);
    });

    it('Should write a skewed base as a CSSMatrixComponent', async () => {
        const result = await gf.executeScript(() => {
            motion.seek({ animation: 'slide-up', el: el('d1') }, 150);
            return { supported: typeof CSSMatrixComponent !== 'undefined' && typeof DOMMatrix !== 'undefined', inline: inline('d1') };
        });

        assert.strictEqual(result.supported, true, 'CSSMatrixComponent / DOMMatrix missing in this Gameface version');
        assert.strictEqual(result.inline.isTransformValue, true);
        assert.deepStrictEqual(result.inline.parts, [
            ['translate', 0, 10],
            ['matrix'],
            ['rotate', 0],
            ['scale', 1, 1],
        ]);
    });

    it('Should draw a matrix base the same as the equivalent transform string', async () => {
        const result = await gf.executeScript(async () => {
            const plain = rect('d1');
            motion.seek({ animation: 'slide-up', el: el('d1') }, 150);
            await frames(3);
            const typed = rect('d1');
            motion.clearMotion();
            el('d1').style.transform = 'translate(0px, 10px) matrix(1, 0, 0.364, 1, 0, 0)';
            await frames(3);
            const string = rect('d1');
            el('d1').style.transform = '';
            return { plain, typed, string };
        });

        assert.ok(result.typed.width > result.plain.width + 1, 'the skew is drawn (the box gets wider)');
        assert.deepStrictEqual(result.typed, result.string);
    });

    // The engine copies the components of a CSSTransformValue: a translate changed through
    // the object that built the value never reaches the element. Checked on the drawn box.
    it('Should draw the translate it animates, starting at zero and away from zero', async () => {
        const result = await gf.executeScript(async () => {
            const home = { c1: rect('c1'), b1: rect('b1') };
            const right = motion.play(el('c1'), 'move-right');   // x 0 -> 40px
            const up = motion.play(el('b1'), 'slide-up');        // y 20px -> 0
            await frames(4);
            const mid = { c1: rect('c1'), b1: rect('b1') };
            await Promise.all([right, up]);
            await frames(2);
            return { home, mid, end: { c1: rect('c1'), b1: rect('b1') } };
        });

        assert(result.mid.c1.left > result.home.c1.left, `x mid ${result.mid.c1.left} vs ${result.home.c1.left}`);
        assert.strictEqual(round3(result.end.c1.left - result.home.c1.left), 40);
        assert(result.mid.b1.top > result.home.b1.top, `y mid ${result.mid.b1.top} vs ${result.home.b1.top}`);
        assert.strictEqual(round3(result.end.b1.top - result.home.b1.top), 0);
    });

    // Group fast path: one animation on several elements is composed once, and one
    // shared CSSTransformValue is set on each of them.
    it('Should draw every element of a group where its shared animation puts it', async () => {
        const result = await gf.executeScript(async () => {
            const els = [el('b1'), el('c1'), ...document.querySelectorAll('.dot')];
            const lefts = () => els.map((e) => e.getBoundingClientRect().left);
            const home = lefts();
            const done = motion.play(els, 'move-right');   // x 0 -> 40px in 200 ms
            // Measure as soon as it has moved: test frames can be long.
            do await frames(1); while (lefts()[0] === home[0]);
            const mid = lefts();
            await done;
            await frames(2);
            return { home, mid, end: lefts(), typed: inline('b1').isTransformValue };
        });

        const midMoves = result.mid.map((v, i) => round3(v - result.home[i]));
        assert(midMoves[0] > 0 && midMoves[0] < 40, `mid move ${midMoves[0]}`);
        assert(midMoves.every((m) => m === midMoves[0]), `every element moved the same: ${midMoves}`);
        assert.deepStrictEqual(result.end.map((v, i) => round3(v - result.home[i])), result.home.map(() => 40));
        assert.strictEqual(result.typed, true);
    });

    it('Should move every element of a group by a percentage of its own width', async () => {
        const result = await gf.executeScript(async () => {
            const els = [el('b1'), el('c1'), el('h1')];
            const lefts = () => els.map((e) => e.getBoundingClientRect().left);
            await frames(2);
            const home = lefts();
            // Several elements, one channel: the group's shared write.
            await motion.animate(els, { x: [0, '50%'] }, { duration: 100, ease: 'linear' });
            await frames(2);
            return {
                moved: lefts().map((v, i) => Math.round(v - home[i])),
                widths: els.map((e) => Math.round(e.offsetWidth / 2)),
                unit: el('b1').attributeStyleMap.get('transform')[0].x.unit,
            };
        });

        assert.strictEqual(result.unit, 'percent');
        assert.deepStrictEqual(result.moved, result.widths);
    });

    it('Should draw every element of a group back at the start on the frame a replay starts', async () => {
        const result = await gf.executeScript(async () => {
            const els = [el('b1'), el('c1'), ...document.querySelectorAll('.dot')];
            const lefts = () => els.map((e) => e.getBoundingClientRect().left);
            const home = lefts();
            const first = motion.play(els, 'move-right');   // x 0 -> 40px in 200 ms
            // Replay as soon as it has moved, well before its end.
            do await frames(1); while (lefts()[0] === home[0]);
            const mid = lefts();
            const replay = motion.play(els, 'move-right');
            await frames(1);
            const restart = lefts();
            const firstCompleted = await first;
            const replayCompleted = await replay;
            await frames(2);
            return { home, mid, restart, end: lefts(), typed: inline('b1').isTransformValue, firstCompleted, replayCompleted };
        });

        assert.strictEqual(result.firstCompleted, false, `the replay interrupts the first playback: ${JSON.stringify(result)}`);
        assert.strictEqual(result.replayCompleted, true);
        const moved = (list) => list.map((v, i) => round3(v - result.home[i]));
        assert(moved(result.mid)[0] > 0 && moved(result.mid)[0] < 40, `moved before the replay: ${moved(result.mid)}`);
        assert(moved(result.restart).every((m) => m >= 0 && m < moved(result.mid)[0]), `back near the start: ${moved(result.restart)}`);
        assert(moved(result.restart).every((m) => m === moved(result.restart)[0]), `every element in the same place: ${moved(result.restart)}`);
        assert.deepStrictEqual(moved(result.end), result.home.map(() => 40));
        assert.strictEqual(result.typed, true);
    });

    it('Should compose on its own a group element that has a base or another animation', async () => {
        const result = await gf.executeScript(async () => {
            const home = rect('b1');
            const group = motion.play([el('a1'), el('b1'), el('c1')], 'move-right');
            const spin = motion.play(el('c1'), 'spin');
            await Promise.all([group, spin]);
            await frames(2);
            return { a1: inline('a1').parts, c1: inline('c1').parts, b1: round(rect('b1').left - home.left) };
        });

        assert.deepStrictEqual(result.a1, [['translate', 40, 0], ['rotate', 12], ['rotate', 0], ['scale', 1, 1]]);
        assert.deepStrictEqual(result.c1, [['translate', 40, 0], ['rotate', 90], ['scale', 1, 1]]);
        assert.strictEqual(result.b1, 40);
    });

    it('Should remove the inline values on clearMotion', async () => {
        const result = await gf.executeScript(() => {
            motion.seek({ animation: 'slide-up', el: el('a1') }, 150);
            motion.clearMotion();
            return inline('a1');
        });

        assert.strictEqual(result.hasTransform, false);
        assert.strictEqual(result.hasOpacity, false);
    });
});
