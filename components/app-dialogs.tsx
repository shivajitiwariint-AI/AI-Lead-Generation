"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * In-app dialogs replacing native window.confirm/prompt/alert.
 *
 * `appConfirm`, `appPrompt` and `appAlert` are promise-based and can be called
 * from any client component. `AppDialogHost` (mounted once in the root layout)
 * renders them. If the host is not mounted the helpers fall back to the native
 * dialog so an action never silently no-ops.
 */

export interface ConfirmDialogOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** Shown above the message; defaults to a warning for destructive actions. */
  tone?: "default" | "warning" | "success";
}

export interface PromptDialogOptions {
  title?: string;
  message?: string;
  label?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  multiline?: boolean;
  required?: boolean;
  maxLength?: number;
}

interface AlertDialogOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  tone?: "default" | "warning" | "success";
}

type DialogRequest =
  | { id: number; kind: "confirm"; options: ConfirmDialogOptions; resolve: (value: boolean) => void }
  | { id: number; kind: "prompt"; options: PromptDialogOptions; resolve: (value: string | null) => void }
  | { id: number; kind: "alert"; options: AlertDialogOptions; resolve: (value: void) => void };

type Handler = (request: DialogRequest) => void;

let handler: Handler | null = null;
let nextId = 1;

function toOptions<T extends { message?: string; title?: string }>(value: string | T): T | { message: string } {
  return typeof value === "string" ? { message: value } : value;
}

export function appConfirm(value: string | ConfirmDialogOptions): Promise<boolean> {
  const options = toOptions(value) as ConfirmDialogOptions;
  if (!handler) {
    if (typeof window === "undefined") return Promise.resolve(false);
    return Promise.resolve(window.confirm(options.message));
  }
  return new Promise((resolve) => handler!({ id: nextId++, kind: "confirm", options, resolve }));
}

export function appPrompt(value: string | PromptDialogOptions): Promise<string | null> {
  const options = toOptions(value) as PromptDialogOptions;
  if (!handler) {
    if (typeof window === "undefined") return Promise.resolve(null);
    return Promise.resolve(window.prompt(options.message ?? options.label ?? "", options.defaultValue ?? ""));
  }
  return new Promise((resolve) => handler!({ id: nextId++, kind: "prompt", options, resolve }));
}

export function appAlert(value: string | AlertDialogOptions): Promise<void> {
  const options = toOptions(value) as AlertDialogOptions;
  if (!handler) {
    if (typeof window !== "undefined") window.alert(options.message);
    return Promise.resolve();
  }
  return new Promise((resolve) => handler!({ id: nextId++, kind: "alert", options, resolve }));
}

const TONE_ICON = {
  default: Info,
  warning: AlertTriangle,
  success: CheckCircle2,
} as const;

const TONE_CLASS = {
  default: "text-primary bg-primary/10",
  warning: "text-amber-600 bg-amber-500/10 dark:text-amber-300",
  success: "text-emerald-600 bg-emerald-500/10 dark:text-emerald-300",
} as const;

