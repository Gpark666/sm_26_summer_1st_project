$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
& .\.venv\Scripts\python.exe -m PyInstaller --noconfirm --clean --onedir --name cctv-backend --paths . --distpath front-end/build/backend --workpath front-end/build/pyinstaller --specpath packaging --hidden-import sqlalchemy.dialects.sqlite.pysqlite --collect-all av --collect-all aiortc --collect-all pylibsrtp --collect-all uvicorn --collect-all cv2 backend/desktop_entry.py
if ($LASTEXITCODE -ne 0) { throw 'Backend build failed' }
