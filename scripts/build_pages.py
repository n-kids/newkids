import json
import os
from pathlib import Path
import re
import shutil

root = Path(__file__).resolve().parents[1]
out = root / '_site'
if out.exists():
    shutil.rmtree(out)
out.mkdir()
release = os.environ['GITHUB_SHA']
allowed = {'.html', '.css', '.js', '.png', '.jpg', '.jpeg', '.webp', '.svg', '.ico', '.txt', '.xml', '.json', '.webmanifest'}
pattern = re.compile(r'(?<![\w/.-])(config\.js|manager\.js|member-auth\.js|member-auth\.css|board\.js|catalog\.js|style\.css|home\.css|board\.css|catalog\.css|subpage-theme\.css|form-shared\.js|admin-forms\.js|admin-analytics\.js|admin-convenience\.js|admin-post-editor\.js|admin-static-pages\.js|admin-proposals\.js|admin\.css|page-design\.js|page-editor-audit\.js|page-editor-review\.js|page-editor-verify\.js|page-editor-schedule\.js|page-editor-tools\.js|page-editor-status\.js|page-editor-power\.js|page-editor-blocks\.js|page-editor-ui\.js|page-editor\.js|page-editor\.css|video-editor\.css|video-editor-state\.js|video-editor-subtitles\.js|video-editor-render\.js|video-editor-audio\.js|video-editor-export\.js|video-editor-storage\.js|video-editor-tracker\.js|video-editor-shortcuts\.js|video-editor-ui\.js|video-editor\.js|vendor/mp4-muxer\.min\.js|vendor/mp4box\.all\.min\.js)(?:\?v=[A-Za-z0-9_-]+)?')
for source in root.iterdir():
    if not source.is_file() or source.suffix.lower() not in allowed:
        continue
    target = out / source.name
    if source.suffix.lower() in {'.html', '.js'}:
        text = source.read_text(encoding='utf-8-sig')
        if source.name == 'page-editor.html' and 'page-editor-status.js' not in text:
            text = text.replace('</body>', '<script src="page-editor-status.js?v=1"></script>\n<script src="page-editor-tools.js?v=1"></script>\n<script src="page-editor-schedule.js?v=1"></script>\n<script src="page-editor-verify.js?v=1"></script>\n<script src="page-editor-review.js?v=1"></script>\n<script src="page-editor-audit.js?v=1"></script>\n</body>')
        target.write_text(pattern.sub(lambda match: match.group(1) + '?v=' + release, text), encoding='utf-8')
    else:
        shutil.copy2(source, target)
if (root / 'app').is_dir():
    shutil.copytree(root / 'app', out / 'app', ignore=shutil.ignore_patterns('*.sql', '.DS_Store'))
if (root / 'icons').is_dir():
    shutil.copytree(root / 'icons', out / 'icons', ignore=shutil.ignore_patterns('.DS_Store'))
if (root / 'go').is_dir():
    shutil.copytree(root / 'go', out / 'go')  # 카톡 미리보기용 바로가기 페이지
if (root / 'vendor').is_dir():
    shutil.copytree(root / 'vendor', out / 'vendor', ignore=shutil.ignore_patterns('.DS_Store'))
(out / '.nojekyll').touch()
(out / 'release.json').write_text(json.dumps({'commit': release, 'editor': 'page-editor.html'}, indent=2), encoding='utf-8')
required = ['index.html', 'home.css', 'admin.html', 'admin-analytics.js', 'admin-proposals.js', 'form.html', 'form-shared.js', 'admin-forms.js', 'page-editor.html', 'page-editor.js', 'page-editor-audit.js', 'page-editor-review.js', 'page-editor-verify.js', 'page-editor-schedule.js', 'page-editor-tools.js', 'page-editor-status.js', 'page-editor-power.js', 'page-editor-blocks.js', 'page-editor-ui.js', 'page-editor.css', 'page-design.js', 'member-auth.js', 'member-auth.css', 'config.js', 'video-editor.html', 'video-editor.css', 'video-editor-state.js', 'video-editor-subtitles.js', 'video-editor-render.js', 'video-editor-audio.js', 'video-editor-export.js', 'video-editor-storage.js', 'video-editor-tracker.js', 'video-editor-shortcuts.js', 'video-editor-ui.js', 'video-editor.js', 'vendor/mp4-muxer.min.js', 'vendor/mp4box.all.min.js']
missing = [name for name in required if not (out / name).is_file()]
if missing:
    raise RuntimeError('Missing deployment files: ' + ', '.join(missing))
