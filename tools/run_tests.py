"""Прогон всех тестовых страниц в безголовом браузере: движок, сквозной тест интерфейса, вёрстка и контраст.

Запуск из корня проекта (нужен только Python 3 и Chrome, Chromium или Edge):
    python tools/run_tests.py

Скрипт сам поднимает локальный сервер, открывает tests/tests.html, tests/ui.html и tests/layout.html
и читает итог со страницы. Код выхода 0 — всё прошло, 1 — есть провалы. Так же тесты запускаются на GitHub
при каждом изменении (.github/workflows/tests.yml).
"""
import html
import http.server
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from functools import partial

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = ['tests', 'ui', 'layout']
CANDIDATES = [
    os.environ.get('CHROME', ''),
    'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser',
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    r'C:\Program Files\Google\Chrome\Application\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]


def find_browser():
    for c in CANDIDATES:
        if not c:
            continue
        path = shutil.which(c) or (c if os.path.exists(c) else None)
        if path:
            return path
    sys.exit('Не найден Chrome, Chromium или Edge. Укажите путь в переменной CHROME.')


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    # Многопоточный сервер: браузер грузит скрипты параллельно, однопоточный терял запросы
    handler = partial(Quiet, directory=ROOT)
    http.server.ThreadingHTTPServer.request_queue_size = 64
    httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def run_page(browser, port, page):
    profile = tempfile.mkdtemp(prefix='nns-test-')
    try:
        cmd = [browser, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
               '--no-sandbox', f'--user-data-dir={profile}', '--virtual-time-budget=150000',
               '--dump-dom', f'http://127.0.0.1:{port}/tests/{page}.html']
        out = subprocess.run(cmd, capture_output=True, timeout=600).stdout.decode('utf-8', 'replace')
    finally:
        shutil.rmtree(profile, ignore_errors=True)
    m = re.search(r'<p id="summary" class="(ok|fail)"[^>]*>(.*?)</p>', out, re.S)
    if not m:
        return False, 'страница не дошла до итога', []
    body = out.split('<script', 1)[0]  # шаблоны в тексте скрипта — не результаты
    fails = [html.unescape(re.sub(r'<[^>]+>', ' ', x)).strip() for x in re.findall(r'<(?:li|div) class="fail"[^>]*>(.*?)</(?:li|div)>', body, re.S)]
    return m.group(1) == 'ok', html.unescape(m.group(2)).strip(), fails


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    browser = find_browser()
    httpd = serve()
    port = httpd.server_address[1]
    ok_all = True
    for page in PAGES:
        ok, summary, fails = run_page(browser, port, page)
        ok_all &= ok
        print(f'{"✓" if ok else "✗"} {page}: {summary}')
        for f in fails[:20]:
            print('    ', re.sub(r'\s+', ' ', f)[:300])
    httpd.shutdown()
    sys.exit(0 if ok_all else 1)


if __name__ == '__main__':
    main()
