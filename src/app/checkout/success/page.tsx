import { CheckoutStatus } from "@/components/orders/CheckoutStatus";

export default async function CheckoutSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string }>;
}) {
  const { session_id: sessionId } = await searchParams;
  return <CheckoutStatus sessionId={sessionId ?? ""} />;
}
