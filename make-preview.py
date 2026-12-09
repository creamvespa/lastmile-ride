"""Rebuild "Try the app.html" (one file, sample data) from the files in web/.

Run from the app folder:  python3 make-preview.py
"""
import re
from pathlib import Path

web = Path(__file__).parent / "web"
out = Path(__file__).parent.parent / "Try the app.html"

def strip_modules(src):
    src = re.sub(r"^import .*?;\n", "", src, flags=re.M)
    return re.sub(r"^export (const|function|async function) ", r"\1 ", src, flags=re.M)

config = strip_modules((web / "config.js").read_text())
config = re.sub(r"SUPABASE_URL = '.*?'", "SUPABASE_URL = ''", config)  # the preview always uses sample data
api = strip_modules((web / "api.js").read_text())
app = strip_modules((web / "app.js").read_text())
names = "DEMO, signedIn, signIn, signOut, call, today, TRAIN_TIMES, PICKUP_SPOT"
script = f"const {{ {names} }} = (() => {{\n{config}\n{api}\nreturn {{ {names} }};\n}})();\n{app}"

page = (web / "index.html").read_text()
page = page.replace('<link rel="stylesheet" href="style.css">', "<style>\n" + (web / "style.css").read_text() + "</style>")
page = page.replace('<script type="module" src="app.js"></script>', '<script type="module">\n' + script + "</script>")
assert "app.js" not in page and "style.css" not in page
out.write_text(page)
print("Wrote", out)
