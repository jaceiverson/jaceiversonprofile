#!/usr/bin/env python3
"""
generate_resume.py
==================
Reads resume.yaml and writes:
  - resume.html                    everything
  - docs/jace-iverson-resume.pdf   the one-pager behind the download button

Usage:
    pip install pyyaml
    python generate_resume.py            # both (the PDF is printed with Google Chrome)
    python generate_resume.py --no-pdf   # just resume.html

What goes on the one-pager: any experience, project or education entry with a
`one_pager:` list in resume.yaml, using those (shorter) bullets. Skills come from
`one_pager_skills`.

Clicking a skill on resume.html shows the work that used it. That comes from each entry's
`skills: [Python, AWS]` list. Use the names in the `skills:` section at the bottom of
resume.yaml, without any "(...)" or "/ ..." part. If a line wraps or it runs past one page, the old PDF is kept and this exits with an error.
"""

import argparse
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    import yaml
except ImportError:
    sys.exit("PyYAML not found. Run: pip install pyyaml")


# ── helpers ──────────────────────────────────────────────────────────────────

def esc(text: str) -> str:
    """Minimal HTML escaping."""
    return (
        str(text)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def bullets_html(items: list) -> str:
    if not items:
        return ""
    li = "\n".join(f"        <li>{esc(b)}</li>" for b in items)
    return f"      <ul>\n{li}\n      </ul>"


def links_html(links: list) -> str:
    """Render optional link chips below an entry subtitle."""
    if not links:
        return ""
    chips = "\n".join(
        f'        <a href="{esc(lk["url"])}" target="_blank" rel="noopener" '
        f'class="resume-entry-link">{esc(lk["label"])}</a>'
        for lk in links
    )
    return f'      <div class="resume-entry-links">\n{chips}\n      </div>'


def sub_html(text: str, image_src: str = "", image_alt: str = "") -> str:
    """Return subtitle text — plain if no image, or a lightbox trigger if an image is set."""
    if not image_src:
        return esc(text)
    return (
        f'<span class="img-trigger" '
        f'data-src="{esc(image_src)}" '
        f'data-alt="{esc(image_alt)}" '
        f'tabindex="0" role="button" title="Click to view photo">'
        f'{esc(text)}</span>'
    )


def skill_key(text: str) -> str:
    """Short name of a skill: "AWS (S3 / Lambda)" -> "AWS", "Git / GitHub" -> "Git"."""
    return re.split(r" [(/]", text.strip())[0]


def skills_attr(entry: dict) -> str:
    """The skills an entry used, for the skill buttons to match on."""
    return f' data-skills="{esc("|".join(entry["skills"]))}"' if entry.get("skills") else ""


def check_skills(data: dict) -> None:
    """Stop on a tag that no skill button would ever match (usually a typo)."""
    known = {skill_key(i) for s in data.get("skills", []) for i in s["items"].split(",")}
    bad = [f"{e.get('title') or e.get('name')}: {k}"
           for e in data.get("experience", []) + data.get("projects", [])
           for k in e.get("skills", []) if k not in known]
    if bad:
        sys.exit("These skills aren't in the skills section of resume.yaml:\n  - " + "\n  - ".join(bad))


# ── section builders ─────────────────────────────────────────────────────────

def build_experience(entries: list) -> str:
    blocks = []
    for e in entries:
        sub = e.get("company", "")
        if e.get("location"):
            sub += f" — {e['location']}"
        blocks.append(f"""
      <div class="resume-entry"{skills_attr(e)}>
        <div class="resume-entry-header">
          <div class="resume-entry-title">{sub_html(e['title'], e.get('image', ''), e.get('company', ''))}</div>
          <div class="resume-entry-date">{esc(e.get('dates', ''))}</div>
        </div>
        <div class="resume-entry-sub">{esc(sub)}</div>
{links_html(e.get('links', []))}
{bullets_html(e.get('bullets', []))}
      </div>""")
    return "\n".join(blocks)


def build_projects(entries: list) -> str:
    blocks = []
    for p in entries:
        if "heading" in p:
            note = f' <span class="project-year-note">{esc(p["note"])}</span>' if p.get("note") else ""
            blocks.append(f'      <div class="project-year-heading">{esc(p["heading"])}{note}</div>')
            continue
        blocks.append(f"""
      <div class="resume-entry"{skills_attr(p)}>
        <div class="resume-entry-header">
          <div class="resume-entry-title">{sub_html(p['name'], p.get('image', ''), p.get('name', ''))}</div>
        </div>
        <div class="resume-entry-sub">{esc(p.get('subtitle', ''))}</div>
{links_html(p.get('links', []))}
{bullets_html(p.get('bullets', []))}
      </div>""")
    return "\n".join(blocks)


def build_education(entries: list) -> str:
    blocks = []
    for e in entries:
        sub = e.get("school", "")
        if e.get("location"):
            sub += f" — {e['location']}"
        blocks.append(f"""
      <div class="resume-entry">
        <div class="resume-entry-header">
          <div class="resume-entry-title">{sub_html(e['degree'], e.get('image', ''), e.get('school', ''))}</div>
          <div class="resume-entry-date">{esc(e.get('date', ''))}</div>
        </div>
        <div class="resume-entry-sub">{esc(sub)}</div>
{links_html(e.get('links', []))}
{bullets_html(e.get('bullets', []))}
      </div>""")
    return "\n".join(blocks)


def build_leadership(entries: list) -> str:
    blocks = []
    for e in entries:
        sub = e.get("organization", "")
        if e.get("location"):
            sub += f" — {e['location']}"
        blocks.append(f"""
      <div class="resume-entry">
        <div class="resume-entry-header">
          <div class="resume-entry-title">{sub_html(e['title'], e.get('image', ''), e.get('organization', ''))}</div>
          <div class="resume-entry-date">{esc(e.get('dates', ''))}</div>
        </div>
        <div class="resume-entry-sub">{esc(sub)}</div>
{links_html(e.get('links', []))}
{bullets_html(e.get('bullets', []))}
      </div>""")
    return "\n".join(blocks)


def build_skills(entries: list, used: set) -> str:
    """Skills some entry is tagged with are buttons; the rest are plain pills."""
    def pill(item):
        key = skill_key(item)
        if key not in used:
            return f'<span class="resume-skill-pill">{esc(item)}</span>'
        return (f'<button type="button" class="resume-skill-pill" data-skill="{esc(key)}" '
                f'aria-pressed="false">{esc(item)}</button>')

    categories = []
    for s in entries:
        pills = "".join(
            pill(item.strip())
            for item in s["items"].split(",")
            if item.strip()
        )
        categories.append(
            f'        <div class="resume-skill-category">\n'
            f'          <div class="resume-skill-category-label">{esc(s["category"])}</div>\n'
            f'          <div class="resume-skill-pills">{pills}</div>\n'
            f'        </div>'
        )
    return '      <div class="resume-skills">\n' + "\n".join(categories) + "\n      </div>"


# ── contact row ──────────────────────────────────────────────────────────────

def build_contact(c: dict) -> str:
    parts = []
    if c.get("email"):
        parts.append(f'<a href="mailto:{esc(c["email"])}">{esc(c["email"])}</a>')
    if c.get("website"):
        parts.append(
            f'<a href="{esc(c.get("website_url", c["website"]))}" '
            f'target="_blank" rel="noopener">{esc(c["website"])}</a>'
        )
    if c.get("linkedin"):
        parts.append(
            f'<a href="{esc(c.get("linkedin_url", ""))}" '
            f'target="_blank" rel="noopener">{esc(c["linkedin"])}</a>'
        )
    if c.get("github"):
        parts.append(
            f'<a href="{esc(c.get("github_url", ""))}" '
            f'target="_blank" rel="noopener">{esc(c["github"])}</a>'
        )
    return "\n              ".join(parts)


# ── full HTML template ────────────────────────────────────────────────────────

def render_html(data: dict) -> str:
    name    = esc(data.get("name", "Resume"))
    title   = esc(data.get("title", ""))
    summary = esc(data.get("summary", "").strip())
    contact = build_contact(data.get("contact", {}))
    exp        = build_experience(data.get("experience", []))
    proj       = build_projects(data.get("projects", []))
    edu        = build_education(data.get("education", []))
    skills     = build_skills(
        data.get("skills", []),
        {k for e in data.get("experience", []) + data.get("projects", []) for k in e.get("skills", [])})
    leadership = build_leadership(data.get("leadership", []))

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Resume — {name}</title>
  <meta name="description" content="Resume of {name} — {title}.">
  <link rel="icon" href="favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="./css/style.css?v=7">
  <script src="js/theme.js"></script>
  <!-- Google Analytics -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=UA-175301597-1"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){{dataLayer.push(arguments);}}
    gtag('js', new Date());
    gtag('config', 'UA-175301597-1');
  </script>
</head>
<body>

  <!-- Navbar -->
  <nav class="navbar">
    <div class="container">
      <div class="navbar-inner">
        <a href="/" class="navbar-brand">{name}</a>
        <button class="navbar-toggle" id="navToggle" aria-label="Toggle navigation">
          <span></span><span></span><span></span>
        </button>
        <ul class="navbar-nav" id="navMenu">
          <li><a href="/" class="navbar-link">Home</a></li>
          <li><a href="projects" class="navbar-link">Projects</a></li>
          <li><a href="games/" class="navbar-link">Games</a></li>
          <li><a href="resume" class="navbar-link active">Resume</a></li>
          <li><a href="links" class="navbar-link">Links</a></li>
          <li><a href="mailto:{esc(data.get('contact', {}).get('email', ''))}" class="navbar-link navbar-cta">Email Me</a></li>
        </ul>
      </div>
    </div>
  </nav>

  <!-- Page header photo: inline background-image so url() is resolved from this HTML file (not css/style.css). -->
  <div class="page-header">
    <div class="page-header-media" style="background-image: url('img/snowbasin-images/incoming-storm.jpeg');" role="presentation" aria-hidden="true"></div>
    <div class="container">
      <h1>Resume</h1>
      <p>My experience in long form instead of kept to a single page, although you can download the one-pager too.</p>
    </div>
  </div>

  <!-- Resume Content -->
  <section class="section">
    <div class="container">
      <div class="resume-wrapper">

        <!-- Download bar -->
        <div class="resume-download-bar">
          <p>Short on time? Download the one-page version.</p>
          <a href="docs/jace-iverson-resume.pdf" download class="btn btn-primary btn-sm">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="7 10 12 15 17 10"/>
              <line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
            Download PDF
          </a>
        </div>

        <!-- Resume Document -->
        <div class="resume-doc">

          <!-- Header -->
          <div class="resume-header">
            <h1>{name}</h1>
            <div class="title-line">{title}</div>
            <div class="resume-contact">
              {contact}
            </div>
          </div>

          <!-- Summary -->
          <div class="resume-section">
            <div class="resume-section-title">Summary</div>
            <p style="font-size:0.875rem; color:var(--grey-700); line-height:1.7;">
              {summary}
            </p>
          </div>

          <!-- Experience -->
          <div class="resume-section" id="experience">
            <div class="resume-section-title">Experience</div>
{exp}
          </div>

          <!-- Skills -->
          <div class="resume-section">
            <div class="resume-section-title">Skills</div>
            <p class="resume-skill-hint">Click a skill to see where I've used it.</p>
{skills}
          </div>

          <!-- Projects -->
          <div class="resume-section" id="projects">
            <div class="resume-section-title">Projects</div>
            <div class="resume-skill-status" id="skillStatus" role="status"></div>
{proj}
          </div>

          <!-- Education -->
          <div class="resume-section">
            <div class="resume-section-title">Education</div>
{edu}
          </div>

          <!-- Leadership -->
          <div class="resume-section">
            <div class="resume-section-title">Leadership</div>
{leadership}
          </div>

        </div>
        <!-- /resume-doc -->

        <!-- Print button -->
        <div style="text-align:center; margin-top:2rem;">
          <button onclick="window.print()" class="btn btn-navy">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;">
              <polyline points="6 9 6 2 18 2 18 9"/>
              <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/>
              <rect x="6" y="14" width="12" height="8"/>
            </svg>
            Print Resume
          </button>
        </div>

      </div>
    </div>
  </section>

  <!-- Footer -->
  <footer class="footer">
    <div class="container">
      <div class="footer-inner">
        <span class="footer-brand">{name}</span>
        <div class="footer-links">
          <a href="{esc(data.get('contact', {}).get('github_url', '#'))}" target="_blank" rel="noopener">GitHub</a>
          <a href="{esc(data.get('contact', {}).get('linkedin_url', '#'))}" target="_blank" rel="noopener">LinkedIn</a>
          <a href="mailto:{esc(data.get('contact', {}).get('email', ''))}">Email</a>
          <a href="https://buymeacoffee.com/jaceiverson" target="_blank" rel="noopener" class="footer-bmc">☕ Buy me a coffee</a>
        </div>
        <span>&copy; <script>document.write(new Date().getFullYear())</script> {name}</span>
      </div>
    </div>
  </footer>

  <!-- Lightbox -->
  <div id="lightbox" class="lightbox" role="dialog" aria-modal="true" aria-label="Photo viewer">
    <div class="lightbox-backdrop"></div>
    <div class="lightbox-content">
      <button class="lightbox-close" aria-label="Close photo">&times;</button>
      <img id="lightbox-img" src="" alt="">
      <p id="lightbox-caption" class="lightbox-caption"></p>
    </div>
  </div>

  <script>
    const toggle = document.getElementById('navToggle');
    const menu = document.getElementById('navMenu');
    toggle.addEventListener('click', () => {{
      toggle.classList.toggle('open');
      menu.classList.toggle('open');
    }});

    // Skills: click one to show only the projects that used it, and highlight the jobs that did.
    const doc = document.querySelector('.resume-doc');
    const skillButtons = [...doc.querySelectorAll('[data-skill]')];
    const skillStatus = document.getElementById('skillStatus');
    const projectList = [...document.getElementById('projects').querySelectorAll('.resume-entry, .project-year-heading')];
    const jobs = [...doc.querySelectorAll('.resume-entry')].filter(e => e.closest('.resume-section').id === 'experience');
    let activeSkill = null;

    function showSkill(skill) {{
      activeSkill = skill;
      const uses = e => (e.dataset.skills || '').split('|').includes(skill);
      const count = (n, word) => `${{n}} ${{word}}${{n === 1 ? '' : 's'}}`;
      skillButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.skill === skill)));
      jobs.forEach(e => {{
        e.classList.toggle('skill-match', !!skill && uses(e));
        e.classList.toggle('skill-dim', !!skill && !uses(e));
      }});
      // Bottom up, so a year heading knows whether any project under it is showing.
      let shown = 0, inYear = 0;
      [...projectList].reverse().forEach(e => {{
        const heading = e.classList.contains('project-year-heading');
        const show = !skill || (heading ? inYear > 0 : uses(e));
        e.classList.toggle('skill-hide', !show);
        if (heading) inYear = 0;
        else if (show) {{ shown++; inYear++; }}
      }});
      skillStatus.replaceChildren();
      if (!skill) return;
      const jobCount = jobs.filter(uses).length;
      const text = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = skill;
      text.append('Showing ', name, `: ${{count(shown, 'project')}}`,
        jobCount ? ` and ${{count(jobCount, 'job')}} (highlighted above)` : '');
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'resume-skill-clear';
      clear.textContent = 'Show all';
      clear.addEventListener('click', () => {{
        const button = skillButtons.find(b => b.dataset.skill === activeSkill);
        showSkill(null);
        button.focus();
      }});
      skillStatus.append(text, clear);
    }}

    skillButtons.forEach(b => b.addEventListener('click', () =>
      showSkill(b.dataset.skill === activeSkill ? null : b.dataset.skill)));

    // Lightbox
    const lightbox  = document.getElementById('lightbox');
    const lbImg     = document.getElementById('lightbox-img');
    const lbCaption = document.getElementById('lightbox-caption');

    function openLightbox(src, alt) {{
      lbImg.src = src;
      lbImg.alt = alt;
      lbCaption.textContent = alt;
      lightbox.classList.add('open');
      document.body.style.overflow = 'hidden';
    }}

    function closeLightbox() {{
      lightbox.classList.remove('open');
      document.body.style.overflow = '';
      lbImg.src = '';
    }}

    document.querySelectorAll('.img-trigger').forEach(el => {{
      el.addEventListener('click', () => openLightbox(el.dataset.src, el.dataset.alt));
      el.addEventListener('keydown', e => {{ if (e.key === 'Enter' || e.key === ' ') openLightbox(el.dataset.src, el.dataset.alt); }});
    }});

    lightbox.querySelector('.lightbox-backdrop').addEventListener('click', closeLightbox);
    lightbox.querySelector('.lightbox-close').addEventListener('click', closeLightbox);
    document.addEventListener('keydown', e => {{ if (e.key === 'Escape') closeLightbox(); }});
  </script>
