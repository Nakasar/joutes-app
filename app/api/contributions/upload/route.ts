import { put } from "@vercel/blob";
import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { getContributor } from "@/lib/db/contribution-proposals";
import { readBlobFilename } from "@/lib/media/blob-filename";
import { STILL_IMAGE_KINDS, readImageUpload } from "@/lib/media/image-upload";
import { RATE_LIMITS, rateLimitResponse } from "@/lib/net/rate-limit";

/**
 * Dépôt d'une couverture proposée par un contributeur.
 *
 * Ouvert à tout compte connecté qui n'est pas suspendu de contributions,
 * contrairement au dépôt d'administration (`/api/upload`). L'image passe la
 * même vérification que les autres envois du site (type annoncé puis
 * signature des octets) ; elle n'apparaît sur une fiche qu'une fois la
 * proposition publiée.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Connectez-vous pour proposer une image." }, { status: 401 });
  }

  const limited = await rateLimitResponse(request, RATE_LIMITS.contributionUpload, `user:${session.user.id}`);
  if (limited) return limited;

  const contributor = await getContributor(session.user.id);
  const until = contributor?.summary.suspendedUntil;
  if (until && until.getTime() > Date.now()) {
    return NextResponse.json({ error: "Vos contributions sont suspendues pour le moment." }, { status: 403 });
  }

  try {
    const formData = await request.formData();
    const upload = await readImageUpload(formData, { kinds: STILL_IMAGE_KINDS, maxMegabytes: 5 });
    if ("error" in upload) {
      return NextResponse.json({ error: upload.error }, { status: 400 });
    }
    const blob = await put(`contributions/${readBlobFilename(upload.file.name, "cover")}`, upload.file, {
      access: "public",
      addRandomSuffix: true,
    });
    return NextResponse.json({ url: blob.url });
  } catch (error) {
    console.error("Dépôt d'une image de contribution :", error);
    return NextResponse.json({ error: "L'image n'a pas pu être envoyée." }, { status: 500 });
  }
}
