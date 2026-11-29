// Razorpay Checkout, loaded only when someone actually pays.

type RazorpayOptions = {
  key: string;
  subscription_id: string;
  name: string;
  description?: string;
  theme?: { color?: string };
  handler: () => void;
  modal?: { ondismiss?: () => void };
};

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => { open: () => void };
  }
}

const SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";
let loading: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = null;
      reject(new Error("Couldn't load the payment window. Check your connection and try again."));
    };
    document.body.appendChild(script);
  });
  return loading;
}

/**
 * Opens Razorpay Checkout for a subscription. Resolves "paid" when the customer
 * completes payment, "dismissed" when they close the window. "Paid" here only
 * means Razorpay accepted it — the plan changes when the server's webhook
 * confirms the payment, a few seconds later.
 */
export async function openSubscriptionCheckout(input: {
  keyId: string;
  subscriptionId: string;
  description: string;
}): Promise<"paid" | "dismissed"> {
  await loadScript();
  const Razorpay = window.Razorpay;
  if (!Razorpay) throw new Error("Couldn't load the payment window. Please try again.");

  return new Promise((resolve) => {
    new Razorpay({
      key: input.keyId,
      subscription_id: input.subscriptionId,
      name: "Predent",
      description: input.description,
      theme: { color: "#025B67" },
      handler: () => resolve("paid"),
      modal: { ondismiss: () => resolve("dismissed") },
    }).open();
  });
}
