import os, re, shutil, glob
from collections import deque

dist_dir = os.path.abspath('dist')
os.makedirs(dist_dir, exist_ok=True)

# Clean raw src/ and assets/ before syncing allowlisted runtime assets
for stale_dir in ('src', 'assets'):
    stale_path = os.path.join(dist_dir, stale_dir)
    if os.path.exists(stale_path):
        shutil.rmtree(stale_path, ignore_errors=True)

SENSITIVE_ROOT_FILES = {
    'NEXCHAT_API_KEYS_FOR_DEVELOPER.txt', 'FIREBASE-SECURITY-RULES.txt', 'FIREBASE-STORAGE-RULES.txt',
    'REALTIME-DATABASE-RULES.txt', 'AI_NEXT_TASKS.txt', 'NEXCHAT_BUG_HUNT_REPORT.txt', 'swarm-report.txt',
    'tunnel_url.txt', 'email-config.json', 'email-config.example.json', 'config.json', 'package.json',
    'package-lock.json', 'vercel.json', 'firebase.json', 'firebase.secondary.json', 'firestore.indexes.json',
    'firestore2.indexes.json', 'tsconfig.json', 'middleware.js', 'cors.json', 'firebase-storage-cors.json',
    'vite.config.js', 'firebase-adminsdk.json'
}
ALLOWED_UNBUNDLED_ROOT_JS = {'auth.js', 'sw.js', 'firebase-messaging-sw.js'}
EXCLUDED_EXTS = {
    '.exe', '.dll', '.pdb', '.so', '.dylib', '.lib', '.meta', '.cs', '.unity',
    '.cjs', '.mjs', '.ts', '.tsx', '.jsx', '.rs', '.c', '.h', '.asm', '.md', '.map', '.txt', '.log'
}
EXCLUDED_FILES = {'fortress-native-engine.js'}
EXCLUDED_DIRS = {'Builds', 'node_modules', '.git', 'dist-apk', 'android', 'Scenes', 'Scripts', 'Resources', 'WebGLTemplates', 'languages', 'native'}

def _ignore_copy(_dir, names):
    ignored = []
    for n in names:
        p = os.path.join(_dir, n)
        if os.path.isdir(p) and n in EXCLUDED_DIRS:
            ignored.append(n)
        elif os.path.isfile(p):
            ext_n = os.path.splitext(n)[1].lower()
            if ext_n in EXCLUDED_EXTS or n in EXCLUDED_FILES or 'NormalDX' in n or 'Displacement' in n or os.path.getsize(p) > 8 * 1024 * 1024:
                ignored.append(n)
    return ignored

# 1. Sync static asset folders (never copy raw src/ tree blindly)
for folder in ['public', 'assets', 'favicons', 'js', 'css', 'styles', 'Canada']:
    if os.path.exists(folder) and os.path.isdir(folder):
        dest_folder = dist_dir if folder == 'public' else os.path.join(dist_dir, folder)
        shutil.copytree(folder, dest_folder, dirs_exist_ok=True, ignore=_ignore_copy)
        print(f"Synced folder: {folder}")

# 2. Copy root web assets only (strictly excluding server/config/Vite-bundled JS files)
extensions = ['*.html', '*.css', '*.js', '*.json', '*.jpg', '*.png', '*.svg', '*.ico', '*.webp', '*.xml']
copied_count = 0

for ext in extensions:
    for file in glob.glob(ext):
        base = os.path.basename(file)
        if base in SENSITIVE_ROOT_FILES or base.startswith('.'):
            continue
        if base.endswith('.js') and base not in ALLOWED_UNBUNDLED_ROOT_JS:
            continue
        if os.path.isfile(file):
            dest = os.path.join(dist_dir, base)
            if base in ALLOWED_UNBUNDLED_ROOT_JS or 'admin-dashboard' in base or not os.path.exists(dest):
                shutil.copy2(file, dest)
                copied_count += 1

for extra_file in ('robots.txt', 'sitemap.xml'):
    if os.path.isfile(extra_file):
        dest = os.path.join(dist_dir, extra_file)
        if not os.path.exists(dest):
            shutil.copy2(extra_file, dest)
            copied_count += 1

# 3. Copy ONLY runtime-referenced src/... files from dist/*.html (matching prepare_dist.js allowlist)
runtime_src_paths = set()
dist_html_files = [f for f in os.listdir(dist_dir) if f.lower().endswith('.html')]
src_ref_re = re.compile(r"""['"](?:\.?/)?(src/[^'"?#\s<>]+)(?:[?#][^'"]*)?['"]""")
for html_name in dist_html_files:
    with open(os.path.join(dist_dir, html_name), 'r', encoding='utf-8', errors='ignore') as fh:
        html_text = fh.read()
    for match in src_ref_re.finditer(html_text):
        runtime_src_paths.add(match.group(1).replace('\\', '/'))

runtime_copied = 0
for rel_path in sorted(runtime_src_paths):
    src_path = os.path.abspath(rel_path)
    if not os.path.isfile(src_path):
        continue
    ext_n = os.path.splitext(src_path)[1].lower()
    file_name = os.path.basename(src_path)
    if ext_n in EXCLUDED_EXTS or file_name in EXCLUDED_FILES:
        continue
    dest_path = os.path.join(dist_dir, rel_path)
    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    shutil.copy2(src_path, dest_path)
    runtime_copied += 1

# 4. Prune orphaned Vite chunk-*.js files not reachable from dist/*.html
visited_js = set()
reachable_chunks = set()
queue = deque()
js_ref_re = re.compile(r"""(?:src|href)=["'](?:\.?/)?([^"'?#]+\.js)(?:[?#][^"']*)?["']""", re.IGNORECASE)
chunk_re = re.compile(r"chunk-[A-Za-z0-9_-]+\.js")

for html_name in dist_html_files:
    with open(os.path.join(dist_dir, html_name), 'r', encoding='utf-8', errors='ignore') as fh:
        html_text = fh.read()
    for match in js_ref_re.finditer(html_text):
        ref = match.group(1)
        if not ref.startswith(('http://', 'https://')):
            queue.append(ref)
    for match in chunk_re.finditer(html_text):
        queue.append(match.group(0))

while queue:
    rel_js = queue.popleft()
    if rel_js in visited_js:
        continue
    visited_js.add(rel_js)
    full_js = os.path.join(dist_dir, rel_js)
    if not os.path.isfile(full_js):
        continue
    base_name = os.path.basename(rel_js)
    if base_name.startswith('chunk-') and base_name.endswith('.js'):
        reachable_chunks.add(base_name)
    with open(full_js, 'r', encoding='utf-8', errors='ignore') as fh:
        js_text = fh.read()
    for chunk_name in chunk_re.findall(js_text):
        if chunk_name not in visited_js:
            queue.append(chunk_name)

pruned_chunks = 0
for entry in os.listdir(dist_dir):
    if entry.startswith('chunk-') and entry.endswith('.js') and entry not in reachable_chunks:
        try:
            os.remove(os.path.join(dist_dir, entry))
            pruned_chunks += 1
        except OSError:
            pass

print(f"Successfully prepared dist/ preserving Vite minification ({copied_count} root assets, {runtime_copied} runtime src files, {pruned_chunks} orphaned chunks pruned).")
