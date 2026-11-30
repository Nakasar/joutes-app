import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isAdmin } from "@/lib/config/admins";
import { findProductsByBarcode } from "@/lib/db/products";
import { barcodeLookupValues, normalizeBarcode } from "@/lib/products/barcode";
import { RATE_LIMITS, rateLimitResponse } from "@/lib/net/rate-limit";

/**
 * Les produits qui portent un code-barres (ISBN ou EAN), sur tous les jeux —
 * c'est ce que lit le scanner de produits, sur le site comme dans l'app.
 * Consultable sans compte, comme les catalogues.
 *
 * `?game=<slug>` place d'abord les produits de ce jeu : c'est le catalogue
 * d'où l'on scanne.
 *
 * Réponse : `{ code, products, canCreate }`. `code` est le code normalisé (un
 * UPC devient un EAN-13, un ISBN-10 un ISBN-13) ; `canCreate` dit si la
 * personne peut créer le produit manquant (admin). Un code mal formé ou à la
 * clé fausse répond 400 : le client n'a rien cherché.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const limited = await rateLimitResponse(request, RATE_LIMITS.scannerMatch);
  if (limited) return limited;

  // Next a déjà décodé le segment : le redécoder ferait lever `%`.
  const { code: raw } = await params;
  const barcode = normalizeBarcode(raw);
  if (!barcode) {
    return NextResponse.json({ error: "Invalid barcode" }, { status: 400 });
  }

  try {
    const session = await auth.api.getSession({ headers: request.headers });
    const products = await findProductsByBarcode(barcodeLookupValues(barcode), session?.user?.id);

    const preferred = request.nextUrl.searchParams.get("game");
    const sorted = preferred
      ? [...products].sort(
          (a, b) => Number(b.game.slug === preferred || b.game.id === preferred) - Number(a.game.slug === preferred || a.game.id === preferred)
        )
      : products;

    return NextResponse.json({
      code: barcode.code,
      attribute: barcode.attribute,
      products: sorted,
      canCreate: isAdmin(session?.user?.email),
    });
  } catch (error) {
    console.error("Error looking up barcode:", error);
    return NextResponse.json({ error: "Failed to look up barcode" }, { status: 500 });
  }
}
