"use client";

import { useCallback, useEffect, useState } from "react";
import { Link, useRouter } from "@/i18n/navigation.ts";
import { DateTime } from "luxon";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { MultiSelect } from "@/components/ui/multi-select.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover.tsx";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command.tsx";
import {
  AlertCircle,
  Loader2,
  Users,
  Settings,
  Trash2,
  Play,
  CheckCircle,
  XCircle,
  Plus,
  UserMinus,
  Award,
  Swords,
  Trophy,
  Calendar,
  Gamepad2,
  X,
  Crown,
  RefreshCw,
  ChevronDown,
  CalendarClock,
} from "lucide-react";
import {
  updateLeagueAction,
  updateLeagueStatusAction,
  deleteLeagueAction,
  removeParticipantAction,
  addPointsAction,
  recalculateLeaguePointsAction,
  awardFeatAction,
  addLeagueMatchAction,
  deleteLeagueMatchAction,
  updateLeagueMatchDeckAction,
  getParticipantManageDetailsAction,
  deleteParticipantFeatAction,
  deleteParticipantManualPointsEntryAction,
  recalculateLeagueParticipantPointsAction,
  listLeagueTournamentsAction,
  listAttachableTournamentsAction,
  attachTournamentToLeagueAction,
  detachTournamentFromLeagueAction,
  type LeagueTournamentView,
} from "../../actions.ts";
import DeckSelector from "@/components/DeckSelector.tsx";
import { League, LeagueStatus, LeagueParticipant, Feat, LeagueMatch, MatchFeatAward } from "@/lib/types/League.ts";
import { Game } from "@/lib/types/Game.ts";
import { Lair } from "@/lib/types/Lair.ts";
import { User } from "@/lib/types/User.ts";
import RichTextEditor from "@/components/rich-text/RichTextEditor";

type ParticipantWithUser = LeagueParticipant & { user?: Pick<User, 'id' | 'displayName' | 'discriminator' | 'username' | 'avatar'> | null };

const TOURNAMENT_STATUS_LABELS: Record<LeagueTournamentView["status"], string> = {
  draft: "Brouillon",
  "in-progress": "En cours",
  completed: "Terminé",
};

type ParticipantManageDetails = {
  feats: Array<{
    id: string;
    featId: string;
    title: string;
    points: number;
    earnedAt: string;
    eventId?: string;
    matchId?: string;
    tournamentId?: string;
  }>;
  manualPoints: Array<{
    historyIndex: number;
    date: string;
    points: number;
    reason: string;
    eventId?: string;
  }>;
};

type LeagueManageClientProps = {
  league: League;
  participantsWithUsers: ParticipantWithUser[];
  leagueGames: Pick<Game, 'id' | 'name' | 'slug' | 'icon'>[];
  allGames: Pick<Game, 'id' | 'name' | 'slug' | 'icon'>[];
  allLairs: Pick<Lair, 'id' | 'name'>[];
};

const STATUS_LABELS: Record<LeagueStatus, string> = {
  DRAFT: "Brouillon",
  OPEN: "Inscriptions ouvertes",
  IN_PROGRESS: "En cours",
  COMPLETED: "Terminée",
  CANCELLED: "Annulée",
};

