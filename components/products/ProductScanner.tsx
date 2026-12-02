"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { CameraOff, ChevronRight, Loader2, ScanBarcode } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import ProposeProductDialog from "@/components/contributions/ProposeProductDialog.tsx";
import { BOOK_FORMAT_KEYS, DEFAULT_BOOK_FORMAT, type BookFormatKey } from "@/lib/constants/book-copies.ts";
import { JOUTES_HOSTS, normalizeBarcode, parseProductLink } from "@/lib/products/barcode.ts";
import type { ProductByBarcode } from "@/lib/db/products.ts";
import { BarcodeDetector as ZXingBarcodeDetector, setZXingModuleOverrides } from "barcode-detector/ponyfill";

/** Formats demandés au décodeur : ceux qu'impriment les boîtes et les livres, et le QR d'une fiche Joutes. */
const FORMATS = ["ean_13", "ean_8", "upc_a", "qr_code"];

/** Intervalle entre deux lectures de l'image. */
const SCAN_INTERVAL_MS = 250;

/**
 * Un même code relu dans ce délai est ignoré : en rafale, un livre resté sous
 * la caméra ne doit pas être ajouté deux fois.
 */
const SAME_CODE_COOLDOWN_MS = 3000;

type DetectedBarcode = { rawValue: string; format: string };
type Detector = { detect(source: HTMLVideoElement): Promise<DetectedBarcode[]> };
type DetectorConstructor = {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
};

/** Le .wasm de zxing, servi par le site (scripts/copy-zxing-wasm.mjs) plutôt que par jsDelivr. */
const ZXING_WASM_PATH = "/vendor/zxing_reader.wasm";

/**
 * Le décodeur du navigateur quand il existe et lit les EAN (Chrome sur Android
 * et macOS), sinon zxing-wasm, dont le binaire n'est chargé qu'à la première lecture.
 */
async function createDetector(): Promise<Detector> {
  const native = (window as unknown as { BarcodeDetector?: DetectorConstructor }).BarcodeDetector;
  if (native) {
    try {
      const supported = await native.getSupportedFormats();
      if (supported.includes("ean_13")) {
        return new native({ formats: FORMATS.filter((format) => supported.includes(format)) });
      }
    } catch {
      // Pas de décodeur utilisable : on retombe sur zxing.
    }
  }
  setZXingModuleOverrides({
    locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? ZXING_WASM_PATH : prefix + path),
  });
  return new ZXingBarcodeDetector({ formats: FORMATS as never[] }) as unknown as Detector;
}

type LookupResult = {
  code: string;
  attribute: "isbn" | "ean";
  products: ProductByBarcode[];
  canCreate: boolean;
};

type BurstLine = {
  key: number;
  code: string;
  product?: ProductByBarcode;
  entryId?: string;
  status: "added" | "again" | "unknown" | "undone" | "failed";
  /** Rang de l'exemplaire ajouté (2 pour un deuxième). */
  rank?: number;
  /** Format de l'exemplaire, pour un livre. */
  format?: BookFormatKey;
};

type Phase = "scanning" | "looking" | "choice" | "unknown";
type CameraState = "starting" | "on" | "denied" | "unavailable";

export type ScannedProduct = { id: string; name: string };

/**
 * Scanner de produits : la caméra lit un code-barres (ISBN, EAN) ou le QR
 * code d'une fiche Joutes, et ouvre la fiche du produit — dans le jeu affiché
 * ou dans le bon jeu, s'il vient d'une autre gamme. En rafale, chaque code
 * reconnu ajoute un exemplaire à la collection, sans quitter la caméra.
 *
 * La saisie manuelle sert quand il n'y a pas de caméra, et aux douchettes USB,
 * qui écrivent le code puis valident comme un clavier.
 */
