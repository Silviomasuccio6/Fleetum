"use client";

import { useEffect, useRef } from "react";
import { COOKIE_CONSENT_EVENT, hasAnalyticsConsent } from "../lib/public-api";
import {
  clearLastPublicPage,
  type FleetumEventName,
  trackPublicEvent,
} from "../lib/public-analytics";

function eventNameForPath(pathname: string): FleetumEventName {
  return pathname.replace(/\/+$/, "") === "/prezzi" ? "pricing_view" : "page_view";
}

export function PublicAnalytics() {
  const lastPath = useRef("");

  useEffect(() => {
    function trackPage() {
      if (!hasAnalyticsConsent()) {
        clearLastPublicPage();
        lastPath.current = "";
        return;
      }
      if (lastPath.current === window.location.pathname) return;
      lastPath.current = window.location.pathname;
      trackPublicEvent(eventNameForPath(window.location.pathname));
    }

    function trackClick(event: MouseEvent) {
      if (event.defaultPrevented) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const tracked = target.closest<HTMLElement>("[data-track]");
      if (!tracked) return;

      const eventName = tracked.dataset.track as
        | FleetumEventName
        | undefined;
      if (!eventName) return;

      const metadata = Object.fromEntries(
        Object.entries(tracked.dataset)
          .filter(([key]) => key !== "track")
          .map(([key, value]) => [key, value ?? ""]),
      );
      trackPublicEvent(eventName, metadata);
    }

    trackPage();
    window.addEventListener(COOKIE_CONSENT_EVENT, trackPage);
    window.addEventListener("popstate", trackPage);
    document.addEventListener("click", trackClick);
    return () => {
      window.removeEventListener(COOKIE_CONSENT_EVENT, trackPage);
      window.removeEventListener("popstate", trackPage);
      document.removeEventListener("click", trackClick);
    };
  }, []);

  return null;
}
