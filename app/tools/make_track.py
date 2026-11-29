"""Make stable per-frame drone boxes for the HUD video (model + OpenCV tracking).

Per frame:
  1. the YOLO model finds drone boxes (low threshold, every frame);
  2. an OpenCV NanoTrack tracker follows the drone between/through detections;
  3. a model box that agrees with the tracker is fused with it (the model is the
     truth, the tracker fills gaps and keeps the box from jumping); when they
     disagree the tracker is restarted on the model's box (same rule as Prototype/app.py);
  4. a causal One-Euro filter smooths the box (no look-ahead, so it behaves like a live system).
A track starts only after 3 model hits, and is dropped after MAX_COAST frames without a
model box. Output is JSON with boxes normalised to the frame size, one entry per frame.

    python make_track.py --video ../public/DJI_0342_h264.mp4 --out ../public/DJI_0342_track.json
"""
import argparse
import json
import math
import sys
import time
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[3]
PROTO = ROOT / "Prototype"

START_CONF = 0.40       # a model box this strong can start a track
KEEP_CONF = 0.20        # a weaker box can still extend a track
CONFIRM_HITS = 3        # model hits before a track is shown
MAX_COAST = 24          # frames (~1 s) the tracker may carry a track with no model box
W_DET = 0.65            # weight of the model box when fusing with the tracker box


def iou(a, b):
    w = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    h = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = w * h
    return inter / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter + 1e-9)


def centre_dist(a, b):
    return math.hypot((a[0] + a[2] - b[0] - b[2]) / 2, (a[1] + a[3] - b[1] - b[3]) / 2)


def make_tracker():
    bb, hd = PROTO / "trackers" / "nanotrack_backbone_sim.onnx", PROTO / "trackers" / "nanotrack_head_sim.onnx"
    p = cv2.TrackerNano_Params()
    p.backbone, p.neckhead = str(bb), str(hd)
    return cv2.TrackerNano_create(p)


def init_tracker(frame, box):
    H, W = frame.shape[:2]
    x1, y1 = min(max(0, int(box[0])), W - 8), min(max(0, int(box[1])), H - 8)
    x2, y2 = min(W, max(x1 + 8, int(box[2]))), min(H, max(y1 + 8, int(box[3])))
    t = make_tracker()
    t.init(frame, (x1, y1, x2 - x1, y2 - y1))
    return t


def update_tracker(tr, frame):
    ok, (x, y, w, h) = tr.update(frame)
    H, W = frame.shape[:2]
    if not all(math.isfinite(v) for v in (x, y, w, h)) or w < 2 or h < 2 or x + w <= 0 or y + h <= 0 or x >= W or y >= H:
        return None
    return (float(x), float(y), float(x + w), float(y + h))


class OneEuro:
    def __init__(self, mincutoff, beta, dcutoff=1.0):
        self.mc, self.beta, self.dc = mincutoff, beta, dcutoff
        self.x = self.dx = None

    @staticmethod
    def _a(cutoff, dt):
        return 1.0 / (1.0 + 1.0 / (2 * math.pi * cutoff) / dt)

    def __call__(self, x, dt):
        if self.x is None:
            self.x, self.dx = x, 0.0
            return x
        d = (x - self.x) / dt
        self.dx += self._a(self.dc, dt) * (d - self.dx)
        self.x += self._a(self.mc + self.beta * abs(self.dx), dt) * (x - self.x)
        return self.x


