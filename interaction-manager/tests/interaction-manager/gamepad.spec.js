const assert = require('assert');

const registeredGamepadButtons = [0, 1];

describe('Gamepad', () => {
    before(async () => {
        await gf.navigate('http://localhost:54321/tests/');
        await gf.executeScript(() => interactionManager.gamepad.enabled = true);
    });

    beforeEach(async () => {
        await gf.connectGamepad('test-gamepad');
    });

    afterEach(async () => {
        await gf.disconnectGamepad('test-gamepad');
    });

    it('Should register gamepad action', async () => {
        const gamepadAction = await gf.executeScript((registeredGamepadButtons) => {
            interactionManager.gamepad.on({
                actions: registeredGamepadButtons,
                callback: () => { },
            });

            return _IM.getGamepadAction({ actions: registeredGamepadButtons, type: 'hold' });
        }, registeredGamepadButtons);

        assert(gamepadAction);
    });

    it('Should remove gamepad action', async () => {
        const keyAction = await gf.executeScript((registeredGamepadButtons) => {
            interactionManager.gamepad.off(registeredGamepadButtons);

            return _IM.getGamepadAction(registeredGamepadButtons);
        }, registeredGamepadButtons);

        assert(!keyAction);
    });

    it('Should execute gamepad action on button down', async () => {
        await gf.executeScript((registeredGamepadButtons) => {
            window.hasExecuted = false;
            interactionManager.gamepad.on({
                actions: registeredGamepadButtons,
                callback: () => {
                    window.hasExecuted = true;
                },
            });
        }, registeredGamepadButtons);

        const gamepad = await gf.getGamepad('test-gamepad');
        await gamepad.press(registeredGamepadButtons);

        await gf.retryIfFails(async () => {
            const hasExecuted = await gf.executeScript(() => window.hasExecuted);
            assert(hasExecuted);
        });

        await gf.executeScript((registeredGamepadButtons) => interactionManager.gamepad.off(registeredGamepadButtons), registeredGamepadButtons);
    });

    it('Should execute gamepad action on joystick move', async () => {
        await gf.executeScript(() => {
            window.hasExecuted = false;
            interactionManager.gamepad.on({
                actions: ['left.joystick'],
                callback: () => {
                    window.hasExecuted = true;
                },
            });
        });

        const gamepad = await gf.getGamepad('test-gamepad');
        await gamepad.moveLeftStick(1, 1);
        await gf.retryIfFails(async () => {
            const hasExecuted = await gf.executeScript(() => window.hasExecuted);
            assert(hasExecuted);
        });

        await gf.executeScript(() => interactionManager.gamepad.off(['left.joystick']));
    });

    it('Should execute gamepad action on joystick move in direction', async () => {
        await gf.executeScript(() => {
            window.hasExecuted = false;
            interactionManager.gamepad.on({
                actions: ['left.joystick.right'],
                callback: () => {
                    window.hasExecuted = true;
                },
            });
        });

        const gamepad = await gf.getGamepad('test-gamepad');
        await gamepad.moveLeftStick(1, 1);
        await gf.retryIfFails(async () => {
            const hasExecuted = await gf.executeScript(() => window.hasExecuted);
            assert(hasExecuted);
        });

        await gf.executeScript(() => interactionManager.gamepad.off(['left.joystick.right']));
    });

    it('Should register multiple callbacks for the same action combination', async () => {
        await gf.executeScript((registeredGamepadButtons) => {
            window.counter1 = 0;
            window.counter2 = 0;

            window.callback1 = () => { window.counter1 += 1; };
            window.callback2 = () => { window.counter2 += 1; };

            interactionManager.gamepad.on({
                actions: registeredGamepadButtons,
                callback: window.callback1,
            });

            interactionManager.gamepad.on({
                actions: registeredGamepadButtons,
                callback: window.callback2,
            });
        }, registeredGamepadButtons);

        const gamepad = await gf.getGamepad('test-gamepad');
        await gamepad.press(registeredGamepadButtons);

        await gf.retryIfFails(async () => {
            const { counter1, counter2 } = await gf.executeScript(() => ({ counter1: window.counter1, counter2: window.counter2 }));
            assert(counter1 >= 1);
            assert(counter2 >= 1);
        });

        await gf.executeScript((registeredGamepadButtons) => interactionManager.gamepad.off(registeredGamepadButtons), registeredGamepadButtons);
    });

    it('Should remove only a specific callback when using off with callback parameter', async () => {
        await gf.executeScript((registeredGamepadButtons) => {
            window.counter1 = 0;
            window.counter2 = 0;

            window.callback1 = () => { window.counter1 += 1; };
            window.callback2 = () => { window.counter2 += 1; };

            interactionManager.gamepad.on({
                actions: registeredGamepadButtons,
                callback: window.callback1,
            });

            interactionManager.gamepad.on({
                actions: registeredGamepadButtons,
                callback: window.callback2,
            });

            // Remove only callback1
            interactionManager.gamepad.off(registeredGamepadButtons, window.callback1);
        }, registeredGamepadButtons);

        const gamepad = await gf.getGamepad('test-gamepad');
        await gamepad.press(registeredGamepadButtons);

        await gf.retryIfFails(async () => {
            const { counter1, counter2 } = await gf.executeScript(() => ({ counter1: window.counter1, counter2: window.counter2 }));
            assert.equal(counter1, 0);
            assert(counter2 >= 1);
        });

        await gf.executeScript((registeredGamepadButtons) => interactionManager.gamepad.off(registeredGamepadButtons), registeredGamepadButtons);
    });

    it('Should execute all remaining callbacks after removing one', async () => {
        await gf.executeScript((registeredGamepadButtons) => {
            window.counter1 = 0;
            window.counter2 = 0;
            window.counter3 = 0;

            window.callback1 = () => { window.counter1 += 1; };
            window.callback2 = () => { window.counter2 += 1; };
            window.callback3 = () => { window.counter3 += 1; };

            interactionManager.gamepad.on({
                actions: registeredGamepadButtons,
                callback: window.callback1,
            });

            interactionManager.gamepad.on({
                actions: registeredGamepadButtons,
                callback: window.callback2,
            });

            interactionManager.gamepad.on({
                actions: registeredGamepadButtons,
                callback: window.callback3,
            });

            // Remove callback2
            interactionManager.gamepad.off(registeredGamepadButtons, window.callback2);
        }, registeredGamepadButtons);

        const gamepad = await gf.getGamepad('test-gamepad');
        await gamepad.press(registeredGamepadButtons);

        await gf.retryIfFails(async () => {
            const { counter1, counter2, counter3 } = await gf.executeScript(() => ({ counter1: window.counter1, counter2: window.counter2, counter3: window.counter3 }));
            assert(counter1 >= 1);
            assert.equal(counter2, 0);
            assert(counter3 >= 1);
        });

        await gf.executeScript((registeredGamepadButtons) => interactionManager.gamepad.off(registeredGamepadButtons), registeredGamepadButtons);
    });

    it('Should remove entire action when last callback is removed', async () => {
        let gamepadAction = await gf.executeScript((registeredGamepadButtons) => {
            window.callback = () => { };

            interactionManager.gamepad.on({
                actions: registeredGamepadButtons,
                callback: window.callback,
            });

            return _IM.getGamepadActions(registeredGamepadButtons);
        }, registeredGamepadButtons);

        assert(gamepadAction.length > 0);

        gamepadAction = await gf.executeScript((registeredGamepadButtons) => {
            // Remove the only callback
            interactionManager.gamepad.off(registeredGamepadButtons, window.callback);

            // Verify the entire entry is removed
            return _IM.getGamepadActions(registeredGamepadButtons);
        }, registeredGamepadButtons);

        assert.equal(gamepadAction.length, 0);
    });

    it('Should remove all registered callbacks if action combination is removed', async () => {
        await gf.executeScript((registeredGamepadButtons) => {
            window.hasExecuted = false;
            window.callback1 = () => window.hasExecuted = true;
            window.callback2 = () => window.hasExecuted = true;

            interactionManager.gamepad.on({
                actions: registeredGamepadButtons,
                callback: window.callback1,
            });

            interactionManager.gamepad.on({
                actions: registeredGamepadButtons,
                callback: window.callback2,
            });

            interactionManager.gamepad.off(registeredGamepadButtons);
        }, registeredGamepadButtons);

        const gamepad = await gf.getGamepad('test-gamepad');
        await gamepad.press(registeredGamepadButtons);

        await gf.retryIfFails(async () => {
            const hasExecuted = await gf.executeScript(() => window.hasExecuted);
            assert.notEqual(hasExecuted, true);
        });
    });
});

