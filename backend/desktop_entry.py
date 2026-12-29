"""Run the embedded server on a loopback port owned by the Electron process."""
import json
import os
from pathlib import Path
import socket
import sys
import threading

import uvicorn
from fastapi import FastAPI
from sqlalchemy.engine import URL


def configure_desktop(config: dict[str, str]) -> tuple[FastAPI, bool]:
    cameras = Path(config["CCTV_CAMERA_FILE"])
    database = cameras.with_name("accounts.sqlite3")
    os.environ["CCTV_CAMERA_FILE"] = str(cameras)
    os.environ["DATABASE_URL"] = str(URL.create("sqlite", database=str(database)))

    # Camera storage is configured when backend.main imports the video router.
    from backend.main import app
    from backend.db.database import create_db_session, initialize_database
    from backend.routers.desktop_setup_router import create_setup_router
    from backend.services.auth_services import has_users

    app.state.desktop = True
    initialize_database()
    with create_db_session() as db:
        needs_admin = not has_users(db)
    if needs_admin:
        app.include_router(create_setup_router(config["setupKey"]))
    return app, needs_admin


def watch_parent(server: uvicorn.Server) -> None:
    sys.stdin.buffer.read()
    server.should_exit = True


def main() -> None:
    app, needs_admin = configure_desktop(json.loads(sys.stdin.buffer.readline()))
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen(128)
        host, port = listener.getsockname()
        server = uvicorn.Server(
            uvicorn.Config(app, host=host, port=port, log_level="warning", access_log=False)
        )
        threading.Thread(target=watch_parent, args=(server,), daemon=True).start()
        print(json.dumps({"port": port, "needsAdmin": needs_admin}), flush=True)
        server.run(sockets=[listener])


if __name__ == "__main__":
    main()