</body>
</html>
"""


# ── one-pager PDF ────────────────────────────────────────────────────────────

CHROME = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "google-chrome", "chromium", "chrome",
]

ONE_PAGER_CSS = """
@page { size: Letter; margin: 0.45in 0.6in; }
* { box-sizing: border-box; }
body { margin: 0; width: 7.3in; font: 9.4pt/1.27 "Helvetica Neue", Arial, sans-serif; color: #000; }
h1 { margin: 0; padding-bottom: 2pt; border-bottom: 1pt solid #000; text-align: center;
     font-size: 18pt; font-weight: 400; line-height: 1.2; color: #2f5496; }
.contact { margin: 3pt 0 0; text-align: center; }
a { color: #15c; }
h2 { margin: 6pt 0 1pt; font-size: 10.5pt; line-height: 1.25; color: #2f5496; text-transform: uppercase; }
.row { display: flex; justify-content: space-between; gap: 12pt; }
.row > :last-child { white-space: nowrap; }
.t { margin-top: 2.5pt; }
.t > :first-child { font-weight: 700; }
.t > :last-child, .prev { font-style: italic; }
ul { margin: 0; padding-left: 20pt; }
p { margin: 0; }
"""


# Marks every line of text that wraps, so write_one_pager can refuse to save it.
WRAP_CHECK = """<script>
document.querySelectorAll('li, p, .row > span').forEach(e => {
  const r = document.createRange(); r.selectNodeContents(e);
  const tops = [...r.getClientRects()].map(b => b.top);
  if (Math.max(...tops) - Math.min(...tops) > 6) e.setAttribute('data-wrapped', '');
});
</script>"""


def build_one_pager(data: dict) -> str:
    c = data.get("contact", {})

    def row(left, right, cls=""):
        return f'<div class="row {cls}"><span>{left}</span><span>{esc(right)}</span></div>'

    def ul(items):
        return "<ul>" + "".join(f"<li>{esc(b)}</li>" for b in items) + "</ul>"

    def picked(section):
        return [e for e in data.get(section, []) if "one_pager" in e]

    def project(p):
        # subtitle is "dates | Terakeet" or "dates | Personal"
        dates = p.get("subtitle", "").split("|")[0].strip()
        name = esc(p.get("one_pager_name", p["name"]))
        if p.get("links"):
            name = f'<a href="{esc(p["links"][0]["url"])}">{name}</a>'
        return row(name, dates, "t") + ul(p["one_pager"])

    contact = " | ".join(
        f'<a href="{esc(url)}">{esc(text)}</a>' for url, text in (
            (f"mailto:{c['email']}", c["email"]), (c["website_url"], c["website"]),
            (c["linkedin_url"], c["linkedin"]), (c["github_url"], c["github"]))
    )
    jobs = "".join(
        row(esc(e["title"]), e.get("dates", ""), "t")
        + row(esc(e.get("company", "")), e.get("location", ""))
        + (row(esc(e["one_pager_previous"]["roles"]), e["one_pager_previous"]["dates"], "prev")
           if e.get("one_pager_previous") else "")
        + ul(e["one_pager"]) for e in picked("experience"))
    projects = picked("projects")
    personal = [p for p in projects if p.get("subtitle", "").endswith("Personal")]
    work = [p for p in projects if p not in personal]
    edu = "".join(
        row(esc(e["degree"]), e.get("date", ""), "t") + row(esc(e["school"]), e.get("location", ""))
        + (ul(e["one_pager"]) if e["one_pager"] else "") for e in picked("education"))
    skills = "".join(f"<p><b>{esc(s['label'])}:</b> {esc(s['items'])}</p>" for s in data.get("one_pager_skills", []))

    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><title>{esc(data["name"])} - Resume</title>
<style>{ONE_PAGER_CSS}</style></head><body>
<h1>{esc(data["name"])}</h1>
<p class="contact">{contact}</p>
<h2>Technical Skills</h2>{skills}
<h2>Professional Experience</h2>{jobs}
<h2>Terakeet Projects</h2>{"".join(map(project, work))}
<h2>Personal Projects</h2>{"".join(map(project, personal))}
<h2>Education</h2>{edu}
{WRAP_CHECK}</body></html>"""


def write_one_pager(data: dict, pdf_path: Path) -> None:
    chrome = next((found for found in map(shutil.which, CHROME) if found), None)
    if not chrome:
        sys.exit("Google Chrome not found, so the PDF wasn't updated. Use --no-pdf to skip it.")
    with tempfile.TemporaryDirectory() as tmp:
        src, out = Path(tmp) / "one-pager.html", Path(tmp) / "one-pager.pdf"
        src.write_text(build_one_pager(data), encoding="utf-8")

        def run_chrome(*flags):
            return subprocess.run(
                [chrome, "--headless", "--disable-gpu", f"--user-data-dir={tmp}/profile", *flags, src.as_uri()],
                check=True, capture_output=True, timeout=60).stdout.decode("utf-8")

        wrapped = re.findall(r'<\w+[^>]* data-wrapped="">(.*?)</(?:li|p|span)>', run_chrome("--dump-dom"))
        if wrapped:
            sys.exit("These one-pager lines wrap, so the PDF wasn't updated. Shorten them:\n  - " + "\n  - ".join(wrapped))
        run_chrome("--no-pdf-header-footer", f"--print-to-pdf={out}")
        pages = len(re.findall(rb"/Type\s*/Page\b", out.read_bytes()))
        if pages != 1:
            sys.exit(f"One-pager is {pages} pages, so the PDF wasn't updated. Trim some one_pager bullets.")
        pdf_path.parent.mkdir(exist_ok=True)
        shutil.copyfile(out, pdf_path)
    print(f"✓ PDF written: {pdf_path}")


# ── main ─────────────────────────────────────────────────────────────────────

# Paths are anchored to the script's location so the script works correctly
# regardless of which directory you run it from.
_SCRIPT_DIR  = Path(__file__).parent          # .../workflows/
_PROJECT_DIR = _SCRIPT_DIR.parent             # .../jaceiversonprofile/

def main():
    parser = argparse.ArgumentParser(description="Generate resume.html from resume.yaml")
    parser.add_argument(
        "--yaml", default=str(_SCRIPT_DIR / "resume.yaml"),
        help="Path to resume YAML file (default: workflows/resume.yaml)"
    )
    parser.add_argument(
        "--out", default=str(_PROJECT_DIR / "resume.html"),
        help="Output HTML file path (default: project root resume.html)"
    )
    parser.add_argument(
        "--no-pdf", action="store_true",
        help="Only write resume.html; leave the one-pager PDF alone"
    )
    args = parser.parse_args()

    yaml_path = Path(args.yaml)
    out_path  = Path(args.out)

    if not yaml_path.exists():
        sys.exit(f"Error: '{yaml_path}' not found.")

    with open(yaml_path, "r", encoding="utf-8") as f:
        data = yaml.safe_load(f)

    check_skills(data)
    html = render_html(data)

    with open(out_path, "w", encoding="utf-8") as f:
        f.write(html)

    print(f"✓ Written: {out_path}")

    if not args.no_pdf:
        write_one_pager(data, _PROJECT_DIR / "docs" / "jace-iverson-resume.pdf")


if __name__ == "__main__":
    main()
