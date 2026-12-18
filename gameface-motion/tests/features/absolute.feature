Feature: Absolute tracks
  Absolute rotate and scale end at the given value, whatever the element's base.

  Scenario: Should end an absolute rotate at the given angle on an element with a rotated base
    Given an element with a 12deg base rotation
    When an absolute rotate to 0deg plays on it
    Then the element is drawn straight

  Scenario: Should start an absolute rotate from the angle the element shows
    Given an element with a 12deg base rotation
    When an absolute rotate to 0deg is seeked halfway
    Then the element shows 6deg

  Scenario: Should read relative: false on the first keyframe as an absolute track
    Given a track whose first keyframe has relative: false
    When it plays on an element with a rotated base
    Then the element is drawn straight

  Scenario: Should end an absolute scale at the given value on an element with a scaled base
    Given an element with a 0.8 base scale
    When an absolute scale to 1 plays on it
    Then the element is drawn at its normal size

  Scenario: Should play an absolute rotate as relative on a skewed element, with a warning
    Given an element with a skewed base
    When an absolute rotate plays on it
    Then it plays as a relative rotate and a warning is logged
