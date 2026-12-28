const allowedTypes = ["image/png", "image/jpeg", "image/webp"];
export const maxLogoUpload = 3 * 1024 * 1024;
/** Stored logo stays well below the 1.5 MB schema limit, since it lives inside the 5 MB company payload. */
const maxStoredLength = 400_000;

function readAsDataUrl(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Não foi possível ler a imagem."));
    reader.readAsDataURL(file);
  });
}

/** Reads an uploaded logo (up to 3 MB) and shrinks it so it can be saved with the company data. */
export async function prepareLogo(file: File) {
  if (!allowedTypes.includes(file.type) || file.size > maxLogoUpload)
    throw new Error("Use PNG, JPG ou WebP de até 3 MB.");
  const original = await readAsDataUrl(file);
  const image = new Image();
  image.src = original;
  await image.decode();
  for (const side of [800, 600, 400, 300]) {
    const scale = Math.min(1, side / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const type of file.type === "image/jpeg" ? ["image/jpeg"] : ["image/png", "image/webp"]) {
      const result = canvas.toDataURL(type, 0.85);
      if (result.startsWith(`data:${type};`) && result.length <= maxStoredLength) return result;
    }
  }
  if (original.length <= maxStoredLength) return original;
  throw new Error("Não foi possível reduzir esta imagem. Tente uma logo com menos detalhes.");
}
