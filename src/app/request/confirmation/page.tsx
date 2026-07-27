import Link from "next/link";

export default async function PrintRequestConfirmationPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string; email?: string }>;
}) {
  const { order, email } = await searchParams;
  return (
    <main className="checkout-status">
      <p className="eyebrow">Handformed · Print request</p>
      <h1>Your request is saved.</h1>
      <p>
        Request <strong>{order ?? "received"}</strong> is awaiting manual
        review. You’ll receive a quote and payment instructions after the studio
        checks the design. No payment has been taken.
      </p>
      {email === "error" ? (
        <p className="purchase-message" role="status">
          The confirmation email could not be sent. Keep the request number
          above; the request itself is safely stored.
        </p>
      ) : null}
      {email === "not_configured" ? (
        <p className="purchase-message" role="status">
          Your request is safely stored, but confirmation email delivery is not
          configured yet. Keep the request number above for reference.
        </p>
      ) : null}
      <Link href="/studio">Return to studio</Link>
    </main>
  );
}
