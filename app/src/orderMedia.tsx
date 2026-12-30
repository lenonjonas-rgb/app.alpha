import { useEffect, useRef, useState } from "react";
import { maxVideoMegabytes, maxVideoSeconds } from "./domain";
import type { Attachment } from "./domain";
import { supabase } from "./supabase";
import { signedVideoUrl, uploadOrderVideo, videoStoragePath } from "./orderMediaStorage";
import "./orderMedia.css";

function useVideoUrl(file: Pick<Attachment, "data">) {
  const path = videoStoragePath(file);
  const [state, setState] = useState({ path: "", url: "", error: "" });
  useEffect(() => {
    if (!path) return;
    let active = true;
    signedVideoUrl(path).then(
      (url) => { if (active) setState({ path, url, error: "" }); },
      (cause: unknown) => { if (active) setState({ path, url: "", error: cause instanceof Error ? cause.message : "Não foi possível carregar o vídeo." }); },
    );
    return () => { active = false; };
  }, [path]);
  return state.path === path ? state : { path, url: "", error: "" };
}
export function VideoPlayer({ file, className }: { file: Attachment; className?: string }) {
  const { url, error } = useVideoUrl(file);
  if (error) return <small role="alert">{error}</small>;
  if (!url) return <small>Carregando vídeo…</small>;
  return <video className={className ?? "order-video"} src={url} controls playsInline preload="metadata" aria-label={file.name} />;
}

export function VideoLink({ file }: { file: Attachment }) {
  const { url } = useVideoUrl(file);
  return url ? <a href={url} target="_blank" rel="noreferrer">{file.name}</a> : <span>{file.name}</span>;
}

function recorderMime() {
  if (typeof MediaRecorder === "undefined") return "";
  return ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp8,opus", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

type CaptureProps = {
  label: string;
  disabled?: boolean;
  onAttach: (attachment: Attachment) => void;
  onError: (message: string) => void;
  onBusyChange?: (busy: boolean) => void;
  className?: string;
};

/** Grava (até 30 s, baixa resolução) ou envia um vídeo existente. */
export function VideoCapture({ label, disabled, onAttach, onError, onBusyChange, className = "button secondary" }: CaptureProps) {
  const [recording, setRecording] = useState(false);
  const [open, setOpen] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [uploading, setUploading] = useState(false);
  const preview = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const canRecord = Boolean(supabase && typeof navigator.mediaDevices?.getUserMedia === "function" && recorderMime());

  const stopStream = () => {
    window.clearInterval(timer.current);
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  };
  useEffect(() => () => {
    const media = recorder.current;
    if (media?.state === "recording") { media.onstop = null; media.stop(); }
    window.clearInterval(timer.current);
    stream.current?.getTracks().forEach((track) => track.stop());
  }, []);

  async function send(file: Blob, name: string, duration?: number) {
    setUploading(true); onBusyChange?.(true);
    try { onAttach(await uploadOrderVideo(file, name, duration)); }
    catch (cause) { onError(cause instanceof Error ? cause.message : "Não foi possível enviar o vídeo."); }
    finally { setUploading(false); onBusyChange?.(false); }
  }
  async function openCamera() {
    onError("");
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } },
        audio: true,
      });
      setOpen(true);
      requestAnimationFrame(() => { if (preview.current) preview.current.srcObject = stream.current; });
    } catch {
      stopStream();
      onError("Não foi possível acessar a câmera/microfone. Autorize as permissões ou use \"Enviar vídeo\".");
    }
  }
  function start() {
    if (!stream.current) return;
    const mime = recorderMime();
    const chunks: Blob[] = [];
    const media = new MediaRecorder(stream.current, { mimeType: mime, videoBitsPerSecond: 1_400_000, audioBitsPerSecond: 64_000 });
    const started = Date.now();
    media.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    media.onstop = () => {
      const duration = Math.min(maxVideoSeconds, (Date.now() - started) / 1000);
      stopStream(); setRecording(false); setOpen(false);
      if (chunks.length) void send(new Blob(chunks, { type: mime.split(";")[0] }), `video-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}`, duration);
    };
    recorder.current = media;
    media.start(1000);
    setSeconds(0); setRecording(true);
    timer.current = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - started) / 1000);
      setSeconds(elapsed);
      if (elapsed >= maxVideoSeconds && media.state === "recording") media.stop();
    }, 250);
  }
  function cancel() {
    if (recorder.current?.state === "recording") { recorder.current.onstop = null; recorder.current.stop(); }
    stopStream(); setRecording(false); setOpen(false);
  }
  const blocked = disabled || uploading;
  return <div className="video-capture">
    {canRecord && <button type="button" className={className} disabled={blocked || open} onClick={() => void openCamera()}>Gravar vídeo para {label}</button>}
    <label className={`${className} file-button`}>Enviar vídeo para {label}
      <input className="file-input" type="file" accept="video/mp4,video/webm,video/quicktime" disabled={blocked}
        onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void send(file, file.name); }} />
    </label>
    <small>Vídeo de até {maxVideoSeconds} segundos e {maxVideoMegabytes} MB.</small>
    {uploading && <small role="status">Enviando vídeo…</small>}
    {open && <div className="video-recorder" role="dialog" aria-label={`Gravar vídeo para ${label}`}>
      <video ref={preview} autoPlay muted playsInline />
      <strong>{recording ? `Gravando ${seconds}s / ${maxVideoSeconds}s` : "Pronto para gravar"}</strong>
      <div>
        {recording ? <button type="button" className="button" onClick={() => recorder.current?.stop()}>Parar e anexar</button>
          : <button type="button" className="button" onClick={start}>Iniciar gravação</button>}
        <button type="button" className="button secondary" onClick={cancel}>Cancelar</button>
      </div>
    </div>}
  </div>;
}