function DialogPanel({
  request,
  onClose,
}: {
  request: DialogRequest;
  onClose: (value: boolean | string | null | void) => void;
}) {
  const isPrompt = request.kind === "prompt";
  const promptOptions = isPrompt ? (request.options as PromptDialogOptions) : null;
  const baseOptions = request.options as ConfirmDialogOptions | AlertDialogOptions;
  const [value, setValue] = useState(promptOptions?.defaultValue ?? "");
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const confirmRef = useRef<HTMLButtonElement | null>(null);

  const tone: "default" | "warning" | "success" =
    request.kind === "confirm" && (request.options as ConfirmDialogOptions).destructive
      ? "warning"
      : baseOptions.tone ?? "default";
  const Icon = TONE_ICON[tone];

  useEffect(() => {
    const timer = setTimeout(() => {
      if (isPrompt) inputRef.current?.focus();
      else confirmRef.current?.focus();
    }, 20);
    return () => clearTimeout(timer);
  }, [isPrompt]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose(isPrompt ? null : request.kind === "confirm" ? false : undefined);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isPrompt, onClose, request.kind]);

  const submit = () => {
    if (request.kind === "confirm") return onClose(true);
    if (request.kind === "alert") return onClose();
    const trimmed = value.trim();
    if (promptOptions?.required && !trimmed) return;
    onClose(trimmed);
  };

  const title =
    baseOptions.title ??
    (request.kind === "prompt" ? "Enter a value" : request.kind === "confirm" ? "Please confirm" : "Notice");

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose(isPrompt ? null : request.kind === "confirm" ? false : undefined);
        }
      }}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-dialog-title"
        aria-describedby="app-dialog-message"
        className="relative z-10 w-full max-w-md rounded-xl border border-border bg-card p-5 text-card-foreground shadow-2xl sm:p-6"
      >
        <button
          type="button"
          onClick={() => onClose(isPrompt ? null : request.kind === "confirm" ? false : undefined)}
          className="absolute right-3 top-3 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-start gap-3">
          <span className={cn("mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full", TONE_CLASS[tone])}>
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="app-dialog-title" className="pr-6 text-base font-semibold">
              {title}
            </h2>
            {baseOptions.message && (
              <p
                id="app-dialog-message"
                className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground"
              >
                {baseOptions.message}
              </p>
            )}
          </div>
        </div>

        {isPrompt && promptOptions && (
          <div className="mt-4 space-y-1.5">
            {promptOptions.label && <Label htmlFor="app-dialog-input">{promptOptions.label}</Label>}
            {promptOptions.multiline ? (
              <Textarea
                id="app-dialog-input"
                ref={(node) => {
                  inputRef.current = node;
                }}
                rows={3}
                value={value}
                maxLength={promptOptions.maxLength}
                placeholder={promptOptions.placeholder}
                onChange={(event) => setValue(event.target.value)}
              />
            ) : (
              <Input
                id="app-dialog-input"
                ref={(node) => {
                  inputRef.current = node;
                }}
                value={value}
                maxLength={promptOptions.maxLength}
                placeholder={promptOptions.placeholder}
                onChange={(event) => setValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    submit();
                  }
                }}
              />
            )}
          </div>
        )}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          {request.kind !== "alert" && (
            <Button
              type="button"
              variant="outline"
              onClick={() => onClose(isPrompt ? null : false)}
            >
              {(request.options as ConfirmDialogOptions).cancelLabel ?? "Cancel"}
            </Button>
          )}
          <Button
            ref={confirmRef}
            type="button"
            variant={
              request.kind === "confirm" && (request.options as ConfirmDialogOptions).destructive
                ? "destructive"
                : "default"
            }
            onClick={submit}
            disabled={isPrompt && promptOptions?.required && !value.trim()}
          >
            {(baseOptions as ConfirmDialogOptions).confirmLabel ??
              (request.kind === "alert" ? "OK" : request.kind === "prompt" ? "Save" : "Continue")}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Mount once (root layout). Renders queued dialogs one at a time. */
export function AppDialogHost(): ReactNode {
  const [queue, setQueue] = useState<DialogRequest[]>([]);

  useEffect(() => {
    const registered: Handler = (request) => setQueue((previous) => [...previous, request]);
    handler = registered;
    return () => {
      if (handler === registered) handler = null;
    };
  }, []);

  const close = useCallback(
    (value: boolean | string | null | void) => {
      setQueue((previous) => {
        const [current, ...rest] = previous;
        if (current) {
          if (current.kind === "confirm") (current.resolve as (v: boolean) => void)(Boolean(value));
          else if (current.kind === "prompt")
            (current.resolve as (v: string | null) => void)(
              typeof value === "string" ? value : null
            );
          else current.resolve();
        }
        return rest;
      });
    },
    []
  );

  const current = queue[0];
  if (!current) return null;
  return (
    <DialogPanel
      key={current.id}
      request={current}
      onClose={close}
    />
  );
}
