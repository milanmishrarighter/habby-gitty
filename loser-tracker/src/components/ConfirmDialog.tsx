import React from "react";
import { createPortal } from "react-dom";
import { useBackToClose } from "../lib/back";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

const ConfirmDialog: React.FC<ConfirmDialogProps> = ({ open, title, message, confirmLabel, onConfirm, onCancel }) => {
  useBackToClose(open, onCancel);
  if (!open) return null;
  // On the body, so nothing on the page can end up on top of it.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 px-5 pb-8 anim-fade-up" onClick={onCancel}>
      <div role="alertdialog" aria-modal="true" className="w-full max-w-sm card p-6 anim-pop" onClick={e => e.stopPropagation()}>
        <p className="text-base">{title}</p>
        <p className="text-sm text-mute mt-2">{message}</p>
        <div className="mt-6 grid grid-cols-2 gap-2">
          <button className="btn-ghost" onClick={onCancel}>Cancel</button>
          <button className="btn bg-over text-bg" onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default ConfirmDialog;
