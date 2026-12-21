"""Loopback-only DAV transport tests. No user config, proxy, or credentials."""
import http.server
import importlib.machinery
import importlib.util
import pathlib
import threading
import time
import unittest
from unittest.mock import patch
from xml.sax.saxutils import escape

loader = importlib.machinery.SourceFileLoader('client', str(pathlib.Path(__file__).resolve().parents[1] / 'scripts/caldav-tasks'))
client = importlib.util.module_from_spec(importlib.util.spec_from_loader('client', loader))
loader.exec_module(client)


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, body=b''):
        self.send_response(status)
        self.send_header('ETag', self.server.tag)
        self.end_headers()
        self.wfile.write(body)

    def do_REPORT(self):
        self.rfile.read(int(self.headers['Content-Length']))
        if self.server.offline:
            return self.reply(503)
        s = self.server
        self.reply(207, ('<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">'
                         '<d:response><d:href>%s</d:href><d:getetag>%s</d:getetag>'
                         '<c:calendar-data>%s</c:calendar-data></d:response></d:multistatus>' %
                         (s.href, s.tag, escape(s.body.decode()))).encode())

    def do_GET(self):
        if self.server.slow:
            time.sleep(0.5)
            return
        self.reply(200, self.server.body)

    def do_PUT(self):
        s = self.server
        data = self.rfile.read(int(self.headers['Content-Length']))
        s.writes.append((self.headers.get('If-Match'), self.headers.get('If-None-Match')))
        if s.race:
            s.tag = '"phone"'
            s.body = s.body.replace(b'Original', b'Phone')
        if self.headers.get('If-Match') not in (None, s.tag):
            return self.reply(412)
        s.href, s.body, s.tag = self.path, data, '"saved"'
        if s.drop:
            s.offline = True
            self.close_connection = True
            return
        self.reply(201)


class Transport(unittest.TestCase):
    def setUp(self):
        s = self.server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        s.href, s.tag = '/list/a.ics', '"original"'
        s.body = b'BEGIN:VCALENDAR\r\nBEGIN:VTODO\r\nUID:a\r\nSUMMARY:Original\r\nEND:VTODO\r\nEND:VCALENDAR\r\n'
        s.slow = s.race = s.drop = s.offline = False
        s.writes = []
        threading.Thread(target=s.serve_forever, args=(0.02,), daemon=True).start()
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        # Redirect only this test instance; production still requires HTTPS.
        self.dav = client.Dav('https://example.invalid/list/', 'test', 'test')
        self.dav.origin = 'http://127.0.0.1:%d' % s.server_port
        self.dav.url = self.dav.origin + self.dav.path
        opener = client.urllib.request.build_opener(client.urllib.request.ProxyHandler({}))
        redirect = patch.object(client.urllib.request, 'urlopen', opener.open)
        redirect.start()
        self.addCleanup(redirect.stop)

    def call(self, *argv):
        return client.operation_result(self.dav, client.build_parser().parse_args(argv))

    def update(self):
        return self.call('update', '--href', self.server.href, '--etag', '"original"', '--summary', 'Draft')

    def test_race(self):
        self.server.race = True
        result = self.update()
        self.assertEqual(result['kind'], 'conflict')
        self.assertEqual(result['tasks'][0]['summary'], 'Phone')
        self.assertEqual(self.server.writes, [('"original"', None)])

    def test_get_timeout(self):
        self.server.slow = True
        with patch.object(client, 'TIMEOUT', 0.15):
            result = self.update()
        self.assertEqual(result['kind'], 'network')
        self.assertFalse(self.server.writes)
        self.assertTrue(result['refreshed'])

    def test_reconnect_after_lost_create_response(self):
        self.server.drop = True
        result = self.call('create', '--summary', 'New')
        self.assertTrue(result['unknown'])
        self.assertFalse(result['refreshed'])
        self.server.offline = False
        self.assertEqual([t['summary'] for t in self.call('list')['tasks']], ['New'])
        self.assertEqual(self.server.writes, [(None, '*')])


if __name__ == '__main__':
    unittest.main()
