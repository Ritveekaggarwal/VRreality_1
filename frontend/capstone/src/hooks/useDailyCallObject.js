import { useEffect, useState } from "react";

// Names our own app gives to human participants; anyone else is the Tavus replica.
const HUMAN_NAMES = new Set(["Student", "Phone"]);

const playable = (track) => (track?.state === "playable" ? track.persistentTrack : null);

const findTeacherTracks = (call) => {
  const teacher = Object.values(call.participants()).find(
    (p) => !p.local && !HUMAN_NAMES.has(p.user_name)
  );
  return {
    video: playable(teacher?.tracks?.video),
    audio: playable(teacher?.tracks?.audio),
  };
};

const friendlyJoinError = () =>
  window.isSecureContext
    ? "We couldn't connect to your teacher. Please try again."
    : "Video needs a secure (https) page. Open the deployed site instead.";

/**
 * Joins a Tavus conversation without Daily's iframe, so we get the teacher's raw
 * media tracks and can draw them ourselves (used by the VR view).
 */
export const useDailyCallObject = ({ url, userName }) => {
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const [tracks, setTracks] = useState({ video: null, audio: null });

  useEffect(() => {
    if (!url) return undefined;

    let cancelled = false;
    let call = null;

    const refresh = () => {
      if (cancelled || !call) return;
      const next = findTeacherTracks(call);
      setTracks((prev) =>
        prev.video === next.video && prev.audio === next.audio ? prev : next
      );
    };

    const join = async () => {
      setStatus("connecting");
      setError("");
      try {
        const { default: Daily } = await import("@daily-co/daily-js");
        if (cancelled) return;

        await Daily.getCallInstance()?.destroy();
        if (cancelled) return;

        call = Daily.createCallObject({ startVideoOff: true, startAudioOff: false });

        for (const event of [
          "participant-joined",
          "participant-updated",
          "participant-left",
          "track-started",
          "track-stopped",
        ]) {
          call.on(event, refresh);
        }

        await call.join({ url, userName });
        if (cancelled) return;

        setStatus("joined");
        refresh();
      } catch (err) {
        if (cancelled) return;
        console.error("Could not join the class in VR:", err);
        setStatus("error");
        setError(friendlyJoinError());
      }
    };

    join();

    return () => {
      cancelled = true;
      call?.destroy().catch(() => {});
    };
  }, [url, userName]);

  return { status, error, tracks };
};