export default function LeagueManageClient({
  league,
  participantsWithUsers,
  leagueGames,
  allGames,
  allLairs,
}: LeagueManageClientProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<
    "settings" | "participants" | "points" | "matches" | "tournaments"
  >("settings");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    name: league.name,
    description: league.description || "",
    banner: league.banner || "",
    isPublic: league.isPublic,
    startDate: league.startDate
      ? new Date(league.startDate).toISOString().split("T")[0]
      : "",
    endDate: league.endDate
      ? new Date(league.endDate).toISOString().split("T")[0]
      : "",
    registrationDeadline: league.registrationDeadline
      ? new Date(league.registrationDeadline).toISOString().split("T")[0]
      : "",
    maxParticipants: league.maxParticipants?.toString() || "",
    minParticipants: league.minParticipants?.toString() || "",
    gameIds: league.gameIds,
    lairIds: league.lairIds,
    killerTargets: league.killerConfig?.targets?.toString() || "1",
    killerRequireLair: league.killerConfig?.requireLair ?? true,
    killerEliminateOnDefeat: league.killerConfig?.eliminateOnDefeat ?? false,
  });

  const [uploading, setUploading] = useState(false);
  const [participantManageDetails, setParticipantManageDetails] = useState<
    Record<string, ParticipantManageDetails | undefined>
  >({});
  const [participantManageDetailsLoading, setParticipantManageDetailsLoading] =
    useState<Record<string, boolean>>({});

  // État pour l'ajout de points
  const [pointsForm, setPointsForm] = useState({
    userId: "",
    points: "",
    reason: "",
  });

  // État pour l'attribution de hauts faits
  const [featForm, setFeatForm] = useState({
    userId: "",
    featId: "",
  });

  // État pour l'édition des règles de points
  const [pointsRulesForm, setPointsRulesForm] = useState({
    participation: league.pointsConfig?.pointsRules.participation ?? 0,
    victory: league.pointsConfig?.pointsRules.victory ?? 2,
    defeat: league.pointsConfig?.pointsRules.defeat ?? 1,
    draw: league.pointsConfig?.pointsRules.draw ?? 1,
    rankPointsBeyond: league.pointsConfig?.pointsRules.rankPointsBeyond ?? 0,
  });

  // Table des points par rang d'un tournoi rattaché : index 0 = 1re place.
  const [rankPointsForm, setRankPointsForm] = useState<number[]>(
    league.pointsConfig?.pointsRules.rankPoints ?? []
  );

  // Tournois rattachés. Chargés à l'ouverture de l'onglet plutôt qu'au rendu de
  // la page : la plupart des visites de la gestion ne les regardent pas.
  const [leagueTournaments, setLeagueTournaments] = useState<LeagueTournamentView[]>([]);
  const [attachableTournaments, setAttachableTournaments] = useState<
    { id: string; name: string; status: string }[]
  >([]);
  const [tournamentToAttach, setTournamentToAttach] = useState("");
  const [tournamentsLoading, setTournamentsLoading] = useState(false);

  // État pour l'édition des hauts faits
  const [featsForm, setFeatsForm] = useState<Feat[]>(
    league.pointsConfig?.pointsRules.feats || []
  );
  const [newFeat, setNewFeat] = useState<Omit<Feat, "id">>({
    title: "",
    description: "",
    points: 1,
    maxPerEvent: undefined,
    maxPerLeague: undefined,
  });

  // État pour le formulaire de nouveau match
  const [showMatchForm, setShowMatchForm] = useState(false);
  const [matchForm, setMatchForm] = useState({
    gameId: league.gameIds[0] || "",
    playedAt: new Date().toISOString().slice(0, 16),
    playerIds: [] as string[],
    playerScores: {} as Record<string, number>,
    featAwards: [] as MatchFeatAward[],
    notes: "",
  });
  const [historyDeckSelections, setHistoryDeckSelections] = useState<Record<string, string | undefined>>(() =>
    (league.matches || []).reduce<Record<string, string | undefined>>((acc, match) => {
      Object.entries(match.decks || {}).forEach(([playerId, deckId]) => {
        acc[`${match.id}:${playerId}`] = deckId;
      });
      return acc;
    }, {})
  );

  const normalizeMatchScores = (
    playerIds: string[],
    playerScores: Record<string, number>
  ) =>
    playerIds.reduce<Record<string, number>>((acc, playerId) => {
      const rawScore = playerScores[playerId];
      const safeScore = Number.isFinite(rawScore) ? Math.max(0, Math.floor(rawScore)) : 0;
      acc[playerId] = safeScore;
      return acc;
    }, {});

  const computeWinnerIds = (
    playerIds: string[],
    playerScores: Record<string, number>
  ) => {
    if (playerIds.length === 0) return [] as string[];
    const scores = Object.values(playerScores);
    if (scores.length === 0) return [] as string[];
    const maxScore = Math.max(...scores);
    return playerIds.filter((playerId) => playerScores[playerId] === maxScore);
  };

  // Options pour le multi-select des joueurs
  const playerOptions = participantsWithUsers.map((p) => ({
    value: p.userId,
    label: p.user?.displayName || p.user?.username || p.userId,
    searchTerms: `${p.user?.username || ""} ${p.user?.displayName || ""}`.trim(),
  }));

  const normalizedMatchScores = normalizeMatchScores(
    matchForm.playerIds,
    matchForm.playerScores
  );
  const computedWinnerIds = computeWinnerIds(
    matchForm.playerIds,
    normalizedMatchScores
  );

  const handleSaveSettings = async () => {
    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await updateLeagueAction(league.id, {
        name: formData.name,
        description: formData.description || undefined,
        banner: formData.banner || undefined,
        isPublic: formData.isPublic,
        startDate: formData.startDate || undefined,
        endDate: formData.endDate || undefined,
        registrationDeadline: formData.registrationDeadline || undefined,
        maxParticipants: formData.maxParticipants
          ? parseInt(formData.maxParticipants, 10)
          : undefined,
        minParticipants: formData.minParticipants
          ? parseInt(formData.minParticipants, 10)
          : undefined,
        gameIds: formData.gameIds,
        lairIds: formData.lairIds,
        format: league.format,
        killerTargets:
          league.format === "KILLER"
            ? parseInt(formData.killerTargets, 10)
            : undefined,
        killerRequireLair:
          league.format === "KILLER" ? formData.killerRequireLair : undefined,
        killerEliminateOnDefeat:
          league.format === "KILLER"
            ? formData.killerEliminateOnDefeat
            : undefined,
      });

      if (result.success) {
        setSuccess("Paramètres sauvegardés");
        router.refresh();
      } else {
        setError(result.error || "Erreur lors de la sauvegarde");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (newStatus: LeagueStatus) => {
    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await updateLeagueStatusAction(league.id, newStatus);
      if (result.success) {
        setSuccess(`Statut changé en "${STATUS_LABELS[newStatus]}"`);
        router.refresh();
      } else {
        setError(result.error || "Erreur lors du changement de statut");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteLeague = async () => {
    if (
      !confirm(
        "Êtes-vous sûr de vouloir supprimer cette ligue ? Cette action est irréversible."
      )
    ) {
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const result = await deleteLeagueAction(league.id);
      if (result.success) {
        router.push("/leagues");
      } else {
        setError(result.error || "Erreur lors de la suppression");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const handleRemoveParticipant = async (userId: string) => {
    if (!confirm("Êtes-vous sûr de vouloir retirer ce participant ?")) {
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const result = await removeParticipantAction(league.id, userId);
      if (result.success) {
        router.refresh();
      } else {
        setError(result.error || "Erreur lors du retrait");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const formatManageDateTime = (isoDate: string) => {
    const dateTime = DateTime.fromISO(isoDate);
    if (!dateTime.isValid) {
      return isoDate;
    }

    return dateTime.setLocale("fr").toFormat("dd/MM/yyyy HH:mm");
  };

  const handleLoadParticipantManageDetails = async (
    userId: string,
    forceReload = false
  ) => {
    if (!forceReload && participantManageDetails[userId]) {
      return;
    }

    if (participantManageDetailsLoading[userId]) {
      return;
    }

    setParticipantManageDetailsLoading((prev) => ({ ...prev, [userId]: true }));

    try {
      const result = await getParticipantManageDetailsAction(league.id, userId);
      if (result.success && result.details) {
        setParticipantManageDetails((prev) => ({
          ...prev,
          [userId]: result.details,
        }));
      } else {
        setError(result.error || "Erreur lors du chargement des détails du participant");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setParticipantManageDetailsLoading((prev) => ({ ...prev, [userId]: false }));
    }
  };

  const handleDeleteParticipantFeat = async (
    userId: string,
    participantFeatId: string
  ) => {
    if (!confirm("Supprimer ce haut fait pour ce participant ?")) {
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await deleteParticipantFeatAction(
        league.id,
        userId,
        participantFeatId
      );

      if (result.success) {
        setSuccess("Haut fait supprimé");
        await handleLoadParticipantManageDetails(userId, true);
        router.refresh();
      } else {
        setError(result.error || "Erreur lors de la suppression du haut fait");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteParticipantManualPoints = async (
    userId: string,
    historyIndex: number
  ) => {
    if (!confirm("Supprimer cet ajout manuel de points ?")) {
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await deleteParticipantManualPointsEntryAction(
        league.id,
        userId,
        historyIndex
      );

      if (result.success) {
        setSuccess("Ajout manuel de points supprimé");
        await handleLoadParticipantManageDetails(userId, true);
        router.refresh();
      } else {
        setError(result.error || "Erreur lors de la suppression des points");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const handleRecalculateParticipantPoints = async (userId: string) => {
    if (
      !confirm(
        "Recalculer les points de ce participant à partir des matchs et des règles actuelles ?"
      )
    ) {
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await recalculateLeagueParticipantPointsAction(
        league.id,
        userId
      );

      if (result.success) {
        setSuccess("Points recalculés pour ce participant");
        await handleLoadParticipantManageDetails(userId, true);
        router.refresh();
      } else {
        setError(
          result.error || "Erreur lors du recalcul des points du participant"
        );
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const handleAddPoints = async () => {
    if (!pointsForm.userId || !pointsForm.points || !pointsForm.reason) {
      setError("Veuillez remplir tous les champs");
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await addPointsAction(
        league.id,
        pointsForm.userId,
        parseInt(pointsForm.points, 10),
        pointsForm.reason
      );
      if (result.success) {
        setSuccess("Points ajoutés");
        setPointsForm({ userId: "", points: "", reason: "" });
        router.refresh();
      } else {
        setError(result.error || "Erreur lors de l'ajout de points");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const handleRecalculatePoints = async () => {
    if (
      !confirm(
        "Recalculer les points de tous les participants à partir des matchs et des règles actuelles ?"
      )
    ) {
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await recalculateLeaguePointsAction(league.id);
      if (result.success) {
        setSuccess("Points recalculés pour tous les participants");
        router.refresh();
      } else {
        setError(result.error || "Erreur lors du recalcul des points");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const handleAwardFeat = async () => {
    if (!featForm.userId || !featForm.featId) {
      setError("Veuillez sélectionner un participant et un haut fait");
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await awardFeatAction(
        league.id,
        featForm.userId,
        featForm.featId
      );
      if (result.success) {
        setSuccess("Haut fait attribué");
        setFeatForm({ userId: "", featId: "" });
        router.refresh();
      } else {
        setError(result.error || "Erreur lors de l'attribution");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const handleAddMatch = async () => {
    if (matchForm.playerIds.length < 2) {
      setError("Un match doit avoir au moins 2 joueurs");
      return;
    }

    const normalizedScores = normalizeMatchScores(
      matchForm.playerIds,
      matchForm.playerScores
    );
    const computedWinnerIds = computeWinnerIds(
      matchForm.playerIds,
      normalizedScores
    );

    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await addLeagueMatchAction(league.id, {
        gameId: matchForm.gameId,
        playedAt: matchForm.playedAt,
        playerIds: matchForm.playerIds,
        playerScores: normalizedScores,
        winnerIds: computedWinnerIds,
        featAwards: matchForm.featAwards.length > 0 ? matchForm.featAwards : undefined,
        notes: matchForm.notes || undefined,
      });
      if (result.success) {
        setSuccess("Match enregistré avec succès");
        setMatchForm({ gameId: league.gameIds[0] || "", playedAt: new Date().toISOString().slice(0, 16), playerIds: [], playerScores: {}, featAwards: [], notes: "" });
        router.refresh();
      } else {
        setError(result.error || "Erreur lors de l'enregistrement du match");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  // Ajouter un haut fait au formulaire de match
  const addFeatAwardToMatch = (playerId: string, featId: string) => {
    // Vérifier si ce haut fait n'est pas déjà attribué à ce joueur
    const exists = matchForm.featAwards.some(
      (fa) => fa.playerId === playerId && fa.featId === featId
    );
    if (!exists) {
      setMatchForm({
        ...matchForm,
        featAwards: [...matchForm.featAwards, { playerId, featId }],
      });
    }
  };

  // Retirer un haut fait du formulaire de match
  const removeFeatAwardFromMatch = (playerId: string, featId: string) => {
    setMatchForm({
      ...matchForm,
      featAwards: matchForm.featAwards.filter(
        (fa) => !(fa.playerId === playerId && fa.featId === featId)
      ),
    });
  };

  // Supprimer un match
  const handleDeleteMatch = async (matchId: string) => {
    if (!confirm("Êtes-vous sûr de vouloir supprimer ce match ? Les points et hauts faits attribués seront annulés.")) {
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await deleteLeagueMatchAction(league.id, matchId);
      if (result.success) {
        setSuccess("Match supprimé avec succès");
        router.refresh();
      } else {
        setError(result.error || "Erreur lors de la suppression du match");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateMatchDeck = async (
    matchId: string,
    playerId: string,
    deckId: string | null
  ) => {
    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await updateLeagueMatchDeckAction(league.id, matchId, playerId, deckId);
      if (result.success) {
        setSuccess("Deck mis à jour");
        router.refresh();
      } else {
        setError(result.error || "Erreur lors de la mise à jour du deck");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const toggleGame = (gameId: string) => {
    setFormData((prev) => ({
      ...prev,
      gameIds: prev.gameIds.includes(gameId)
        ? prev.gameIds.filter((id) => id !== gameId)
        : [...prev.gameIds, gameId],
    }));
  };

  const toggleLair = (lairId: string) => {
    setFormData((prev) => ({
      ...prev,
      lairIds: prev.lairIds.includes(lairId)
        ? prev.lairIds.filter((id) => id !== lairId)
        : [...prev.lairIds, lairId],
    }));
  };

  // Ajouter un nouveau haut fait
  const handleAddFeat = () => {
    if (!newFeat.title.trim()) {
      setError("Le titre du haut fait est requis");
      return;
    }
    const feat: Feat = {
      id: `feat-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      title: newFeat.title.trim(),
      description: newFeat.description?.trim() || undefined,
      points: newFeat.points,
      maxPerEvent: newFeat.maxPerEvent,
      maxPerLeague: newFeat.maxPerLeague,
    };
    setFeatsForm([...featsForm, feat]);
    setNewFeat({
      title: "",
      description: "",
      points: 1,
      maxPerEvent: undefined,
      maxPerLeague: undefined,
    });
  };

  // Supprimer un haut fait
  const handleRemoveFeat = (featId: string) => {
    setFeatsForm(featsForm.filter((f) => f.id !== featId));
  };

  // Sauvegarder les règles de points
  const handleSavePointsRules = async () => {
    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await updateLeagueAction(league.id, {
        format: "POINTS",
        pointsRules: {
          participation: pointsRulesForm.participation,
          victory: pointsRulesForm.victory,
          defeat: pointsRulesForm.defeat,
          draw: pointsRulesForm.draw,
          rankPoints: rankPointsForm,
          rankPointsBeyond: pointsRulesForm.rankPointsBeyond,
          feats: featsForm,
        },
      });
      if (result.success) {
        setSuccess("Règles de points sauvegardées");
        router.refresh();
      } else {
        setError(result.error || "Erreur lors de la sauvegarde");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const loadTournaments = useCallback(async () => {
    setTournamentsLoading(true);
    try {
      const [linked, attachable] = await Promise.all([
        listLeagueTournamentsAction(league.id),
        listAttachableTournamentsAction(),
      ]);
      if (linked.success && linked.tournaments) setLeagueTournaments(linked.tournaments);
      if (attachable.success && attachable.tournaments) {
        setAttachableTournaments(attachable.tournaments);
      }
    } catch (err) {
      console.error(err);
      setError("Erreur lors du chargement des tournois");
    } finally {
      setTournamentsLoading(false);
    }
  }, [league.id]);

  useEffect(() => {
    if (activeTab === "tournaments") {
      void loadTournaments();
    }
  }, [activeTab, loadTournaments]);

  const handleAttachTournament = async () => {
    if (!tournamentToAttach) return;
    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await attachTournamentToLeagueAction(league.id, tournamentToAttach);
      if (result.success) {
        setSuccess("Tournoi rattaché à la ligue");
        setTournamentToAttach("");
        await loadTournaments();
        router.refresh();
      } else {
        setError(result.error || "Erreur lors du rattachement");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const handleDetachTournament = async (tournamentId: string) => {
    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await detachTournamentFromLeagueAction(league.id, tournamentId);
      if (result.success) {
        setSuccess("Tournoi détaché : ses points ont été retirés de la ligue");
        await loadTournaments();
        router.refresh();
      } else {
        setError(result.error || "Erreur lors du détachement");
      }
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  const feats = league.pointsConfig?.pointsRules.feats || [];

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Erreur lors de l'upload");
      }

      const data = await response.json();
      setFormData((prev) => ({ ...prev, banner: data.url }));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Erreur lors de l'upload du fichier"
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Messages */}
      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {success && (
        <Alert className="border-green-500 bg-green-500/10">
          <CheckCircle className="h-4 w-4 text-green-500" />
          <AlertDescription className="text-green-700">{success}</AlertDescription>
        </Alert>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b">
        <Button
          variant={activeTab === "settings" ? "default" : "ghost"}
          onClick={() => setActiveTab("settings")}
        >
          <Settings className="h-4 w-4 mr-2" />
          Paramètres
        </Button>
        <Button
          variant={activeTab === "participants" ? "default" : "ghost"}
          onClick={() => setActiveTab("participants")}
        >
          <Users className="h-4 w-4 mr-2" />
          Participants ({league.participantsCount})
        </Button>
        {league.format === "POINTS" && (
          <Button
            variant={activeTab === "points" ? "default" : "ghost"}
            onClick={() => setActiveTab("points")}
          >
            <Award className="h-4 w-4 mr-2" />
            Points & Hauts faits
          </Button>
        )}
        <Button
          variant={activeTab === "matches" ? "default" : "ghost"}
          onClick={() => setActiveTab("matches")}
        >
          <Swords className="h-4 w-4 mr-2" />
          Matchs ({league.matches?.length || 0})
        </Button>
        {league.format === "POINTS" && (
          <Button
            variant={activeTab === "tournaments" ? "default" : "ghost"}
            onClick={() => setActiveTab("tournaments")}
          >
            <Trophy className="h-4 w-4 mr-2" />
            Tournois
          </Button>
        )}
      </div>

      {/* Tab: Settings */}
      {activeTab === "settings" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Informations générales */}
          <Card>
            <CardHeader>
              <CardTitle>Informations générales</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <label htmlFor="name" className="text-sm font-medium">
                  Nom de la ligue
                </label>
                <Input
                  id="name"
                  value={formData.name}
                  onChange={(e) =>
                    setFormData({ ...formData, name: e.target.value })
                  }
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="description" className="text-sm font-medium">
                  Description
                </label>
                <RichTextEditor
                  id="description"
                  variant="compact"
                  value={formData.description}
                  onChange={(description) => setFormData({ ...formData, description })}
                  rows={3}
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="banner" className="text-sm font-medium">
                  Bannière (optionnelle)
                </label>
                <div className="space-y-2">
                  <Input
                    id="banner"
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleFileUpload(file);
                    }}
                    disabled={uploading}
                  />
                  {uploading && (
                    <p className="text-sm text-muted-foreground">
                      Upload en cours...
                    </p>
                  )}
                  {formData.banner && !uploading && (
                    <div className="flex items-center gap-2">
                      <img
                        src={formData.banner}
                        alt="Bannière de la ligue"
                        className="w-32 h-16 object-cover rounded"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setFormData({ ...formData, banner: "" })
                        }
                      >
                        Supprimer
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <label htmlFor="isPublic" className="text-sm font-medium">
                    Ligue publique
                  </label>
                  <p className="text-xs text-muted-foreground">
                    Visible par tous les utilisateurs
                  </p>
                </div>
                <Switch
                  id="isPublic"
                  checked={formData.isPublic}
                  onCheckedChange={(checked) =>
                    setFormData({ ...formData, isPublic: checked })
                  }
                />
              </div>

              <Button onClick={handleSaveSettings} disabled={loading || uploading}>
                {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Sauvegarder
              </Button>
            </CardContent>
          </Card>

          {/* Statut */}
          <Card>
            <CardHeader>
              <CardTitle>Statut de la ligue</CardTitle>
              <CardDescription>
                Statut actuel : <strong>{STATUS_LABELS[league.status]}</strong>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                {league.status === "DRAFT" && (
                  <Button
                    variant="outline"
                    onClick={() => handleStatusChange("OPEN")}
                    disabled={loading}
                  >
                    <Play className="h-4 w-4 mr-2" />
                    Ouvrir les inscriptions
                  </Button>
                )}
                {league.status === "OPEN" && (
                  <>
                    <Button
                      variant="outline"
                      onClick={() => handleStatusChange("DRAFT")}
                      disabled={loading}
                    >
                      Repasser en brouillon
                    </Button>
                    <Button
                      onClick={() => handleStatusChange("IN_PROGRESS")}
                      disabled={loading}
                    >
                      <Play className="h-4 w-4 mr-2" />
                      Démarrer la ligue
                    </Button>
                  </>
                )}
                {league.status === "IN_PROGRESS" && (
                  <Button
                    onClick={() => handleStatusChange("COMPLETED")}
                    disabled={loading}
                  >
                    <CheckCircle className="h-4 w-4 mr-2" />
                    Terminer la ligue
                  </Button>
                )}
                {(league.status === "DRAFT" || league.status === "OPEN") && (
                  <Button
                    variant="destructive"
                    onClick={() => handleStatusChange("CANCELLED")}
                    disabled={loading}
                  >
                    <XCircle className="h-4 w-4 mr-2" />
                    Annuler
                  </Button>
                )}
              </div>

              {!league.isPublic && league.invitationCode && (
                <div className="pt-4 border-t">
                  <p className="text-sm font-medium mb-2">Code d&apos;invitation</p>
                  <code className="bg-muted px-3 py-2 rounded text-lg font-mono">
                    {league.invitationCode}
                  </code>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Dates */}
          <Card>
            <CardHeader>
              <CardTitle>Dates</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label htmlFor="startDate" className="text-sm font-medium">
                    Date de début
                  </label>
                  <Input
                    id="startDate"
                    type="date"
                    value={formData.startDate}
                    onChange={(e) =>
                      setFormData({ ...formData, startDate: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <label htmlFor="endDate" className="text-sm font-medium">
                    Date de fin
                  </label>
                  <Input
                    id="endDate"
                    type="date"
                    value={formData.endDate}
                    onChange={(e) =>
                      setFormData({ ...formData, endDate: e.target.value })
                    }
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label
                  htmlFor="registrationDeadline"
                  className="text-sm font-medium"
                >
                  Date limite d&apos;inscription
                </label>
                <Input
                  id="registrationDeadline"
                  type="date"
                  value={formData.registrationDeadline}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      registrationDeadline: e.target.value,
                    })
                  }
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label htmlFor="minParticipants" className="text-sm font-medium">
                    Min. participants
                  </label>
                  <Input
                    id="minParticipants"
                    type="number"
                    min="2"
                    value={formData.minParticipants}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        minParticipants: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <label htmlFor="maxParticipants" className="text-sm font-medium">
                    Max. participants
                  </label>
                  <Input
                    id="maxParticipants"
                    type="number"
                    min="2"
                    value={formData.maxParticipants}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        maxParticipants: e.target.value,
                      })
                    }
                  />
                </div>
              </div>
              <Button onClick={handleSaveSettings} disabled={loading || uploading}>
                {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Sauvegarder
              </Button>
            </CardContent>
          </Card>

          {league.format === "KILLER" && (
            <Card>
              <CardHeader>
                <CardTitle>Configuration KILLER</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <label htmlFor="killerTargets" className="text-sm font-medium">
                    Nombre de cibles par joueur
                  </label>
                  <Input
                    id="killerTargets"
                    type="number"
                    min="1"
                    max="5"
                    value={formData.killerTargets}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        killerTargets: e.target.value,
                      })
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    Chaque joueur aura ce nombre de cibles à affronter en parallèle.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="killerRequireLair"
                    checked={formData.killerRequireLair}
                    onCheckedChange={(checked) =>
                      setFormData({
                        ...formData,
                        killerRequireLair: checked === true,
                      })
                    }
                  />
                  <label htmlFor="killerRequireLair" className="text-sm font-medium">
                    Confirmation du lieu requise
                  </label>
                </div>
                <p className="text-xs text-muted-foreground">
                  Le résultat devra être confirmé par un owner du lieu.
                </p>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="killerEliminateOnDefeat"
                    checked={formData.killerEliminateOnDefeat}
                    onCheckedChange={(checked) =>
                      setFormData({
                        ...formData,
                        killerEliminateOnDefeat: checked === true,
                      })
                    }
                  />
                  <label
                    htmlFor="killerEliminateOnDefeat"
                    className="text-sm font-medium"
                  >
                    Élimination après défaite
                  </label>
                </div>
                <p className="text-xs text-muted-foreground">
                  Si désactivé, le joueur vaincu n&apos;est pas éliminé.
                </p>
                <Button onClick={handleSaveSettings} disabled={loading || uploading}>
                  {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Sauvegarder
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Jeux et Lieux */}
          <Card>
            <CardHeader>
              <CardTitle>Jeux et Lieux</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Jeux</label>
                <div className="flex flex-wrap gap-2">
                  {allGames.map((game) => (
                    <Badge
                      key={game.id}
                      variant={
                        formData.gameIds.includes(game.id) ? "default" : "outline"
                      }
                      className="cursor-pointer"
                      onClick={() => toggleGame(game.id)}
                    >
                      {game.name}
                    </Badge>
                  ))}
                </div>
              </div>

              {allLairs.length > 0 && (
                <div className="space-y-2">
                  <label className="text-sm font-medium">Lieux partenaires</label>
                  <div className="flex flex-wrap gap-2">
                    {allLairs.map((lair) => (
                      <Badge
                        key={lair.id}
                        variant={
                          formData.lairIds.includes(lair.id)
                            ? "default"
                            : "outline"
                        }
                        className="cursor-pointer"
                        onClick={() => toggleLair(lair.id)}
                      >
                        {lair.name}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              <Button onClick={handleSaveSettings} disabled={loading || uploading}>
                {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Sauvegarder
              </Button>
            </CardContent>
          </Card>

          {/* Zone de danger */}
          <Card className="border-destructive">
            <CardHeader>
              <CardTitle className="text-destructive">Zone de danger</CardTitle>
            </CardHeader>
            <CardContent>
              <Button
                variant="destructive"
                onClick={handleDeleteLeague}
                disabled={loading}
              >
                <Trash2 className="h-4 w-4 mr-2" />
                Supprimer la ligue
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Tab: Participants */}
      {activeTab === "participants" && (
        <Card>
          <CardHeader>
            <CardTitle>Participants ({participantsWithUsers.length})</CardTitle>
            <CardDescription>
              Gérez les participants de votre ligue
            </CardDescription>
          </CardHeader>
          <CardContent>
            {participantsWithUsers.length === 0 ? (
              <p className="text-center text-muted-foreground py-8">
                Aucun participant pour le moment
              </p>
            ) : (
              <div className="space-y-3">
                {participantsWithUsers.map((participant) => (
                  <details
                    key={participant.userId}
                    className="group rounded-lg border bg-muted/40"
                    onToggle={(event) => {
                      const element = event.currentTarget as HTMLDetailsElement;
                      if (element.open) {
                        void handleLoadParticipantManageDetails(participant.userId);
                      }
                    }}
                  >
                    <summary className="cursor-pointer list-none p-3 [&::-webkit-details-marker]:hidden">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          {participant.user?.avatar && (
                            <img
                              src={participant.user.avatar}
                              alt=""
                              className="h-10 w-10 rounded-full"
                            />
                          )}
                          <div>
                            <span className="font-medium">
                              {participant.user?.displayName ||
                                participant.user?.username ||
                                "Utilisateur inconnu"}
                            </span>
                            <div className="text-sm text-muted-foreground">
                              Inscrit le{" "}
                              {new Date(participant.joinedAt).toLocaleDateString(
                                "fr-FR"
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-bold">{participant.points} pts</span>
                          <span className="text-xs text-muted-foreground">
                            Détails
                          </span>
                          <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
                          {participant.userId !== league.creatorId && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                void handleRemoveParticipant(participant.userId);
                              }}
                              disabled={loading}
                            >
                              <UserMinus className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </div>
                    </summary>

                    <div className="border-t px-3 pb-3 pt-3">
                      {participantManageDetailsLoading[participant.userId] ? (
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Chargement des détails...
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div className="flex justify-end">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                handleRecalculateParticipantPoints(participant.userId)
                              }
                              disabled={loading}
                            >
                              {loading ? (
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                              ) : (
                                <RefreshCw className="h-4 w-4 mr-2" />
                              )}
                              Recalculer les points
                            </Button>
                          </div>

                          <div className="grid gap-4 md:grid-cols-2">
                          <div className="space-y-2">
                            <p className="text-sm font-medium">
                              Hauts faits remportés
                            </p>
                            {(participantManageDetails[participant.userId]?.feats || []).length === 0 ? (
                              <p className="text-sm text-muted-foreground">
                                Aucun haut fait enregistré.
                              </p>
                            ) : (
                              <div className="space-y-2">
                                {(participantManageDetails[participant.userId]?.feats || []).map((feat) => (
                                  <div
                                    key={feat.id}
                                    className="flex items-start justify-between gap-3 rounded-md border p-2"
                                  >
                                    <div className="space-y-1">
                                      <div className="flex items-center gap-2">
                                        <Trophy className="h-4 w-4 text-amber-500" />
                                        <span className="font-medium">{feat.title}</span>
                                        <Badge variant="secondary">
                                          +{feat.points} pts
                                        </Badge>
                                      </div>
                                      <p className="text-xs text-muted-foreground">
                                        {formatManageDateTime(feat.earnedAt)}
                                      </p>
                                    </div>
                                    {/* Un haut fait gagné en tournoi se retire
                                        depuis le tournoi : le supprimer ici le
                                        ferait revenir au prochain recalcul. */}
                                    {feat.tournamentId ? (
                                      <Button variant="ghost" size="sm" asChild>
                                        <Link
                                          href={`/tournaments/${feat.tournamentId}/organizer`}
                                        >
                                          Voir le tournoi
                                        </Link>
                                      </Button>
                                    ) : (
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        onClick={() =>
                                          handleDeleteParticipantFeat(
                                            participant.userId,
                                            feat.id
                                          )
                                        }
                                        disabled={loading}
                                        title="Supprimer ce haut fait"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </Button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="space-y-2">
                            <p className="text-sm font-medium">
                              Ajouts manuels de points
                            </p>
                            {(participantManageDetails[participant.userId]?.manualPoints || []).length === 0 ? (
                              <p className="text-sm text-muted-foreground">
                                Aucun ajout manuel de points.
                              </p>
                            ) : (
                              <div className="space-y-2">
                                {(participantManageDetails[participant.userId]?.manualPoints || []).map((entry) => (
                                  <div
                                    key={`${participant.userId}-${entry.historyIndex}`}
                                    className="flex items-start justify-between gap-3 rounded-md border p-2"
                                  >
                                    <div className="space-y-1">
                                      <div className="flex items-center gap-2">
                                        <span className="font-medium">{entry.reason}</span>
                                        <Badge
                                          variant={
                                            entry.points >= 0
                                              ? "secondary"
                                              : "destructive"
                                          }
                                        >
                                          {entry.points > 0
                                            ? `+${entry.points}`
                                            : entry.points}{" "}
                                          pts
                                        </Badge>
                                      </div>
                                      <p className="text-xs text-muted-foreground">
                                        {formatManageDateTime(entry.date)}
                                      </p>
                                    </div>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      onClick={() =>
                                        handleDeleteParticipantManualPoints(
                                          participant.userId,
                                          entry.historyIndex
                                        )
                                      }
                                      disabled={loading}
                                      title="Supprimer cet ajout manuel"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </details>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Tab: Points & Feats */}
      {activeTab === "points" && league.format === "POINTS" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Recalcul des points</CardTitle>
              <CardDescription>
                Recalcule les points de chaque participant à partir des matchs validés et des règles actuelles.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <p className="text-sm text-muted-foreground">
                Les ajustements manuels sans match associé sont conservés.
              </p>
              <Button
                variant="outline"
                onClick={handleRecalculatePoints}
                disabled={loading}
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4 mr-2" />
                )}
                Recalculer tous les points
              </Button>
            </CardContent>
          </Card>

          {/* Ajouter des points */}
          <Card>
            <CardHeader>
              <CardTitle>Ajouter des points</CardTitle>
              <CardDescription>
                Ajoutez des points manuellement à un participant
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Participant</label>
                <Select
                  value={pointsForm.userId}
                  onValueChange={(value) =>
                    setPointsForm({ ...pointsForm, userId: value })
                  }
                >
                  <SelectTrigger aria-label="Participant">
                    <SelectValue placeholder="Sélectionner un participant" />
                  </SelectTrigger>
                  <SelectContent>
                    {participantsWithUsers.map((p) => (
                      <SelectItem key={p.userId} value={p.userId}>
                        {p.user?.displayName || p.user?.username || p.userId}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Points</label>
                <Input aria-label="Points"
                  type="number"
                  value={pointsForm.points}
                  onChange={(e) =>
                    setPointsForm({ ...pointsForm, points: e.target.value })
                  }
                  placeholder="Nombre de points (peut être négatif)"
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Raison</label>
                <Input aria-label="Raison"
                  value={pointsForm.reason}
                  onChange={(e) =>
                    setPointsForm({ ...pointsForm, reason: e.target.value })
                  }
                  placeholder="Victoire, participation, bonus..."
                />
              </div>

              <Button onClick={handleAddPoints} disabled={loading}>
                {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                <Plus className="h-4 w-4 mr-2" />
                Ajouter les points
              </Button>
            </CardContent>
          </Card>

          {/* Attribuer un haut fait */}
          {feats.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Attribuer un haut fait</CardTitle>
                <CardDescription>
                  Attribuez un haut fait à un participant
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Participant</label>
                  <Select
                    value={featForm.userId}
                    onValueChange={(value) =>
                      setFeatForm({ ...featForm, userId: value })
                    }
                  >
                    <SelectTrigger aria-label="Participant">
                      <SelectValue placeholder="Sélectionner un participant" />
                    </SelectTrigger>
                    <SelectContent>
                      {participantsWithUsers.map((p) => (
                        <SelectItem key={p.userId} value={p.userId}>
                          {p.user?.displayName || p.user?.username || p.userId}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">Haut fait</label>
                  <Select
                    value={featForm.featId}
                    onValueChange={(value) =>
                      setFeatForm({ ...featForm, featId: value })
                    }
                  >
                    <SelectTrigger aria-label="Haut fait">
                      <SelectValue placeholder="Sélectionner un haut fait" />
                    </SelectTrigger>
                    <SelectContent>
                      {feats.map((feat) => (
                        <SelectItem key={feat.id} value={feat.id}>
                          {feat.title} (+{feat.points} pts)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <Button onClick={handleAwardFeat} disabled={loading}>
                  {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  <Award className="h-4 w-4 mr-2" />
                  Attribuer
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Configuration des règles de points */}
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Configuration des règles de points</CardTitle>
              <CardDescription>
                Définissez les points attribués pour chaque action
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Points de participation
                  </label>
                  <Input aria-label="Points de participation"
                    type="number"
                    value={pointsRulesForm.participation}
                    onChange={(e) =>
                      setPointsRulesForm({
                        ...pointsRulesForm,
                        participation: parseInt(e.target.value, 10) ?? 0,
                      })
                    }
                    min={0}
                  />
                  <p className="text-xs text-muted-foreground">
                    Points pour chaque participation à un match
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Points de victoire
                  </label>
                  <Input aria-label="Points de victoire"
                    type="number"
                    value={pointsRulesForm.victory}
                    onChange={(e) =>
                      setPointsRulesForm({
                        ...pointsRulesForm,
                        victory: parseInt(e.target.value, 10) ?? 0,
                      })
                    }
                    min={0}
                  />
                  <p className="text-xs text-muted-foreground">
                    Points bonus pour une victoire
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Points de défaite
                  </label>
                  <Input aria-label="Points de défaite"
                    type="number"
                    value={pointsRulesForm.defeat}
                    onChange={(e) =>
                      setPointsRulesForm({
                        ...pointsRulesForm,
                        defeat: parseInt(e.target.value, 10) ?? 0,
                      })
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    Points pour une défaite (généralement 0)
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Points de match nul
                  </label>
                  <Input aria-label="Points de match nul"
                    type="number"
                    value={pointsRulesForm.draw}
                    onChange={(e) =>
                      setPointsRulesForm({
                        ...pointsRulesForm,
                        draw: parseInt(e.target.value, 10) || 0,
                      })
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    Comptés lorsqu&apos;aucun vainqueur n&apos;est désigné
                  </p>
                </div>
              </div>

              {/* Points de classement des tournois rattachés. Une table courte
                  suffit à décrire « podium plus participation » : tous les rangs
                  qu'elle ne couvre pas valent la même chose. */}
              <div className="space-y-4">
                <div>
                  <h4 className="text-sm font-medium">Points de classement (tournois)</h4>
                  <p className="text-xs text-muted-foreground">
                    Attribués selon le rang final d&apos;un tournoi rattaché à la ligue.
                  </p>
                </div>

                {rankPointsForm.length > 0 && (
                  <div className="space-y-2">
                    {rankPointsForm.map((points, index) => (
                      <div key={index} className="flex flex-wrap items-center gap-2">
                        <span className="w-24 text-sm text-muted-foreground">
                          {index === 0 ? "1re place" : `${index + 1}e place`}
                        </span>
                        <Input aria-label={`Points de la place ${index + 1}`}
                          type="number"
                          className="w-28"
                          value={points}
                          onChange={(e) =>
                            setRankPointsForm(
                              rankPointsForm.map((value, i) =>
                                i === index ? parseInt(e.target.value, 10) || 0 : value
                              )
                            )
                          }
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() =>
                            setRankPointsForm(rankPointsForm.filter((_, i) => i !== index))
                          }
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setRankPointsForm([...rankPointsForm, 0])}
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Ajouter un rang
                  </Button>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">Rangs suivants</label>
                  <Input aria-label="Rangs suivants"
                    type="number"
                    className="w-28"
                    value={pointsRulesForm.rankPointsBeyond}
                    onChange={(e) =>
                      setPointsRulesForm({
                        ...pointsRulesForm,
                        rankPointsBeyond: parseInt(e.target.value, 10) || 0,
                      })
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    Points de tous les rangs au-delà du tableau ci-dessus
                  </p>
                </div>
              </div>

              {/* Liste des hauts faits */}
              <div className="space-y-4">
                <h4 className="text-sm font-medium">Hauts faits</h4>
                
                {featsForm.length > 0 && (
                  <div className="space-y-2">
                    {featsForm.map((feat) => (
                      <div
                        key={feat.id}
                        className="flex items-center justify-between border rounded-lg p-3"
                      >
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <Trophy className="h-4 w-4 text-amber-500" />
                            <span className="font-medium">{feat.title}</span>
                            <Badge variant="secondary">+{feat.points} pts</Badge>
                          </div>
                          {feat.description && (
                            <p className="text-sm text-muted-foreground mt-1">
                              {feat.description}
                            </p>
                          )}
                          <div className="flex gap-4 text-xs text-muted-foreground mt-1">
                            {feat.maxPerEvent && (
                              <span>Max par match: {feat.maxPerEvent}</span>
                            )}
                            {feat.maxPerLeague && (
                              <span>Max par ligue: {feat.maxPerLeague}</span>
                            )}
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveFeat(feat.id)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Formulaire d&apos;ajout de haut fait */}
                <div className="border rounded-lg p-4 space-y-4 bg-muted/30">
                  <h5 className="text-sm font-medium">Ajouter un haut fait</h5>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Titre *</label>
                      <Input aria-label="Titre"
                        value={newFeat.title}
                        onChange={(e) =>
                          setNewFeat({ ...newFeat, title: e.target.value })
                        }
                        placeholder="Ex: Premier sang"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Points</label>
                      <Input aria-label="Points"
                        type="number"
                        value={newFeat.points}
                        onChange={(e) =>
                          setNewFeat({
                            ...newFeat,
                            points: parseInt(e.target.value, 10) || 1,
                          })
                        }
                        min={1}
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Description</label>
                    <Input aria-label="Description"
                      value={newFeat.description || ""}
                      onChange={(e) =>
                        setNewFeat({ ...newFeat, description: e.target.value })
                      }
                      placeholder="Description du haut fait"
                    />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-sm font-medium">
                        Max par match <span className="text-muted-foreground">(optionnel)</span>
                      </label>
                      <Input aria-label="Max par match"
                        type="number"
                        value={newFeat.maxPerEvent || ""}
                        onChange={(e) =>
                          setNewFeat({
                            ...newFeat,
                            maxPerEvent: e.target.value
                              ? parseInt(e.target.value, 10)
                              : undefined,
                          })
                        }
                        min={1}
                        placeholder="Illimité"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium">
                        Max par ligue <span className="text-muted-foreground">(optionnel)</span>
                      </label>
                      <Input aria-label="Max par ligue"
                        type="number"
                        value={newFeat.maxPerLeague || ""}
                        onChange={(e) =>
                          setNewFeat({
                            ...newFeat,
                            maxPerLeague: e.target.value
                              ? parseInt(e.target.value, 10)
                              : undefined,
                          })
                        }
                        min={1}
                        placeholder="Illimité"
                      />
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    onClick={handleAddFeat}
                    disabled={!newFeat.title.trim()}
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Ajouter le haut fait
                  </Button>
                </div>
              </div>

              <Button onClick={handleSavePointsRules} disabled={loading}>
                {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                <CheckCircle className="h-4 w-4 mr-2" />
                Sauvegarder les règles
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Tab: Matches */}
      {activeTab === "matches" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Ajouter un match */}
          <Card>
            <CardHeader>
              <CardTitle>Ajouter un match</CardTitle>
              <CardDescription>
                Enregistrez un match entre participants de la ligue
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Sélection du jeu */}
              {leagueGames.length > 0 && (
                <div className="space-y-2">
                  <label className="text-sm font-medium">Jeu</label>
                  <Select
                    value={matchForm.gameId}
                    onValueChange={(value) =>
                      setMatchForm({ ...matchForm, gameId: value })
                    }
                  >
                    <SelectTrigger aria-label="Jeu">
                      <SelectValue placeholder="Sélectionner un jeu" />
                    </SelectTrigger>
                    <SelectContent>
                      {leagueGames.map((game) => (
                        <SelectItem key={game.id} value={game.id}>
                          {game.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Date et heure du match */}
              <div className="space-y-2">
                <label htmlFor="matchPlayedAt" className="text-sm font-medium">
                  Date et heure
                </label>
                <Input
                  id="matchPlayedAt"
                  type="datetime-local"
                  value={matchForm.playedAt}
                  onChange={(e) =>
                    setMatchForm({ ...matchForm, playedAt: e.target.value })
                  }
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Joueurs</label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      role="combobox"
                      className="w-full justify-between"
                    >
                      <span className="text-muted-foreground">
                        Ajouter un joueur...
                      </span>
                      <Users className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-full p-0" align="start">
                    <Command>
                      <CommandInput placeholder="Rechercher par nom ou username..." />
                      <CommandList>
                        <CommandEmpty>Aucun participant trouvé.</CommandEmpty>
                        <CommandGroup>
                          {participantsWithUsers
                            .filter((p) => !matchForm.playerIds.includes(p.userId))
                            .map((p) => (
                              <CommandItem
                                key={p.userId}
                                value={`${p.user?.username || ""} ${p.user?.displayName || ""} ${p.userId}`}
                                onSelect={() => {
                                  setMatchForm({
                                    ...matchForm,
                                    playerIds: [...matchForm.playerIds, p.userId],
                                    playerScores: {
                                      ...matchForm.playerScores,
                                      [p.userId]: matchForm.playerScores[p.userId] ?? 0,
                                    },
                                  });
                                }}
                              >
                                <div className="flex flex-col">
                                  <span>
                                    {p.user?.displayName || p.user?.username || p.userId}
                                  </span>
                                  {p.user?.username && p.user?.displayName && (
                                    <span className="text-xs text-muted-foreground">
                                      @{p.user.username}
                                    </span>
                                  )}
                                </div>
                              </CommandItem>
                            ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>

                {/* Liste des joueurs sélectionnés */}
                {matchForm.playerIds.length > 0 && (
                  <div className="space-y-2 border rounded-md p-2">
                    {matchForm.playerIds.map((playerId) => {
                      const player = participantsWithUsers.find(
                        (p) => p.userId === playerId
                      );
                      const isWinner = computedWinnerIds.includes(playerId);
                      const playerFeats = matchForm.featAwards.filter(
                        (fa) => fa.playerId === playerId
                      );

                      return (
                        <div
                          key={playerId}
                          className="flex flex-wrap items-center justify-between border rounded-lg p-2 bg-muted/30 gap-2"
                        >
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <span className="font-medium truncate">
                              {player?.user?.displayName ||
                                player?.user?.username ||
                                playerId}
                            </span>
                            {isWinner && (
                              <Badge variant="default" className="bg-amber-500 text-white shrink-0">
                                <Crown className="h-3 w-3 mr-1" />
                                Vainqueur
                              </Badge>
                            )}
                            {/* Afficher les hauts faits du joueur */}
                            {playerFeats.map((fa, idx) => {
                              const feat = feats.find((f) => f.id === fa.featId);
                              return (
                                <Badge
                                  key={`${fa.featId}-${idx}`}
                                  variant="outline"
                                  className="shrink-0 gap-1"
                                >
                                  <Trophy className="h-3 w-3 text-amber-500" />
                                  {feat?.title || fa.featId}
                                  <button
                                    onClick={() =>
                                      removeFeatAwardFromMatch(playerId, fa.featId)
                                    }
                                    className="ml-1 hover:text-destructive"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </Badge>
                              );
                            })}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <label className="text-xs text-muted-foreground">
                              Parties gagnées
                            </label>
                            <Input aria-label="Parties gagnées"
                              type="number"
                              min={0}
                              className="h-8 w-20"
                              value={matchForm.playerScores[playerId] ?? 0}
                              onChange={(e) => {
                                const score = Number.parseInt(e.target.value, 10);
                                setMatchForm({
                                  ...matchForm,
                                  playerScores: {
                                    ...matchForm.playerScores,
                                    [playerId]: Number.isNaN(score) ? 0 : score,
                                  },
                                });
                              }}
                            />
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {/* Bouton trophée pour ajouter un haut fait */}
                            {feats.length > 0 && (
                              <Popover>
                                <PopoverTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    title="Attribuer un haut fait"
                                  >
                                    <Trophy className="h-4 w-4" />
                                  </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-64 p-2" align="end">
                                  <div className="space-y-1">
                                    <p className="text-sm font-medium mb-2">
                                      Attribuer un haut fait
                                    </p>
                                    {feats.map((feat) => {
                                      const alreadyAwarded = matchForm.featAwards.some(
                                        (fa) =>
                                          fa.playerId === playerId &&
                                          fa.featId === feat.id
                                      );
                                      
                                      // Calculer combien de fois ce joueur a déjà ce haut fait dans la ligue
                                      const participant = participantsWithUsers.find(
                                        (p) => p.userId === playerId
                                      );
                                      const existingCount = participant?.feats.filter(
                                        (f) => f.featId === feat.id
                                      ).length || 0;
                                      
                                      // Compter dans le formulaire actuel
                                      const pendingCount = matchForm.featAwards.filter(
                                        (fa) => fa.playerId === playerId && fa.featId === feat.id
                                      ).length;
                                      
                                      const totalCount = existingCount + pendingCount;
                                      const limitReached = feat.maxPerLeague !== undefined && 
                                                          totalCount >= feat.maxPerLeague;
                                      const willExceedLimit = feat.maxPerLeague !== undefined && 
                                                              (existingCount + (alreadyAwarded ? 0 : 1)) > feat.maxPerLeague;
                                      
                                      return (
                                        <Button
                                          key={feat.id}
                                          variant={alreadyAwarded ? "secondary" : "ghost"}
                                          size="sm"
                                          className={`w-full justify-start text-left ${limitReached && !alreadyAwarded ? "opacity-50" : ""}`}
                                          onClick={() => {
                                            if (alreadyAwarded) {
                                              removeFeatAwardFromMatch(
                                                playerId,
                                                feat.id
                                              );
                                            } else {
                                              addFeatAwardToMatch(playerId, feat.id);
                                            }
                                          }}
                                        >
                                          <Trophy
                                            className={`h-4 w-4 mr-2 shrink-0 ${
                                              alreadyAwarded
                                                ? "text-amber-500"
                                                : limitReached
                                                ? "text-gray-400"
                                                : "text-muted-foreground"
                                            }`}
                                          />
                                          <div className="flex flex-col flex-1 min-w-0">
                                            <span className="truncate">
                                              {feat.title}
                                            </span>
                                            {feat.maxPerLeague && (
                                              <span className={`text-xs ${limitReached ? "text-orange-500" : "text-muted-foreground"}`}>
                                                {existingCount}/{feat.maxPerLeague} obtenu{existingCount > 1 ? "s" : ""}
                                                {limitReached && " (limite)"}
                                              </span>
                                            )}
                                          </div>
                                          <span className={`text-xs ml-1 shrink-0 ${limitReached && !alreadyAwarded ? "line-through text-muted-foreground" : "text-muted-foreground"}`}>
                                            +{feat.points}
                                          </span>
                                          {alreadyAwarded && (
                                            <CheckCircle className="h-3 w-3 ml-1 shrink-0 text-green-500" />
                                          )}
                                        </Button>
                                      );
                                    })}
                                  </div>
                                </PopoverContent>
                              </Popover>
                            )}

                            {/* Bouton supprimer le joueur */}
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                setMatchForm({
                                  ...matchForm,
                                  playerIds: matchForm.playerIds.filter(
                                    (id) => id !== playerId
                                  ),
                                  playerScores: Object.fromEntries(
                                    Object.entries(matchForm.playerScores).filter(
                                      ([id]) => id !== playerId
                                    )
                                  ),
                                  featAwards: matchForm.featAwards.filter(
                                    (fa) => fa.playerId !== playerId
                                  ),
                                });
                              }}
                              title="Retirer du match"
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label htmlFor="matchNotes" className="text-sm font-medium">
                  Notes <span className="text-muted-foreground">(optionnel)</span>
                </label>
                <Textarea
                  id="matchNotes"
                  value={matchForm.notes}
                  onChange={(e) =>
                    setMatchForm({ ...matchForm, notes: e.target.value })
                  }
                  placeholder="Détails du match, score, etc."
                  rows={2}
                />
              </div>

              <Button
                onClick={handleAddMatch}
                disabled={loading || matchForm.playerIds.length < 2}
              >
                {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                <Swords className="h-4 w-4 mr-2" />
                Enregistrer le match
              </Button>
            </CardContent>
          </Card>

          {/* Historique des matchs */}
          <Card>
            <CardHeader>
              <CardTitle>Historique des matchs</CardTitle>
              <CardDescription>
                {league.matches?.length || 0} match(s) enregistré(s)
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!league.matches || league.matches.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  Aucun match enregistré pour cette ligue.
                </p>
              ) : (
                <div className="space-y-4 max-h-96 overflow-y-auto">
                  {[...league.matches].reverse().map((match, index) => {
                    const matchPlayers = match.playerIds
                      .map((id) =>
                        participantsWithUsers.find((p) => p.userId === id)
                      )
                      .filter(Boolean);
                    const matchWinners = match.winnerIds
                      .map((id) =>
                        participantsWithUsers.find((p) => p.userId === id)
                      )
                      .filter(Boolean);
                    const matchScores = match.playerScores || {};
                    const hasScores = Object.keys(matchScores).length > 0;
                    const scoreEntries = match.playerIds.map((id) => {
                      const player = participantsWithUsers.find((p) => p.userId === id);
                      return {
                        id,
                        score: matchScores[id] ?? 0,
                        name: player?.user?.displayName || player?.user?.username || id,
                      };
                    });

                    // Calculer les points totaux par joueur pour ce match
                    const playerPoints: Record<string, { base: number; feats: Array<{ title: string; points: number; counted: boolean }> }> = {};
                    for (const playerId of match.playerIds) {
                      const isWinner = match.winnerIds.includes(playerId);
                      const basePoints =
                        (league.pointsConfig?.pointsRules.participation || 0) +
                        (isWinner
                          ? league.pointsConfig?.pointsRules.victory || 0
                          : league.pointsConfig?.pointsRules.defeat || 0);
                      playerPoints[playerId] = { base: basePoints, feats: [] };
                    }

                    // Ajouter les points des hauts faits (seulement si comptabilisés)
                    if (match.featAwards) {
                      for (const fa of match.featAwards) {
                        const feat = feats.find((f) => f.id === fa.featId);
                        if (feat && playerPoints[fa.playerId]) {
                          const isCounted = fa.pointsCounted !== false;
                          playerPoints[fa.playerId].feats.push({
                            title: feat.title,
                            points: isCounted ? feat.points : 0,
                            counted: isCounted,
                          });
                        }
                      }
                    }

                    return (
                      <div
                        key={match.id || index}
                        className="border rounded-lg p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium">
                              Match #{league.matches!.length - index}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {new Date(match.playedAt).toLocaleDateString("fr-FR", {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-muted-foreground hover:text-destructive"
                            onClick={() => handleDeleteMatch(match.id)}
                            disabled={loading}
                            title="Supprimer ce match"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Lieu : {match.lairName || "Lieu non renseigné"}
                        </div>
                        <div className="text-sm">
                          <span className="text-muted-foreground">Joueurs: </span>
                          {matchPlayers
                            .map(
                              (p) =>
                                p?.user?.displayName || p?.user?.username || p?.userId
                            )
                            .join(", ")}
                        </div>
                        <div className="space-y-2">
                          <span className="text-xs text-muted-foreground">Decks utilisés:</span>
                          <div className="space-y-2">
                            {match.playerIds.map((playerId) => {
                              const player = participantsWithUsers.find((p) => p.userId === playerId);
                              const playerName =
                                player?.user?.displayName ||
                                player?.user?.username ||
                                playerId;
                              const historyDeckKey = `${match.id}:${playerId}`;
                              const selectedDeckId =
                                historyDeckSelections[historyDeckKey] ?? match.decks?.[playerId];

                              return (
                                <div
                                  key={historyDeckKey}
                                  className="flex flex-col gap-2 sm:flex-row sm:items-center"
                                >
                                  <span className="text-xs text-muted-foreground sm:min-w-40">
                                    {playerName}
                                  </span>
                                  <div className="flex-1">
                                    <DeckSelector
                                      playerId={playerId}
                                      gameId={match.gameId}
                                      value={selectedDeckId}
                                      onChange={(deckId) =>
                                        setHistoryDeckSelections((prev) => ({
                                          ...prev,
                                          [historyDeckKey]: deckId,
                                        }))
                                      }
                                      playerName={playerName}
                                      disabled={loading}
                                    />
                                  </div>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                      handleUpdateMatchDeck(
                                        match.id,
                                        playerId,
                                        selectedDeckId ?? null
                                      )
                                    }
                                    disabled={loading}
                                  >
                                    Enregistrer
                                  </Button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                        {hasScores && match.playerIds.length === 2 && (
                          <div className="text-sm">
                            <span className="text-muted-foreground">Score: </span>
                            <span className="font-medium">
                              {scoreEntries[0]?.name} {scoreEntries[0]?.score ?? 0} - {scoreEntries[1]?.score ?? 0} {scoreEntries[1]?.name}
                            </span>
                          </div>
                        )}
                        {hasScores && match.playerIds.length !== 2 && (
                          <div className="text-sm">
                            <span className="text-muted-foreground">Scores: </span>
                            <span className="font-medium">
                              {scoreEntries
                                .map((entry) => `${entry.name}: ${entry.score}`)
                                .join(", ")}
                            </span>
                          </div>
                        )}
                        {matchWinners.length > 0 && (
                          <div className="text-sm">
                            <span className="text-muted-foreground">Gagnant(s): </span>
                            <span className="text-green-600 font-medium">
                              {matchWinners
                                .map(
                                  (p) =>
                                    p?.user?.displayName ||
                                    p?.user?.username ||
                                    p?.userId
                                )
                                .join(", ")}
                            </span>
                          </div>
                        )}
                        {match.notes && (
                          <div className="text-sm text-muted-foreground italic">
                            {match.notes}
                          </div>
                        )}
                        {/* Hauts faits du match */}
                        {match.featAwards && match.featAwards.length > 0 && (
                          <div className="space-y-1">
                            <span className="text-xs text-muted-foreground">Hauts faits:</span>
                            <div className="flex flex-wrap gap-1">
                              {match.featAwards.map((fa, faIdx) => {
                                const player = participantsWithUsers.find(
                                  (p) => p.userId === fa.playerId
                                );
                                const feat = feats.find((f) => f.id === fa.featId);
                                const isCounted = fa.pointsCounted !== false;
                                return (
                                  <Badge
                                    key={`${fa.playerId}-${fa.featId}-${faIdx}`}
                                    variant="outline"
                                    className={`text-xs ${!isCounted ? "opacity-50 line-through" : ""}`}
                                    title={!isCounted ? "Limite atteinte - points non comptabilisés" : undefined}
                                  >
                                    <Trophy className={`h-3 w-3 mr-1 ${isCounted ? "text-amber-500" : "text-gray-400"}`} />
                                    {player?.user?.displayName ||
                                      player?.user?.username ||
                                      fa.playerId}
                                    : {feat?.title || fa.featId} {isCounted ? `(+${feat?.points || 0})` : "(limite atteinte)"}
                                  </Badge>
                                );
                              })}
                            </div>
                          </div>
                        )}
                        {/* Résumé des points */}
                        {league.format === "POINTS" && (
                          <div className="border-t pt-2 mt-2">
                            <span className="text-xs text-muted-foreground block mb-1">Points gagnés:</span>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                              {match.playerIds.map((playerId) => {
                                const player = participantsWithUsers.find(
                                  (p) => p.userId === playerId
                                );
                                const points = playerPoints[playerId];
                                const totalPoints =
                                  points.base +
                                  points.feats.reduce((sum, f) => sum + f.points, 0);
                                return (
                                  <div
                                    key={playerId}
                                    className="text-xs flex items-center gap-1"
                                  >
                                    <span className="truncate">
                                      {player?.user?.displayName ||
                                        player?.user?.username ||
                                        playerId}
                                    </span>
                                    <span className="font-medium text-green-600">
                                      +{totalPoints} pts
                                    </span>
                                    {points.feats.length > 0 && (
                                      <span className="text-muted-foreground">
                                        ({points.base} + {points.feats.reduce((sum, f) => sum + f.points, 0)} hauts faits)
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Tab: Tournois rattachés */}
      {activeTab === "tournaments" && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Tournois de la ligue</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Un tournoi rattaché reporte ses résultats dans la ligue au moment de sa
                clôture : classement, bilan des matchs et hauts faits décernés. Le
                détacher ou le rouvrir retire ces points.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" asChild>
                  <Link href={`/tournaments/new?leagueId=${league.id}`}>
                    <Plus className="h-4 w-4 mr-2" />
                    Créer un tournoi
                  </Link>
                </Button>
                <Button variant="outline" asChild>
                  <Link href={`/leagues/${league.id}/timeline`}>
                    <CalendarClock className="h-4 w-4 mr-2" />
                    Voir la timeline
                  </Link>
                </Button>
                <Button
                  variant="ghost"
                  onClick={loadTournaments}
                  disabled={tournamentsLoading}
                >
                  <RefreshCw
                    className={`h-4 w-4 mr-2 ${tournamentsLoading ? "animate-spin" : ""}`}
                  />
                  Rafraîchir
                </Button>
              </div>

              {leagueTournaments.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Aucun tournoi n&apos;est rattaché à cette ligue.
                </p>
              ) : (
                <div className="space-y-2">
                  {leagueTournaments.map((tournament) => (
                    <div
                      key={tournament.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{tournament.name}</span>
                          <Badge
                            variant={
                              tournament.status === "completed" ? "default" : "secondary"
                            }
                          >
                            {TOURNAMENT_STATUS_LABELS[tournament.status]}
                          </Badge>
                          {tournament.status === "completed" && (
                            <Badge variant="outline">
                              {tournament.contributedPoints} pts distribués
                            </Badge>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {formatManageDateTime(tournament.startsAt ?? tournament.createdAt)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button variant="outline" size="sm" asChild>
                          <Link href={`/tournaments/${tournament.id}/organizer`}>
                            Ouvrir
                          </Link>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={loading}
                          onClick={() => handleDetachTournament(tournament.id)}
                        >
                          Détacher
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Rattacher un tournoi existant</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Seuls les tournois que vous organisez et qui ne sont rattachés à aucune
                ligue sont proposés. Un tournoi déjà clôturé est comptabilisé
                immédiatement.
              </p>
              {attachableTournaments.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Aucun tournoi disponible.
                </p>
              ) : (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-56 flex-1 space-y-2">
                    <label className="text-sm font-medium">Tournoi</label>
                    <Select
                      value={tournamentToAttach}
                      onValueChange={setTournamentToAttach}
                    >
                      <SelectTrigger aria-label="Tournoi">
                        <SelectValue placeholder="Choisir un tournoi" />
                      </SelectTrigger>
                      <SelectContent>
                        {attachableTournaments.map((tournament) => (
                          <SelectItem key={tournament.id} value={tournament.id}>
                            {tournament.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <Button
                    disabled={!tournamentToAttach || loading}
                    onClick={handleAttachTournament}
                  >
                    Rattacher
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
