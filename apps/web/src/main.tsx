import React, { FormEvent, useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import "./styles.css";

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

type VideoJob = {
  id: number;
  video_id: number;
  status: string;
  progress_percentage: number;
  sampling_profile: string;
  created_at: string;
  completed_at?: string | null;
  error_message?: string | null;
};

type Video = {
  id: number;
  original_filename: string;
  storage_path: string;
  file_size: number;
  duration_seconds?: number | null;
  fps?: number | null;
  width?: number | null;
  height?: number | null;
  total_frames?: number | null;
  created_at: string;
};

type VideoEvent = {
  id: number;
  video_id: number;
  job_id: number;
  timestamp_seconds: number;
  frame_index: number;
  event_type: string;
  confidence?: number | null;
  detection_label?: string | null;
  bounding_box_json?: Record<string, number> | null;
  snapshot_path?: string | null;
  created_at: string;
};

type VideoDetection = {
  id: number;
  video_id: number;
  job_id: number;
  timestamp_seconds: number;
  frame_index: number;
  label: string;
  confidence?: number | null;
  bounding_box_json?: Record<string, number> | null;
  detector_name: string;
};

type ProcessingMetric = {
  id: number;
  job_id: number;
  frames_sampled: number;
  frames_processed: number;
  detections_count: number;
  events_count: number;
  processing_duration_seconds?: number | null;
  storage_bytes_created: number;
};

type Zone = {
  id: number;
  video_id: number;
  name: string;
  shape_json: {
    type: string;
    x: number;
    y: number;
    width: number;
    height: number;
  };
};

type StorageReport = {
  uploads: { files: number; bytes: number };
  snapshots: { files: number; bytes: number };
  temp: { files: number; bytes: number };
  total_bytes: number;
};

function App() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videos, setVideos] = useState<Video[]>([]);
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [events, setEvents] = useState<VideoEvent[]>([]);
  const [detections, setDetections] = useState<VideoDetection[]>([]);
  const [metrics, setMetrics] = useState<ProcessingMetric[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [storageReport, setStorageReport] = useState<StorageReport | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<Video | null>(null);
  const [lastJob, setLastJob] = useState<VideoJob | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<VideoEvent | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [message, setMessage] = useState("Ready for MP4 upload.");
  const [eventTypeFilter, setEventTypeFilter] = useState("ALL");
  const [labelFilter, setLabelFilter] = useState("ALL");
  const [minConfidence, setMinConfidence] = useState(0);
  const [zoneDraft, setZoneDraft] = useState({ name: "Entrance Zone", x: 0, y: 0, width: 320, height: 240 });

  const eventTypes = ["ALL", ...Array.from(new Set(events.map((event) => event.event_type)))];
  const labels = ["ALL", ...Array.from(new Set(events.map((event) => event.detection_label).filter(Boolean) as string[]))];

  const filteredEvents = events.filter((event) => {
    const typeMatches = eventTypeFilter === "ALL" || event.event_type === eventTypeFilter;
    const labelMatches = labelFilter === "ALL" || event.detection_label === labelFilter;
    const confidenceMatches = (event.confidence ?? 0) >= minConfidence;
    return typeMatches && labelMatches && confidenceMatches;
  });

  async function refreshVideos() {
    const response = await fetch(`${apiBaseUrl}/api/videos`);
    if (response.ok) {
      const nextVideos: Video[] = await response.json();
      setVideos(nextVideos);
      if (!selectedVideo && nextVideos.length > 0) {
        await selectVideo(nextVideos[0]);
      }
    }
  }

  async function refreshJob(jobId: number) {
    const response = await fetch(`${apiBaseUrl}/api/jobs/${jobId}`);
    if (response.ok) {
      const job: VideoJob = await response.json();
      setLastJob(job);
      if (selectedVideo?.id === job.video_id) {
        await loadVideoAnalytics(job.video_id, job.id);
      }
    }
  }

  async function loadVideoAnalytics(videoId: number, jobId?: number) {
    const [eventsResponse, detectionsResponse, jobsResponse, zonesResponse] = await Promise.all([
      fetch(`${apiBaseUrl}/api/videos/${videoId}/events`),
      fetch(`${apiBaseUrl}/api/videos/${videoId}/detections`),
      fetch(`${apiBaseUrl}/api/videos/${videoId}/jobs`),
      fetch(`${apiBaseUrl}/api/videos/${videoId}/zones`)
    ]);

    if (eventsResponse.ok) {
      setEvents(await eventsResponse.json());
    }
    if (detectionsResponse.ok) {
      setDetections(await detectionsResponse.json());
    }
    if (jobsResponse.ok) {
      const nextJobs: VideoJob[] = await jobsResponse.json();
      setJobs(nextJobs);
      const activeJob = jobId ? nextJobs.find((job) => job.id === jobId) : nextJobs[0];
      setLastJob(activeJob ?? null);
      if (activeJob) {
        const metricsResponse = await fetch(`${apiBaseUrl}/api/jobs/${activeJob.id}/metrics`);
        if (metricsResponse.ok) {
          setMetrics(await metricsResponse.json());
        }
      }
    }
    if (zonesResponse.ok) {
      setZones(await zonesResponse.json());
    }
  }

  async function selectVideo(video: Video) {
    setSelectedVideo(video);
    setSelectedEvent(null);
    await loadVideoAnalytics(video.id);
  }

  useEffect(() => {
    refreshVideos().catch(() => setMessage("API is not reachable yet."));
  }, []);

  useEffect(() => {
    if (!lastJob || ["COMPLETED", "FAILED", "CANCELLED"].includes(lastJob.status)) {
      return;
    }

    const timer = window.setInterval(() => {
      refreshJob(lastJob.id).catch(() => setMessage("Could not refresh job status."));
    }, 1500);

    return () => window.clearInterval(timer);
  }, [lastJob, selectedVideo]);

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFile) {
      setMessage("Choose an MP4 file first.");
      return;
    }

    const formData = new FormData();
    formData.append("file", selectedFile);
    setIsUploading(true);
    setMessage("Uploading video and creating background job...");

    try {
      const response = await fetch(`${apiBaseUrl}/api/videos/upload`, {
        method: "POST",
        body: formData
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.detail ?? "Upload failed.");
      }

      const result: { video_id: number; job_id: number; status: string } = await response.json();
      setMessage(`Video #${result.video_id} uploaded. Job #${result.job_id} is ${result.status}.`);
      await refreshVideos();
      const videoResponse = await fetch(`${apiBaseUrl}/api/videos/${result.video_id}`);
      if (videoResponse.ok) {
        await selectVideo(await videoResponse.json());
      }
      await refreshJob(result.job_id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setIsUploading(false);
    }
  }

  function jumpToEvent(event: VideoEvent) {
    setSelectedEvent(event);
    if (videoRef.current) {
      videoRef.current.currentTime = event.timestamp_seconds;
      videoRef.current.play().catch(() => undefined);
    }
  }

  async function createZone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedVideo) {
      return;
    }
    const response = await fetch(`${apiBaseUrl}/api/videos/${selectedVideo.id}/zones`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(zoneDraft)
    });
    if (response.ok) {
      setMessage("Zone created. Re-process the video to generate zone events.");
      await loadVideoAnalytics(selectedVideo.id);
    } else {
      setMessage("Could not create zone.");
    }
  }

  async function deleteZone(zoneId: number) {
    const response = await fetch(`${apiBaseUrl}/api/zones/${zoneId}`, { method: "DELETE" });
    if (response.ok && selectedVideo) {
      await loadVideoAnalytics(selectedVideo.id);
    }
  }

  async function refreshStorageReport() {
    const response = await fetch(`${apiBaseUrl}/api/admin/storage/report`);
    if (response.ok) {
      setStorageReport(await response.json());
    }
  }

  async function runCleanup() {
    const response = await fetch(`${apiBaseUrl}/api/admin/cleanup/run`, { method: "POST" });
    if (response.ok) {
      const result: {
        files_deleted: number;
        bytes_deleted: number;
        orphan_snapshots_deleted: number;
        orphan_snapshot_bytes_deleted: number;
      } = await response.json();
      setMessage(
        `Cleanup deleted ${result.files_deleted} temp files and ${result.orphan_snapshots_deleted} orphan snapshots.`
      );
      await refreshStorageReport();
    }
  }

  async function reprocessSelectedVideo() {
    if (!selectedVideo) {
      return;
    }
    const response = await fetch(`${apiBaseUrl}/api/videos/${selectedVideo.id}/reprocess`, { method: "POST" });
    if (response.ok) {
      const result: { job_id: number; status: string } = await response.json();
      setMessage(`Reprocess job #${result.job_id} started with status ${result.status}.`);
      await loadVideoAnalytics(selectedVideo.id, result.job_id);
      await refreshJob(result.job_id);
    } else {
      setMessage("Could not start reprocess job.");
    }
  }

  async function cancelLatestJob() {
    if (!lastJob) {
      return;
    }
    const response = await fetch(`${apiBaseUrl}/api/jobs/${lastJob.id}/cancel`, { method: "POST" });
    if (response.ok) {
      setLastJob(await response.json());
      setMessage(`Job #${lastJob.id} cancellation requested.`);
    }
  }

  const latestMetrics = metrics[0];

  return (
    <main className="shell">
      <section className="hero">
        <p className="eyebrow">Asynchronous Batch-Style Processing</p>
        <h1>Video Analytics Platform</h1>
        <p className="lede">
          Upload videos, inspect background job progress, and jump from generated
          timeline events directly into playback moments.
        </p>
      </section>

      <section className="status-card">
        <div>
          <span className="status-dot" />
          Timeline UI cluster ready
        </div>
        <p>{message}</p>
      </section>

      <section className="workspace">
        <form className="upload-card" onSubmit={handleUpload}>
          <label htmlFor="video-upload">Upload MP4 video</label>
          <input
            id="video-upload"
            type="file"
            accept="video/mp4"
            onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
          />
          <button type="submit" disabled={isUploading}>
            {isUploading ? "Uploading..." : "Create async job"}
          </button>
        </form>

        <article className="job-card">
          <span>Latest job</span>
          {lastJob ? (
            <>
              <strong>{lastJob.status}</strong>
              <progress max="100" value={lastJob.progress_percentage} />
              <p>Job #{lastJob.id} for video #{lastJob.video_id}, sampling {lastJob.sampling_profile}</p>
              <div className="inline-actions">
                <button type="button" onClick={reprocessSelectedVideo} disabled={!selectedVideo}>
                  Reprocess video
                </button>
                <button
                  type="button"
                  onClick={cancelLatestJob}
                  disabled={["COMPLETED", "FAILED", "CANCELLED"].includes(lastJob.status)}
                >
                  Cancel job
                </button>
              </div>
            </>
          ) : (
            <p>No job selected yet.</p>
          )}
        </article>
      </section>

      <section className="analytics-layout">
        <aside className="video-list">
          <h2>Uploaded videos</h2>
          {videos.length === 0 ? (
            <p>No videos uploaded yet.</p>
          ) : (
            videos.map((video) => (
              <button
                key={video.id}
                className={`video-row ${selectedVideo?.id === video.id ? "selected" : ""}`}
                type="button"
                onClick={() => selectVideo(video)}
              >
                <strong>{video.original_filename}</strong>
                <span>{Math.round(video.file_size / 1024)} KB</span>
              </button>
            ))
          )}
        </aside>

        <section className="video-detail">
          {selectedVideo ? (
            <>
              <div className="detail-header">
                <div>
                  <p className="eyebrow">Video detail</p>
                  <h2>{selectedVideo.original_filename}</h2>
                </div>
                <div className="metric-pills">
                  <span>{formatDuration(selectedVideo.duration_seconds)}</span>
                  <span>{selectedVideo.fps ? `${Number(selectedVideo.fps).toFixed(1)} fps` : "fps pending"}</span>
                  <span>{selectedVideo.width && selectedVideo.height ? `${selectedVideo.width}x${selectedVideo.height}` : "size pending"}</span>
                </div>
              </div>

              <video
                ref={videoRef}
                className="player"
                controls
                src={mediaUrl(selectedVideo.storage_path)}
              />

              <div className="insight-grid">
                <Metric label="Events" value={events.length} />
                <Metric label="Detections" value={detections.length} />
                <Metric label="Frames" value={latestMetrics?.frames_processed ?? 0} />
                <Metric label="Runtime" value={latestMetrics?.processing_duration_seconds ? `${latestMetrics.processing_duration_seconds}s` : "-"} />
              </div>

              <div className="job-history">
                <p className="eyebrow">Job history</p>
                {jobs.map((job) => (
                  <article key={job.id}>
                    <strong>#{job.id} {job.status}</strong>
                    <span>{job.progress_percentage}%</span>
                  </article>
                ))}
              </div>
            </>
          ) : (
            <p>Select or upload a video to inspect timeline events.</p>
          )}
        </section>
      </section>

      {selectedVideo && (
        <section className="timeline-panel">
          <div className="timeline-header">
            <div>
              <p className="eyebrow">Timeline</p>
              <h2>Events and snapshots</h2>
            </div>
            <div className="filters">
              <select value={eventTypeFilter} onChange={(event) => setEventTypeFilter(event.target.value)}>
                {eventTypes.map((type) => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
              <select value={labelFilter} onChange={(event) => setLabelFilter(event.target.value)}>
                {labels.map((label) => (
                  <option key={label} value={label}>{label}</option>
                ))}
              </select>
              <label>
                Min confidence
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={minConfidence}
                  onChange={(event) => setMinConfidence(Number(event.target.value))}
                />
              </label>
            </div>
          </div>

          <div className="timeline-track">
            {filteredEvents.length === 0 ? (
              <p>No matching events yet.</p>
            ) : (
              filteredEvents.map((event) => (
                <button
                  key={event.id}
                  type="button"
                  className={`event-marker ${selectedEvent?.id === event.id ? "selected" : ""}`}
                  style={{ left: `${timelinePosition(event, selectedVideo)}%` }}
                  onClick={() => jumpToEvent(event)}
                  title={`${event.event_type} at ${event.timestamp_seconds}s`}
                >
                  <span />
                </button>
              ))
            )}
          </div>

          <div className="event-grid">
            <div className="event-list">
              {filteredEvents.map((event) => (
                <button
                  key={event.id}
                  type="button"
                  className={`event-card ${selectedEvent?.id === event.id ? "selected" : ""}`}
                  onClick={() => jumpToEvent(event)}
                >
                  <strong>{event.event_type}</strong>
                  <span>{event.timestamp_seconds.toFixed(2)}s, frame {event.frame_index}</span>
                  <small>{event.detection_label ?? "timeline event"} {formatConfidence(event.confidence)}</small>
                </button>
              ))}
            </div>

            <aside className="snapshot-card">
              <p className="eyebrow">Snapshot preview</p>
              {selectedEvent?.snapshot_path ? (
                <img src={mediaUrl(selectedEvent.snapshot_path)} alt={`${selectedEvent.event_type} snapshot`} />
              ) : (
                <div className="snapshot-empty">Select an event with a snapshot.</div>
              )}
              {selectedEvent && (
                <dl>
                  <dt>Type</dt>
                  <dd>{selectedEvent.event_type}</dd>
                  <dt>Time</dt>
                  <dd>{selectedEvent.timestamp_seconds.toFixed(2)}s</dd>
                  <dt>Confidence</dt>
                  <dd>{formatConfidence(selectedEvent.confidence)}</dd>
                </dl>
              )}
            </aside>
          </div>
        </section>
      )}

      {selectedVideo && (
        <section className="detection-panel">
          <div>
            <p className="eyebrow">Detections</p>
            <h2>Frame-level detection list</h2>
          </div>
          {detections.length === 0 ? (
            <p>No detections yet.</p>
          ) : (
            <div className="detection-table">
              <span>Time</span>
              <span>Label</span>
              <span>Confidence</span>
              <span>Detector</span>
              {detections.slice(0, 80).map((detection) => (
                <React.Fragment key={detection.id}>
                  <button type="button" onClick={() => seekTo(detection.timestamp_seconds)}>
                    {detection.timestamp_seconds.toFixed(2)}s
                  </button>
                  <strong>{detection.label}</strong>
                  <span>{formatConfidence(detection.confidence)}</span>
                  <span>{detection.detector_name}</span>
                </React.Fragment>
              ))}
            </div>
          )}
        </section>
      )}

      {selectedVideo && (
        <section className="ops-grid">
          <article className="zone-panel">
            <div>
              <p className="eyebrow">Zones</p>
              <h2>Rectangle zone detection</h2>
            </div>
            <form className="zone-form" onSubmit={createZone}>
              <input
                value={zoneDraft.name}
                onChange={(event) => setZoneDraft({ ...zoneDraft, name: event.target.value })}
                placeholder="Zone name"
              />
              <input type="number" value={zoneDraft.x} onChange={(event) => setZoneDraft({ ...zoneDraft, x: Number(event.target.value) })} placeholder="x" />
              <input type="number" value={zoneDraft.y} onChange={(event) => setZoneDraft({ ...zoneDraft, y: Number(event.target.value) })} placeholder="y" />
              <input type="number" value={zoneDraft.width} onChange={(event) => setZoneDraft({ ...zoneDraft, width: Number(event.target.value) })} placeholder="width" />
              <input type="number" value={zoneDraft.height} onChange={(event) => setZoneDraft({ ...zoneDraft, height: Number(event.target.value) })} placeholder="height" />
              <button type="submit">Create zone</button>
            </form>
            <div className="zone-list">
              {zones.length === 0 ? (
                <p>No zones yet.</p>
              ) : (
                zones.map((zone) => (
                  <article key={zone.id} className="zone-row">
                    <strong>{zone.name}</strong>
                    <span>
                      x{zone.shape_json.x}, y{zone.shape_json.y}, {zone.shape_json.width}x{zone.shape_json.height}
                    </span>
                    <button type="button" onClick={() => deleteZone(zone.id)}>Delete</button>
                  </article>
                ))
              )}
            </div>
          </article>

          <article className="storage-panel">
            <div>
              <p className="eyebrow">Storage</p>
              <h2>Cleanup and report</h2>
            </div>
            <div className="storage-actions">
              <button type="button" onClick={refreshStorageReport}>Refresh report</button>
              <button type="button" onClick={runCleanup}>Run cleanup</button>
            </div>
            {storageReport ? (
              <div className="storage-grid">
                <Metric label="Uploads" value={formatBytes(storageReport.uploads.bytes)} />
                <Metric label="Snapshots" value={formatBytes(storageReport.snapshots.bytes)} />
                <Metric label="Temp" value={formatBytes(storageReport.temp.bytes)} />
                <Metric label="Total" value={formatBytes(storageReport.total_bytes)} />
              </div>
            ) : (
              <p>Refresh storage report to inspect artifact usage.</p>
            )}
          </article>
        </section>
      )}
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <article className="metric-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  );
}

function seekTo(seconds: number) {
  const player = document.querySelector<HTMLVideoElement>(".player");
  if (player) {
    player.currentTime = seconds;
    player.play().catch(() => undefined);
  }
}

function mediaUrl(path: string) {
  const storageIndex = path.indexOf("/storage/");
  const relativePath = storageIndex >= 0 ? path.slice(storageIndex + "/storage/".length) : path;
  return `${apiBaseUrl}/media/${relativePath.replace(/^\/+/, "")}`;
}

function timelinePosition(event: VideoEvent, video: Video) {
  const duration = Number(video.duration_seconds ?? 0);
  if (!duration) {
    return 0;
  }
  return Math.min(100, Math.max(0, (event.timestamp_seconds / duration) * 100));
}

function formatDuration(duration?: number | null) {
  if (!duration) {
    return "duration pending";
  }
  const minutes = Math.floor(duration / 60);
  const seconds = Math.round(duration % 60);
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function formatConfidence(confidence?: number | null) {
  if (confidence === undefined || confidence === null) {
    return "";
  }
  return `${Math.round(confidence * 100)}%`;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
