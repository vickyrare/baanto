import { NextResponse } from "next/server";
import { retrieveStripeCheckoutSession } from "@/lib/stripe/checkout";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const sessionId = url.searchParams.get("session_id");

    if (!sessionId) {
      return NextResponse.json({ error: "Checkout session is missing." }, { status: 400 });
    }

    const session = await retrieveStripeCheckoutSession(sessionId);
    return NextResponse.json({
      id: session.id,
      amountTotal: session.amount_total,
      paymentStatus: session.payment_status,
      status: session.status
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Checkout session could not be loaded." },
      { status: 400 }
    );
  }
}
