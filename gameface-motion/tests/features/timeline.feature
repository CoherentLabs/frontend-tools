Feature: Timelines
  Timelines play clips of library animations on several elements, from motion data or built in code.

  Scenario: Should report the duration of a 3-clip timeline
    Given a timeline with three clips ending at 700 ms
    Then its duration is 700

  Scenario: Should seek a 3-clip timeline to the values at any time
    Given a timeline with three clips
    When it is seeked forwards and backwards
    Then every element shows the values for that time, including held first values

  Scenario: Should show the right values when a timeline is seeked backwards across a keyframe
    Given a timeline with a clip that has a keyframe in the middle
    When it is seeked past that keyframe and then back before it
    Then the element shows the value for the earlier time

  Scenario: Should end on the same values when played and when seeked to the end
    When a timeline is played to its end, and separately seeked to its end
    Then the elements show the same values

  Scenario: Should resolve play and unlock its elements when skipped to the end
    Given a playing timeline
    When finish() is called
    Then play resolves, the elements show the last values, and a custom trigger plays on them again

  Scenario: Should end a playing timeline that is seeked to its end
    Given a playing timeline
    When it is seeked to its end
    Then play() resolves true and its elements can animate again

  Scenario: Should not keep a finished timeline's values when a newer timeline plays on the same element
    Given timelines that have finished on an element
    When a newer timeline plays on that element
    Then the finished timelines' values are removed from it
    And only the newer timeline's values stay on it

  Scenario: Should play a paused timeline backwards from where it was paused
    Given a timeline paused at 30%
    When it is reversed
    Then it plays from 30% back to the start without a jump
    And play() resolves false, and its elements can animate again

  Scenario: Should play a timeline backwards from its end when reversed before it plays
    Given a timeline that hasn't played
    When it is reversed
    Then it plays from its end back to its start

  Scenario: Should block slots on its elements while it plays
    Given a playing timeline
    When a custom trigger is fired on one of its elements
    Then the trigger's animation doesn't play and the promise resolves false

  Scenario: Should stagger the children of the target
    Given a clip with a stagger on an element with three children
    When it is seeked partway
    Then each child is behind the one before it

  Scenario: Should hold the first frame on staggered children that have not started
    Given a staggered clip that holds before it starts
    When the timeline is seeked to before the last child starts, and back to 0
    Then each child that hasn't started shows the clip's first frame on the element

  Scenario: Should play only the trimmed range and hold the value at the cut
    Given a clip trimmed to its first 100 ms
    Then the timeline lasts 100 ms and holds the value at the cut

  Scenario: Should play a split clip as two halves, with the gap between them
    Given a clip split in two with a gap between the halves
    Then the timeline holds the value through the gap and plays the second half after it

  Scenario: Should read trim in the animation own time on a stretched clip
    Given a stretched clip with a trim start
    Then the trim is read in the animation's own time

  Scenario: Should put the clip that started most recently on top
    Given two overlapping clips on one element
    Then the one that started most recently decides the value

  Scenario: Should read "from current" when the clip starts
    Given a clip that starts from the current value
    Then it starts from the value the element shows when the clip starts

  Scenario: Should cancel only the clips of a released element
    Given a playing timeline
    When one of its elements is released
    Then that element's clips stop and the rest plays to its end

  Scenario: Should end a slot animation on a released element as interrupted
    Given a slot animation playing on an element
    When the element is released
    Then the slot resolves false

  Scenario: Should clear its inline values on stop
    When a playing timeline is stopped
    Then its elements have no inline transform or opacity

  Scenario: Should resolve play true at its end, and false when stopped or played again first
    Then play resolves true when the timeline ends
    And false when it is stopped or played again before it ends

  Scenario: Should wait for a timeline in a show slot
    Given an element whose show slot is a 300 ms timeline
    When it is shown
    Then show resolves true after the timeline ends

  Scenario: Should hide an element only after its hide timeline ends
    Given an element whose hide slot is a timeline
    When it is hidden
    Then it stays visible while the timeline plays and gets display none after it

  Scenario: Should stop the hide timeline when the element is shown again
    Given an element playing its hide timeline
    When it is shown again
    Then the hide resolves false and the show resolves true with the element visible

  Scenario: Should play a hide over the values a finished timeline left
    Given a timeline that ended with an element held at opacity 1
    When the element is hidden
    Then it fades out over the held value and ends hidden at opacity 0

  Scenario: Should hide an element right away while a timeline plays on it
    Given a playing timeline on an element with a hide slot and one without
    When both are hidden
    Then both hides resolve true and both elements have display none

  Scenario: Should start the loop again when a timeline that stopped it ends
    Given a looping element that a timeline animates
    When the timeline ends
    Then the element keeps the timeline's last value and its loop plays again

  Scenario: Should place clips added in code one after another
    Given a timeline built in code with add(), "+=" and "-=" placement
    Then the clips start where expected and toJSON() gives the matching motion data

  Scenario: Should warn about an at value it cannot read and place the clip after the previous one
    Given a timeline built in code
    When a clip is added with at "-150" or "-=abc"
    Then a warning is shown and the clip starts where the previous one ends

  Scenario: Should play a code timeline with an inline animation, which motion data cannot hold
    Given a code timeline with an inline animation
    Then it plays to its end
    And toJSON() throws an error about the inline animation

  Scenario: Should show a code timeline the same as the same timeline from motion data
    Given the same timeline built in code and in motion data
    When both are seeked to the same times
    Then the elements show the same values
