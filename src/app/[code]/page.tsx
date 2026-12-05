import { Suspense } from "react";
import SessionScreen from "./SessionScreen";

export default function Page() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-md p-6 text-muted">Loading…</div>}>
      <SessionScreen />
    </Suspense>
  );
}
