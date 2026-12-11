Feature: Components record their release, and edits are visible
  Each component records its version and the Gameface UI release it came from,
  so its files can be compared with what that release shipped. A component is
  edited when its files differ from its recorded release; outdated is not edited.
  update still overwrites, but asks first in a terminal and says what it overwrote.

  Rule: Every written component records its release

    Scenario: add records the release each component came from
      Given a Solid project with no components
      When "gameface-cli add Dropdown" is run
      Then package.json records Dropdown with its version and the registry's release
      And Scroll, added as a dependency, is recorded the same way

    Scenario: update replaces an outdated component that was not edited, without asking
      Given Dropdown is installed from an older release and its files match that release
      When "gameface-cli update" is run in a terminal
      Then Dropdown is updated to the latest version with no question
      And package.json records the latest release for Dropdown

  Rule: update asks before overwriting edits, and says when it did

    @manual
    Scenario: update asks once, before overwriting edits
      Given these installed components, all outdated:
        | component | state                                      |
        | Button    | not edited                                 |
        | Dropdown  | not edited, its dependency Scroll edited   |
        | Image     | recorded as plain "1.0.0", with no release |
      When "gameface-cli update" is run in a terminal
      Then Button is updated without a question
      And one question lists "Dropdown (edits in Scroll)" and "Image (edits can't be checked)", none picked
      And picking only Dropdown updates Dropdown and Scroll, and skips Image as "declined"

    @manual
    Scenario: add asks before overwriting an edited component
      Given Dropdown is installed from an older release and one of its files was edited
      When "gameface-cli add Dropdown" is run in a terminal
      Then it asks "Dropdown is installed at v1.0.0 and has local edits. Update to v1.1.0 and overwrite them?" with No as the default

    @manual
    Scenario: add asks before updating a component whose edits can't be checked
      Given Dropdown is recorded as plain "1.0.0", with no release
      When "gameface-cli add Dropdown" is run in a terminal
      Then it asks "Dropdown is installed at v1.0.0, and its edits can't be checked. Update to v1.1.0?" with No as the default

    Scenario Outline: --yes and --hard overwrite edits and say so
      Given Dropdown is installed from an older release, and a Dropdown file and a Scroll file were edited
      When "<command>" is run
      Then the output shows "Overwrote local edits in Dropdown, Scroll."
      And the edited files now match the latest registry

      Examples:
        | command                         |
        | gameface-cli update --yes       |
        | gameface-cli add Dropdown --yes |
        | gameface-cli update --hard      |

    Scenario: update --json marks the components whose edits it overwrote
      Given Dropdown is installed from an older release, and a Dropdown file was edited
      And Image is installed from an older release, not edited
      When "gameface-cli update --json" is run
      Then Dropdown's "installed" entry has "editsOverwritten" true
      And Image's "installed" entry has no "editsOverwritten"

  Rule: status shows which components are edited

    Scenario: status --json shows the release and edit state of each component
      Given these installed components:
        | component | recorded                       | files                            |
        | Dropdown  | an older release               | one file edited                  |
        | Image     | the latest release             | as that release shipped them     |
        | Scroll    | plain "1.0.3", with no release | as the latest release ships them |
        | Button    | plain "0.0.0", with no release | anything                         |
      When "gameface-cli status --json" is run
      Then the rows have:
        | component | release            | edited |
        | Dropdown  | the older release  | true   |
        | Image     | the latest release | false  |
        | Scroll    | null               | null   |
        | Button    | null               | true   |

    Scenario: status marks edited components and ones whose edits can't be checked
      Given Dropdown is outdated and has an edited file
      And Scroll is up to date and recorded as plain "1.0.3"
      When "gameface-cli status" is run
      Then Dropdown's row ends with "· edited"
      And Scroll's row ends with "· edits can't be checked"

    Scenario: status suggests track for components recorded without their release
      Given Scroll is recorded as plain "1.0.3" and Button as plain "0.0.0"
      When "gameface-cli status" is run
      Then the output says "1 component was recorded without its release" and suggests "gameface-cli track"

  Rule: track records each component at the release its files match

    Scenario Outline: track records an unrecorded component by the release it matches
      Given Scroll is not recorded and its files <match>
      When "gameface-cli track --json" is run
      Then package.json records Scroll as <recorded>

      Examples:
        | match                                  | recorded                                       |
        | match the latest release               | its latest version and the latest release      |
        | match an older release, not the latest | that release's Scroll version and that release |
        | match no release                       | plain "0.0.0", with no release                 |

    Scenario: track records a plain-version entry again, at the release its files match
      Given Scroll is recorded as plain "1.0.2" and its files match an older release
      When "gameface-cli track --json" is run
      Then package.json records Scroll as that release's Scroll version and that release

    @manual
    Scenario: track's "Record and update now" overwrites without asking again
      Given Scroll's files match no release and it is not recorded
      When "gameface-cli track" is run in a terminal and "Record and update now" is chosen
      Then Scroll's files match the latest registry, with no question about edits
      And package.json records Scroll with its version and the registry's release

  Rule: A component removed from Gameface UI is left alone, not failed

    Scenario: update skips a component removed from Gameface UI
      Given package.json records ImageBase, which the latest release no longer has
      When "gameface-cli update --json" is run
      Then ImageBase is under "skipped" with reason "deprecated"
      And nothing is under "failed", and the exit code is 0

    Scenario: status shows a component removed from Gameface UI
      Given package.json records ImageBase, which the latest release no longer has
      When "gameface-cli status" is run
      Then ImageBase's row ends with "(deprecated)"
      And with --json, "deprecated" lists ImageBase
