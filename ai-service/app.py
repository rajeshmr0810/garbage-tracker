"""
Optional CleanWard AI Garbage Detection Microservice (FastAPI + YOLOv8).
Start separately and set AI_SERVICE_URL=http://localhost:8000 in cleanward-backend/.env.
When this service is NOT running, CleanWard safely flags overflow photos as `manual_review`.
"""

import base64
import io
import os
from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(title="CleanWard AI Garbage Detection Service", version="1.0.0")

model = None
MODEL_PATH = os.getenv("YOLO_MODEL_PATH", "yolov8n.pt")


def get_model():
    global model
    if model is None:
        from ultralytics import YOLO
        model = YOLO(MODEL_PATH)
    return model


class DetectRequest(BaseModel):
    image: str
    category: str = ""
    areaId: str = ""


@app.get("/health")
def health():
    return {"ok": True, "service": "cleanward-ai", "model": MODEL_PATH}


@app.post("/detect")
def detect(req: DetectRequest):
    from PIL import Image

    data = req.image
    if "," in data:
        data = data.split(",", 1)[1]
    raw = base64.b64decode(data)
    img = Image.open(io.BytesIO(raw)).convert("RGB")

    results = get_model()(img, conf=0.25)
    labels = []
    max_conf = 0.0
    for r in results:
        for box in r.boxes:
            cls_name = r.names[int(box.cls[0])]
            conf = float(box.conf[0])
            labels.append(cls_name)
            max_conf = max(max_conf, conf)

    unique_labels = sorted(set(labels))
    flagged = len(unique_labels) > 0 and max_conf >= 0.35
    suggested = "High" if max_conf >= 0.7 else "Medium" if flagged else "Low"

    return {
        "flagged": flagged,
        "model": MODEL_PATH,
        "labels": unique_labels[:8],
        "confidence": round(max_conf, 3),
        "suggestedSeverity": suggested,
        "note": f"Detected {len(unique_labels)} object class(es) with max confidence {max_conf:.2f}."
    }
