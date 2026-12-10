import { NextResponse } from "next/server";
import { LoanError } from "@/lib/db/loans";

/** Un refus de prêt rendu avec son statut ; toute autre erreur est une 500 journalisée. */
export function loanErrorResponse(error: unknown, context: string): NextResponse {
  if (error instanceof LoanError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(context, error);
  return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
}
