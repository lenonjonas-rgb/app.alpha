import { attachmentSchema, makeId, maxVideoBytes, maxVideoMegabytes, maxVideoSeconds, videoMimes } from "./domain";
import type { Attachment } from "./domain";
import { supabase } from "./supabase";

const bucket = "order-media";
const extensions: Record<(typeof videoMimes)[number], string> = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };

export function videoStoragePath(file: Pick<Attachment, "data">) {
  return file.data.startsWith(`storage:${bucket}/`) ? file.data.slice(`storage:${bucket}/`.length) : "";
}

export async function signedVideoUrl(path: string) {
  if (!supabase) throw new Error("Vídeo disponível somente com o sistema conectado à nuvem.");
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600);
  if (error || !data) throw new Error("Não foi possível carregar o vídeo.");
  return data.signedUrl;
}

function videoMime(type: string) {
  const mime = type.split(";")[0].trim().toLowerCase();
  return (videoMimes as readonly string[]).includes(mime) ? mime as (typeof videoMimes)[number] : null;
}

function readVideoDuration(file: Blob) {
  return new Promise<number>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    const done = (value: number | Error) => {
      URL.revokeObjectURL(url);
      if (value instanceof Error) reject(value); else resolve(value);
    };
    video.preload = "metadata";
    video.onloadedmetadata = () => done(video.duration);
    video.onerror = () => done(new Error("Não foi possível ler o vídeo. Use MP4, WebM ou MOV."));
    video.src = url;
  });
}

/** Envia o vídeo ao Storage da empresa; o anexo guarda apenas a referência ao arquivo. */
export async function uploadOrderVideo(file: Blob, name: string, durationSeconds?: number): Promise<Attachment> {
  if (!supabase) throw new Error("Vídeos exigem o sistema conectado à nuvem.");
  const mime = videoMime(file.type);
  if (!mime) throw new Error("Formato de vídeo não aceito. Use MP4, WebM ou MOV.");
  if (file.size === 0 || file.size > maxVideoBytes) throw new Error(`Vídeo vazio ou maior que ${maxVideoMegabytes} MB.`);
  const duration = durationSeconds ?? await readVideoDuration(file);
  if (Number.isFinite(duration) && duration > maxVideoSeconds + 0.5)
    throw new Error(`O vídeo deve ter no máximo ${maxVideoSeconds} segundos.`);
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("Sessão expirada. Entre novamente para enviar vídeos.");
  const membership = await supabase.from("company_memberships").select("company_id").eq("user_id", auth.user.id).limit(1).maybeSingle();
  if (membership.error || !membership.data) throw new Error("Empresa do usuário não encontrada para enviar o vídeo.");
  const path = `${membership.data.company_id}/${crypto.randomUUID()}.${extensions[mime]}`;
  const upload = await supabase.storage.from(bucket).upload(path, file, { contentType: mime, upsert: false });
  if (upload.error) throw new Error(`Não foi possível enviar o vídeo: ${upload.error.message}`);
  const base = name.replace(/\.[^.]+$/, "").trim() || "video";
  return attachmentSchema.parse({ id: makeId(), name: `${base}.${extensions[mime]}`, mime, size: file.size, data: `storage:${bucket}/${path}`, at: new Date().toISOString() });
}
