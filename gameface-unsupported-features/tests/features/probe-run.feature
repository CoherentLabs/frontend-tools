@COH-23862
Feature: Probing what a Gameface version supports

  @manual
  Scenario: A probe run writes CSS, JS and HTML results for Gameface 2.3, 3.2 and 4.0
    Given GAMEFACE_PATH points at the Player of Gameface 2.3.0, 3.2.0, 4.0.0 or 4.0.1
    When the probe runs
    Then every stage passes
    And results/css, results/js and results/html list entries for that version

  @manual
  Scenario: A probe stage that fails leaves the last complete results as they were
    Given a probe stage fails, for example a probe page times out
    When the probe run ends
    Then the run fails and names the failed stages
    And results/css, js, html, selectors, functions and meta.json are unchanged

  @manual
  Scenario: Results from another Gameface version are not mixed in
    Given the selector or function results on disk come from another Gameface version
    When the main probe reads them
    Then the run fails and names both versions
