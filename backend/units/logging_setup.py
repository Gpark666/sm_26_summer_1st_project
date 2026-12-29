"""Suppress successful polling noise; retain errors and authentication changes."""
import logging
import os


class PollingAccessFilter(logging.Filter):
    def filter(self, record):
        if os.getenv('VERBOSE_HTTP_LOGS') == '1':
            return True
        args = record.args
        if not isinstance(args, tuple) or len(args) != 5:
            return True
        _, method, url, _, status = args
        path = str(url).split('?', 1)[0]
        noisy = method == 'OPTIONS' or path in ('/detect', '/auth/session') or path.endswith('/detections')
        return not (noisy and 200 <= int(status) < 400)


def configure_logging():
    logger = logging.getLogger('uvicorn.access')
    if not any(isinstance(item, PollingAccessFilter) for item in logger.filters):
        logger.addFilter(PollingAccessFilter())
    logging.getLogger('httpx').setLevel(logging.WARNING)
