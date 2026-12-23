# Roadmap

Tracking issue: #1. Each item links to its GitHub issue.

## v1.0: first shared version
- [x] Windows server and control panel that anyone can set up (#2)
- [x] Android app in English and Persian, built from source on GitHub (#3)

## v1.1: easy to install
- [x] One-click installer for Windows (#7)
- [x] Start the server with Windows automatically (#4)

## Next
- [ ] Control panel in Persian (#5)

## How we work
1. Every change starts as an issue with a clear title, description and acceptance criteria.
2. Work happens on a branch named `feature/<issue>-<short-name>` (or `fix/...`, `docs/...`).
3. Commits reference the issue (`Refs #N`).
4. A pull request describes what changed and how it was tested, closes its issues
   (`Closes #N`), and updates README, CHANGELOG and this roadmap.
5. CI must be green before merging. The branch is deleted after merge.
6. Private data never enters the repository: no keys, links, home addresses, names or panel screenshots.
