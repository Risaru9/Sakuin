import { useEffect } from "react";

type ScrollLockSnapshot = {
  bodyOverflow: string;
  htmlOverflow: string;
};

let activeLocks = 0;
let snapshot: ScrollLockSnapshot | null = null;

export function useLockBodyScroll(locked: boolean) {
  useEffect(() => {
    if (!locked || typeof window === "undefined") {
      return;
    }

    const { body, documentElement } = document;

    if (activeLocks === 0) {
      snapshot = {
        bodyOverflow: body.style.overflow,
        htmlOverflow: documentElement.style.overflow
      };
      body.style.overflow = "hidden";
      documentElement.style.overflow = "hidden";
    }

    activeLocks += 1;

    return () => {
      activeLocks = Math.max(0, activeLocks - 1);

      if (activeLocks === 0 && snapshot) {
        body.style.overflow = snapshot.bodyOverflow;
        documentElement.style.overflow = snapshot.htmlOverflow;
        snapshot = null;
      }
    };
  }, [locked]);
}
