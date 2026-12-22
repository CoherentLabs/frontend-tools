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

  @COH-23863
  Scenario: The page is 1280x720 on every Gameface version
    Given a Gameface Player whose tools panel and saved window size would shrink the page
    When the tests start the Player
    Then the page is 1280 by 720

  @COH-23863
  Scenario: Each typed character reaches the page as that character
    Given a page that records the key of each keydown
    When the test presses "e", "E", "5" and "."
    Then the page records "eE5."

  @COH-23863 @manual
  Scenario: A suite sets the Player's page size in its config
    Given a config whose player option sets the page to 1024 by 600
    When the tests start the Player
    Then the page is 1024 by 600
