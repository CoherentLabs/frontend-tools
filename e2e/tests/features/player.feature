@COH-23862
Feature: Running tests in the Gameface Player

  Scenario: A page that writes a lot of log output keeps answering
    Given a page that makes the Player write about 300 KB of log output
    When the test navigates to it and runs a script
    Then the script returns its result

  Scenario: navigate resolves once the page has been parsed and its scripts have run
    Given a page whose stylesheet takes the Player a while to parse, followed by a script
    When the test navigates to it
    Then the script has already run when navigate resolves
