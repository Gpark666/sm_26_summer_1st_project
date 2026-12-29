import logging
import unittest
from unittest.mock import patch
from backend.units.logging_setup import PollingAccessFilter


class LoggingTests(unittest.TestCase):
    def test_only_successful_polling_is_hidden(self):
        quiet = PollingAccessFilter()
        for method, path, code, expected in [
            ('GET', '/video/cameras/a/detections', 200, False),
            ('OPTIONS', '/video/cameras', 200, False),
            ('GET', '/auth/session', 200, False),
            ('GET', '/video/cameras/a/detections', 401, True),
            ('POST', '/detect', 500, True),
            ('POST', '/auth/token', 200, True),
        ]:
            record = logging.LogRecord('uvicorn.access', 20, '', 0, '%s %s %s %s %s',
                                       ('local', method, path, '1.1', code), None)
            with self.subTest(path=path, code=code), patch.dict('os.environ', {'VERBOSE_HTTP_LOGS': '0'}):
                self.assertEqual(quiet.filter(record), expected)
