import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { TooltipProvider } from "@/components/ui/tooltip";
import { App } from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      {/* Tooltips wait 700 ms (and again on every card) so moving the mouse across the champion grid doesn't flash them. */}
      <TooltipProvider delayDuration={700} skipDelayDuration={0}>
        <App />
      </TooltipProvider>
    </BrowserRouter>
  </StrictMode>,
);
