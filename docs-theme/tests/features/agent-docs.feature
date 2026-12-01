Feature: Agent docs export
  On `astro build`, the docs theme turns each page into Markdown for AI agents
  (index.html.md, llms-full.txt) and adds discovery links and structured data.

  @manual
  Scenario: Code samples are exported unchanged
    Given a page with a C++ code sample containing the lambda "[](int a, int b) { return a + b; }" and a line "---"
    When the docs are built
    Then the page's index.html.md contains the code sample exactly as written

  @manual
  Scenario: A sub-path site's homepage is described as a website
    Given a docs site built under the base "/cpp-gameface" without a trailing slash
    When the homepage is rendered
    Then its structured data is a "WebSite", not a "TechArticle"

  @manual
  Scenario: A table column with a single value is kept
    Given a 20-row table whose "Notes" column is empty except for "Not supported on PS5"
    When the page is exported
    Then the table keeps the "Notes" column with "Not supported on PS5"

  @manual
  Scenario: A section that is a short plain list is kept
    Given a page with a "Supported platforms" section listing ten platform names
    When the page is split into sections for llms-full.txt
    Then the "Supported platforms" section is in llms-full.txt

  @manual
  Scenario: Pages without an AI catalog don't link to one
    Given a docs site without "site" in its Astro config
    When a page is rendered, in a build or in dev
    Then the page has no "ai-catalog" link

  @manual
  Scenario: Nested tabs are exported once, under their own labels
    Given outer tabs "Outer A" and "Outer B", and inner tabs "In 1" and "In 2" inside "Outer A"
    When the page is exported
    Then each tab's text appears once, under its own tab label

  @manual
  Scenario: Long prose containing " | " is not split as a table
    Given a paragraph longer than one chunk that contains "FLAG_A | FLAG_B"
    When it is chunked for llms-full.txt
    Then no chunk repeats the paragraph's first line as a table header

  @manual
  Scenario: A section made of a card grid is left out of llms-full.txt
    Given a page section that is only a grid of cards, each with a title, text and a button
    When the page is split into sections for llms-full.txt
    Then that section is not in llms-full.txt
