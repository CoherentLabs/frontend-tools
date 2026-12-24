Feature: Write layer
  Animated values are written through the CSS Typed OM and drawn by Gameface.

  Scenario: Should write the transform through the Typed OM, with the base between the animated parts
    Given an element with a base rotation
    When an animation moves it
    Then its inline transform is a CSSTransformValue of translate, base rotate, animated rotate and scale

  Scenario: Should write scale in place
    When an animation scales an element
    Then the last transform component is the scale

  Scenario: Should write opacity as a unit value
    When an animation sets opacity to 0.5
    Then the element's inline opacity is 0.5

  Scenario: Should write the right translate after a first write at (0, 0)
    Given an element whose first written translate was (0, 0)
    When it is moved
    Then the inline translate has the new value

  Scenario: Should move the rendered element
    When an animation moves an element by 20px
    Then its bounding box moves by 20px

  Scenario: Should write a skewed base as a CSSMatrixComponent
    Given an element with a skewed base
    Then its inline transform holds a CSSMatrixComponent

  Scenario: Should draw a matrix base the same as the equivalent transform string
    Given a skewed matrix base written through the Typed OM
    Then the element is drawn the same as with the matrix as a transform string

  Scenario: Should draw the translate it animates, starting at zero and away from zero
    When one element moves away from x 0 and another moves back to y 0
    Then both are drawn where the animation puts them, midway and at the end

  Scenario: Should draw every element of a group where its shared animation puts it
    When one animation plays on several elements
    Then every element is drawn at the same place midway and at the end

  Scenario: Should move every element of a group by a percentage of its own width
    When one animation moves several elements by a percentage
    Then each element moves by that percentage of its own width

  Scenario: Should draw every element of a group back at the start on the frame a replay starts
    Given one animation playing on several elements
    When it is played again before it ends
    Then every element is drawn back near the start on that frame and ends at the last value

  Scenario: Should compose on its own a group element that has a base or another animation
    Given a group where one element has a base and another runs a second animation
    When one animation plays on the group
    Then each element's transform includes its own base and animations

  Scenario: Should remove the inline values on clearMotion
    When clearMotion is called
    Then the elements have no inline transform or opacity
