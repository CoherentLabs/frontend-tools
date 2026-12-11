Feature: Gamepad press and release actions

  Scenario: Press fires once when the buttons go down
    Given a press action for buttons 0 and 1
    When buttons 0 and 1 are held
    Then the press callback has run once
    And it has not run again while the buttons stay held

  Scenario: Press does not fire when the buttons are let go
    Given a press action for buttons 0 and 1
    And buttons 0 and 1 are held until the press callback has run
    When buttons 0 and 1 are let go
    Then the press callback has still run only once

  Scenario: Release does not fire while the buttons are held
    Given a release action for buttons 0 and 1
    When buttons 0 and 1 are held
    Then the release callback has not run

  Scenario: Release fires once when the buttons are let go
    Given a release action for buttons 0 and 1
    And buttons 0 and 1 are held
    When buttons 0 and 1 are let go
    Then the release callback has run once

  Scenario: Release fires only after the last button of the combination is let go
    Given a release action for buttons 0 and 1
    And buttons 0 and 1 are held
    When button 1 is let go
    Then the release callback has not run
    When button 0 is let go
    Then the release callback has run once

  Scenario: Release callback receives the buttons that were held
    Given a release action for buttons 0 and 1
    And buttons 0 and 1 are held
    When buttons 0 and 1 are let go
    Then the release callback receives 2 buttons

  @COH-21525
  Scenario: Two press actions matched at the same time both fire
    Given a press action for button 0
    And a press action for buttons 0 and 1
    When buttons 0 and 1 are held
    Then both press callbacks have run

  Scenario: Release cannot be used with a joystick
    When a release action is registered for the left joystick
    Then no gamepad action is registered

  Scenario: Release does not fire after its action is removed while the buttons are held
    Given a release action for buttons 0 and 1
    And buttons 0 and 1 are held
    When the action is removed
    And buttons 0 and 1 are let go
    Then the release callback has not run

  Scenario: Release fires when the gamepad is disabled while the buttons are held
    Given a release action for buttons 0 and 1
    And buttons 0 and 1 are held
    When the gamepad is disabled
    Then the release callback has run once

  Scenario: Release fires when the gamepad is disconnected while the buttons are held
    Given a release action for buttons 0 and 1
    And buttons 0 and 1 are held
    When the gamepad is disconnected
    Then the release callback has run once

  Scenario: Release fires once when another release callback disables the gamepad
    Given a release action for button 0 whose callback disables the gamepad
    And a release action for button 1
    And buttons 0 and 1 are held
    When buttons 0 and 1 are let go
    Then the release callback for button 1 has run once

  Scenario: Gamepad stops polling when a release callback throws while it is disabled
    Given a release action for buttons 0 and 1 whose callback throws
    And a press action for button 2
    And buttons 0 and 1 are held
    When the gamepad is disabled
    And button 2 is held
    Then the press callback has not run

  Scenario: Every pending release fires when one of them throws while the gamepad is disabled
    Given a release action for button 0 whose callback throws
    And a release action for button 1
    And buttons 0 and 1 are held
    When the gamepad is disabled
    Then the release callback for button 1 has run once

  Scenario: Press fires once while the buttons are held even when its callback throws
    Given a press action for button 0 whose callback throws
    When button 0 is held
    Then the press callback has run once
    And it has not run again while the button stays held

  Scenario: Press callback receives only the buttons of its combination
    Given a press action for buttons 0 and 1
    When buttons 0, 1 and 5 are held
    Then the press callback receives 2 buttons

  Scenario: Hold callback receives only the buttons of its combination
    Given a hold action for buttons 0 and 1
    When buttons 0, 1 and 5 are held
    Then the hold callback receives 2 buttons

  Scenario: Release callback receives only the buttons of its combination
    Given a release action for buttons 0 and 1
    And buttons 0, 1 and 5 are held
    When buttons 0, 1 and 5 are let go
    Then the release callback receives 2 buttons

  Scenario: Callback receives the buttons in the order the combination was registered
    Given a press action for buttons 2 and 0
    When buttons 0 and 2 are held
    Then the press callback receives button 2 first and button 0 second

  Scenario: Joystick callbacks do not run after a button callback disables the gamepad
    Given a press action for button 0 whose callback disables the gamepad
    And a left joystick action
    And the left joystick is moved
    When button 0 is held
    Then the joystick callback has not run after the gamepad was disabled

  Scenario: Press fires again when the buttons are pressed a second time
    Given a press action for buttons 0 and 1
    And buttons 0 and 1 were held and let go
    When buttons 0 and 1 are held again
    Then the press callback has run twice

  Scenario: Two release actions matched at the same time both fire
    Given a release action for button 0
    And a release action for buttons 0 and 1
    And buttons 0 and 1 are held
    When buttons 0 and 1 are let go
    Then both release callbacks have run once
