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
