# Static server that sends GitHub Pages' caching header (max-age=600) so stale-HTTP-cache cases reproduce.
import http.server, functools, sys
class H(http.server.SimpleHTTPRequestHandler):
    # GitHub Pages validates by content (ETag); never answer 304 from file timestamps (old-build copies are newer on disk)
    def send_head(self):
        if 'If-Modified-Since' in self.headers: del self.headers['If-Modified-Since']
        return super().send_head()
    def end_headers(self):
        self.send_header('Cache-Control', 'max-age=600')
        super().end_headers()
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(('', int(sys.argv[2])), functools.partial(H, directory=sys.argv[1])).serve_forever()