// Gamepad polling runs every 200ms - wait long enough for several polls to happen
const SEVERAL_POLLS = 700;

/**
 * Sets window[counterName] to 0 and registers a gamepad action that increments it
 */
const registerCounter = (type, buttons, counterName) => gf.executeScript((type, buttons, counterName) => {
    window[counterName] = 0;
    interactionManager.gamepad.on({ actions: buttons, type, callback: () => { window[counterName] += 1; } });
}, type, buttons, counterName);

/**
 * Sets window.receivedButtonCounts to [] and registers a gamepad action that records how many buttons each call received
 */
const registerButtonCountRecorder = (type, buttons) => gf.executeScript((type, buttons) => {
    window.receivedButtonCounts = [];
    interactionManager.gamepad.on({ actions: buttons, type, callback: (receivedButtons) => { window.receivedButtonCounts.push(receivedButtons.length); } });
}, type, buttons);

describe('Gamepad press and release actions', () => {
    before(async () => {
        await gf.navigate('http://localhost:54321/tests/');
        await gf.executeScript(() => interactionManager.gamepad.enabled = true);
    });

    beforeEach(async () => {
        await gf.connectGamepad('test-gamepad');
    });

    afterEach(async () => {
        const gamepad = gf.getGamepad('test-gamepad');
        if (gamepad.pressedKeys.size) await gamepad.release([...gamepad.pressedKeys]);
        // Let the let-go be polled before removing the actions so nothing leaks into the next test
        await gf.sleep(SEVERAL_POLLS);

        await gf.executeScript(() => {
            [..._IM.gamepadFunctions].forEach(gpFunc => interactionManager.gamepad.off(gpFunc.actions));
        });
        await gf.disconnectGamepad('test-gamepad');
    });

    it('Press fires once when the buttons go down', async () => {
        await registerCounter('press', registeredGamepadButtons, 'pressCount');

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);

        await gf.retryIfFails(async () => {
            assert.equal(await gf.executeScript(() => window.pressCount), 1);
        });

        await gf.sleep(SEVERAL_POLLS);
        assert.equal(await gf.executeScript(() => window.pressCount), 1, 'press callback ran again while the buttons stayed held');
    });

    it('Press does not fire when the buttons are let go', async () => {
        await registerCounter('press', registeredGamepadButtons, 'pressCount');

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);

        await gf.retryIfFails(async () => {
            assert.equal(await gf.executeScript(() => window.pressCount), 1, 'press callback has not run while the buttons are held');
        });

        await gamepad.release(registeredGamepadButtons);
        await gf.sleep(SEVERAL_POLLS);

        assert.equal(await gf.executeScript(() => window.pressCount), 1, 'press callback ran again when the buttons were let go');
    });

    it('Release does not fire while the buttons are held', async () => {
        await registerCounter('release', registeredGamepadButtons, 'releaseCount');

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);
        await gf.sleep(SEVERAL_POLLS);

        assert.equal(await gf.executeScript(() => window.releaseCount), 0, 'release callback ran while the buttons are held');
    });

    it('Release fires once when the buttons are let go', async () => {
        await registerCounter('release', registeredGamepadButtons, 'releaseCount');

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);
        await gf.sleep(SEVERAL_POLLS);

        await gamepad.release(registeredGamepadButtons);
        await gf.sleep(SEVERAL_POLLS);

        assert.equal(await gf.executeScript(() => window.releaseCount), 1);
    });

    it('Release fires only after the last button of the combination is let go', async () => {
        await registerCounter('release', registeredGamepadButtons, 'releaseCount');

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);
        await gf.sleep(SEVERAL_POLLS);

        await gamepad.release(1);
        await gf.sleep(SEVERAL_POLLS);
        assert.equal(await gf.executeScript(() => window.releaseCount), 0, 'release callback ran before the last button was let go');

        await gamepad.release(0);
        await gf.sleep(SEVERAL_POLLS);
        assert.equal(await gf.executeScript(() => window.releaseCount), 1, 'release callback did not run once after the last button was let go');
    });

    it('Release callback receives the buttons that were held', async () => {
        await gf.executeScript((buttons) => {
            window.releaseCalls = [];
            interactionManager.gamepad.on({
                actions: buttons,
                type: 'release',
                callback: (receivedButtons) => {
                    const pad = navigator.getGamepads().find(gp => gp && gp.id === 'test-gamepad');
                    const stillHeld = buttons.some(button => pad.buttons[button].pressed);
                    window.releaseCalls.push({ stillHeld, buttonCount: receivedButtons.length });
                },
            });
        }, registeredGamepadButtons);

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);
        await gf.sleep(SEVERAL_POLLS);

        await gamepad.release(registeredGamepadButtons);

        await gf.retryIfFails(async () => {
            const releaseCalls = await gf.executeScript(() => window.releaseCalls);
            const callAfterLetGo = releaseCalls.find(call => !call.stillHeld);
            assert.strictEqual(callAfterLetGo && callAfterLetGo.buttonCount, 2, 'release callback did not receive 2 buttons after the buttons were let go');
        });
    });

    it('Two press actions matched at the same time both fire', async () => {
        await registerCounter('press', [0], 'singlePressCount');
        await registerCounter('press', [0, 1], 'comboPressCount');

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);

        await gf.retryIfFails(async () => {
            const { singlePressCount, comboPressCount } = await gf.executeScript(() => ({
                singlePressCount: window.singlePressCount,
                comboPressCount: window.comboPressCount,
            }));
            assert.strictEqual(singlePressCount, 1, `press callback for button 0 has not run (count: ${singlePressCount})`);
            assert.strictEqual(comboPressCount, 1, `press callback for buttons 0 and 1 has not run (count: ${comboPressCount})`);
        });
    });

    it('Release cannot be used with a joystick', async () => {
        const joystickActions = await gf.executeScript(() => {
            interactionManager.gamepad.on({ actions: ['left.joystick'], type: 'release', callback: () => { } });

            return _IM.gamepadFunctions
                .filter(gpFunc => gpFunc.actions.includes('left.joystick'))
                .map(gpFunc => gpFunc.type);
        });

        assert.deepStrictEqual(joystickActions, [], 'a gamepad action was registered for the left joystick');
    });

    it('Release does not fire after its action is removed while the buttons are held', async () => {
        await registerCounter('release', registeredGamepadButtons, 'releaseCount');

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);
        // Let the poll see the whole combination held
        await gf.sleep(SEVERAL_POLLS);

        await gf.executeScript((buttons) => interactionManager.gamepad.off(buttons), registeredGamepadButtons);

        await gamepad.release(registeredGamepadButtons);
        await gf.sleep(SEVERAL_POLLS);

        assert.equal(await gf.executeScript(() => window.releaseCount), 0, 'removed release callback ran when the buttons were let go');
    });

    it('Release fires when the gamepad is disabled while the buttons are held', async () => {
        await registerCounter('release', registeredGamepadButtons, 'releaseCount');

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);
        // Let the poll see the whole combination held
        await gf.sleep(SEVERAL_POLLS);

        try {
            // Disabling must fire the pending release synchronously, so read the count in the same script
            const releaseCount = await gf.executeScript(() => {
                interactionManager.gamepad.enabled = false;
                return window.releaseCount;
            });

            assert.equal(releaseCount, 1, `release callback ran ${releaseCount} times instead of once when the gamepad was disabled while the buttons were held`);
        } finally {
            // Later tests expect the gamepad to be enabled
            await gf.executeScript(() => interactionManager.gamepad.enabled = true);
        }
    });

    it('Release fires when the gamepad is disconnected while the buttons are held', async () => {
        await registerCounter('release', registeredGamepadButtons, 'releaseCount');

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);
        // Let the poll see the whole combination held
        await gf.sleep(SEVERAL_POLLS);

        await gf.disconnectGamepad('test-gamepad');

        try {
            await gf.sleep(SEVERAL_POLLS);

            const releaseCount = await gf.executeScript(() => window.releaseCount);
            assert.equal(releaseCount, 1, `release callback ran ${releaseCount} times instead of once when the gamepad was disconnected while the buttons were held`);
        } finally {
            // afterEach releases and disconnects 'test-gamepad', so it has to be connected again
            await gf.connectGamepad('test-gamepad');
        }
    });

    it('Release fires once when another release callback disables the gamepad', async () => {
        // Registered first, so its release is handled first when both buttons are let go
        await gf.executeScript(() => {
            interactionManager.gamepad.on({ actions: [0], type: 'release', callback: () => { interactionManager.gamepad.enabled = false; } });
        });
        await registerCounter('release', [1], 'releaseCount');

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);
        // Let the poll see both buttons held
        await gf.sleep(SEVERAL_POLLS);

        try {
            await gamepad.release(registeredGamepadButtons);
            await gf.sleep(SEVERAL_POLLS);

            const releaseCount = await gf.executeScript(() => window.releaseCount);
            assert.equal(releaseCount, 1, `release callback for button 1 ran ${releaseCount} times instead of once`);
        } finally {
            // Later tests expect the gamepad to be enabled
            await gf.executeScript(() => interactionManager.gamepad.enabled = true);
        }
    });

    it('Gamepad stops polling when a release callback throws while it is disabled', async () => {
        await gf.executeScript((buttons) => {
            interactionManager.gamepad.on({ actions: buttons, type: 'release', callback: () => { throw new Error('release callback error'); } });
        }, registeredGamepadButtons);
        await registerCounter('press', [2], 'pressCount');

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);
        // Let the poll see the whole combination held
        await gf.sleep(SEVERAL_POLLS);

        try {
            const disableError = await gf.executeScript(() => {
                try {
                    interactionManager.gamepad.enabled = false;
                    return null;
                } catch (error) {
                    return error.message;
                }
            });
            assert.equal(disableError, 'release callback error', 'the release callback did not run when the gamepad was disabled');

            await gamepad.hold([2]);
            await gf.sleep(SEVERAL_POLLS);

            const pressCount = await gf.executeScript(() => window.pressCount);
            assert.equal(pressCount, 0, `press callback ran ${pressCount} times after the gamepad was disabled`);
        } finally {
            // Remove the throwing callback first: re-enabling with the buttons held would arm it again
            await gf.executeScript((buttons) => {
                interactionManager.gamepad.off(buttons);
                interactionManager.gamepad.enabled = true;
            }, registeredGamepadButtons);
        }
    });

    it('Every pending release fires when one of them throws while the gamepad is disabled', async () => {
        // Registered first, so its release is handled first when the gamepad is disabled
        await gf.executeScript(() => {
            interactionManager.gamepad.on({ actions: [0], type: 'release', callback: () => { throw new Error('release callback error'); } });
        });
        await registerCounter('release', [1], 'releaseCount');

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);
        // Let the poll see both buttons held
        await gf.sleep(SEVERAL_POLLS);

        try {
            // Disabling fires the pending releases synchronously, so read the count in the same script
            const releaseCount = await gf.executeScript(() => {
                try {
                    interactionManager.gamepad.enabled = false;
                } catch (error) {
                    // The throwing release callback is expected to surface here
                }
                return window.releaseCount;
            });

            assert.equal(releaseCount, 1, `release callback for button 1 ran ${releaseCount} times instead of once`);
        } finally {
            // Remove the throwing callback first: re-enabling with the buttons held would arm it again
            await gf.executeScript(() => {
                interactionManager.gamepad.off([0]);
                interactionManager.gamepad.enabled = true;
            });
        }
    });

    it('Press fires once while the buttons are held even when its callback throws', async () => {
        await gf.executeScript(() => {
            window.pressCount = 0;
            interactionManager.gamepad.on({
                actions: [0],
                type: 'press',
                callback: () => {
                    window.pressCount += 1;
                    throw new Error('press callback error');
                },
            });
        });

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold([0]);

        await gf.retryIfFails(async () => {
            assert.equal(await gf.executeScript(() => window.pressCount), 1);
        });

        await gf.sleep(SEVERAL_POLLS);
        const pressCount = await gf.executeScript(() => window.pressCount);
        assert.equal(pressCount, 1, `press callback ran ${pressCount} times while the button stayed held`);
    });

    it('Press callback receives only the buttons of its combination', async () => {
        await registerButtonCountRecorder('press', registeredGamepadButtons);

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold([0, 1, 5]);

        await gf.retryIfFails(async () => {
            assert.deepStrictEqual(await gf.executeScript(() => window.receivedButtonCounts), [2]);
        });
    });

    it('Hold callback receives only the buttons of its combination', async () => {
        await registerButtonCountRecorder('hold', registeredGamepadButtons);

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold([0, 1, 5]);
        await gf.sleep(SEVERAL_POLLS);

        const receivedButtonCounts = await gf.executeScript(() => window.receivedButtonCounts);
        assert(receivedButtonCounts.length > 0, 'hold callback has not run');
        assert(receivedButtonCounts.every(count => count === 2), `hold callback received ${JSON.stringify(receivedButtonCounts)} buttons instead of 2`);
    });

    it('Release callback receives only the buttons of its combination', async () => {
        await registerButtonCountRecorder('release', registeredGamepadButtons);

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold([0, 1, 5]);
        // Let the poll see all three buttons held
        await gf.sleep(SEVERAL_POLLS);

        await gamepad.release([0, 1, 5]);

        await gf.retryIfFails(async () => {
            assert.deepStrictEqual(await gf.executeScript(() => window.receivedButtonCounts), [2]);
        });
    });

    it('Callback receives the buttons in the order the combination was registered', async () => {
        await gf.executeScript(() => {
            window.receivedButtonIndexes = null;
            interactionManager.gamepad.on({
                actions: [2, 0],
                type: 'press',
                callback: (buttons) => {
                    // The test gamepad keeps the same button objects, so their position on the pad tells which button each one is
                    const pad = navigator.getGamepads().find(gp => gp && gp.id === 'test-gamepad');
                    window.receivedButtonIndexes = buttons.map(button => pad.buttons.indexOf(button));
                },
            });
        });

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold([0, 2]);

        await gf.retryIfFails(async () => {
            assert.deepStrictEqual(await gf.executeScript(() => window.receivedButtonIndexes), [2, 0]);
        });
    });

    it('Joystick callbacks do not run after a button callback disables the gamepad', async () => {
        await gf.executeScript(() => {
            window.joystickCount = 0;
            window.joystickCountAtDisable = null;
            interactionManager.gamepad.on({ actions: ['left.joystick'], callback: () => { window.joystickCount += 1; } });
            interactionManager.gamepad.on({
                actions: [0],
                type: 'press',
                callback: () => {
                    window.joystickCountAtDisable = window.joystickCount;
                    interactionManager.gamepad.enabled = false;
                },
            });
        });

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.moveLeftStick(1, 1);
        // Let the joystick callback run for a few polls first
        await gf.sleep(SEVERAL_POLLS);

        try {
            await gamepad.hold([0]);
            await gf.sleep(SEVERAL_POLLS);

            const { joystickCount, joystickCountAtDisable } = await gf.executeScript(() => ({
                joystickCount: window.joystickCount,
                joystickCountAtDisable: window.joystickCountAtDisable,
            }));
            assert.notStrictEqual(joystickCountAtDisable, null, 'press callback has not run');
            assert.equal(joystickCount, joystickCountAtDisable, `joystick callback ran ${joystickCount - joystickCountAtDisable} times after the gamepad was disabled`);
        } finally {
            await gamepad.resetSticks();
            // Remove the disabling callback first: re-enabling with the button held would fire it again
            await gf.executeScript(() => {
                interactionManager.gamepad.off([0]);
                interactionManager.gamepad.enabled = true;
            });
        }
    });

    it('Press fires again when the buttons are pressed a second time', async () => {
        await registerCounter('press', registeredGamepadButtons, 'pressCount');

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);
        await gf.sleep(SEVERAL_POLLS);
        await gamepad.release(registeredGamepadButtons);
        await gf.sleep(SEVERAL_POLLS);

        await gamepad.hold(registeredGamepadButtons);

        await gf.retryIfFails(async () => {
            assert.equal(await gf.executeScript(() => window.pressCount), 2);
        });
    });

    it('Two release actions matched at the same time both fire', async () => {
        await registerCounter('release', [0], 'singleReleaseCount');
        await registerCounter('release', [0, 1], 'comboReleaseCount');

        const gamepad = gf.getGamepad('test-gamepad');
        await gamepad.hold(registeredGamepadButtons);
        // Let the poll see both buttons held
        await gf.sleep(SEVERAL_POLLS);

        await gamepad.release(registeredGamepadButtons);
        await gf.sleep(SEVERAL_POLLS);

        const counts = await gf.executeScript(() => ({
            singleReleaseCount: window.singleReleaseCount,
            comboReleaseCount: window.comboReleaseCount,
        }));
        assert.deepStrictEqual(counts, { singleReleaseCount: 1, comboReleaseCount: 1 });
    });
});
