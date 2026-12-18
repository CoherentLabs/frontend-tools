Feature: Component record in new projects

  @manual
  Scenario: a new project records each component with its release
    When a project is created with create-gameface-app
    Then package.json records every component with its version and the registry's release
