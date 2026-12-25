#!/usr/bin/env python3
"""Rebuild the single-file Agent Connect test build.

Round 1's packaging script lived outside the repo and was lost; this is
its reconstruction, checked in so any round can rebuild the file.

Output: ~/workspace/your_files/agent-connect-test.html — all five pages
(index/login/create/connect/chats) as hash-routed views in one file:
both stylesheets inlined, demo.js + each page's inline script inlined,
fox.webp + screenshots as base64 data URIs, internal page links
rewritten to #views, other site pages pointed at the live site.

Usage: python3 package-single-file.py
"""
import base64
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT = Path.home() / "workspace" / "your_files" / "agent-connect-test.html"

PAGES = [  # (view name, file) in nav order
    ("home", "index.html"),
    ("login", "login.html"),
    ("create", "create.html"),
    ("connect", "connect.html"),
    ("chats", "chats.html"),
]
FILE_TO_VIEW = {f: v for v, f in PAGES}

# Storage shim, injected before demo.js: some embedded viewers block
# localStorage. Probe once; if it throws, swap in an in-memory store so
# the demo still works for the session (state just won't persist there).
SHIM = r"""
  // ------------------------------------------------------------ storage shim
  (function () {
    try {
      var k = "__epdemo_probe__";
      window.localStorage.setItem(k, "1");
      window.localStorage.removeItem(k);
    } catch (e) {
      var mem = {};
      var shim = {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
        setItem: function (k, v) { mem[k] = String(v); },
        removeItem: function (k) { delete mem[k]; }
      };
      try {
        Object.defineProperty(window, "localStorage", { value: shim, configurable: true });
      } catch (e2) { /* demo.js also guards every access */ }
    }
  })();
"""

# Router + per-view activation glue, as shipped in round 1. The chats
# script exposes window.render; create exposes its human-form reset.
ROUTER = r"""
  // ------------------------------------------------------------ view glue
  // Re-run the chats render whenever its view is shown (in the multi-page
  // demo this happened on every page load), and give the connect / create
  // views the fresh form a fresh page load would have shown.
  window.__activateChats = function () {
    if (!window.EPDemo) return;
    var p = window.EPDemo.getPrefs();
    var b = document.getElementById("sw-block");
    var c = document.getElementById("sw-claimed");
    if (b) b.checked = !!p.blockAllAI;
    if (c) c.checked = !!p.onlyClaimed;
    if (typeof window.render === "function") window.render();
  };
  window.__activateConnect = function () {
    var f = document.getElementById("connect-form");
    var s = document.getElementById("connect-success");
    var e = document.getElementById("c-err");
    if (f) f.style.display = "";
    if (s) s.style.display = "none";
    if (e) e.style.display = "none";
  };
  window.__activateCreate = function () {
    if (typeof window.__resetHumanCreate === "function") window.__resetHumanCreate();
  };

  // ------------------------------------------------------------ router
  var VIEW_NAMES = ["home", "login", "create", "connect", "chats"];
  function routeView() {
    var h = (window.location.hash || "").replace(/^#\/?/, "");
    var v = VIEW_NAMES.indexOf(h) !== -1 ? h : "home";
    VIEW_NAMES.forEach(function (name) {
      var el = document.getElementById("view-" + name);
      if (el) el.classList.toggle("active", name === v);
    });
    if (v === "chats" && window.__activateChats) window.__activateChats();
    if (v === "connect" && window.__activateConnect) window.__activateConnect();
    if (v === "create" && window.__activateCreate) window.__activateCreate();
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", routeView);
  routeView();
"""


def data_uri(rel):
    raw = (ROOT / rel).read_bytes()
    return "data:image/webp;base64," + base64.b64encode(raw).decode()


def rewrite(html):
    def link(m):
        target = m.group(1)
        if target in FILE_TO_VIEW:
            return 'href="#%s"' % FILE_TO_VIEW[target]
        return 'href="https://echopluschat.com/%s"' % target

    html = re.sub(r'href="([a-z0-9-]+\.html)"', link, html)
    html = re.sub(
        r'src="((?:screenshots/)?[a-z0-9-]+\.webp)"',
        lambda m: 'src="%s"' % data_uri(m.group(1)),
        html,
    )
    return html


def body_of(html):
    m = re.search(r"<body>(.*?)(?:<script|</body>)", html, re.S)
    return m.group(1).strip()


def inline_scripts(html):
    return re.findall(r"<script>(.*?)</script>", html, re.S)


def rewrite_script(js):
    # Page scripts navigate with location.href = "x.html" in the
    # multi-page demo; in the single file that must become hash routing.
    # (Round 2's package missed the login one and login broke on the
    # phones — this rewrite exists so it cannot happen again.)
    def nav(m):
        view = FILE_TO_VIEW.get(m.group(1))
        if view:
            return 'window.location.hash = "%s"' % view
        return m.group(0)

    return re.sub(r'(?:window\.)?location\.href\s*=\s*"([a-z0-9-]+\.html)"', nav, js)


def main():
    index = (ROOT / "index.html").read_text()
    title = re.search(r"<title>(.*?)</title>", index, re.S).group(1)
    desc = re.search(r'<meta name="description" content="(.*?)"', index, re.S).group(1)
    css = (ROOT / "style.css").read_text() + "\n" + (ROOT / "site2.css").read_text()
    css += "\n.view{display:none}\n.view.active{display:block}\n"

    views = []
    scripts = ["<script>\n" + SHIM + "\n</script>",
               "<script>\n" + (ROOT / "demo.js").read_text() + "\n</script>"]
    for view, fname in PAGES:
        html = (ROOT / fname).read_text()
        views.append(
            '<div class="view" data-view="%s" id="view-%s">\n%s\n</div>'
            % (view, view, rewrite(body_of(html)))
        )
        for sc in inline_scripts(html):
            scripts.append("<script>\n" + rewrite_script(sc) + "\n</script>")
    scripts.append("<script>\n" + ROUTER + "\n</script>")

    out = (
        "<!doctype html>\n<html lang=\"en\">\n<head>\n"
        '<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        "<title>%s</title>\n"
        '<meta name="description" content="%s">\n'
        '<link rel="icon" type="image/webp" href="%s">\n'
        "<style>\n%s</style>\n</head>\n<body>\n%s\n%s\n</body>\n</html>\n"
        % (title, desc, data_uri("fox.webp"), css, "\n".join(views), "\n".join(scripts))
    )
    OUT.write_text(out)
    print("wrote %s (%d bytes)" % (OUT, len(out.encode())))


if __name__ == "__main__":
    main()