export default function ProductScanner({
  gameId,
  gameSlug,
  gameName,
  signedIn,
  basePath,
  apiBasePath = "/api/collection",
  onOpenProduct,
  onAdded,
  onClose,
}: {
  gameId: string;
  gameSlug: string;
  gameName: string;
  signedIn: boolean;
  /** Où vivent les catalogues produits : `/games` (catalogue) ou `/collection`. */
  basePath: "/games" | "/collection";
  apiBasePath?: string;
  /** Ouvre la fiche d'un produit du jeu affiché, avec le code lu à mettre en évidence. */
  onOpenProduct: (product: ScannedProduct, code?: string) => void;
  /** Un exemplaire a été ajouté (ou retiré) en rafale : la grille est à relire. */
  onAdded?: () => void;
  /** Le scanner s'est fermé : c'est le moment de relire la grille après une rafale. */
  onClose?: () => void;
}) {
  const t = useTranslations("Collection.products");
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [camera, setCamera] = useState<CameraState>("starting");
  const [phase, setPhase] = useState<Phase>("scanning");
  const [burst, setBurst] = useState(false);
  const [format, setFormat] = useState<BookFormatKey>(DEFAULT_BOOK_FORMAT);
  const [manual, setManual] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [choice, setChoice] = useState<LookupResult | null>(null);
  const [unknown, setUnknown] = useState<LookupResult | null>(null);
  const [lines, setLines] = useState<BurstLine[]>([]);
  const [lastHit, setLastHit] = useState<string | null>(null);
  // Un code inconnu que le joueur propose d'ajouter au catalogue : la caméra se
  // ferme, la fenêtre de proposition s'ouvre avec le code prérempli.
  const [proposing, setProposing] = useState<{ code: string; attribute: "isbn" | "ean" } | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  /**
   * Génération de la caméra : chaque ouverture et chaque fermeture l'avance.
   * Une ouverture, ou une recherche, d'une génération passée s'arrête d'elle-même.
   */
  const generationRef = useRef(0);
  /** Lecture suspendue pendant une recherche ou un choix. */
  const pausedRef = useRef(false);
  const lastCodeRef = useRef<{ code: string; at: number } | null>(null);
  const lineKeyRef = useRef(0);
  /** Exemplaires ajoutés pendant cette rafale, par produit : le deuxième se signale. */
  const addedRef = useRef(new Map<string, number>());
  const burstRef = useRef(burst);
  const formatRef = useRef(format);
  useEffect(() => {
    burstRef.current = burst;
    formatRef.current = format;
  }, [burst, format]);

  // Le cadre vert et le nom du dernier produit ajouté s'effacent d'eux-mêmes.
  useEffect(() => {
    if (!lastHit) return;
    const timeout = setTimeout(() => setLastHit(null), 2500);
    return () => clearTimeout(timeout);
  }, [lastHit]);

  const stopCamera = useCallback(() => {
    generationRef.current++;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  const close = () => {
    stopCamera();
    setOpen(false);
    onClose?.();
  };

  const resume = () => {
    // Le délai d'un même code repart de la reprise : un livre resté sous la
    // caméra pendant une recherche lente n'est pas relu aussitôt.
    if (lastCodeRef.current) lastCodeRef.current = { ...lastCodeRef.current, at: Date.now() };
    pausedRef.current = false;
    setPhase("scanning");
    setChoice(null);
    setUnknown(null);
  };

  const navigateTo = useCallback(
    (product: { id: string; name: string; game: { slug: string } }, code?: string) => {
      stopCamera();
      setOpen(false);
      onClose?.();

      if (product.game.slug === gameSlug && signedIn) {
        onOpenProduct({ id: product.id, name: product.name }, code);
        return;
      }

      if (!signedIn) {
        // Sans compte, pas de fiche à ouvrir : le catalogue du bon jeu, filtré
        // sur ce produit, montre au moins sa tuile. Le QR code d'une fiche ne
        // donne pas le nom : la page le retrouve par `?product=`.
        const params = product.name
          ? new URLSearchParams({ search: product.name, edition: "all" })
          : new URLSearchParams({ product: product.id });
        router.push(`/games/${encodeURIComponent(product.game.slug)}/products?${params}`);
        return;
      }

      const params = new URLSearchParams({ product: product.id });
      if (code) params.set("code", code);
      if (product.game.slug !== gameSlug) params.set("from", gameSlug);
      router.push(`${basePath}/${encodeURIComponent(product.game.slug)}/products?${params}`);
    },
    [basePath, gameSlug, onClose, onOpenProduct, router, signedIn, stopCamera]
  );

  const undo = useCallback(
    async (line: BurstLine) => {
    if (!line.entryId || !line.product) return;
    try {
      const response = await fetch(`${apiBasePath}/products/${encodeURIComponent(line.entryId)}`, { method: "DELETE" });
      if (!response.ok) throw new Error("failed");
      const product = line.product;
      addedRef.current.set(product.id, Math.max(0, (addedRef.current.get(product.id) ?? 1) - 1));
      setLines((current) => current.map((other) => (other.key === line.key ? { ...other, status: "undone" } : other)));
      onAdded?.();
      toast(t("scan.undone"));
    } catch {
      toast.error(t("scan.lookupError"));
    }
    },
    [apiBasePath, onAdded, t]
  );

  const addToCollection = useCallback(
    async (product: ProductByBarcode, code: string) => {
      const key = lineKeyRef.current++;
      // `owned` est relu à chaque recherche et compte déjà les ajouts de la
      // rafale ; sans lui, on compte ceux de la rafale.
      const previous = product.owned ?? addedRef.current.get(product.id) ?? 0;
      const bookFormat = product.profile === "books" ? formatRef.current : undefined;
      try {
        const response = await fetch(`${apiBasePath}/products?gameSlug=${encodeURIComponent(product.game.slug)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            productId: product.id,
            ...(bookFormat ? { format: bookFormat } : {}),
          }),
        });
        if (!response.ok) throw new Error("failed");
        const { entryId } = (await response.json()) as { entryId: string };
        addedRef.current.set(product.id, (addedRef.current.get(product.id) ?? 0) + 1);
        const rank = previous + 1;
        const line: BurstLine = {
          key,
          code,
          product,
          entryId,
          status: rank > 1 ? "again" : "added",
          rank,
          format: bookFormat,
        };
        setLines((current) => [line, ...current]);
        onAdded?.();

        toast.success(
          rank > 1 ? t("scan.addedAgain", { name: product.name, count: rank }) : t("scan.added", { name: product.name }),
          {
            action: {
              label: t("scan.undo"),
              onClick: () => void undo(line),
            },
          }
        );
      } catch {
        setLines((current) => [{ key, code, product, status: "failed" }, ...current]);
        toast.error(t("scan.addFailed", { name: product.name }));
      }
    },
    [apiBasePath, onAdded, t, undo]
  );


  /** Ce qui suit une lecture, de la caméra ou de la saisie. */
  const handle = useCallback(
    async (raw: string, source: "camera" | "manual") => {
      const link = parseProductLink(raw, [...JOUTES_HOSTS, window.location.hostname]);
      if (link) {
        if (burstRef.current) return;
        navigateTo({ id: link.productId, name: "", game: { slug: link.gameSlug } });
        return;
      }

      const barcode = normalizeBarcode(raw);
      if (!barcode) {
        // Une lecture de travers de la caméra se tait : la suivante sera la bonne.
        if (source === "manual") setManualError(t("scan.invalidCode"));
        return;
      }

      const now = Date.now();
      const last = lastCodeRef.current;
      if (source === "camera" && last && last.code === barcode.code && now - last.at < SAME_CODE_COOLDOWN_MS) {
        lastCodeRef.current = { code: barcode.code, at: now };
        return;
      }
      lastCodeRef.current = { code: barcode.code, at: now };

      pausedRef.current = true;
      setPhase("looking");
      setManualError(null);
      const generation = generationRef.current;

      let result: LookupResult;
      try {
        const response = await fetch(
          `/api/products/by-code/${encodeURIComponent(barcode.code)}?game=${encodeURIComponent(gameSlug)}`
        );
        if (!response.ok) throw new Error("failed");
        result = await response.json();
      } catch {
        if (generation !== generationRef.current) return;
        setManualError(t("scan.lookupError"));
        resume();
        return;
      }
      // Fermé pendant la recherche : la réponse n'ouvre plus rien.
      if (generation !== generationRef.current) return;

      if (burstRef.current && signedIn) {
        if (result.products.length === 1) {
          setLastHit(result.products[0].name);
          await addToCollection(result.products[0], result.code);
          resume();
        } else if (result.products.length === 0) {
          setLines((current) => [{ key: lineKeyRef.current++, code: result.code, status: "unknown" }, ...current]);
          resume();
        } else {
          setChoice(result);
          setPhase("choice");
        }
        return;
      }

      if (result.products.length === 1) {
        navigateTo(result.products[0], result.code);
      } else if (result.products.length === 0) {
        setUnknown(result);
        setPhase("unknown");
      } else {
        setChoice(result);
        setPhase("choice");
      }
    },
    [addToCollection, gameSlug, navigateTo, signedIn, t]
  );

  const handleRef = useRef(handle);
  useEffect(() => {
    handleRef.current = handle;
  }, [handle]);

  /** Ouvre la caméra et lit l'image en boucle. L'état « starting » est posé par l'ouverture. */
  const startCamera = useCallback(async () => {
    const generation = ++generationRef.current;
    const stale = () => generation !== generationRef.current;
    pausedRef.current = false;

    let stream: MediaStream;
    try {
      // Sans `mediaDevices` (page non sécurisée, vieux navigateur), même issue
      // qu'une caméra absente.
      stream = await (navigator.mediaDevices?.getUserMedia
        ? navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          })
        : Promise.reject(new Error("unavailable")));
    } catch (error) {
      if (!stale()) setCamera((error as Error).name === "NotAllowedError" ? "denied" : "unavailable");
      return;
    }

    if (stale()) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    streamRef.current = stream;

    let detector: Detector;
    try {
      detector = await createDetector();
    } catch {
      if (stale()) return;
      stopCamera();
      setCamera("unavailable");
      return;
    }

    const video = videoRef.current;
    if (!video || stale()) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    video.srcObject = stream;
    await video.play().catch(() => undefined);
    if (stale()) return;
    setCamera("on");

    const tick = async () => {
      if (stale()) return;
      if (!pausedRef.current && video.readyState >= 2) {
        try {
          const found = await detector.detect(video);
          if (found.length > 0 && !pausedRef.current && !stale()) {
            await handleRef.current(found[0].rawValue, "camera");
          }
        } catch {
          // Une image illisible n'arrête pas la lecture.
        }
      }
      if (!stale()) setTimeout(() => void tick(), SCAN_INTERVAL_MS);
    };
    void tick();
  }, [stopCamera]);

  const openScanner = () => {
    setOpen(true);
    setCamera("starting");
    setPhase("scanning");
    setChoice(null);
    setUnknown(null);
    setManual("");
    setManualError(null);
    setLines([]);
    setLastHit(null);
    addedRef.current = new Map();
    lastCodeRef.current = null;
  };

  // La vidéo n'existe qu'une fois la fenêtre montée : c'est son arrivée qui
  // ouvre la caméra, et son départ qui la ferme.
  const attachVideo = useCallback(
    (node: HTMLVideoElement | null) => {
      videoRef.current = node;
      if (node) void startCamera();
      else stopCamera();
    },
    [startCamera, stopCamera]
  );

  const submitManual = (event: React.FormEvent) => {
    event.preventDefault();
    if (!manual.trim()) return;
    // Un code valide vide le champ : une douchette tape le suivant dans un champ propre.
    // Une faute de frappe, elle, reste à corriger.
    if (normalizeBarcode(manual) || parseProductLink(manual, [...JOUTES_HOSTS, window.location.hostname])) {
      setManual("");
    }
    void handle(manual, "manual");
  };

  const pick = async (product: ProductByBarcode) => {
    if (!choice) return;
    if (burstRef.current && signedIn) {
      setLastHit(product.name);
      await addToCollection(product, choice.code);
      resume();
    } else {
      navigateTo(product, choice.code);
    }
  };

  const addedCount = lines.filter((line) => line.status === "added" || line.status === "again").length;
  const unknownCount = lines.filter((line) => line.status === "unknown").length;
  const showFormats = burst && signedIn;

  return (
    <>
      <Button type="button" variant="outline" className="h-10" onClick={openScanner}>
        <ScanBarcode className="size-4" />
        {t("scan.trigger")}
      </Button>

      <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {phase === "choice" && choice
                ? t("scan.choiceTitle", { count: choice.products.length })
                : t("scan.title")}
            </DialogTitle>
            <DialogDescription>
              {phase === "choice" && choice ? (
                <span className="font-mono">{choice.code}</span>
              ) : burst && signedIn ? (
                t("scan.burstHint")
              ) : (
                t("scan.hint")
              )}
            </DialogDescription>
          </DialogHeader>

          {phase === "choice" && choice ? (
            <div className="space-y-2">
              <ul className="divide-y overflow-hidden rounded-lg border">
                {choice.products.map((product) => (
                  <li key={`${product.game.id}:${product.id}`}>
                    <button
                      type="button"
                      onClick={() => void pick(product)}
                      className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/50"
                    >
                      <ProductThumb image={product.image} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{product.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {[product.game.name, product.category ?? t(`kinds.${product.kind}`), product.language]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">{t("scan.choiceHint")}</p>
                <Button variant="ghost" size="sm" onClick={resume}>
                  {t("scan.scanAgain")}
                </Button>
              </div>
            </div>
          ) : null}
          {phase === "unknown" && unknown ? (
            <div className="space-y-3">
              <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-4 text-center">
                <span className="text-sm text-muted-foreground">{t("scan.unknownTitle")}</span>
                <span className="font-mono text-lg tracking-wider">{unknown.code}</span>
                <span className="text-xs text-muted-foreground">{t("scan.unknownHint")}</span>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <Button variant="outline" size="sm" onClick={close}>
                    {t("scan.searchByTitle")}
                  </Button>
                  <Button size="sm" onClick={resume}>
                    <ScanBarcode className="size-4" />
                    {t("scan.scanAgain")}
                  </Button>
                </div>
              </div>
              {signedIn && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-secondary/40 p-3">
                  <span className="text-sm">{t("scan.proposeHint")}</span>
                  <Button
                    size="sm"
                    onClick={() => {
                      const code = { code: unknown.code, attribute: unknown.attribute };
                      close();
                      setProposing(code);
                    }}
                  >
                    {t("scan.propose")}
                  </Button>
                </div>
              )}
              {unknown.canCreate && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 p-3">
                  <span className="text-sm">
                    <span className="block font-mono text-[10px] uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      {t("scan.adminLabel")}
                    </span>
                    {t("scan.adminCreate")}
                  </span>
                  <Button variant="outline" size="sm" asChild>
                    <Link
                      href={`/admin/products?gameId=${encodeURIComponent(gameId)}&barcode=${encodeURIComponent(unknown.code)}`}
                    >
                      {t("scan.adminCreateIn", { game: gameName })}
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          ) : null}
          {/* La vidéo reste montée pendant un choix : la caméra n'a pas à se rouvrir. */}
          <div
            className={`relative aspect-video overflow-hidden rounded-lg bg-black ${
              phase === "choice" || phase === "unknown" ? "hidden" : ""
            }`}
          >
              <video ref={attachVideo} playsInline muted className="h-full w-full object-cover" />
              {camera === "on" ? (
                <>
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-[18%] inset-y-[30%] rounded-xl border-2 shadow-[0_0_0_999px_rgba(0,0,0,0.35)] ${
                      lastHit ? "border-emerald-400" : "border-white/90"
                    }`}
                  />
                  {lastHit && burst ? (
                    <span className="absolute left-1/2 top-2 max-w-[90%] -translate-x-1/2 truncate rounded-full border border-emerald-400 bg-black/70 px-3 py-0.5 text-xs text-white">
                      ✓ {lastHit}
                    </span>
                  ) : null}
                  <span className="absolute inset-x-0 bottom-2 text-center text-xs text-white [text-shadow:0_1px_4px_#000]">
                    {phase === "looking" ? t("scan.looking") : t("scan.cameraHint")}
                  </span>
                </>
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-sm text-white/80">
                  {camera === "starting" ? (
                    <>
                      <Loader2 className="size-6 animate-spin" />
                      {t("scan.starting")}
                    </>
                  ) : (
                    <>
                      <CameraOff className="size-6" />
                      {camera === "denied" ? t("scan.cameraDenied") : t("scan.cameraUnavailable")}
                    </>
                  )}
                </div>
              )}
          </div>

          {phase !== "choice" && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox
                    checked={burst && signedIn}
                    disabled={!signedIn}
                    onCheckedChange={(checked) => setBurst(checked === true)}
                    className="mt-0.5"
                  />
                  <span>
                    {t("scan.burst")}
                    <span className="block text-xs text-muted-foreground">
                      {signedIn ? (
                        t("scan.burstDescription")
                      ) : (
                        <Link href="/login" className="text-primary hover:underline">
                          {t("scan.burstSignedOut")}
                        </Link>
                      )}
                    </span>
                  </span>
                </label>
                {showFormats && (
                  <div className="flex items-center gap-1" role="group" aria-label={t("scan.format")}>
                    <span className="mr-1 text-xs text-muted-foreground">{t("scan.format")}</span>
                    {BOOK_FORMAT_KEYS.map((key) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={format === key}
                        onClick={() => setFormat(key)}
                        className={`rounded-full border px-2 py-0.5 text-xs transition-colors ${
                          format === key ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"
                        }`}
                      >
                        {t(`formats.${key}`)}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <form onSubmit={submitManual} className="space-y-1">
                <div className="flex gap-2">
                  <Input
                    value={manual}
                    onChange={(event) => {
                      setManual(event.target.value);
                      setManualError(null);
                    }}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder={t("scan.manualPlaceholder")}
                    className="font-mono"
                    aria-label={t("scan.manualPlaceholder")}
                  />
                  <Button type="submit" variant="outline" disabled={phase === "looking"}>
                    {t("scan.manualSubmit")}
                  </Button>
                </div>
                {manualError ? (
                  <p className="text-xs text-destructive">{manualError}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">{t("scan.manualHint")}</p>
                )}
              </form>
            </>
          )}

          {lines.length > 0 && (
            <div className="space-y-2">
              <ul className="max-h-56 divide-y overflow-y-auto rounded-lg border">
                {lines.map((line) => (
                  <li key={line.key} className="flex items-center gap-3 px-3 py-1.5 text-sm">
                    {line.product ? (
                      <ProductThumb image={line.product.image} />
                    ) : (
                      <span className="w-7 text-center font-mono text-muted-foreground">?</span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate ${line.product ? "" : "font-mono"}`}>
                        {line.product?.name ?? line.code}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {line.product
                          ? [
                              line.product.game.name,
                              line.format ? t(`formats.${line.format}`) : null,
                              line.status === "again" && line.rank
                                ? t("scan.alreadyOwned", { count: line.rank - 1 })
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")
                          : t("scan.unknownLine")}
                      </span>
                    </span>
                    <StatusPill line={line} />
                    {(line.status === "added" || line.status === "again") && (
                      <button
                        type="button"
                        onClick={() => void undo(line)}
                        className="text-xs text-muted-foreground hover:text-foreground"
                      >
                        {t("scan.undo")}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {t("scan.summary", { added: addedCount, unknown: unknownCount })}
                </span>
                <Button size="sm" onClick={close}>
                  {t("scan.finish")}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ProposeProductDialog
        open={proposing !== null}
        onOpenChange={(next) => !next && setProposing(null)}
        gameSlug={gameSlug}
        barcode={proposing ?? undefined}
      />
    </>
  );
}

function ProductThumb({ image }: { image?: string }) {
  return image ? (
    <Image src={image} alt="" width={28} height={40} unoptimized className="h-10 w-7 shrink-0 rounded-sm object-cover" />
  ) : (
    <span className="h-10 w-7 shrink-0 rounded-sm bg-muted" />
  );
}

function StatusPill({ line }: { line: BurstLine }) {
  const t = useTranslations("Collection.products");
  const [label, tone] =
    line.status === "added"
      ? [t("scan.statusAdded"), "border-emerald-500/50 text-emerald-600 dark:text-emerald-400"]
      : line.status === "again"
        ? [t("scan.statusAgain", { count: line.rank ?? 2 }), "border-amber-500/50 text-amber-600 dark:text-amber-400"]
        : line.status === "unknown"
          ? [t("scan.statusUnknown"), "border-destructive/50 text-destructive"]
          : line.status === "failed"
            ? [t("scan.statusFailed"), "border-destructive/50 text-destructive"]
            : [t("scan.statusUndone"), "text-muted-foreground"];
  return <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs ${tone}`}>{label}</span>;
}
