# josh-r-foster.github.io

Personal website for Joshua Foster. Built with [Jekyll](https://jekyllrb.com)
and hosted via GitHub Pages. The design ("Lab notebook") uses the Ivey palette,
Public Sans and JetBrains Mono; all site styles live in `css/site.css`. Reveal.js slide decks for courses and talks live alongside the
Jekyll site as static HTML.

## Local development

Install dependencies once:

```bash
bundle install
```

Run the site locally:

```bash
bundle exec jekyll serve --livereload
```

Then open <http://localhost:4000>. Slide decks are served from the same host,
e.g. <http://localhost:4000/courses/bus-259/lectures/0-syllabus.html>.

To preview drafts in `_drafts/`:

```bash
bundle exec jekyll serve --drafts
```

## Authoring

- **Papers** — add an entry to `_data/papers.yml`, newest first. Both the home
  and Research pages list the working papers. The home page shows the five
  most recent publications. A paper can
  also have its own page as a post: `_posts/YYYY-MM-DD-title.md` (or
  `rake post['title']`); set the entry's `page:` to the post's URL.
- **Interactive figure** — `js/indifference-figure.js`, loaded on pages whose
  front matter sets `figure: true`; it reads
  `research/ai-preferences/data/indifference_grid.json`.
- **You vs. Llama** — `js/risk-quiz.js`, loaded with `quiz: true` (it also needs
  `figure: true`). The model estimates at the top of the file come from Tables 4
  and 12 of the paper, so update them if the paper's estimates change.
- **Matching pennies game** — `js/pennies-game.js`, loaded with `pennies: true`.
  The model shares in it come from Table E.1 and Section 3 of the paper.
- **Set the reserve** — `js/reserve-game.js`, loaded with `reserve: true`. It reads
  `research/reserve-prices/data/listings.json`. For each car, `psi` and `xi` are
  the paper's fitted tail, `value` is its benchmark seller value and `range` is
  where the bids inform the fit. The reserve is `(value + psi) / (1 - xi)`. Update
  the file if the paper's estimates change.
- **Plan the year** — `js/fundraiser-plan.js`, loaded with `plan: true`. The mean and
  standard deviation of revenue for each format, at the top of the file, are the
  points in Figure 6b of the paper, rounded to $1.
- **Classroom games** — a standalone app in `games/`, with its API in `_games/`. See
  [`_games/README.md`](_games/README.md).
- **Play links** — set `play:` on a paper in `_data/papers.yml` to link its
  interactive from the paper lists.
- **Drafts** — `_drafts/title.md` (or `rake draft['title']`)
- **Portfolio entries** — `_portfolio/*.md`
- **Slide decks** — copy an existing deck under `courses/<course>/lectures/`
  and edit. Decks load reveal.js and its plugins from `/dist` and `/plugin`,
  which are committed as static assets.

## Layout

```
_config.yml         Jekyll site config
_drafts/            Unpublished posts
_portfolio/         Portfolio collection
_posts/             Published blog posts
_data/papers.yml    Papers listed on the home and Research pages
_includes/          Shared HTML partials (head, header, footer, paper row)
_layouts/           Jekyll layouts (default, post = paper, course, page, about, cv)
css/site.css        All site styles
js/                 Site scripts (the indifference figure, You vs. Llama, matching pennies, Set the reserve and Plan the year)
images/             Site and slide-deck images
courses/            Course landing pages and slide decks
  bus-259/lectures/
  bus-4654/lectures/
  mba-9483/lectures/
  research/         Research talk decks
  tools/            Classroom contribution-tracker apps
dist/               Reveal.js prebuilt runtime (used by slide decks)
plugin/             Reveal.js prebuilt plugins (used by slide decks)
```

## Updating reveal.js

The contents of `dist/` and `plugin/` are reveal.js v4.0.2 prebuilt outputs
committed as static assets. To upgrade, download a newer
[reveal.js release](https://github.com/hakimel/reveal.js/releases), copy its
`dist/` and `plugin/` directories into this repo, and verify a representative
slide deck still renders.

## Contribution tracker

The canonical classroom tracker is `courses/tools/contribution-tracker.html`.
It supports instructor and peer-feedback modes for the configured 4654 and
9483 rosters. Mode and class can be selected on the setup screen or supplied
with query parameters, for example:

```text
/courses/tools/contribution-tracker.html?course=4654-1&mode=instructor
/courses/tools/contribution-tracker.html?course=9483&mode=peer
```

Rosters and rubric labels live in `contribution-tracker.config.js`; shared
behaviour lives in `contribution-tracker.js`. The older course-specific HTML
pages remain as redirects for existing bookmarks.

## License

Site content © Joshua Foster. Theme open-sourced under the
[MIT license](LICENSE).
