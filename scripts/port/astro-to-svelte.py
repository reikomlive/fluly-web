#!/usr/bin/env python3
"""One-off converter used for the Astro to SvelteKit port (kept for reference/audit).
Converts the static Astro pages (language guides, about, pricing, features, ...) to Svelte routes.
Usage: python3 scripts/port/astro-to-svelte.py <astro-src-pages-dir> <routes-dir>
"""
import re, sys, pathlib

SRC = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2])

STATIC = [p for p in SRC.rglob('*.astro')
          if p.name not in ('[slug].astro',) and p.relative_to(SRC).as_posix() not in
          ('index.astro', 'blog/index.astro', 'community/index.astro')]

def split(text):
    m = re.match(r'---\n(.*?)\n---\n(.*)', text, re.S)
    return (m.group(1), m.group(2)) if m else ('', text)

def convert(path):
    text = path.read_text()
    front, body = split(text)
    layout = re.search(r'<Layout\b(.*?)>\s*\n', body, re.S)
    attrs = layout.group(1).strip() if layout else ''
    inner_start = layout.end() if layout else 0
    close = body.rfind('</Layout>')
    inner = body[inner_start:close] if layout else body
    rest = body[close + len('</Layout>'):] if layout else ''
    # The style block follows </Layout>.
    style = rest.strip()
    uses_cta = '<Cta' in inner
    consts = []
    for line in front.splitlines():
        if line.startswith('const '):
            consts.append(line)
    script = ["<script lang=\"ts\">", "\timport Seo from '$lib/marketing/Seo.svelte';"]
    if uses_cta:
        script.append("\timport Cta from '$lib/marketing/Cta.svelte';")
    for c in consts:
        script.append('\t' + c)
    script.append('</script>')
    out = '\n'.join(script) + '\n\n'
    out += f'<Seo {attrs} />\n\n'
    out += inner.strip('\n') + '\n\n' + style + '\n'
    return out

for p in STATIC:
    rel = p.relative_to(SRC)
    dest_dir = OUT / rel.parent / rel.stem if rel.stem != 'index' else OUT / rel.parent
    if rel.stem != 'index':
        dest_dir = OUT / rel.parent / rel.stem
    dest_dir.mkdir(parents=True, exist_ok=True)
    (dest_dir / '+page.svelte').write_text(convert(p))
    print('converted', rel)
