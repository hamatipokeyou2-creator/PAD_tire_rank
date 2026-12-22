"""Serve this copy on the loopback interface and open the default browser."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser

directory = Path(__file__).resolve().parent / "dist"
handler = partial(SimpleHTTPRequestHandler, directory=str(directory))
try:
    server = ThreadingHTTPServer(("127.0.0.1", 8765), handler)
except OSError:
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)

with server:
    url = f"http://127.0.0.1:{server.server_port}/"
    print(f"Open {url}  (Ctrl+C to stop)", flush=True)
    webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
