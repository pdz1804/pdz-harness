---
id: 0004
title: Markdown is the source, a page is for reading
status: proposed
date: 2026-12-12
---

# Markdown is the source, a page is for reading

## Context

Agents work best from plain files next to the code. People read a formatted page faster than a long Markdown file.

## Decision

Specs, plans, decisions and architecture stay as Markdown in the repo. Skills that write for a reader also publish a page from that source: an Artifact in Claude, one HTML file elsewhere. A change updates the same page. Links to private pages are never committed.

## Consequences

The page can lag behind the source, so it shows the commit it was made from.
