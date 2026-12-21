"use client";

import { Event } from "@/lib/types/Event.ts";
import { useState, useMemo, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { BookOpen, ChevronLeft, ChevronRight, Calendar as CalendarIcon, MapPin, Gamepad2, Euro, Filter, List, CalendarDays, Clock, Navigation, X, User2Icon, AlertCircle, CheckCircle, Star, Loader2 } from "lucide-react";
import { Link } from "@/i18n/navigation.ts";
import { Ghost } from "@/components/HalloweenSVGs.tsx";
import { isHalloweenTheme, SEASON } from "@/lib/utils/halloween-theme.ts";
import { DateTime } from "luxon";
import { useSession } from "@/lib/auth-client.ts";
import { cn } from "@/lib/utils.ts";
import { Game } from "@/lib/types/Game.ts";
import { toggleEventFavoriteAction } from "./actions.ts";
import { updateUserLocation } from "../account/actions.ts";
import LocationSearchInput from "@/components/LocationSearchInput.tsx";
import { toPlaceRef, type Place, type PlaceRef } from "@/lib/geo/places.ts";
import {useTranslations, useLocale} from "next-intl";
import { Award, Flame, Sparkles } from "lucide-react";
import EventHighlightBadges from "@/components/events/EventHighlightBadges.tsx";
import { compareByHighlight, hasHighlight } from "@/lib/events/highlights.ts";
import type { CampaignSessionItem } from "@/lib/types/Character";

/** Un jour de la vue liste : ses séances de campagne, puis ses événements. */
type ListDay = { key: string; date: DateTime; events: Event[]; sessions: CampaignSessionItem[] };

type EventsCalendarProps = {
  events: Event[];
  /** Les séances de mes campagnes, dans mon agenda seulement. */
  campaignSessions?: CampaignSessionItem[];
  isLoading?: boolean;
  showViewToggle?: boolean;
  currentMonth?: number;
  currentYear?: number;
  gameId?: string;
  availableGames?: Game[];
  onMonthChange?: (month: number, year: number) => void;
  onGameIdChange?: (gameId: string) => void;
  onLocationSearch?: (latitude: number, longitude: number, distance: number) => void;
  onResetLocation?: () => void;
  isLocationMode?: boolean;
  /** Ne montrer que les événements mis en avant (populaires, amis, choix du lieu). */
  highlightedOnly?: boolean;
  onHighlightedChange?: (highlightedOnly: boolean) => void;
  userLocation?: {
    latitude: number;
    longitude: number;
    /** Localité d'où viennent ces coordonnées, si elle a été choisie par son nom. */
    label?: string;
    city?: string;
    postalCode?: string;
  };
};

// Nombre maximal d'événements affichés dans une case du calendrier avant de replier
const MAX_VISIBLE_EVENTS = 3;

// Classe de bordure gauche selon le statut de l'événement
const getStatusBorderClass = (status: Event["status"]) =>
  status === "available"
    ? "border-l-emerald-500"
    : status === "sold-out"
      ? "border-l-red-500"
      : "border-l-muted-foreground/40";

// Classe de pastille de couleur selon le statut
const getStatusDotClass = (status: Event["status"]) =>
  status === "available"
    ? "bg-emerald-500"
    : status === "sold-out"
      ? "bg-red-500"
      : "bg-muted-foreground/50";

export default function EventsCalendar({
  events,
  campaignSessions = [],
  isLoading = false,
  showViewToggle = true,
  currentMonth: controlledMonth,
  currentYear: controlledYear,
  gameId: controlledGameId,
  availableGames = [],
  onMonthChange,
  onGameIdChange,
  onLocationSearch,
  onResetLocation,
  isLocationMode = false,
  highlightedOnly = false,
  onHighlightedChange,
  userLocation,
}: EventsCalendarProps) {
  const locale = useLocale();
  const t = useTranslations('EventsCalendar');
  const tHighlights = useTranslations('EventHighlights');

  const today = DateTime.now();
  const [internalMonth, setInternalMonth] = useState<number>(today.month);
  const [internalYear, setInternalYear] = useState<number>(today.year);
  const [internalGameId, setInternalGameId] = useState<string>("followed");
  const [viewMode, setViewMode] = useState<"calendar" | "list">("calendar");
  const [showLocationForm, setShowLocationForm] = useState(false);
  const [coordinates, setCoordinates] = useState("");
  const [placeQuery, setPlaceQuery] = useState("");
  /**
   * Localité attachée aux coordonnées du formulaire. Elle n'est gardée que tant
   * que les coordonnées viennent d'elle : dès que le champ GPS est modifié à la
   * main, le nom ne décrit plus le point et serait mémorisé à tort.
   */
  const [attachedPlace, setAttachedPlace] = useState<PlaceRef | null>(null);
  const [distance, setDistance] = useState("15");
  const [isGettingLocation, setIsGettingLocation] = useState(false);
  const [isSavingLocation, setIsSavingLocation] = useState(false);
  const [dialogState, setDialogState] = useState<{
    open: boolean;
    type: "error" | "success";
    title: string;
    message: string;
  }>({ open: false, type: "error", title: "", message: "" });
  const session = useSession();

  // État pour gérer les favoris localement (optimistic updates)
  const [localFavorites, setLocalFavorites] = useState<Record<string, boolean>>({});

  // État pour la fenêtre listant tous les événements d'un jour (débordement du calendrier)
  const [dayDialogDay, setDayDialogDay] = useState<number | null>(null);

  // Détecter la taille de l'écran et initialiser la vue en conséquence
  useEffect(() => {
    const checkScreenSize = () => {
      // Sur les petits écrans (< 768px, équivalent à sm breakpoint de Tailwind), utiliser la vue liste
      if (window.innerWidth < 768) {
        setViewMode("list");
      }
    };

    // Vérifier au montage du composant
    checkScreenSize();

    // Écouter les changements de taille d'écran
    window.addEventListener("resize", checkScreenSize);

    // Nettoyer l'écouteur
    return () => window.removeEventListener("resize", checkScreenSize);
  }, []);

  // Use controlled values if provided, otherwise use internal state
  const currentMonth = controlledMonth !== undefined ? controlledMonth : internalMonth;
  const currentYear = controlledYear !== undefined ? controlledYear : internalYear;
  const gameId = controlledGameId !== undefined ? controlledGameId : internalGameId;

  // Navigation entre les mois
  const goToPreviousMonth = () => {
    let newMonth = currentMonth;
    let newYear = currentYear;

    if (currentMonth === 1) {
      newMonth = 12;
      newYear = currentYear - 1;
    } else {
      newMonth = currentMonth - 1;
    }

    if (onMonthChange) {
      onMonthChange(newMonth, newYear);
    } else {
      setInternalMonth(newMonth);
      setInternalYear(newYear);
    }
  };

  const goToNextMonth = () => {
    let newMonth = currentMonth;
    let newYear = currentYear;

    if (currentMonth === 12) {
      newMonth = 1;
      newYear = currentYear + 1;
    } else {
      newMonth = currentMonth + 1;
    }

    if (onMonthChange) {
      onMonthChange(newMonth, newYear);
    } else {
      setInternalMonth(newMonth);
      setInternalYear(newYear);
    }
  };

  const goToCurrentMonth = () => {
    if (onMonthChange) {
      onMonthChange(today.month, today.year);
    } else {
      setInternalMonth(today.month);
      setInternalYear(today.year);
    }
  };

  const handleGameIdChange = (newGameId: string) => {
    if (onGameIdChange) {
      onGameIdChange(newGameId);
    } else {
      setInternalGameId(newGameId);
    }
  };

  /** Une localité choisie dans la liste fixe le point de recherche. */
  const handlePlaceSelect = (place: Place) => {
    setAttachedPlace(toPlaceRef(place));
    setCoordinates(`${place.latitude}, ${place.longitude}`);
  };

  /**
   * Les coordonnées saisies à la main ne sont plus celles de la ville affichée
   * au-dessus : garder le nom reviendrait à mémoriser « Lyon » pour un point
   * qui n'y est pas.
   */
  const handleCoordinatesChange = (value: string) => {
    setCoordinates(value);
    setAttachedPlace(null);
    setPlaceQuery("");
  };

  const handleGetCurrentLocation = () => {
    // Si l'utilisateur a une localisation sauvegardée, l'utiliser en priorité.
    // Elle vient avec sa localité : la réattacher, sans quoi réenregistrer
    // cette même position lui ferait perdre son nom.
    if (userLocation?.latitude && userLocation?.longitude) {
      setCoordinates(`${userLocation.latitude}, ${userLocation.longitude}`);
      setAttachedPlace(
        userLocation.label
          ? { label: userLocation.label, city: userLocation.city, postalCode: userLocation.postalCode }
          : null
      );
      setPlaceQuery(userLocation.label ?? "");
      setIsGettingLocation(false);
      return;
    }

    // Une position relevée au GPS ne se rattache à aucune ville nommée.
    setAttachedPlace(null);
    setPlaceQuery("");

    // Sinon, utiliser la géolocalisation du navigateur
    if (!navigator.geolocation) {
      setDialogState({
        open: true,
        type: "error",
        title: "Géolocalisation non supportée",
        message: "La géolocalisation n'est pas supportée par votre navigateur"
      });
      return;
    }

    setIsGettingLocation(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;
        setCoordinates(`${lat}, ${lon}`);
        setIsGettingLocation(false);
      },
      (error) => {
        console.error("Erreur de géolocalisation:", error);
        setDialogState({
          open: true,
          type: "error",
          title: "Erreur de géolocalisation",
          message: "Impossible d'obtenir votre position. Veuillez entrer vos coordonnées manuellement."
        });
        setIsGettingLocation(false);
      }
    );
  };

  const handleLocationSearch = () => {
    if (!coordinates.trim()) {
      setDialogState({
        open: true,
        type: "error",
        title: "Coordonnées manquantes",
        message: "Veuillez entrer des coordonnées GPS ou utiliser la localisation automatique"
      });
      return;
    }

    const parts = coordinates.split(',').map(s => s.trim());
    if (parts.length !== 2) {
      setDialogState({
        open: true,
        type: "error",
        title: "Coordonnées invalides",
        message: "Utilisez le format: latitude, longitude (ex: 48.8566, 2.3522)"
      });
      return;
    }

    const lat = parseFloat(parts[0]);
    const lon = parseFloat(parts[1]);

    if (isNaN(lat) || isNaN(lon)) {
      setDialogState({
        open: true,
        type: "error",
        title: "Coordonnées invalides",
        message: "Utilisez le format: latitude, longitude (ex: 48.8566, 2.3522)"
      });
      return;
    }

    if (onLocationSearch) {
      onLocationSearch(lat, lon, parseInt(distance));
      setShowLocationForm(false);
    }
  };

  const handleResetLocation = () => {
    setCoordinates("");
    setPlaceQuery("");
    setAttachedPlace(null);
    setDistance("15");
    setShowLocationForm(false);
    if (onResetLocation) {
      onResetLocation();
    }
  };

  const handleToggleFavorite = async (eventId: string, currentlyFavorited: boolean, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!session.data?.user) {
      setDialogState({
        open: true,
        type: "error",
        title: "Authentification requise",
        message: "Vous devez être connecté pour mettre un événement en favori"
      });
      return;
    }

    // Optimistic update
    setLocalFavorites(prev => ({ ...prev, [eventId]: !currentlyFavorited }));

    try {
      const result = await toggleEventFavoriteAction(eventId);

      if (!result.success) {
        // Rollback on error
        setLocalFavorites(prev => ({ ...prev, [eventId]: currentlyFavorited }));
        setDialogState({
          open: true,
          type: "error",
          title: "Erreur",
          message: result.error || "Impossible de modifier les favoris"
        });
      }
    } catch (error) {
      // Rollback on error
      setLocalFavorites(prev => ({ ...prev, [eventId]: currentlyFavorited }));
      console.error("Erreur lors du toggle favori:", error);
      setDialogState({
        open: true,
        type: "error",
        title: "Erreur",
        message: "Une erreur est survenue"
      });
    }
  };

  const handleNearMeClick = () => {
    // Si l'utilisateur a une localisation enregistrée, l'appliquer directement
    if (userLocation?.latitude && userLocation?.longitude) {
      if (onLocationSearch) {
        onLocationSearch(userLocation.latitude, userLocation.longitude, parseInt(distance));
      }
    } else {
      // Sinon, afficher le formulaire
      setShowLocationForm(true);
    }
  };

  const handleSaveLocation = async () => {
    if (!session.data?.user) {
      setDialogState({
        open: true,
        type: "error",
        title: "Authentification requise",
        message: "Vous devez être connecté pour sauvegarder votre localisation"
      });
      return;
    }

    if (!coordinates.trim()) {
      setDialogState({
        open: true,
        type: "error",
        title: "Coordonnées manquantes",
        message: "Veuillez entrer des coordonnées GPS ou utiliser la localisation automatique"
      });
      return;
    }

    const parts = coordinates.split(',').map(s => s.trim());
    if (parts.length !== 2) {
      setDialogState({
        open: true,
        type: "error",
        title: "Format invalide",
        message: "Utilisez le format: latitude, longitude (ex: 48.8566, 2.3522)"
      });
      return;
    }

    const lat = parseFloat(parts[0]);
    const lon = parseFloat(parts[1]);

    if (isNaN(lat) || isNaN(lon)) {
      setDialogState({
        open: true,
        type: "error",
        title: "Coordonnées invalides",
        message: "Veuillez entrer des nombres valides."
      });
      return;
    }

    if (lat < -90 || lat > 90) {
      setDialogState({
        open: true,
        type: "error",
        title: "Latitude invalide",
        message: "La latitude doit être comprise entre -90 et 90."
      });
      return;
    }

    if (lon < -180 || lon > 180) {
      setDialogState({
        open: true,
        type: "error",
        title: "Longitude invalide",
        message: "La longitude doit être comprise entre -180 et 180."
      });
      return;
    }

    setIsSavingLocation(true);

    try {
      const result = await updateUserLocation(lat, lon, attachedPlace);

      if (result.success) {
        setDialogState({
          open: true,
          type: "success",
          title: "Localisation sauvegardée",
          message: "Localisation sauvegardée avec succès sur votre compte !"
        });
        // Recharger la page après 2 secondes pour mettre à jour les données utilisateur
        setTimeout(() => {
          window.location.reload();
        }, 2000);
      } else {
        setDialogState({
          open: true,
          type: "error",
          title: "Erreur de sauvegarde",
          message: result.error || "Erreur lors de la sauvegarde de la localisation"
        });
      }
    } catch (error) {
      console.error("Erreur lors de la sauvegarde:", error);
      setDialogState({
        open: true,
        type: "error",
        title: "Erreur de sauvegarde",
        message: "Erreur lors de la sauvegarde de la localisation"
      });
    } finally {
      setIsSavingLocation(false);
    }
  };

  // Obtenir le nombre de jours dans le mois
  const getDaysInMonth = (month: number, year: number) => {
    return DateTime.local(year, month, 1).daysInMonth || 31;
  };

  // Obtenir le premier jour de la semaine du mois (0 = lundi, 6 = dimanche)
  const getFirstDayOfMonth = (month: number, year: number) => {
    const firstDay = DateTime.local(year, month, 1).weekday;
    // weekday dans Luxon: 1 = lundi, 7 = dimanche
    // Convertir pour que lundi soit 0 et dimanche soit 6
    return firstDay - 1;
  };

  const daysInMonth = getDaysInMonth(currentMonth, currentYear);
  const firstDayOfWeek = getFirstDayOfMonth(currentMonth, currentYear);

  // Les événements sont déjà filtrés par mois et par jeux côté serveur
  // On les trie simplement par date
  const eventsInMonth = useMemo(() => {
    return [...events].sort((a, b) => {
      const dateA = DateTime.fromISO(a.startDateTime);
      const dateB = DateTime.fromISO(b.startDateTime);
      return dateA.toMillis() - dateB.toMillis();
    });
  }, [events]);

  // Organiser les événements par jour
  const eventsByDay = useMemo(() => {
    const map = new Map<number, Event[]>();
    eventsInMonth.forEach((event) => {
      const day = DateTime.fromISO(event.startDateTime).day;
      if (!map.has(day)) {
        map.set(day, []);
      }
      map.get(day)?.push(event);
    });
    // Dans une case, les événements marqués passent devant : ce sont eux qui
    // restent visibles avant « +N autres ».
    map.forEach((dayEvents) => dayEvents.sort(compareByHighlight));
    return map;
  }, [eventsInMonth]);

  // Les séances de campagne du mois regardé, par jour, dans le fuseau du navigateur comme les événements.
  const sessionsByDay = useMemo(() => {
    const map = new Map<number, CampaignSessionItem[]>();
    for (const item of campaignSessions) {
      const start = DateTime.fromISO(item.startsAt);
      if (start.month !== currentMonth || start.year !== currentYear) continue;
      map.set(start.day, [...(map.get(start.day) ?? []), item]);
    }
    return map;
  }, [campaignSessions, currentMonth, currentYear]);

  // Grouper les événements par jour pour la vue liste (mobile)
  // Ne montrer que les événements à partir du jour actuel
  const eventsByDayForList = useMemo(() => {
    const grouped = new Map<string, Event[]>();
    const todayStart = today.startOf('day');

    eventsInMonth.forEach((event) => {
      const eventDate = DateTime.fromISO(event.startDateTime);

      // Ne garder que les événements à partir d'aujourd'hui
      if (eventDate >= todayStart) {
        const dayKey = eventDate.setLocale(locale).toLocaleString({
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        });
        if (!grouped.has(dayKey)) {
          grouped.set(dayKey, []);
        }
        grouped.get(dayKey)?.push(event);
      }
    });
    return grouped;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventsInMonth, locale]);

  // La vue liste : les jours à venir qui ont un événement ou une séance, dans l'ordre.
  const listDays = useMemo(() => {
    const days = new Map<string, ListDay>();
    const keyOf = (date: DateTime) =>
      date.setLocale(locale).toLocaleString({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    eventsByDayForList.forEach((dayEvents, key) => {
      days.set(key, { key, date: DateTime.fromISO(dayEvents[0].startDateTime), events: dayEvents, sessions: [] });
    });
    const todayStart = DateTime.now().startOf('day');
    for (const item of campaignSessions) {
      const start = DateTime.fromISO(item.startsAt);
      if (start.month !== currentMonth || start.year !== currentYear) continue;
      if (DateTime.fromISO(item.endsAt) < todayStart) continue;
      const key = keyOf(start);
      const day = days.get(key) ?? { key, date: start, events: [], sessions: [] };
      day.sessions.push(item);
      days.set(key, day);
    }
    return [...days.values()].sort((a, b) => a.date.startOf('day').toMillis() - b.date.startOf('day').toMillis());
  }, [eventsByDayForList, campaignSessions, currentMonth, currentYear, locale]);

  // Libellé du mois localisé (corrige l'affichage figé en français)
  const monthLabel = DateTime.local(currentYear, currentMonth, 1)
    .setLocale(locale)
    .toLocaleString({ month: "long", year: "numeric" });

  const isCurrentMonth = currentMonth === today.month && currentYear === today.year;

  // Noms des jours de la semaine (clés de traduction)
  const dayNames = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

  // Générer les jours du calendrier (avec les cases vides au début)
  const calendarDays: (number | null)[] = [];
  for (let i = 0; i < firstDayOfWeek; i++) {
    calendarDays.push(null);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    calendarDays.push(day);
  }

  const isToday = (day: number | null) => {
    if (day === null) return false;
    return (
      day === today.day &&
      currentMonth === today.month &&
      currentYear === today.year
    );
  };

  const getStatusVariant = (status: Event["status"]): "default" | "secondary" | "destructive" | "outline" => {
    switch (status) {
      case "available":
        return "default";
      case "sold-out":
        return "destructive";
      case "cancelled":
        return "secondary";
      default:
        return "outline";
    }
  };

  // Rendu d'une pastille d'événement compacte (vue calendrier + fenêtre jour)
  // showTime : afficher l'heure en ligne (utile dans la fenêtre du jour, plus large)
  const renderEventPill = (event: Event, showTime = false) => {
    const startTime = DateTime.fromISO(event.startDateTime)
      
      .toLocaleString(DateTime.TIME_24_SIMPLE);
    const isFavorited = localFavorites[event.id] !== undefined
      ? localFavorites[event.id]
      : event.favoritedBy?.includes(session.data?.user?.id || "");
    const isUserEvent = session.data?.user?.id && (
      event.creatorId === session.data?.user?.id ||
      event.participants?.includes(session.data?.user?.id || "") ||
      isFavorited
    );

    const highlights = event.highlights;
    const inner = (
      <div
        className={cn(
          "group/pill relative flex items-center gap-1.5 overflow-hidden rounded-md border border-l-[3px] bg-card py-1 pl-1.5 pr-1.5 text-xs shadow-sm transition-all hover:bg-accent hover:shadow",
          getStatusBorderClass(event.status),
          highlights?.lairPick && "bg-primary/10",
          isUserEvent && "ring-1 ring-amber-400/60",
        )}
        title={[
          `${startTime} · ${event.name}`,
          highlights?.lairPick ? tHighlights('lairPick') : null,
          highlights?.popular ? tHighlights('popular') : null,
          ...(highlights?.friends ?? []).slice(0, 3).map((friend) => friend.displayName),
        ].filter(Boolean).join(' · ')}
      >
        {event.game?.icon ? (
          <img
            src={event.game.icon}
            alt=""
            className="h-3.5 w-3.5 shrink-0 rounded object-cover"
          />
        ) : (
          <span className={cn("h-2 w-2 shrink-0 rounded-full", getStatusDotClass(event.status))} />
        )}
        {showTime && (
          <span className="shrink-0 text-[11px] font-semibold tabular-nums text-muted-foreground" suppressHydrationWarning>
            {startTime}
          </span>
        )}
        <span
          className={cn(
            "min-w-0 flex-1 truncate font-medium",
            event.status === "cancelled" && "text-muted-foreground line-through",
          )}
        >
          {event.name}
        </span>

        {/* Les marques : choix du lieu, populaire, un ami. Le nom du survol (`title`) les dit en toutes lettres. */}
        {highlights?.lairPick && (
          <Award className="text-primary h-3 w-3 shrink-0" aria-label={tHighlights('lairPick')} />
        )}
        {highlights?.popular && (
          <Flame className="h-3 w-3 shrink-0 text-orange-500" aria-label={tHighlights('popular')} />
        )}
        {highlights && highlights.friends.length > 0 && (
          <span
            className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-violet-600 text-[8px] font-semibold text-white"
            aria-label={tHighlights('legendFriends')}
          >
            {highlights.friends[0].displayName.slice(0, 1).toUpperCase()}
          </span>
        )}

        {/* Favori révélé au survol, pour les connectés */}
        {session.data?.user && (
          <span className="absolute right-0.5 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded bg-card/95 pl-1 shadow-sm group-hover/pill:flex">
            <button
              type="button"
              onClick={(e) => handleToggleFavorite(event.id, !!isFavorited, e)}
              className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
              title={isFavorited ? t('event.favoriteRemove') : t('event.favoriteAdd')}
              aria-label={isFavorited ? t('event.favoriteRemove') : t('event.favoriteAdd')}
            >
              <Star className={cn("h-3.5 w-3.5", isFavorited && "fill-amber-400 text-amber-400")} />
            </button>
          </span>
        )}
      </div>
    );

    // La page de l'événement est la destination de tout clic : le lien vers
    // le site du lieu, quand il existe, y figure.
    return (
      <Link key={event.id} href={`/events/${event.id}`}>
        {inner}
      </Link>
    );
  };

  // Une séance de campagne : la couleur de la maison et un livre, vers la page de la campagne.
  const renderSessionPill = (item: CampaignSessionItem, showTime = false) => {
    const startTime = DateTime.fromISO(item.startsAt).toLocaleString(DateTime.TIME_24_SIMPLE);
    return (
      <Link key={`session-${item.campaignId}`} href={item.href}>
        <div
          className="flex items-center gap-1.5 overflow-hidden rounded-md border border-l-[3px] border-primary/40 border-l-primary bg-primary/10 py-1 pl-1.5 pr-1.5 text-xs font-semibold shadow-sm transition-all hover:bg-primary/20"
          title={[`${startTime} · ${item.campaignName}`, t('campaignSession.label', { session: item.session }), item.place].filter(Boolean).join(' · ')}
        >
          <BookOpen className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
          {showTime && (
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground" suppressHydrationWarning>
              {startTime}
            </span>
          )}
          <span className="min-w-0 flex-1 truncate">{item.campaignName}</span>
        </div>
      </Link>
    );
  };

  const dayDialogEvents = dayDialogDay !== null ? eventsByDay.get(dayDialogDay) ?? [] : [];
  const dayDialogSessions = dayDialogDay !== null ? sessionsByDay.get(dayDialogDay) ?? [] : [];
  const dayDialogLabel = dayDialogDay !== null
    ? DateTime.local(currentYear, currentMonth, dayDialogDay).setLocale(locale).toLocaleString(DateTime.DATE_HUGE)
    : "";

  return (
    <>
    <div className="space-y-6">
      {/* En-tête avec navigation */}
      <Card className="overflow-hidden">
        <CardHeader className="gap-4">
          {/* Navigation mois : chevrons compacts + titre localisé */}
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
            <Button
              size="icon"
              variant="outline"
              onClick={goToPreviousMonth}
              aria-label={t('filters.previousMonth')}
              title={t('filters.previousMonth')}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>

            <div className="min-w-0 flex-1 text-center">
              <CardTitle className="truncate text-xl capitalize sm:text-2xl">
                {monthLabel}
              </CardTitle>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t('monthEventsCount', { count: events.length })}
              </p>
              {!isCurrentMonth && (
                <Button
                  onClick={goToCurrentMonth}
                  variant="link"
                  className="mt-0.5 h-auto p-0 text-xs"
                >
                  {t('filters.today')}
                </Button>
              )}
            </div>

            <Button
              size="icon"
              variant="outline"
              onClick={goToNextMonth}
              aria-label={t('filters.nextMonth')}
              title={t('filters.nextMonth')}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          {/* Barre d'outils */}
          {showViewToggle && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-center gap-2">
                {/* Segmented control vue calendrier/liste */}
                <div className="inline-flex rounded-lg border bg-muted/50 p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode("calendar")}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                      viewMode === "calendar"
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                    aria-pressed={viewMode === "calendar"}
                  >
                    <CalendarDays className="h-4 w-4" />
                    <span className="hidden sm:inline">{t('views.calendar')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("list")}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                      viewMode === "list"
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                    aria-pressed={viewMode === "list"}
                  >
                    <List className="h-4 w-4" />
                    <span className="hidden sm:inline">{t('views.list')}</span>
                  </button>
                </div>

                {/* Le filtre par jeu sert à tous ; « Mes jeux » et « Mes lieux », aux comptes. */}
                {!session.isPending && (
                  <>
                    {/* Sélecteur de filtre par jeu */}
                    <div className="w-full sm:w-auto sm:min-w-[220px]">
                      <Select value={gameId} onValueChange={handleGameIdChange}>
                        <SelectTrigger aria-label={t('filters.filterByGame')} className="w-full">
                          <SelectValue placeholder={t('filters.filterByGame')} />
                        </SelectTrigger>
                        <SelectContent>
                          {session.data?.user && (
                            <SelectItem value="followed">
                              <div className="flex items-center gap-2">
                                <Star className="h-4 w-4" />
                                {t('filters.myGames')}
                              </div>
                            </SelectItem>
                          )}
                          <SelectItem value="all">
                            <div className="flex items-center gap-2">
                              <Gamepad2 className="h-4 w-4" />
                              {t('filters.allGames')}
                            </div>
                          </SelectItem>
                          {availableGames.length > 0 && (
                            <>
                              <div className="my-1 border-t"></div>
                              {availableGames.map((game) => (
                                <SelectItem key={game.id} value={game.id}>
                                  <div className="flex items-center gap-2">
                                    {game.icon && (
                                      <img
                                        src={game.icon}
                                        alt=""
                                        className="h-4 w-4 object-contain"
                                      />
                                    )}
                                    {game.name}
                                  </div>
                                </SelectItem>
                              ))}
                            </>
                          )}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Bouton Mes lieux (mode normal) */}
                    {isLocationMode && (
                      <Button
                        variant="default"
                        onClick={handleResetLocation}
                        className="w-full sm:w-auto"
                      >
                        <MapPin className="mr-2 h-4 w-4" />
                        {session.data?.user ? t('filters.myLairs') : t('filters.allLairs')}
                      </Button>
                    )}
                  </>
                )}

                {/* Bouton Proches de moi - disponible pour tous */}
                {!isLocationMode && (
                  <Button
                    variant="outline"
                    onClick={handleNearMeClick}
                    className="w-full sm:w-auto"
                  >
                    <Navigation className="mr-2 h-4 w-4" />
                    {t('filters.nearMe')}
                  </Button>
                )}

                {/* Ne garder que les événements mis en avant */}
                {onHighlightedChange && (
                  <Button
                    variant={highlightedOnly ? "default" : "outline"}
                    onClick={() => onHighlightedChange(!highlightedOnly)}
                    aria-pressed={highlightedOnly}
                    title={tHighlights('filterHint')}
                    className={cn("w-full sm:w-auto", !highlightedOnly && "border-dashed border-primary text-primary")}
                  >
                    <Sparkles className="mr-2 h-4 w-4" />
                    {tHighlights('filter')}
                  </Button>
                )}

                {/* Bouton Modifier la localisation - en mode localisation avec userLocation */}
                {isLocationMode && userLocation && (
                  <Button
                    variant="outline"
                    onClick={() => setShowLocationForm(!showLocationForm)}
                    className="w-full sm:w-auto"
                  >
                    <MapPin className="mr-2 h-4 w-4" />
                    {t('filters.geolocUpdate')}
                  </Button>
                )}

                {/* Bouton Se connecter pour personnaliser - uniquement pour non connectés */}
                {!session.isPending && !session.data?.user && (
                  <Button
                    variant="default"
                    className="w-full sm:w-auto"
                    asChild
                  >
                    <Link href="/login">
                      <Filter className="mr-2 h-4 w-4" />
                      {t('filters.ctaLoginCustomize')}
                    </Link>
                  </Button>
                )}
              </div>

              {/* Formulaire de recherche par localisation */}
              {showLocationForm && (
                <Card className="border-2 border-primary">
                  <CardContent className="pt-6">
                    <div className="space-y-4">
                      {userLocation && (
                        <div className="rounded-lg bg-muted/50 p-3 text-sm">
                          <p className="mb-1 font-medium">{t('filters.geolocSaved')}</p>
                          <p className="text-muted-foreground">
                            {/* Le nom de la localité si on le connaît : « Lyon
                                (69000), France » se relit mieux que ses
                                coordonnées. */}
                            {t('filters.geolocDetails')}{" "}
                            {userLocation.label ??
                              `${userLocation.latitude.toFixed(4)}, ${userLocation.longitude.toFixed(4)}`}
                          </p>
                        </div>
                      )}

                      <div>
                        <label htmlFor="near-me-place" className="mb-2 block text-sm font-medium">
                          {t('filters.geolocPlace')}
                        </label>
                        <LocationSearchInput
                          id="near-me-place"
                          value={placeQuery}
                          onValueChange={setPlaceQuery}
                          onSelect={handlePlaceSelect}
                        />
                        <p className="mt-1 text-xs text-muted-foreground">
                          {t('filters.geolocPlaceHelp')}
                        </p>
                      </div>

                      <div>
                        <label className="mb-2 block text-sm font-medium">
                          {t('filters.geolocCoordinates')}
                        </label>
                        <div className="flex gap-2">
                          <Input aria-label={t('filters.geolocCoordinates')}
                            type="text"
                            value={coordinates}
                            onChange={(e) => handleCoordinatesChange(e.target.value)}
                            placeholder="48.8566, 2.3522"
                            className="flex-1"
                          />
                          <Button
                            variant="outline"
                            onClick={handleGetCurrentLocation}
                            disabled={isGettingLocation}
                            className="flex-shrink-0"
                          >
                            {isGettingLocation ? (
                              <>{t('filters.geolocPending')}</>
                            ) : (
                              <>
                                <Navigation className="h-4 w-4" />
                              </>
                            )}
                          </Button>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {userLocation
                            ? t('filters.geolocUseSaved')
                            : t('filters.geolocInputHelp')
                          }
                        </p>
                      </div>

                      <div>
                        <label className="mb-2 block text-sm font-medium">
                          {t('filters.geolocMaxDistance')}
                        </label>
                        <Select value={distance} onValueChange={setDistance}>
                          <SelectTrigger aria-label={t('filters.geolocMaxDistance')}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="1">1 km</SelectItem>
                            <SelectItem value="5">5 km</SelectItem>
                            <SelectItem value="15">15 km</SelectItem>
                            <SelectItem value="50">50 km</SelectItem>
                            <SelectItem value="150">150 km</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <Button
                          onClick={handleLocationSearch}
                          className="flex-1"
                        >
                          <Navigation className="mr-2 h-4 w-4" />
                          {t('filters.geolocSearch')}
                        </Button>

                        {session.data?.user && (
                          <Button
                            variant="secondary"
                            onClick={handleSaveLocation}
                            disabled={isSavingLocation || !coordinates.trim()}
                            className="flex-1"
                          >
                            <MapPin className="mr-2 h-4 w-4" />
                            {isSavingLocation ? t('filters.geolocSaving') : t('filters.geolocSave')}
                          </Button>
                        )}

                        <Button
                          variant="outline"
                          onClick={() => setShowLocationForm(false)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          )}
        </CardHeader>
      </Card>

      {/* Zone de contenu (avec superposition de chargement) */}
      <div className="relative">
        {isLoading && (
          <div className="absolute inset-0 z-20 flex items-start justify-center rounded-lg bg-background/60 pt-24 backdrop-blur-[1px]">
            <div className="flex items-center gap-2 rounded-full border bg-card px-4 py-2 text-sm text-muted-foreground shadow-sm">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('loading')}
            </div>
          </div>
        )}

        <div className={cn("transition-opacity", isLoading && "pointer-events-none opacity-50")}>
          {/* Vue calendrier */}
          {viewMode === "calendar" && (
            <Card>
              <CardContent className="p-2 sm:p-4">
                {/* En-têtes des jours de la semaine */}
                <div className="mb-2 grid grid-cols-7 gap-1 sm:gap-2">
                  {dayNames.map((dayName, i) => (
                    <div
                      key={dayName}
                      className={cn(
                        "py-2 text-center text-xs font-semibold uppercase tracking-wide sm:text-sm",
                        i >= 5 ? "text-muted-foreground/70" : "text-muted-foreground",
                      )}
                    >
                      {t(`CalendarView.weekDays.${dayName}`)}
                    </div>
                  ))}
                </div>

                {/* Jours du calendrier */}
                <div className="grid grid-cols-7 gap-1 sm:gap-2">
                  {calendarDays.map((day, index) => {
                    const dayEvents = day !== null ? eventsByDay.get(day) ?? [] : [];
                    const daySessions = day !== null ? sessionsByDay.get(day) ?? [] : [];
                    const columnIndex = index % 7;
                    const isWeekend = columnIndex >= 5;
                    // Les séances passent devant et restent toutes visibles : elles sont rares, et ce sont les miennes.
                    const visibleEvents = dayEvents.slice(0, Math.max(0, MAX_VISIBLE_EVENTS - daySessions.length));
                    const hiddenCount = dayEvents.length - visibleEvents.length;

                    return (
                      <div
                        key={index}
                        className={cn(
                          "flex min-h-[96px] flex-col rounded-lg border p-1 transition-colors sm:min-h-[120px] sm:p-1.5",
                          day === null
                            ? "border-transparent bg-transparent"
                            : isToday(day)
                              ? "border-primary/50 bg-primary/5 ring-1 ring-primary/30"
                              : isWeekend
                                ? "border-transparent bg-muted/40 hover:border-border"
                                : "bg-card hover:border-muted-foreground/30",
                        )}
                      >
                        {day !== null && (
                          <>
                            <div className="mb-1 flex items-center justify-between px-0.5">
                              <span
                                className={cn(
                                  "flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold sm:text-sm",
                                  isToday(day) ? "bg-primary text-primary-foreground" : "text-foreground",
                                )}
                              >
                                {day}
                              </span>
                              {dayEvents.length + daySessions.length > 0 && (
                                <span className="text-[10px] font-medium text-muted-foreground">
                                  {dayEvents.length + daySessions.length}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-col gap-1">
                              {daySessions.map((item) => renderSessionPill(item))}
                              {visibleEvents.map((event) => renderEventPill(event))}
                              {hiddenCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setDayDialogDay(day)}
                                  className="rounded-md px-1.5 py-1 text-left text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                                >
                                  {t('CalendarView.more', { count: hiddenCount })}
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          {/* La légende des marques, quand le mois en porte. */}
          {viewMode === "calendar" && (sessionsByDay.size > 0 || eventsInMonth.some((event) => hasHighlight(event.highlights))) && (
            <div className="flex flex-wrap items-center justify-center gap-x-5 pt-1 gap-y-2 text-xs text-muted-foreground">
              {sessionsByDay.size > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <BookOpen className="text-primary h-3.5 w-3.5" aria-hidden />
                  {t('campaignSession.legend')}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <Award className="text-primary h-3.5 w-3.5" aria-hidden />
                {tHighlights('lairPick')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Flame className="h-3.5 w-3.5 text-orange-500" aria-hidden />
                {tHighlights('popular')}
              </span>
              {session.data?.user && (
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="h-3 w-3 rounded-full bg-violet-600" />
                  {tHighlights('legendFriends')}
                </span>
              )}
            </div>
          )}

          {/* Vue liste */}
          {viewMode === "list" && (
            <ListView
              eventsInMonth={eventsInMonth}
              sessionCount={sessionsByDay.size}
              shownMonth={currentMonth}
              days={listDays}
              today={today}
              userId={session.data?.user?.id}
              getStatusVariant={getStatusVariant}
              localFavorites={localFavorites}
              onToggleFavorite={handleToggleFavorite}
            />
          )}
        </div>
      </div>
    </div>

    {/* Fenêtre listant tous les événements d'un jour */}
    <Dialog open={dayDialogDay !== null} onOpenChange={(open) => !open && setDayDialogDay(null)}>
      <DialogContent className="max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="capitalize">{dayDialogLabel}</DialogTitle>
          <DialogDescription>
            {t('CalendarView.dayEventsCount', { count: dayDialogEvents.length })}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          {dayDialogSessions.map((item) => renderSessionPill(item, true))}
          {dayDialogEvents.map((event) => renderEventPill(event, true))}
        </div>
      </DialogContent>
    </Dialog>

    {/* Dialog pour les messages d'erreur et de succès */}
    <Dialog open={dialogState.open} onOpenChange={(open) => setDialogState({ ...dialogState, open })}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {dialogState.type === "error" ? (
              <AlertCircle className="h-5 w-5 text-red-500" />
            ) : (
              <CheckCircle className="h-5 w-5 text-green-500" />
            )}
            {dialogState.title}
          </DialogTitle>
          <DialogDescription>
            {dialogState.message}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={() => setDialogState({ ...dialogState, open: false })}>
            OK
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}

/**
 * L'état vide de la saison. Le revenant flotte doucement — et s'immobilise
 * pour qui a demandé moins d'animations, la règle vivant dans
 * `halloween-theme.css`.
 */
function HauntedEmptyState() {
  const t = useTranslations("HalloweenSeason");

  return (
    <Card>
      <CardContent className="py-16 text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center halloween-float">
          <Ghost className="h-14 w-14" />
        </div>
        <p className="font-medium">{t("emptyTitle")}</p>
        <p className="mt-1 text-sm text-muted-foreground">{t("emptyBody")}</p>
      </CardContent>
    </Card>
  );
}

// Composant pour la vue liste
type ListViewProps = {
  eventsInMonth: Event[];
  /** Les jours du mois qui portent une séance de campagne. */
  sessionCount: number;
  /** Mois actuellement à l'écran (1-12), et non la date du jour. */
  shownMonth: number;
  days: ListDay[];
  today: DateTime;
  userId?: string;
  getStatusVariant: (status: Event["status"]) => "default" | "secondary" | "destructive" | "outline";
  localFavorites: Record<string, boolean>;
  onToggleFavorite: (eventId: string, currentlyFavorited: boolean, e: React.MouseEvent) => void;
};

function ListView({
  eventsInMonth,
  sessionCount,
  shownMonth,
  days,
  today,
  userId,
  getStatusVariant,
  localFavorites,
  onToggleFavorite,
}: ListViewProps) {
  const t = useTranslations("EventsCalendar");

  if (eventsInMonth.length === 0 && sessionCount === 0) {
    // Pendant l'habillage d'Halloween, un revenant tient la place du
    // calendrier barré. Même anatomie — carte, un rond, un titre, une ligne
    // d'aide : seuls le dessin et la seconde ligne changent.
    //
    // Il est rattaché au **mois regardé**, pas à la date du jour : c'est le
    // seul critère que le serveur et le navigateur lisent pareil, une horloge
    // consultée des deux côtés pouvant tomber de part et d'autre de minuit le
    // 31. Et c'est aussi le plus juste — le revenant appartient à la vue
    // d'octobre, qu'on l'ouvre pendant la saison ou en la remontant en mars.
    if (isHalloweenTheme() && shownMonth === SEASON.month) {
      return <HauntedEmptyState />;
    }

    return (
      <Card>
        <CardContent className="py-16 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-muted">
            <CalendarIcon className="h-7 w-7 text-muted-foreground" />
          </div>
          <p className="font-medium text-muted-foreground">
            {t('ListView.noEventsThisMonth')}
          </p>
        </CardContent>
      </Card>
    );
  }

  if (days.length === 0) {
    return (
      <Card>
        <CardContent className="py-16 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-muted">
            <CalendarIcon className="h-7 w-7 text-muted-foreground" />
          </div>
          <p className="font-medium text-muted-foreground">
            {t('ListView.noUpcomingEvents')}
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {days.map(({ key: dayKey, date: firstEventDate, events: dayEvents, sessions: daySessions }) => {
        const isEventToday = firstEventDate.hasSame(today, 'day');
        const isEventTomorrow = firstEventDate.hasSame(today.plus({ days: 1 }), 'day');
        const relLabel = isEventToday
          ? t('ListView.today')
          : isEventTomorrow
            ? t('ListView.tomorrow')
            : null;

        return (
          <div key={dayKey} className="space-y-3">
            {/* En-tête du jour (sticky, effet verre) */}
            <div className="sticky top-16 z-10 flex items-center gap-2 rounded-lg border bg-background/85 px-4 py-2.5 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/70">
              <CalendarIcon className={cn("h-4 w-4 shrink-0", isEventToday ? "text-primary" : "text-muted-foreground")} />
              <span className="truncate font-semibold capitalize">{dayKey}</span>
              {relLabel && (
                <Badge variant={isEventToday ? "default" : "secondary"} className="shrink-0">
                  {relLabel}
                </Badge>
              )}
              <span className="ml-auto hidden shrink-0 text-xs text-muted-foreground sm:inline">
                {t('ListView.eventsCount', { count: dayEvents.length })}
              </span>
            </div>

            {/* Séances de campagne, puis événements du jour */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {daySessions.map((item) => (
                <SessionCard key={`session-${item.campaignId}`} item={item} />
              ))}
              {dayEvents.map((event) => {
                const eventDate = DateTime.fromISO(event.startDateTime);
                const endDate = DateTime.fromISO(event.endDateTime);
                const timeStr = eventDate.toLocaleString(DateTime.TIME_24_SIMPLE);
                const endTimeStr = endDate.toLocaleString(DateTime.TIME_24_SIMPLE);
                const isFavorited = localFavorites[event.id] !== undefined
                  ? localFavorites[event.id]
                  : event.favoritedBy?.includes(userId || "");
                const isUserEvent = userId && (
                  event.creatorId === userId ||
                  event.participants?.includes(userId) ||
                  isFavorited
                );

                const cardContent = (
                  <Card
                    className={cn(
                      "h-full gap-0 overflow-hidden border-l-4 py-0 transition-all hover:shadow-md",
                      getStatusBorderClass(event.status),
                      isUserEvent && "ring-1 ring-amber-400/50",
                      "cursor-pointer hover:bg-accent/40",
                    )}
                  >
                    {/* Bannière du jeu */}
                    {event.game?.banner && (
                      <div className="relative h-24 overflow-hidden">
                        <img
                          src={event.game.banner}
                          alt={event.game.name}
                          className="h-full w-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-background/90 via-background/30 to-transparent" />
                        {event.game && (
                          <div className="absolute bottom-2 left-3 right-3 flex items-center gap-2">
                            {event.game.icon && (
                              <img
                                src={event.game.icon}
                                alt=""
                                className="h-7 w-7 rounded object-cover shadow-lg ring-1 ring-white/20"
                              />
                            )}
                            <span className="truncate text-sm font-bold text-white drop-shadow-lg">
                              {event.game.name}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-col gap-3 p-4">
                      {/* Icône et nom du jeu uniquement si pas de bannière */}
                      {event.game && !event.game.banner && (
                        <div className="flex items-center gap-2">
                          {event.game.icon && (
                            <img
                              src={event.game.icon}
                              alt=""
                              className="h-6 w-6 rounded object-cover shadow-sm"
                            />
                          )}
                          <span className="text-xs font-semibold uppercase tracking-wide text-primary">
                            {event.game.name}
                          </span>
                        </div>
                      )}

                      <div className="flex items-start justify-between gap-2">
                        <CardTitle className="text-lg leading-tight">
                          {event.name}
                        </CardTitle>
                        <Badge variant={getStatusVariant(event.status)} className="shrink-0">
                          {t(`event.status.${event.status}`)}
                        </Badge>
                      </div>

                      {/* Métadonnées */}
                      <div className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
                        <div className="flex items-center gap-2" suppressHydrationWarning>
                          <Clock className="h-4 w-4 shrink-0 text-muted-foreground" />
                          <span className="font-medium">{timeStr} – {endTimeStr}</span>
                        </div>
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <CalendarIcon className="h-4 w-4 shrink-0" />
                          <span>{t('event.duration', { duration: endDate.diff(eventDate, 'hours').hours.toFixed(1) })}</span>
                        </div>
                        {event.creator ? (
                          <div className="flex items-center gap-2">
                            <User2Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <span className="truncate font-medium">
                              {event.creator.displayName ? `${event.creator.displayName}#${event.creator.discriminator}` : t('event.unknownUser')}
                            </span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <span className="truncate font-medium">
                              {event.lair?.name || t('event.unknownLair')}
                            </span>
                          </div>
                        )}
                        {!event.game && event.gameName && (
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <Gamepad2 className="h-4 w-4 shrink-0" />
                            <span className="truncate">{event.gameName}</span>
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <Euro className="h-4 w-4 shrink-0 text-muted-foreground" />
                          <span className="font-semibold">
                            {(!event.price || event.price === 0) ? t('event.free') : `${event.price}€`}
                          </span>
                        </div>
                      </div>

                      {/* Badges de relation utilisateur */}
                      {(userId && (event.creatorId === userId || event.participants?.includes(userId))) && (
                        <div className="flex flex-wrap gap-1.5">
                          {event.creatorId === userId && (
                            <Badge className="bg-blue-500 text-white hover:bg-blue-500">
                              {t('event.creator')}
                            </Badge>
                          )}
                          {event.participants?.includes(userId) && (
                            <Badge className="bg-emerald-500 text-white hover:bg-emerald-500">
                              {t('event.registered')}
                            </Badge>
                          )}
                        </div>
                      )}

                      {hasHighlight(event.highlights) && (
                        <div className="flex flex-wrap gap-1.5">
                          <EventHighlightBadges highlights={event.highlights} />
                        </div>
                      )}

                      {/* Boutons d'action */}
                      <div className="mt-auto flex gap-2 border-t pt-3">
                        <span className="flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors hover:bg-accent">
                          <span>{t('event.details')}</span>
                        </span>
                        {userId && (
                          <button
                            type="button"
                            onClick={(e) => onToggleFavorite(event.id, !!isFavorited, e)}
                            className="flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors hover:bg-accent"
                            title={isFavorited ? t('event.favoriteRemove') : t('event.favoriteAdd')}
                          >
                            <Star className={cn("h-4 w-4", isFavorited && "fill-amber-400 text-amber-400")} />
                            <span>
                              {isFavorited ? t('event.inFavorite') : t('event.favorite')}
                              {(event.favoritesCount ?? 0) > 0 && (
                                <span className="ml-1 font-semibold">({event.favoritesCount})</span>
                              )}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  </Card>
                );

                return (
                  <Link
                    key={event.id}
                    href={`/events/${event.id}`}
                    className="block"
                  >
                    {cardContent}
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Une séance de campagne dans la vue liste : la campagne, l'heure, le lieu, mon rôle. */
function SessionCard({ item }: { item: CampaignSessionItem }) {
  const t = useTranslations("EventsCalendar");
  const start = DateTime.fromISO(item.startsAt);
  const end = DateTime.fromISO(item.endsAt);
  return (
    <Link href={item.href} className="block">
      <Card className="h-full gap-0 border-l-4 border-l-primary bg-primary/5 py-0 transition-all hover:bg-primary/10 hover:shadow-md">
        <div className="flex flex-col gap-3 p-4">
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-primary" aria-hidden />
            <span className="text-xs font-semibold uppercase tracking-wide text-primary">{t('campaignSession.label', { session: item.session })}</span>
          </div>
          <CardTitle className="text-lg leading-tight">{item.campaignName}</CardTitle>
          <div className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
            <div className="flex items-center gap-2" suppressHydrationWarning>
              <Clock className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="font-medium">
                {start.toLocaleString(DateTime.TIME_24_SIMPLE)} – {end.toLocaleString(DateTime.TIME_24_SIMPLE)}
              </span>
            </div>
            {item.place && (
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{item.place}</span>
              </div>
            )}
            {(item.gameName || item.playGroupName) && (
              <div className="flex items-center gap-2 text-muted-foreground">
                <Gamepad2 className="h-4 w-4 shrink-0" />
                <span className="truncate">{[item.gameName, item.playGroupName].filter(Boolean).join(' · ')}</span>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Badge variant={item.isGm ? "default" : "secondary"}>{item.isGm ? t('campaignSession.gm') : t('campaignSession.player')}</Badge>
          </div>
        </div>
      </Card>
    </Link>
  );
}
