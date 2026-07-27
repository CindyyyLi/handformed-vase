"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type StatusResult =
  | { status: "checking" | "processing" | "unpaid" | "fulfillment_error" }
  | {
      status: "ready";
      orderNumber: string;
      downloadUrl: string;
      expiresIn: number;
    }
  | { status: "invalid" | "setup_required" };

export function CheckoutStatus({ sessionId }: { sessionId: string }) {
  const [result, setResult] = useState<StatusResult>({ status: "checking" });

  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    const check = async () => {
      attempts += 1;
      const response = await fetch(
        `/api/orders/stl/status?session_id=${encodeURIComponent(sessionId)}`,
        { cache: "no-store" },
      );
      const next = (await response.json()) as StatusResult;
      if (cancelled) return;
      setResult(next);
      if (
        (next.status === "processing" || next.status === "checking") &&
        attempts < 20
      ) {
        window.setTimeout(check, 1500);
      }
    };
    check().catch(() => setResult({ status: "processing" }));
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  return (
    <main className="checkout-status">
      <p className="eyebrow">Handformed · STL order</p>
      {result.status === "ready" ? (
        <>
          <h1>Your vase is ready.</h1>
          <p>
            Order {result.orderNumber} is paid and fulfilled. This private link
            expires in 10 minutes; use the email recovery link to create
            another.
          </p>
          <a className="primary-cta" href={result.downloadUrl}>
            Download STL
          </a>
        </>
      ) : result.status === "fulfillment_error" ? (
        <>
          <h1>Payment received. We’re helping.</h1>
          <p>
            Your paid order is preserved, but STL generation needs support. The
            studio owner has been notified.
          </p>
        </>
      ) : result.status === "unpaid" || result.status === "invalid" ? (
        <>
          <h1>No paid order found.</h1>
          <p>A success URL alone cannot unlock an STL.</p>
        </>
      ) : result.status === "setup_required" ? (
        <>
          <h1>Checkout setup required.</h1>
          <p>The secure payment and storage services are not configured yet.</p>
        </>
      ) : (
        <>
          <h1>Preparing your STL…</h1>
          <p>
            Payment is being verified and the printable file is being generated.
          </p>
        </>
      )}
      <Link href="/studio">Return to studio</Link>
    </main>
  );
}
