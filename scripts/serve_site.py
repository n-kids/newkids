from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
import sys


class CleanUrlHTTPRequestHandler(SimpleHTTPRequestHandler):
    """Static server matching GitHub Pages extensionless .html resolution."""

    def translate_path(self, path):
        resolved = super().translate_path(path)
        if not os.path.exists(resolved) and not resolved.endswith('.html'):
            candidate = resolved + '.html'
            if os.path.isfile(candidate):
                return candidate
        return resolved

    def log_message(self, format, *args):
        pass


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    directory = sys.argv[2] if len(sys.argv) > 2 else '_site'
    handler = partial(CleanUrlHTTPRequestHandler, directory=directory)
    server = ThreadingHTTPServer(('127.0.0.1', port), handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
