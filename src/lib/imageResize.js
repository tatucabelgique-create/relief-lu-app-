// Les photos uploadées par les commerçants (bannières, photos de sachet)
// arrivaient telles quelles depuis leur téléphone — jusqu'à 5-6 Mo pièce,
// confirmé par Lighthouse sur app.html (13 Mo de poids total pour 9 cartes,
// dont deux photos à elles seules). Ce module les redimensionne/compresse
// dans le navigateur avant l'upload, pour que ce qui part vers Supabase
// corresponde à la taille réellement affichée.
const MAX_DIMENSION = 1600; // largement suffisant pour une carte affichée en ~800px, même en écran retina
const JPEG_QUALITY = 0.82;

export async function resizeImageFile(file, { maxDimension = MAX_DIMENSION, quality = JPEG_QUALITY, keepTransparency = false } = {}) {
  if (!file.type.startsWith("image/")) return file;

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  // Les logos ont souvent un fond transparent (PNG) — les convertir en JPEG
  // écraserait cette transparence en un fond noir/blanc opaque (déjà vu sur
  // ce projet avec un logo de marque). Les photos de sachet/bannière, elles,
  // n'ont pas de transparence à préserver : JPEG donne un bien meilleur taux
  // de compression pour ce cas, ce qui est le vrai problème ici (bannières à
  // 5+ Mo pièce).
  const outputType = keepTransparency ? "image/png" : "image/jpeg";
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, outputType, keepTransparency ? undefined : quality));
  if (!blob) return file; // conversion échouée (navigateur trop ancien, etc.) : on garde l'original plutôt que de bloquer l'upload

  const ext = keepTransparency ? ".png" : ".jpg";
  const newName = file.name.replace(/\.[^.]+$/, "") + ext;
  return new File([blob], newName, { type: outputType });
}
