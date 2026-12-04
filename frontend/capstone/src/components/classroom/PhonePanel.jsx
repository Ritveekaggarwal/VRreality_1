import { useEffect, useState } from "react";
import QRCode from "react-qr-code";
import { FileText, Smartphone, TriangleAlert, Video } from "lucide-react";
import { API_BASE, api } from "../../lib/api";
import { Spinner } from "../ui";

const publicBase = () => import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin;

const isLocalOnly = () =>
  /^(localhost|127\.|\[::1\])/.test(new URL(publicBase()).hostname);

// The API is usually the relative "/api" on the site itself, which a phone can only
// reach through the site's public address.
const publicApiBase = () =>
  /^https?:\/\//.test(API_BASE) ? API_BASE : `${publicBase()}${API_BASE}`;

const QrTile = ({ icon: Icon, title, hint, value, label }) => (
  <div className="flex flex-col items-center gap-2 text-center">
    <h3 className="flex items-center gap-1.5 text-sm font-semibold">
      <Icon className="size-4 text-helix" aria-hidden />
      {title}
    </h3>
    <div className="flex aspect-square w-full max-w-36 items-center justify-center rounded-xl bg-white p-2.5">
      {value ? (
        <QRCode
          value={value}
          size={256}
          level="L"
          aria-label={label}
          style={{ width: "100%", height: "auto" }}
        />
      ) : (
        <Spinner />
      )}
    </div>
    <p className="text-xs text-muted">{hint}</p>
  </div>
);

const PhonePanel = ({ lessonId, notesReady }) => {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api(`/lesson/${lessonId}/share`, { method: "POST" })
      .then((result) => active && setToken(result.token))
      .catch((err) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [lessonId]);

  const joinLink = token ? `${publicBase()}/m/${token}` : "";
  const notesLink = token && notesReady ? `${publicApiBase()}/lesson/shared/${token}/notes.pdf` : "";

  return (
    <section className="panel p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Smartphone className="size-5 text-helix" aria-hidden />
        Continue on your phone
      </h2>
      <p className="mt-1 text-sm text-muted">
        Scan to join the class, or to download just the notes. The codes work for 6 hours.
      </p>

      {error ? (
        <p className="mt-4 text-sm text-coral">{error}</p>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-4">
          <QrTile
            icon={Video}
            title="Join class"
            hint="Watch on your phone or in VR"
            value={joinLink}
            label="QR code to join this class on a phone"
          />
          <QrTile
            icon={FileText}
            title="Notes"
            hint={notesReady ? "Downloads the PDF" : "Writing your notes..."}
            value={notesLink}
            label="QR code to download this lesson's notes"
          />
        </div>
      )}

      {token && isLocalOnly() && (
        <p className="mt-4 flex gap-2 rounded-lg border border-amber/30 bg-amber/10 p-3 text-xs text-amber">
          <TriangleAlert className="size-4 shrink-0" aria-hidden />
          These QR codes point to localhost, which your phone can't open. Use the deployed site, or
          set VITE_PUBLIC_APP_URL to a tunnel address.
        </p>
      )}
    </section>
  );
};

export default PhonePanel;
