import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus, RotateCw, X } from "lucide-react";
import { useDailyCallObject } from "../../hooks/useDailyCallObject";
import { Spinner } from "../ui";

// Cardboard lenses sit about 64 mm apart, so each lens centre is ~32 mm from the
// middle of the screen. Phones render roughly 6 CSS px per mm.
const HALF_LENS_GAP_PX = 32 * 6;
const SHIFT_STEP_PX = 6;
const SHIFT_LIMIT_PX = 120;
const SHIFT_KEY = "vr-lens-shift";
const CONTROLS_MS = 3500;

const readShift = () => {
  const saved = Number(localStorage.getItem(SHIFT_KEY));
  return Number.isFinite(saved) ? saved : 0;
};

const usePortrait = () => {
  const query = "(orientation: portrait)";
  const [portrait, setPortrait] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setPortrait(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return portrait;
};

// Width of one eye in CSS px, kept current across rotations and resizes.
const useEyeWidth = (ref) => {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width / 2));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
};

/** Fullscreen, landscape lock and screen-on while VR is open; all best effort. */
const useImmersive = (ref, onExit) => {
  useEffect(() => {
    const el = ref.current;
    let wakeLock = null;
    let enteredFullscreen = false;

    const onFullscreenChange = () => {
      if (document.fullscreenElement) enteredFullscreen = true;
      // Android back gesture leaves fullscreen: treat it as leaving VR.
      else if (enteredFullscreen) onExit();
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);

    (async () => {
      try {
        await el?.requestFullscreen?.({ navigationUI: "hide" });
        await screen.orientation?.lock?.("landscape");
      } catch {
        // iOS Safari has neither; the rotate hint covers it.
      }
      try {
        wakeLock = await navigator.wakeLock?.request("screen");
      } catch {
        // Not supported or denied; the screen may dim on its own.
      }
    })();

    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      wakeLock?.release().catch(() => {});
      try {
        screen.orientation?.unlock?.();
      } catch {
        // Nothing was locked.
      }
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [ref, onExit]);
};

// Keep each lens centre at least this far from the edges of its half.
const MIN_EDGE_PX = 60;
// Leave a little black around the picture so the lens edge doesn't clip it.
const PICTURE_SCALE = 0.94;

/**
 * Where the picture goes inside one eye: centred on the lens, as wide as it can be
 * without crossing either edge of that half, so nothing is ever cut off.
 * `lensFromMiddle` is the lens centre's distance from the middle divider.
 */
const eyeBox = (eyeWidth, lensFromMiddle, side) => {
  if (!eyeWidth) return { left: 0, width: "100%" };
  const fromMiddle = Math.max(MIN_EDGE_PX, Math.min(eyeWidth - MIN_EDGE_PX, lensFromMiddle));
  const centre = side === "left" ? eyeWidth - fromMiddle : fromMiddle;
  const width = 2 * Math.min(fromMiddle, eyeWidth - fromMiddle) * PICTURE_SCALE;
  return { left: centre - width / 2, width };
};

const Eye = ({ stream, box, children }) => {
  const videoRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    if (stream) video.play().catch(() => {});
  }, [stream]);

  return (
    <div className="relative h-full flex-1 overflow-hidden">
      <div
        className="absolute inset-y-0 flex items-center justify-center py-[4%]"
        style={{ left: box.left, width: box.width }}
      >
        <video
          ref={videoRef}
          className="h-full w-full object-contain"
          autoPlay
          playsInline
          muted
        />
        {children}
      </div>
    </div>
  );
};

const VrStereoView = ({ url, onExit }) => {
  const rootRef = useRef(null);
  const stageRef = useRef(null);
  const audioRef = useRef(null);
  const hideTimer = useRef(null);

  const { status, error, tracks } = useDailyCallObject({ url, userName: "Phone" });
  const portrait = usePortrait();
  const eyeWidth = useEyeWidth(stageRef);
  const [userShift, setUserShift] = useState(readShift);
  const [controls, setControls] = useState(true);

  const exit = useCallback(() => onExit(), [onExit]);
  useImmersive(rootRef, exit);

  // One stream feeds both eyes, so they stay frame-for-frame in sync.
  const videoStream = useMemo(
    () => (tracks.video ? new MediaStream([tracks.video]) : null),
    [tracks.video]
  );

  // Sound plays once, from a hidden element, not from each eye.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.srcObject = tracks.audio ? new MediaStream([tracks.audio]) : null;
    if (tracks.audio) audio.play().catch(() => {});
  }, [tracks.audio]);

  const showControls = useCallback(() => {
    setControls(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setControls(false), CONTROLS_MS);
  }, []);

  // Controls start visible, then fade so they don't sit in front of the lesson.
  useEffect(() => {
    hideTimer.current = setTimeout(() => setControls(false), CONTROLS_MS);
    return () => clearTimeout(hideTimer.current);
  }, []);

  const nudge = (delta) => (event) => {
    event.stopPropagation();
    showControls();
    setUserShift((value) => {
      const next = Math.max(-SHIFT_LIMIT_PX, Math.min(SHIFT_LIMIT_PX, value + delta));
      localStorage.setItem(SHIFT_KEY, String(next));
      return next;
    });
  };

  // "+" moves the two pictures further apart, "-" closer together.
  const lensFromMiddle = HALF_LENS_GAP_PX + userShift;

  const overlay =
    status === "error" ? (
      <p className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-muted">
        {error}
      </p>
    ) : !videoStream ? (
      <div className="absolute inset-0 flex items-center justify-center">
        <Spinner label={status === "joined" ? "Waiting for your teacher..." : "Connecting..."} />
      </div>
    ) : null;

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 z-50 select-none bg-black"
      onClick={showControls}
    >
      <div ref={stageRef} className="flex h-dvh w-dvw">
        <Eye stream={videoStream} box={eyeBox(eyeWidth, lensFromMiddle, "left")}>
          {overlay}
        </Eye>
        <div className="w-px shrink-0 bg-white/15" aria-hidden />
        <Eye stream={videoStream} box={eyeBox(eyeWidth, lensFromMiddle, "right")}>
          {overlay}
        </Eye>
      </div>

      <audio ref={audioRef} autoPlay playsInline />

      {portrait && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 p-6 text-center">
          <RotateCw className="size-10 text-helix" aria-hidden />
          <p className="text-lg font-semibold">Rotate your phone sideways</p>
          <p className="max-w-xs text-sm text-muted">
            Then place it in your Cardboard viewer.
          </p>
        </div>
      )}

      <div
        className={`absolute right-3 top-3 flex items-center gap-2 transition-opacity duration-300 ${
          controls ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <button
          type="button"
          onClick={nudge(-SHIFT_STEP_PX)}
          className="rounded-full bg-white/15 p-2 backdrop-blur"
          aria-label="Move pictures closer together"
        >
          <Minus className="size-5" aria-hidden />
        </button>
        <button
          type="button"
          onClick={nudge(SHIFT_STEP_PX)}
          className="rounded-full bg-white/15 p-2 backdrop-blur"
          aria-label="Move pictures further apart"
        >
          <Plus className="size-5" aria-hidden />
        </button>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            exit();
          }}
          className="rounded-full bg-white/15 p-2 backdrop-blur"
          aria-label="Leave VR mode"
        >
          <X className="size-5" aria-hidden />
        </button>
      </div>
    </div>
  );
};

export default VrStereoView;
