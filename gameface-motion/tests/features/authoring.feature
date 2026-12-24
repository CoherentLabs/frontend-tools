Feature: Authoring animations in code
  Animations written with defineLibrary, the shorthand, inline in play, with animate(),
  without motion data, or as data-motion-* attributes in the markup.

  Scenario: Should expand the shorthand into full keyframes
    Given a library written with the shorthand: value lists, "current" starts, per-keyframe easing and absolute tracks
    When it goes through defineLibrary
    Then every track is a full keyframe list with schemaVersion 1

  Scenario: Should warn about an unknown property and a value that is not a length
    Given an animation with the property "opactiy" and the value "20 px"
    When it goes through defineLibrary
    Then there is a warning naming "opactiy" and one naming "20 px"

  Scenario: Should warn about a library animation without a duration
    Given a library animation with no duration
    When the library is used
    Then a warning names the animation
    And a library built with defineLibrary is not warned about twice

  Scenario: Should play data without a schemaVersion and warn about one it cannot read
    Given a library and motion data written without a schemaVersion
    When they are used
    Then they play without a warning
    And a library or motion data with a schemaVersion other than 1 is warned about once

  Scenario: Should play an inline animation written with the shorthand
    When play gets an inline animation moving x from 0 to 30px
    Then it resolves true with the element at x 30

  Scenario: Should play animations without motion data
    Given a motion instance created with a library and no motion data
    When an animation is played on an element
    Then it resolves true with the element at its last value

  Scenario: Should resolve animate() when it ends, on its last values
    When animate() moves an element's x from 0 to 25px
    Then it resolves true with the element at x 25

  Scenario: Should take animate() as one object
    When animate() gets the tracks and options in one object
    Then it resolves true with the element at the last value

  Scenario: Should clear what animate() wrote when it is stopped
    Given a running animate()
    When it is stopped
    Then it resolves false and the element has no inline value left

  Scenario: Should start each target of a staggered animate() later than the one before
    When animate() runs on three elements with a 100 ms stagger
    Then halfway through, the first element is ahead of the second and the second is not behind the third
    And all three end at x 30

  Scenario: Should keep the staggered targets that have not started on their first value
    When animate() runs 10px to 30px to 10px on three elements with a 200 ms stagger
    Then while the first one moves, the last one is still at 10px

  Scenario: Should keep staggered loops in step
    Given a looping animation staggered over several elements
    When it has looped a few times
    Then every element loops with the animation's duration

  Scenario: Should write the first value of every keyframed target before the first frame
    When animate() runs 10px to 30px to 10px on three elements with a stagger
    Then the first write puts every element at 10px

  Scenario: Should take the unit from the first keyframe that has one
    When animate() moves an element's x from 0 to '50%'
    Then it resolves true with the element at x 50%

  Scenario: Should play slots written in the markup
    Given an element with data-motion-show and data-motion-hide attributes
    When it is shown and then hidden
    Then the show ends at y 0 and opacity 1, and the hide ends with display none
