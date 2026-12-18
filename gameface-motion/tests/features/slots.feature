Feature: Slots, triggers and states
  An element's show, hide, loop and custom slots play library animations, and
  state groups tween between the values of two states.

  Scenario: Should resolve play when the animation ends, on its last values
    Given an element and the library animation "slide-up" (300 ms, y 20px to 0, opacity 0 to 1)
    When "slide-up" is played on it
    Then the promise resolves after at least 250 ms
    And the element is at y 0 with opacity 1

  Scenario: Should apply a slot entry duration override
    Given the 300 ms animation "slide-up"
    When it is played with a duration override of 100 ms
    Then it ends in under 250 ms

  Scenario: Should start "from: current" at the value the element shows
    Given an element held at opacity 0.5 halfway through "slide-up"
    When "fade-out", which starts from the current value, is played on it
    Then its first frame is opacity 0.5

  Scenario: Should reverse a running hide when the element is shown again
    Given a shown element whose hide animation is playing
    When the element is shown again
    Then the hide resolves false and the element is not hidden
    And the show resolves true with the element at opacity 1

  Scenario: Should finish the show when it is shown again after a hide that interrupted it
    Given an element hidden 100 ms into its show animation
    When it is shown again 50 ms later
    Then the first show and the hide resolve false
    And the new show resolves true with the element at opacity 1 and y 0

  Scenario: Should come back without a jump when shown, hidden and shown again during a hide
    Given an element hidden during its show, shown again, and hidden again before that show finished
    When it is shown once more
    Then its opacity never changes by 0.2 or more in one frame
    And it ends at opacity 1

  Scenario: Should reverse every animation of the hide when the element is shown again
    Given an element whose hide slot fades it out and moves it down
    When it is shown again while hiding
    Then the hide resolves false and the show resolves true
    And the element is back at opacity 1 and y 0

  Scenario: Should come back without a jump after five show and hide switches
    Given an element switched between shown and hidden four times, each switch before the last one finished
    When it is shown once more
    Then its opacity never changes by 0.2 or more in one frame
    And it ends at opacity 1

  Scenario: Should not replay a finished show when it is shown again during a hide
    Given an element whose show slot has a short and a long animation
    When it is shown, hidden and shown again a second time
    Then the long animation does not move the element again

  Scenario: Should finish a delayed show animation from where a hide cut it
    Given an element whose show slot has an animation with a delay
    When it is hidden while that animation plays, and shown again
    Then the animation goes on from where it was, without a jump

  Scenario: Should resolve false when a reversed hide returns to its start
    Given a hide animation playing on a shown element
    When it is reversed before it ends
    Then hide resolves false and the element stays shown
    And its onEnd listeners are not called

  Scenario: Should resolve false when a reversed animate() returns to its start
    Given an animate() call moving an element
    When its handle is reversed before it ends
    Then it resolves false with the element back where it started

  Scenario: Should do nothing and resolve false when used after destroy()
    Given a motion instance, and timelines taken from it before it is destroyed
    When it is destroyed, then played, shown, hidden, triggered, and its timelines played
    Then every call resolves false
    And no element gets any styles
    And it warns once that the instance was destroyed

  Scenario: Should take the unit from a later keyframe when 'current' starts on an idle element
    Given an element that nothing animates
    When it plays x from 'current' to '100%'
    Then it moves by its own width, without a warning

  Scenario: Should not call onEnd listeners when a preview is seeked to its end
    Given an onEnd listener for an animation
    When a preview of that animation is seeked to its end
    Then the listener is not called

  Scenario: Should show the right values when a preview is seeked backwards across a keyframe
    Given an animation with a keyframe in the middle
    When a preview of it is seeked past that keyframe and then back before it
    Then the element shows the value for the earlier time

  Scenario: Should ease a loop back to its base when a hide stops it
    Given an element whose loop has moved it away from its base
    When it is hidden
    Then the loop's properties ease back to their base values
    And the loop leaves no values on the element

  Scenario: Should hide the element after its hide animation
    Given a shown element
    When it is hidden
    Then the promise resolves true, the element has display none and opacity 0

  Scenario: Should play a custom trigger
    Given an element with a custom trigger "onDamage"
    When the trigger is fired
    Then the animation plays to its end and the promise resolves true

  Scenario: Should tween a state change and clear the inline values at the end
    Given a state group with values for two states
    When it transitions between them
    Then the element has an inline opacity between the two values while it tweens
    And no inline opacity or transform once it ends
