import React from "react";

// Open sheets and dialogs register here; the Android back button closes the
// most recent one before doing anything else.
const stack: (() => void)[] = [];

export const closeTopLayer = (): boolean => {
  const close = stack.pop();
  if (!close) return false;
  close();
  return true;
};

/** While `open`, the back button calls `onClose` instead of leaving the screen. */
export const useBackToClose = (open: boolean, onClose: () => void) => {
  const latest = React.useRef(onClose);
  latest.current = onClose;
  React.useEffect(() => {
    if (!open) return;
    const close = () => latest.current();
    stack.push(close);
    return () => {
      const i = stack.indexOf(close);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [open]);
};
