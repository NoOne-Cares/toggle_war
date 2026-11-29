import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { demoApi } from "@/features/demo/api/demo-api";
import { getApiErrorMessage, hasSession, saveTokens } from "@/features/auth/lib/session";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/** Opens a throwaway clinic and signs the visitor in to it. */
export default function DemoPage() {
  const navigate = useNavigate();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedIn] = useState(hasSession);

  // Only on a click, so crawlers and link previews never create clinics.
  const open = async () => {
    setOpening(true);
    setError(null);
    try {
      saveTokens(await demoApi.start());
      navigate("/admin");
    } catch (err) {
      setError(getApiErrorMessage(err, "Couldn't open a demo. Please try again."));
      setOpening(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[28rem] flex-col justify-center gap-4 p-6 text-center">
      <title>Try the demo · Predent</title>
      <h1 className="text-3xl font-semibold tracking-tight text-balance">Try Predent without signing up</h1>
      <p className="text-contrast-medium">
        You get your own temporary clinic, deleted after 24 hours. Please don't enter real patient details.
      </p>
      {signedIn ? (
        <p className="text-sm text-contrast-medium">
          Opening a demo signs you out of your clinic in this browser.
        </p>
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <Button size="lg" onClick={open} disabled={opening} aria-busy={opening}>
        {opening ? <Spinner className="text-current" /> : null}
        {opening ? "Setting up your clinic…" : "Open demo clinic"}
      </Button>
      <p className="text-xs text-contrast-medium">
        We A/B test the demo's first screen and record whether you take a first step, against the demo clinic's
        random ID only.
      </p>
      <Button variant="ghost" asChild>
        <Link to="/">Back to home</Link>
      </Button>
    </main>
  );
}
