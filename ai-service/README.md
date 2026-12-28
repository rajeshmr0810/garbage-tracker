# CleanWard Optional AI Garbage Detection Service

Optional Python microservice (`FastAPI` + `YOLOv8`) for automatic photo triage on resident overflow reports.

When this service is **not** running, the Node.js backend safely falls back to `manual_review` for ward admin review.

## Setup (optional)
```bash
cd ai-service
pip install fastapi uvicorn pillow ultralytics
uvicorn app:app --host 0.0.0.0 --port 8000
```

Then set in `cleanward-backend/.env`:
```env
AI_SERVICE_URL=http://localhost:8000
```
