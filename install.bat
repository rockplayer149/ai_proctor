@echo off
REM ═══════════════════════════════════════════════════════
REM  ExamGuard — Windows Installation Script
REM  Run this script to set up ExamGuard on a new machine
REM ═══════════════════════════════════════════════════════

echo.
echo  ======================================
echo   ExamGuard AI Proctor — Installation
echo  ======================================
echo.

REM ─── Check Node.js ──────────────────────────────────
where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Node.js is not installed!
    echo         Download from: https://nodejs.org/en/download
    echo         Install Node.js v18 or later, then run this script again.
    pause
    exit /b 1
)
for /f "tokens=*" %%i in ('node -v') do echo [OK] Node.js %%i found

REM ─── Check Python ───────────────────────────────────
where python >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Python is not installed!
    echo         Download from: https://www.python.org/downloads/
    echo         Install Python 3.10+ and check "Add to PATH" during install.
    pause
    exit /b 1
)
for /f "tokens=*" %%i in ('python --version') do echo [OK] %%i found

REM ─── Step 1: Install Node.js dependencies ──────────
echo.
echo [1/5] Installing Node.js dependencies...
call npm install
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] npm install failed!
    pause
    exit /b 1
)
echo [OK] Node.js dependencies installed

REM ─── Step 2: Create Python virtual environment ─────
echo.
echo [2/5] Setting up Python virtual environment...
if not exist "python\venv" (
    python -m venv python\venv
    if %ERRORLEVEL% NEQ 0 (
        echo [ERROR] Failed to create virtual environment!
        pause
        exit /b 1
    )
    echo [OK] Virtual environment created
) else (
    echo [OK] Virtual environment already exists
)

REM ─── Step 3: Install Python dependencies ───────────
echo.
echo [3/5] Installing Python dependencies (this may take a few minutes)...
call python\venv\Scripts\pip install -r python\requirements.txt
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Python dependency installation failed!
    pause
    exit /b 1
)
echo [OK] Python dependencies installed

REM ─── Step 4: Download AI models ────────────────────
echo.
echo [4/5] Downloading AI models...

REM Download YOLOv8n if not present
if not exist "python\yolov8n.pt" (
    echo      Downloading YOLOv8n model...
    call python\venv\Scripts\python -c "from ultralytics import YOLO; YOLO('yolov8n.pt')"
    if exist "yolov8n.pt" move yolov8n.pt python\yolov8n.pt
    echo [OK] YOLOv8n downloaded
) else (
    echo [OK] YOLOv8n already exists
)

REM Download MediaPipe face model if not present
if not exist "python\models\face_landmarker.task" (
    echo      Downloading MediaPipe Face Landmarker model...
    if not exist "python\models" mkdir python\models
    powershell -Command "Invoke-WebRequest -Uri 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task' -OutFile 'python\models\face_landmarker.task'"
    echo [OK] MediaPipe model downloaded
) else (
    echo [OK] MediaPipe model already exists
)

REM Pre-download Silero VAD
echo      Pre-loading Silero VAD model...
call python\venv\Scripts\python -c "import torch; torch.hub.load('snakers4/silero-vad', 'silero_vad', onnx=True, trust_repo=True)" 2>nul
echo [OK] Silero VAD cached

REM ─── Step 5: Initialize database ───────────────────
echo.
echo [5/5] Initializing database...
call node scripts\init-db.js
echo [OK] Database initialized

REM ─── Done ──────────────────────────────────────────
echo.
echo  ======================================
echo   Installation Complete!
echo  ======================================
echo.
echo  To start ExamGuard:
echo    npm run dev
echo.
echo  Default Teacher Login:
echo    Email:    admin@examguard.local
echo    Password: Admin@1234
echo.
pause
