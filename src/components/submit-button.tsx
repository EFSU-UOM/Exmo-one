"use client";

import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";

interface SubmitButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  pendingText?: string;
}

export function SubmitButton({
  children,
  pendingText,
  className = "",
  disabled,
  ...props
}: SubmitButtonProps) {
  const { pending } = useFormStatus();
  const isDisabled = pending || disabled;

  return (
    <button
      {...props}
      type={props.type ?? "submit"}
      disabled={isDisabled}
      className={`inline-flex items-center justify-center gap-2 transition disabled:opacity-70 ${className}`}
    >
      {pending && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
      <span>{pending && pendingText ? pendingText : children}</span>
    </button>
  );
}