class BoxFilter:
    """One-Euro on centre (px) and size (px); heavier on size, which should hardly change."""

    def __init__(self):
        self.f = [OneEuro(1.0, 0.02), OneEuro(1.0, 0.02), OneEuro(0.4, 0.0), OneEuro(0.4, 0.0)]

    def __call__(self, box, dt):
        cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
        w, h = box[2] - box[0], box[3] - box[1]
        cx, cy, w, h = (f(v, dt) for f, v in zip(self.f, (cx, cy, w, h)))
        return (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--video", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", default=str(PROTO / "models" / "yolo_v2.pt"))
    ap.add_argument("--imgsz", type=int, default=960)
    ap.add_argument("--max-frames", type=int)
    ap.add_argument("--preview", help="folder to save annotated frames for checking")
    ap.add_argument("--preview-every", type=int, default=40)
    a = ap.parse_args()

    from ultralytics import YOLO
    model = YOLO(a.model)
    names = getattr(model, "names", {0: "drone"})
    classes = [k for k, v in names.items() if str(v).lower() == "drone"] or list(names)

    cap = cv2.VideoCapture(a.video)
    if not cap.isOpened():
        sys.exit(f"cannot open {a.video}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    if a.preview:
        Path(a.preview).mkdir(parents=True, exist_ok=True)
    dt = 1.0 / fps

    out, raw = [], []                      # out[i] = None | dict(box, conf, src, id)
    cand = []                              # [(frame, box, conf)] hits of a not-yet-confirmed track
    trk = filt = None                      # active tracker / filter
    tid, miss, last_box, last_conf = 0, 0, None, 0.0
    hist = {}                              # frame -> tracker box (for the drift check)
    t0, i = time.time(), 0
    while True:
        ok, frame = cap.read()
        if not ok or (a.max_frames and i >= a.max_frames):
            break
        r = model(frame, imgsz=a.imgsz, conf=KEEP_CONF, verbose=False)[0]
        dets = [(*xy, c) for xy, c, k in zip(r.boxes.xyxy.tolist(), r.boxes.conf.tolist(), r.boxes.cls.tolist())
                if int(k) in classes]
        raw.append([[round(v, 1) for v in d] for d in dets])
        entry = None

        if trk is not None:
            tb = update_tracker(trk, frame)
            ref = tb if tb is not None else last_box
            size = max(ref[2] - ref[0], ref[3] - ref[1], 20)
            near = [d for d in dets if iou(d, ref) > 0.1 or centre_dist(d, ref) < 2 * size]
            det = max(near, key=lambda d: (iou(d, ref), d[4])) if near else None
            if det is not None:
                miss = 0
                if tb is None or iou(det, tb) < 0.5:           # tracker drifted / lost: restart on the model box
                    trk = init_tracker(frame, det[:4])
                    meas = det[:4]
                else:
                    meas = tuple(W_DET * d + (1 - W_DET) * t for d, t in zip(det[:4], tb))
                last_conf, src = det[4], "det"
            else:
                miss += 1
                meas, src = (tb if tb is not None else last_box), "trk"
                if tb is None or miss > MAX_COAST:
                    trk = filt = None                          # lost: drop the track
            if trk is not None:
                last_box = filt(meas, dt)
                entry = dict(box=last_box, conf=last_conf, src=src, id=tid)
        if trk is None:                                        # (re)acquire from confident model boxes
            best = max((d for d in dets if d[4] >= START_CONF), key=lambda d: d[4], default=None)
            if best is not None:
                if cand and (iou(best, cand[-1][1]) > 0.05 or centre_dist(best, cand[-1][1]) < 80) and i - cand[-1][0] <= 3:
                    cand.append((i, best[:4], best[4]))
                else:
                    cand = [(i, best[:4], best[4])]
                if len(cand) >= CONFIRM_HITS:
                    tid += 1
                    trk, miss, filt = init_tracker(frame, best[:4]), 0, BoxFilter()
                    for j, b, c in cand:                       # show the confirmed track from its first hit
                        fb = filt(b, dt)
                        if j < i:
                            out[j] = dict(box=fb, conf=c, src="det", id=tid)   # earlier frames already appended
                        else:
                            entry = dict(box=fb, conf=c, src="det", id=tid)
                    last_box, last_conf = fb, cand[-1][2]
                    cand = []
            elif cand and i - cand[-1][0] > 3:
                cand = []
        out.append(entry)

        if a.preview and i % a.preview_every == 0:
            img = frame.copy()
            for d in dets:
                cv2.rectangle(img, (int(d[0]), int(d[1])), (int(d[2]), int(d[3])), (160, 160, 160), 1)
            if entry:
                b = entry["box"]
                col = (0, 0, 255) if entry["src"] == "det" else (0, 200, 255)
                cv2.rectangle(img, (int(b[0]), int(b[1])), (int(b[2]), int(b[3])), col, 2)
                cv2.putText(img, f"#{entry['id']} {entry['src']} {entry['conf']:.2f}", (int(b[0]), max(12, int(b[1]) - 6)),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.5, col, 1)
            cv2.imwrite(str(Path(a.preview) / f"f{i:04d}.jpg"), img)
        i += 1
        if i % 50 == 0:
            print(f"{i}/{total} frames, {(time.time() - t0) / i * 1000:.0f} ms/frame", flush=True)
    cap.release()

    # report: jitter = std of the 2nd difference of the centre, raw model box vs final box
    def centres(seq):
        return np.array([[(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] for b in seq])
    shown = [e for e in out if e]
    stats = {}
    if len(shown) > 5:
        c_final = centres([e["box"] for e in shown])
        stats["frames_with_box"] = len(shown)
        stats["jitter_final_px"] = round(float(np.std(np.diff(c_final, 2, axis=0))), 2)
        best_raw = [max(d, key=lambda d: d[4]) for d in raw if d]
        if len(best_raw) > 5:
            stats["jitter_raw_model_px"] = round(float(np.std(np.diff(centres(best_raw), 2, axis=0))), 2)
    print(json.dumps(stats))

    res = dict(video=Path(a.video).name, model=Path(a.model).name, imgsz=a.imgsz, fps=fps, width=W, height=H,
               frames=len(out), params=dict(start_conf=START_CONF, keep_conf=KEEP_CONF, confirm_hits=CONFIRM_HITS,
                                            max_coast=MAX_COAST, w_det=W_DET), stats=stats,
               boxes=[None if e is None else [round(e["box"][0] / W, 5), round(e["box"][1] / H, 5),
                                              round(e["box"][2] / W, 5), round(e["box"][3] / H, 5),
                                              round(e["conf"], 3), e["src"], e["id"]] for e in out])
    Path(a.out).write_text(json.dumps(res, separators=(",", ":")))
    Path(a.out).with_suffix(".raw.json").write_text(json.dumps(raw, separators=(",", ":")))
    print(f"wrote {a.out}: {len(shown)}/{len(out)} frames with a box, {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main()
