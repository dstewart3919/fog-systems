#!/bin/sh
# Joins the parts in src/ into the single page index.html
cd "$(dirname "$0")" && cat src/0*.html src/0*.js > index.html
