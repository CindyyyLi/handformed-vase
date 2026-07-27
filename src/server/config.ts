export function requiredEnvironment(names: string[]): string[] {
  return names.filter((name) => !process.env[name]?.trim());
}

export const SUPABASE_VARIABLES = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;
export const RESEND_VARIABLES = [
  "RESEND_API_KEY",
  "RESEND_FROM_EMAIL",
  "ADMIN_ORDER_EMAIL",
] as const;

function validBaseUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function commerceConfiguration() {
  const supabaseMissing = requiredEnvironment([...SUPABASE_VARIABLES]);
  const resendMissing = requiredEnvironment([...RESEND_VARIABLES]);
  const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim();
  const stripeTestMode = Boolean(stripeSecret?.startsWith("sk_test_"));
  const stripePrice = Boolean(process.env.STRIPE_STL_PRICE_ID?.trim());
  const stripeWebhook = Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim());
  const applicationBaseUrl = validBaseUrl(process.env.APP_BASE_URL?.trim());
  const supabase = supabaseMissing.length === 0;
  const resend = resendMissing.length === 0;
  const checkoutMissing = [
    ...supabaseMissing,
    ...(stripeTestMode ? [] : ["STRIPE_SECRET_KEY"]),
    ...(stripePrice ? [] : ["STRIPE_STL_PRICE_ID"]),
    ...(applicationBaseUrl ? [] : ["APP_BASE_URL"]),
  ];
  const fulfillmentMissing = [
    ...checkoutMissing,
    ...(stripeWebhook ? [] : ["STRIPE_WEBHOOK_SECRET"]),
  ];
  return {
    environment:
      process.env.NODE_ENV === "production" ? "production" : "development",
    physical: {
      ready: supabase,
      emailReady: resend,
      missingRequired: supabaseMissing,
    },
    digital: {
      checkoutReady: checkoutMissing.length === 0,
      fulfillmentReady: fulfillmentMissing.length === 0,
      emailReady: resend,
      missingCheckout: checkoutMissing,
      missingFulfillment: fulfillmentMissing,
    },
    services: {
      supabase,
      stripeTestMode,
      stripePrice,
      stripeWebhook,
      applicationBaseUrl,
      resend,
    },
  } as const;
}

export function publicCommerceConfiguration() {
  const configuration = commerceConfiguration();
  if (configuration.environment === "production") {
    return {
      environment: configuration.environment,
      physical: {
        ready: configuration.physical.ready,
        emailReady: configuration.physical.emailReady,
      },
      digital: {
        checkoutReady: configuration.digital.checkoutReady,
        fulfillmentReady: configuration.digital.fulfillmentReady,
        emailReady: configuration.digital.emailReady,
      },
    };
  }
  return configuration;
}

export function emailServiceConfigured(): boolean {
  return requiredEnvironment([...RESEND_VARIABLES]).length === 0;
}

export function appBaseUrl(): string {
  const value = process.env.APP_BASE_URL;
  if (!validBaseUrl(value)) {
    throw new Error("APP_BASE_URL is missing or invalid.");
  }
  return value!.replace(/\/$/, "");
}
