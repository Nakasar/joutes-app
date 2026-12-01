import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canCheckInEvent,
  checkInCounts,
  formatTicketCode,
  hasTicket,
  normalizeTicketCode,
  TICKET_ALPHABET,
  ticketCodeFromBytes,
  ticketValidity,
} from "./tickets";

describe("ticketCodeFromBytes", () => {
  it("tire huit caractères de l'alphabet de Crockford", () => {
    const code = ticketCodeFromBytes(Uint8Array.from([0, 1, 31, 32, 255, 100, 7, 22]));
    assert.equal(code.length, 8);
    for (const char of code) assert.ok(TICKET_ALPHABET.includes(char));
    assert.equal(code, "01Z0Z47P");
  });

  it("refuse moins de huit octets", () => {
    assert.throws(() => ticketCodeFromBytes(new Uint8Array(4)));
  });
});

describe("normalizeTicketCode", () => {
  it("lit l'adresse du QR", () => {
    assert.equal(normalizeTicketCode("https://www.joutes.app/b/7QK4MZ2X"), "7QK4MZ2X");
    assert.equal(normalizeTicketCode("https://joutes.app/fr/b/7QK4MZ2X/"), "7QK4MZ2X");
    assert.equal(normalizeTicketCode("https://joutes.app/b/7QK4MZ2X?utm=1"), "7QK4MZ2X");
  });

  it("lit le code tapé, avec tiret, espaces ou minuscules", () => {
    assert.equal(normalizeTicketCode("7qk4-mz2x"), "7QK4MZ2X");
    assert.equal(normalizeTicketCode(" 7QK4 MZ2X "), "7QK4MZ2X");
  });

  it("corrige O en 0, I et L en 1", () => {
    assert.equal(normalizeTicketCode("7QK4-MO2I"), "7QK4M021");
    assert.equal(normalizeTicketCode("lQK4MZ2X"), "1QK4MZ2X");
  });

  it("refuse ce qui n'est pas un code", () => {
    assert.equal(normalizeTicketCode("7QK4"), null);
    assert.equal(normalizeTicketCode("7QK4MZ2XX"), null);
    assert.equal(normalizeTicketCode("7QK4MZ2U"), null);
    assert.equal(normalizeTicketCode("https://joutes.app/events/123"), null);
  });

  it("relit ce que formatTicketCode affiche", () => {
    assert.equal(formatTicketCode("7QK4MZ2X"), "7QK4-MZ2X");
    assert.equal(normalizeTicketCode(formatTicketCode("7QK4MZ2X")), "7QK4MZ2X");
  });
});

describe("ticketValidity", () => {
  const event = {
    participants: ["a", "b", "c", "d"],
    participantRegistrations: { b: "PRE_REGISTERED", c: "EXCLUDED", d: "REGISTERED" } as const,
  };

  it("un inscrit sans statut est inscrit", () => {
    assert.equal(ticketValidity(event, "a"), "valid");
    assert.equal(ticketValidity(event, "d"), "valid");
  });

  it("distingue pré-inscrit, exclu et absent de la liste", () => {
    assert.equal(ticketValidity(event, "b"), "pending");
    assert.equal(ticketValidity(event, "c"), "excluded");
    assert.equal(ticketValidity(event, "z"), "not-registered");
    assert.equal(ticketValidity({}, "a"), "not-registered");
  });

  it("donne un billet aux inscrits et pré-inscrits seulement", () => {
    assert.equal(hasTicket("valid"), true);
    assert.equal(hasTicket("pending"), true);
    assert.equal(hasTicket("excluded"), false);
    assert.equal(hasTicket("not-registered"), false);
  });
});

describe("canCheckInEvent", () => {
  const event = {
    creatorId: "creator",
    staff: [
      { userId: "orga", role: "organizer" as const },
      { userId: "judge", role: "judge" as const },
    ],
  };

  it("ouvre l'accueil à l'organisation, aux juges et aux propriétaires du lieu", () => {
    assert.equal(canCheckInEvent(event, "creator"), true);
    assert.equal(canCheckInEvent(event, "orga"), true);
    assert.equal(canCheckInEvent(event, "judge"), true);
    assert.equal(canCheckInEvent(event, "owner", ["owner"]), true);
  });

  it("le ferme aux autres", () => {
    assert.equal(canCheckInEvent(event, "player"), false);
    assert.equal(canCheckInEvent(event, null), false);
  });
});

describe("checkInCounts", () => {
  it("compte les présents parmi les inscrits et pré-inscrits, pas les exclus", () => {
    assert.deepEqual(
      checkInCounts([
        { registrationStatus: "REGISTERED", checkedInAt: "2026-12-01T18:00:00Z" },
        { registrationStatus: "REGISTERED" },
        { registrationStatus: "PRE_REGISTERED" },
        { registrationStatus: "EXCLUDED", checkedInAt: "2026-12-01T18:00:00Z" },
      ]),
      { present: 1, total: 3 }
    );
  });
});
