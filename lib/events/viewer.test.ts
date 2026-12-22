import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { eventForViewer } from "./viewer.ts";
import type { Event } from "@/lib/types/Event";

const event = (over: Partial<Event> = {}): Event =>
  ({
    id: "e", name: "Soirée", lairId: "l", startDateTime: "", endDateTime: "", gameName: "",
    status: "available", addedBy: "USER", creatorId: "createur", participants: ["ana", "bob"],
    participantRegistrations: { bob: "PRE_REGISTERED" }, favoritedBy: ["ana", "cleo"], ...over,
  }) as Event;

describe("eventForViewer", () => {
  it("retire les inscrits masqués et garde les nombres", () => {
    const seen = eventForViewer(event({ participantsVisibility: "organizers" }), null);
    assert.deepEqual(seen.participants, []);
    assert.deepEqual(seen.participantRegistrations, {});
    assert.deepEqual(seen.favoritedBy, []);
    assert.equal(seen.registeredParticipantsCount, 1);
    assert.equal(seen.favoritesCount, 2);
  });

  it("laisse la personne se retrouver elle-même", () => {
    const seen = eventForViewer(event({ participantsVisibility: "organizers" }), "ana");
    assert.deepEqual(seen.participants, ["ana"]);
    assert.deepEqual(seen.favoritedBy, ["ana"]);
  });

  it("rend tout à l'organisation, et les inscrits confirmés à tous quand la liste est publique", () => {
    const hidden = event({ participantsVisibility: "organizers" });
    assert.deepEqual(eventForViewer(hidden, "createur").participants, ["ana", "bob"]);
    assert.deepEqual(eventForViewer(hidden, "createur").favoritedBy, ["ana", "cleo"]);
    assert.deepEqual(eventForViewer(event(), null).participants, ["ana"]);
    assert.deepEqual(eventForViewer(event(), null).participantRegistrations, {});
    assert.deepEqual(eventForViewer(event(), "bob").participants, ["ana", "bob"]);
    assert.deepEqual(eventForViewer(event(), "bob").participantRegistrations, { bob: "PRE_REGISTERED" });
  });
});
