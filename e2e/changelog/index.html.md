# Changelog

> Documentation index: https://frontend-tools.coherent-labs.com/llms.txt lists every page of this documentation as Markdown; the full text is in https://frontend-tools.coherent-labs.com/llms-full.txt.

Source: https://frontend-tools.coherent-labs.com/e2e/changelog/

## 2.3.2 Latest

Fixes needed to run tests on Gameface 3.x and 4.x Players.

Change The Player now starts with a 1280x720 page and its tools panel off, on every Gameface version. The 3.x and 4.x Players used to open with their tools panel docked, and the page got whatever size the window had last time, so positions in tests changed between machines. Set the size or show the tools panel with the `player` config option.

Fix On Gameface 4.0 and newer, `keyDown`, `keyUp` and `keyPress` with a character now send the key that types it on a US keyboard, with Shift for capitals and symbols. Gameface 4.0 reads key codes as keys, so “e” arrived as numpad 5. This means a capital or symbol also has `shiftKey` set on 4.0; pass `"s"` rather than `"S"` for Ctrl+S.

## 2.3.1

Fixes needed to run tests on Gameface 4.0.0 and newer.

Fix The Player’s console output is now read while tests run. Gameface 4.0 writes more log output than earlier versions, and once the unread output filled up the Player stopped answering, so tests hung on their next command.

Fix `gf.navigate` now waits until the new page has been parsed and its scripts have run (`document.readyState` is no longer `loading`) before it resolves. Before, it could resolve while the page was still loading, on Gameface 2.3 for example.

Fix The Player now gets up to 30 seconds to open its debugger port, instead of 1 second.

## 2.3.0

Feature Introduced new drag methods for enhanced drag-and-drop testing capabilities.

The newly added methods include:

- element.dragBy - Drags an element by a relative offset from its center.
- element.dragTo - Drags an element to a target element or selector with optional offset positioning.

## 2.2.0

New **TypeScript Migration**: Converted project to TypeScript for improved safety and developer experience. API types are now globally available, allowing for automatic IDE support in .`spec.js` files without explicit imports.

## 2.1.1

Fix Calling `keyUp`, `keyDown`, or `keyPress` on `DOMElement` or `gf` objects with `count` greater than 1 now dispatches keyboard events with the `repeat` property set to `true`.

Fix `DOMElement` methods - `waitForSize` and `waitForPositionOnScreen` - now correctly handle cases where only one dimension (`width` or `height` for size, `x` or `y` for position) is specified.

## 2.1.0

Feature Introduced new methods for simulating and testing gamepad interactions.

The newly added methods include:

- gf.connectGamepad
- gf.disconnectGamepad
- gf.getGamepad
- gamepad.press
- gamepad.hold
- gamepad.release
- gamepad.disconnect
- gamepad.sequence
- gamepad.moveLeftStick
- gamepad.moveRightStick
- gamepad.resetSticks

## 2.0.0

Change Renamed `gf.moveMouse` method to `gf.mouseMove` for consistency with other mouse-related methods (breaking).

Feature Added `getParent` methods to both the `gf` object and the `DOMElement` object for retrieving the parent element of a specified element or the current DOM element, respectively.

## 1.1.1

Fix Fixed tests exit code when tests fail. Previously, the exit code was always 0, which could lead to confusion when running tests in CI/CD pipelines.

## 1.1.0

Feature Introduced new assertion methods for the `DOMElement` object, leveraging `gf.retryIfFails` to ensure reliable validation of element states.

The newly added methods include:

- element.waitForAttributes
- element.waitForClasses
- element.waitForPositionOnScreen
- element.waitForSize
- element.waitForStyles
- element.waitForText
- element.waitForValue
- element.waitForVisibility
- element.waitForVisibilityInScrollableArea

Feature Added the gf.scrollTo method to scroll the page to a specific position.

Feature Added the gf.scrollToTop method to scroll the page to the top.

Feature Added the gf.scrollToBottom method to scroll the page to the bottom.

## 1.0.2

Fix Fixed the `element.scrollIntoView` method to correctly identify the nearest scrollable container when none is explicitly provided through the arguments.

## 1.0.1

Fix Resolved a random error where the WebSocket failed to locate an element with a specific ID while the tests are running.

Fix Resolved an issue where the player would unexpectedly stop when `gf` methods were used without providing a required element selector.

Fix Fixed the missing `core\commands\setup-mocha.js` file error when executing the `npx gameface-e2e`.

## 1.0.0

New Official release of the Gameface E2E testing framework.

New Added public documentation for the framework.

## 0.0.4

New Introduced support for testing data bindings in the UI.

New Added additional examples of how to test data bindings in the UI.

Feature Added methods to test data bindings by creating and updating models.

Feature Added methods to test data bindings by triggering and listening to engine events.

## 0.0.3

New Introduced support for UI interactions.

New Added additional examples for keyboard and mouse interactions.

Feature Enabled support for keyboard and mouse interactions.

Feature Added methods for scrolling elements into view within scrollable containers.

Feature Enabled support for spawning multiple test processes.

Feature Added runtime script execution support via the `gf.executeScript` method.

## 0.0.2

New Added more test examples in the `examples` folder of the `gameface-e2e` npm package.

New Introduced the `gf` object and `DOMElement` object for UI interactions. The `gf` object provides global utilities, while the `DOMElement` object represents specific DOM elements for interaction.

Feature Added methods to access UI elements.

Feature Added methods to validate UI elements.

Feature Introduced navigation to specific URLs via `gf.navigate(url)`.

## 0.0.1

Initial release of the e2e testing framework.

New Enabled the framework to spawn the Gameface player and execute tests.

New Added configuration file support, allowing users to specify the path to `Player.exe` and test files.
