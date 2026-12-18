Feature: JSON output and skipping npm install
  With --json the CLI never prompts and prints exactly one JSON object on stdout,
  so scripts and tools can run it headless. With --no-install it lists the npm
  packages a component needs instead of running npm.

  Scenario: add --json prints a single JSON object and nothing else
    Given a Solid project with no components
    When "gameface-cli add Dropdown --json" is run
    Then stdout parses as one JSON object with "ok" true
    And the exit code is 0

  Scenario: add --json lists the component and its dependencies as installed
    Given a Solid project with no components
    When "gameface-cli add Dropdown --json" is run
    Then "installed" lists Dropdown and Scroll, each with its id, name and version
    And the libs Dropdown needs (BaseComponent, types, utils) are written but not listed, as they carry no version
    And Dropdown's action is "add", because it was not in the project before

  Scenario: add --json lists every written file with its registry hash
    Given a Solid project with no components
    When "gameface-cli add Dropdown --json" is run
    Then "files" lists each file that was written, with the hash the registry gives for it

  Scenario: add --json reports a component that is already current as skipped
    Given Dropdown and its dependencies are installed at the latest version
    When "gameface-cli add Dropdown --json" is run
    Then "skipped" lists Dropdown with reason "up-to-date"
    And "installed" is empty

  Scenario: add --json reports an unknown name as failed and installs the rest
    Given a Solid project with no components
    When "gameface-cli add Foo Dropdown --json" is run
    Then "failed" lists Foo with reason "unknown"
    And "installed" includes Dropdown
    And the exit code is 1

  Scenario: add --json updates an outdated component without prompting
    Given Dropdown is installed at an older version
    When "gameface-cli add Dropdown --json" is run with no input available
    Then "installed" lists Dropdown at the latest version
    And its action is "update", because an older version was replaced

  Scenario: update --json updates outdated components and skips current ones
    Given Dropdown is installed at an older version and Scroll at the latest
    When "gameface-cli update --json" is run
    Then "installed" lists Dropdown at the latest version
    And its action is "update", because an older version was replaced
    And "skipped" lists Scroll with reason "up-to-date"

  Scenario: update --json adds a named component that is not installed
    Given a Solid project with no components
    When "gameface-cli update Icon --json" is run with no input available
    Then "installed" lists Icon at the latest version
    And its action is "add", because it was not in the project before


  Scenario: update --json keeps local edits when an older CLI recorded a lib
    Given an older CLI recorded the lib ImageShared, and every component is current
    And Navigation.tsx, which ImageShared depends on, was edited
    When "gameface-cli update --json" is run
    Then no files are written
    And Navigation.tsx keeps its edits

  Scenario: status --json lists installed and latest versions
    Given Dropdown is installed at 1.0.0 and the registry has 1.1.0
    When "gameface-cli status --json" is run
    Then "components" has Dropdown with "installed" "1.0.0" and "latest" "1.1.0"

  Scenario: status --json lists every component available to add
    Given a registry with more components than "status" shows without --json
    When "gameface-cli status --json" is run
    Then "available" lists all of them, not a capped list

  Scenario: track --json records detected components without prompting
    Given Icon's files match the registry and Scroll's files differ, and neither is recorded
    When "gameface-cli track --json" is run with no input available
    Then "recorded" lists Icon at its registry version with "matches" true
    And Scroll at "0.0.0" with "matches" false
    And package.json records both

  Scenario: --json reports an unreachable registry as a JSON error
    Given the registry cannot be reached
    When "gameface-cli add Dropdown --json" is run
    Then stdout is a JSON object with "ok" false and error code "registry-unavailable"
    And the exit code is 1
    And the project is unchanged

  Scenario: --json reports a folder without package.json as a JSON error
    Given a folder with no package.json above it
    When "gameface-cli status --json" is run
    Then the error code is "no-project"

  Scenario: --json reports a project without SolidJS as a JSON error
    Given a package.json without solid-js
    When "gameface-cli add Dropdown --json" is run
    Then the error code is "not-solid"

  Scenario: --json reports an unknown command as a JSON error
    When "gameface-cli install Dropdown --json" is run
    Then the error code is "invalid-input"
    And stdout has no help text

  Scenario: --json reports an unknown flag as a JSON error
    When "gameface-cli add Dropdown --json --test" is run
    Then the error code is "invalid-input"

  Scenario: --json reports a failed file download as a JSON error
    Given the registry loads but a component file returns 500
    When "gameface-cli add Dropdown --json" is run
    Then the error code is "fetch-failed"
    And the exit code is 1

  Scenario: --json reports a failed file write as a JSON error
    Given a folder exists where a component file should be written
    When "gameface-cli add Dropdown --json" is run
    Then the error code is "write-failed"
    And the exit code is 1


  Scenario: track --json reports a failed package.json write as a JSON error
    Given a project with an untracked component and a read-only package.json
    When "gameface-cli track --json" is run
    Then the error code is "write-failed"
    And the exit code is 1

  Scenario: --no-install lists missing npm packages instead of installing them
    Given Dropdown needs an npm package the project does not have
    When "gameface-cli add Dropdown --no-install --json" is run
    Then "npm.needed" lists that package
    And "npm.installed" is empty
    And package.json dependencies are unchanged

  Scenario: --no-install without --json shows the install command
    Given Dropdown needs an npm package the project does not have
    When "gameface-cli add Dropdown --no-install" is run
    Then the output contains "npm i" followed by that package



  Scenario: add --no-install --json still lists npm packages that were never installed
    Given Dropdown was added with --no-install and its npm package is still missing
    When "gameface-cli add Dropdown --no-install --json" is run again
    Then "npm.needed" lists that package
    And no files are written

  Scenario: update --no-install --json lists missing npm packages of current components
    Given Dropdown is installed at the latest version and its npm package is missing
    When "gameface-cli update --no-install --json" is run
    Then "npm.needed" lists that package
    And no files are written

  Scenario: --no-install does not list npm packages found in devDependencies
    Given a project with solid-js only in devDependencies
    When "gameface-cli add Dropdown --no-install --json" is run
    Then "npm.needed" does not include solid-js
