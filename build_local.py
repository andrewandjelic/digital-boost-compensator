"""Wraps page.html (the published page body) in a full HTML document so it opens straight from disk.
Run: python build_local.py   ->  index.html

Each local script gets a ?v=<time it was last saved> stamp, so a plain refresh of the local page
always loads the current file instead of a cached one. page.html itself stays unstamped."""
import re
from pathlib import Path
here = Path(__file__).parent
page = (here / "page.html").read_text(encoding="utf-8")


def stamp(m):
    f = here / m.group(1)
    return '<script src="%s?v=%d">' % (m.group(1), int(f.stat().st_mtime)) if f.exists() else m.group(0)


page = re.sub(r'<script src="([\w.-]+\.js)">', stamp, page)
head = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
        '<style>body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style>\n'
        '</head>\n<body>\n')
(here / "index.html").write_text(head + page + "\n</body>\n</html>\n", encoding="utf-8", newline="\n")
print("wrote", here / "index.html")
