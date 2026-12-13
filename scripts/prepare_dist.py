import os, shutil, glob

dist_dir = os.path.abspath('dist')
os.makedirs(dist_dir, exist_ok=True)

SENSITIVE_ROOT_FILES = {
    'NEXCHAT_API_KEYS_FOR_DEVELOPER.txt', 'FIREBASE-SECURITY-RULES.txt', 'FIREBASE-STORAGE-RULES.txt',
    'REALTIME-DATABASE-RULES.txt', 'AI_NEXT_TASKS.txt', 'NEXCHAT_BUG_HUNT_REPORT.txt', 'swarm-report.txt',
    'tunnel_url.txt', 'email-config.json', 'email-config.example.json', 'config.json', 'package.json',
    'package-lock.json', 'vercel.json', 'firebase.json', 'firebase.secondary.json', 'firestore.indexes.json',
    'firestore2.indexes.json', 'tsconfig.json', 'middleware.js', 'cors.json', 'firebase-storage-cors.json',
    'vite.config.js', 'firebase-adminsdk.json'
}
EXCLUDED_EXTS = {'.exe', '.dll', '.pdb', '.so', '.dylib', '.lib', '.meta', '.cs', '.unity'}
EXCLUDED_DIRS = {'Builds', 'node_modules', '.git', 'dist-apk', 'android', 'Scenes', 'Scripts', 'Resources', 'WebGLTemplates', 'languages', 'native'}

# Copy root web files only if missing, preserving Vite's minified production files
extensions = ['*.html', '*.css', '*.js', '*.json', '*.jpg', '*.png', '*.svg', '*.ico', '*.webp', '*.txt', '*.xml']
copied_count = 0

for ext in extensions:
    for file in glob.glob(ext):
        base = os.path.basename(file)
        if base in SENSITIVE_ROOT_FILES or base.startswith('.'):
            continue
        if os.path.isfile(file):
            dest = os.path.join(dist_dir, base)
            if not os.path.exists(dest):
                shutil.copy2(file, dest)
                copied_count += 1

def _ignore_copy(_dir, names):
    ignored = []
    for n in names:
        p = os.path.join(_dir, n)
        if os.path.isdir(p) and n in EXCLUDED_DIRS:
            ignored.append(n)
        elif os.path.isfile(p):
            ext_n = os.path.splitext(n)[1].lower()
            if ext_n in EXCLUDED_EXTS or 'NormalDX' in n or 'Displacement' in n or os.path.getsize(p) > 8 * 1024 * 1024:
                ignored.append(n)
    return ignored

# Copy directories: src, assets, favicons, js, css, styles
for folder in ['src', 'assets', 'favicons', 'js', 'css', 'styles']:
    if os.path.exists(folder) and os.path.isdir(folder):
        shutil.copytree(folder, os.path.join(dist_dir, folder), dirs_exist_ok=True, ignore=_ignore_copy)
        print(f"Synced folder: {folder}")

print(f"Successfully prepared dist/ preserving Vite minification and synced {copied_count} supplemental assets.")
