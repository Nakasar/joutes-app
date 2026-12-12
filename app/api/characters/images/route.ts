import { put } from "@vercel/blob";
import { NextRequest, NextResponse } from "next/server";
import { readBlobFilename } from "@/lib/media/blob-filename";
import { STILL_IMAGE_KINDS, readImageUpload } from "@/lib/media/image-upload";
import { sessionUserId, unauthorized } from "@/lib/api/sheet-errors";

/**
 * Dépose une image de fiche (portrait, champ « image ») sous le préfixe du compte.
 * Rend l'adresse ; la fiche la range ensuite par une opération `set`.
 */
export async function POST(request: NextRequest) {
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    const upload = await readImageUpload(await request.formData(), { kinds: STILL_IMAGE_KINDS, maxMegabytes: 4 });
    if ("error" in upload) return NextResponse.json({ error: upload.error }, { status: 400 });
    const name = readBlobFilename(upload.file.name, "portrait.png");
    const blob = await put(`characters/${userId}/${name}`, upload.file, { access: "public", addRandomSuffix: true });
    return NextResponse.json({ url: blob.url, name }, { status: 201 });
  } catch (error) {
    console.error("Dépôt d'image de fiche en échec", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
