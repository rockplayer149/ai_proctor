# 🛡️ ExamGuard AI Proctor

> **AI-Powered Autonomous Exam Proctoring System** — No teacher supervision needed.  
> Real-time vision, audio, and behavioral analysis for exam integrity.

![Electron](https://img.shields.io/badge/Electron-30-47848F?logo=electron)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react)
![Python](https://img.shields.io/badge/Python-3.10+-3776AB?logo=python)
![MediaPipe](https://img.shields.io/badge/MediaPipe-FaceMesh-FF6F00)
![YOLOv8](https://img.shields.io/badge/YOLOv8-Object_Detection-00FFFF)

---

## ✨ Features

### 👁️ Smart Iris & Gaze Tracking
- **478-point FaceMesh** with iris landmarks (468–477)
- **Multi-signal fusion**: iris position (65%) + blendshape eye direction (35%)
- **EMA smoothing** filter for jitter-free tracking
- **5 gaze levels**: Focused → Mild → Moderate → Severe → Extreme
- Tracks eye direction changes per minute, screen focus percentage

### 🎯 Head Pose Estimation
- **solvePnP** with 6 facial anchor points → Euler angles (yaw, pitch, roll)
- Head turn detection (left/right/up/down) with sustained timers
- Erratic movement velocity tracking

### 🔍 Object Detection (Dual Camera)
- **Face camera** (YOLOv8n): Detects phones, books, laptops, tablets, secondary screens
- **Desk camera** (optional 2nd USB camera): Monitors hands/desk for unauthorized items
- **Smart persistence**: 3 detections in 6 seconds confirms an object (eliminates false positives)
- **Proximity analysis**: Distinguishes "holding phone" vs "phone on desk"

### 🎤 Voice Detection
- **Silero VAD** (primary, high accuracy) with `trust_repo` auto-loading
- **Energy-based VAD** fallback using spectral centroid analysis
- Detects: voice activity, sustained talking, whispering, multiple speakers

### 🧠 Compound Behavior Flags
| Flag | Trigger |
|------|---------|
| `reading_notes` | Head down + gaze down + eyes open |
| `whispering_detected` | Head turned + voice active |
| `phone_call_suspected` | Phone detected + head turned + voice |
| `impersonation_suspected` | Identity mismatch + face present |
| `sustained_gaze_off_screen` | Eyes + head turned same direction |
| `repeated_avoidance` | >5 gaze-off events in 60 seconds |

### 🔒 System Lockdown
- Window focus monitoring (tab/app switching detection)
- Clipboard monitoring
- Keyboard shortcut blocking (Alt+Tab, Win key, etc.)
- Typing pattern analysis (paste detection, AI-generated text detection)

### 📊 Auto-Generated Reports
- PDF integrity reports with risk scores per category
- Evidence snapshots with timestamps
- 40+ scenario descriptions with severity levels

---

## 📋 Prerequisites

| Software | Version | Download |
|----------|---------|----------|
| **Node.js** | v18 or later | [nodejs.org](https://nodejs.org/) |
| **Python** | 3.10 or later | [python.org](https://www.python.org/downloads/) |
| **Git** | Latest | [git-scm.com](https://git-scm.com/) |

> ⚠️ **Python**: Make sure to check **"Add Python to PATH"** during installation.

---

## 🚀 Quick Install

### Windows (Recommended)

```bash
# 1. Clone the repository
git clone https://github.com/rockplayer149/ai_proctor.git
cd ai_proctor

# 2. Run the installer (does everything automatically)
install.bat
```

The installer will:
- ✅ Install Node.js dependencies
- ✅ Create Python virtual environment
- ✅ Install Python AI/ML packages (MediaPipe, YOLOv8, PyTorch, etc.)
- ✅ Download AI models (~15MB)
- ✅ Initialize the database

### Manual Install (Windows/Linux/Mac)

```bash
# 1. Clone
git clone https://github.com/rockplayer149/ai_proctor.git
cd ai_proctor

# 2. Install Node.js dependencies
npm install

# 3. Set up Python virtual environment
python -m venv python/venv

# 4. Activate virtual environment
# Windows:
python\venv\Scripts\activate
# Linux/Mac:
source python/venv/bin/activate

# 5. Install Python dependencies
pip install -r python/requirements.txt

# 6. Download AI models
python -c "from ultralytics import YOLO; YOLO('yolov8n.pt')"
# Move yolov8n.pt to python/ folder if needed

# 7. Download MediaPipe face model (if not included)
# Windows PowerShell:
Invoke-WebRequest -Uri "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task" -OutFile "python/models/face_landmarker.task"
# Linux/Mac:
curl -o python/models/face_landmarker.task "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task"

# 8. Pre-load Silero VAD
python -c "import torch; torch.hub.load('snakers4/silero-vad', 'silero_vad', onnx=True, trust_repo=True)"

# 9. Initialize database
node scripts/init-db.js
```

---

## ▶️ Running

```bash
# Start the application (opens Electron window)
npm run dev
```

### Default Login Credentials

| Role | Email | Password |
|------|-------|----------|
| **Teacher** | `admin@examguard.local` | `Admin@1234` |

> Create student accounts from the Teacher Dashboard, or students can self-register.

---

## 🏗️ Project Structure

```
examguard/
├── electron/               # Electron main process
│   ├── main.js             # App entry, window management, lockdown
│   └── preload.js          # IPC bridge to renderer
├── renderer/               # React frontend (Vite)
│   └── src/
│       ├── pages/
│       │   ├── student/    # ExamView, StudentDashboard
│       │   └── teacher/    # TeacherDashboard, ExamManager
│       ├── hooks/          # useAuth, useDetection, useSession
│       └── index.css       # Design system
├── python/                 # Python AI backend (FastAPI sidecar)
│   ├── main.py             # API endpoints
│   ├── detectors/
│   │   ├── vision.py       # Face, gaze, head pose, YOLO
│   │   ├── audio.py        # Voice detection (Silero VAD)
│   │   ├── hand.py         # Desk camera detector
│   │   ├── typing.py       # Typing pattern analysis
│   │   └── risk_engine.py  # Composite risk scoring
│   ├── models/             # AI model files
│   └── requirements.txt    # Python dependencies
├── db/
│   └── schema.sql          # SQLite schema
├── scripts/
│   └── init-db.js          # Database initialization
├── config.json             # App configuration
├── install.bat             # Windows auto-installer
├── package.json            # Node.js config
└── vite.config.js          # Vite bundler config
```

---

## ⚙️ Configuration

Edit `config.json` to customize thresholds:

```json
{
  "risk_thresholds": {
    "amber": 31,
    "red": 61,
    "critical": 81
  },
  "voice_detection_min_seconds": 1.5,
  "voice_transcription": false
}
```

---

## 🔧 Troubleshooting

| Issue | Fix |
|-------|-----|
| `npm install` fails | Make sure Node.js v18+ is installed |
| Python venv errors | Use `python -m venv python/venv` (not `python3`) |
| Camera not working | Allow camera permission in OS settings |
| No audio detection | Check microphone permissions, ensure `sounddevice` is installed |
| Models not loading | Run `install.bat` again to re-download models |
| Database errors | Delete `data/examguard.db` and run `node scripts/init-db.js` |

---

## 📝 Tech Stack

| Layer | Technology |
|-------|-----------|
| Desktop | Electron 30 |
| Frontend | React 18 + Vite |
| Backend | Python FastAPI (sidecar on port 8321) |
| Face AI | MediaPipe FaceMesh (478 landmarks + iris) |
| Object AI | YOLOv8n (COCO 80-class) |
| Voice AI | Silero VAD + Energy-based fallback |
| Database | SQLite (via sql.js) |
| Styling | Custom CSS design system (glassmorphism) |

---

## 📄 License

MIT License — see [LICENSE](LICENSE) for details.

---

<p align="center">
  Built with ❤️ for exam integrity
</p>
