import { NextRequest, NextResponse } from "next/server";
import { deleteJournalNote, updateJournalNote } from "@/lib/db/journal";
import { journalNoteUpdateSchema } from "@/lib/schemas/character.schema";
import { invalid, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

type Params = { params: Promise<{ noteId: string }> };

/** Reprend une note : texte, étiquette, partage, ou la range dans le journal d'une campagne. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { noteId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = journalNoteUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json({ note: await updateJournalNote(noteId, userId, parsed.data) });
  } catch (error) {
    return sheetErrorResponse(error, "Modification de la note en échec");
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { noteId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    await deleteJournalNote(noteId, userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return sheetErrorResponse(error, "Suppression de la note en échec");
  }
}
