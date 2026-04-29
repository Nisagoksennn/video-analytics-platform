# Video Analytics Platform

An asynchronous video analytics platform that accepts uploaded videos, processes them in background jobs, extracts frames, detects motion and objects, generates timeline-based events, and manages processed artifacts with automated cleanup policies.

This project intentionally does not claim realtime processing. The core architecture is uploaded-video, asynchronous batch-style analytics.

## What It Does

- Uploads MP4 videos through a FastAPI endpoint
- Stores uploaded videos on local disk
- Creates background processing jobs with Celery and Redis
- Extracts video metadata with OpenCV
- Samples frames with configurable processing profiles
- Detects motion with OpenCV background subtraction
- Detects objects with a built-in OpenCV fallback and optionally runs YOLO inference when a model path is configured
- Persists detections, events, snapshots, jobs, metrics, and zones in PostgreSQL
- Shows video playback, job progress, job history, event timeline, detection list, filters, and snapshot previews in React
- Supports rectangle zone definitions and emits `ZONE_ENTERED` / `ZONE_EXITED` events
- Emits `HIGH_ACTIVITY_WINDOW` events when activity density crosses the configured threshold
- Cleans temporary artifacts and orphan snapshots with scheduled and manual cleanup flows

## Architecture

- `apps/api`: FastAPI service for uploads, metadata, jobs, events, detections, zones, storage reports, and cleanup
- `apps/worker`: Celery worker and scheduler for video processing and cleanup
- `apps/web`: React + Vite dashboard for upload, playback, timeline, zones, and storage operations
- `infra/postgres/init`: PostgreSQL schema bootstrap
- `storage/uploads`: uploaded videos
- `storage/snapshots`: event snapshots
- `storage/temp`: temporary frame artifacts

## Stack

- FastAPI
- Celery
- Redis
- PostgreSQL
- OpenCV
- Optional YOLO via OpenCV DNN
- React + Vite
- Docker Compose

## Local Run

```bash
cp .env.example .env
docker compose up --build
```

Open:

- Web UI: `http://localhost:3010`
- API docs: `http://localhost:8010/docs`
- API health: `http://localhost:8010/health`

## Demo Flow

1. Generate a small demo MP4:

```bash
python scripts/create_demo_video.py
```

2. Start the stack:

```bash
docker compose up --build
```

3. Upload `storage/demo/demo-motion.mp4` in the UI.
4. Watch the job move through `PROCESSING` and `COMPLETED`.
5. Open the selected video detail panel.
6. Inspect timeline events and snapshots.
7. Create a rectangle zone, then upload/process another demo video to generate zone events.
8. Refresh storage report and run cleanup from the UI.

## API Highlights

- `POST /api/videos/upload`
- `GET /api/videos`
- `GET /api/videos/{video_id}`
- `GET /api/videos/{video_id}/jobs`
- `GET /api/jobs/{job_id}`
- `POST /api/jobs/{job_id}/cancel`
- `POST /api/videos/{video_id}/reprocess`
- `GET /api/jobs/{job_id}/metrics`
- `GET /api/videos/{video_id}/events`
- `GET /api/videos/{video_id}/detections`
- `POST /api/videos/{video_id}/zones`
- `GET /api/videos/{video_id}/zones`
- `DELETE /api/zones/{zone_id}`
- `POST /api/admin/cleanup/run`
- `GET /api/admin/storage/report`

## Sampling Profiles

- `LOW`: 1 frame per second
- `MEDIUM`: 2 frames per second
- `HIGH`: 5 frames per second

Default profile: `MEDIUM`

## Detection Strategy

Motion detection and a lightweight OpenCV object/person fallback work without extra model files. This keeps the demo self-contained.

To enable stronger object/person inference, mount or copy an OpenCV-compatible YOLO/ONNX model and configure:

```env
YOLO_MODEL_PATH=/app/models/yolo.onnx
YOLO_LABELS_PATH=/app/models/coco.names
YOLO_CONFIDENCE_THRESHOLD=0.45
```

If no model is configured, the worker gracefully continues with motion detection, built-in object/person fallback detection, events, snapshots, and metrics.

## Event Types

- `MOTION_STARTED`
- `MOTION_ENDED`
- `PERSON_DETECTED`
- `OBJECT_DETECTED`
- `ZONE_ENTERED`
- `ZONE_EXITED`
- `HIGH_ACTIVITY_WINDOW`

## Storage Management

Storage Management: automatic cleanup of temporary artifacts and old processed snapshots.

The platform includes:

- Scheduled Celery cleanup task
- Manual cleanup endpoint
- UI cleanup action
- Storage report for uploads, snapshots, temp files, and total usage
- Job-level temp frame cleanup after successful processing
- Orphan snapshot cleanup when files are no longer referenced by timeline events

## Screenshots

- [Dashboard Preview](docs/screenshots/dashboard-preview.svg)
- [Timeline Preview](docs/screenshots/timeline-preview.svg)

## Not In Scope

- Live webcam stream
- WebRTC
- WebSocket-based realtime result feed
- Multi-camera distributed processing
- Custom model training
- Face recognition
- Identity tracking
