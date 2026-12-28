"""Packaged local backend. Credentials arrive over the parent pipe, never argv."""
import json
import os
import socket
import sys
import threading


def main():
    config = json.loads(sys.stdin.readline())
    for key in ("JWT_SECRET_KEY", "AUTH_USERNAME", "AUTH_PASSWORD", "CCTV_CAMERA_FILE"):
        os.environ[key] = config[key]
    import uvicorn
    from backend.main import app
    listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    listener.bind(("127.0.0.1", 0))
    listener.listen(128)
    port = listener.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", access_log=False))
    def watch_parent():
        sys.stdin.read()
        server.should_exit = True
    threading.Thread(target=watch_parent, daemon=True).start()
    print(json.dumps({"port": port}), flush=True)
    server.run(sockets=[listener])


if __name__ == "__main__":
    main()
