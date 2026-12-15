"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { MicIcon, SquareIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { appendWinAction, currentRoleAction } from "@/server/actions-qol";
import { cn } from "@/lib/utils";
import { useT } from "@/components/locale";

/**
 * Hold to talk about your week; it lands on the role as a dated entry.
 *
 * The browser's own speech recognition (the Web Speech API) does the
 * transcribing, so there is no transcription bill and no audio leaves the
 * page through this app — the browser vendor's recogniser is what hears it,
 * which is the same thing the phone's keyboard microphone does. Where a
 * browser has none (Firefox, today), the button is not rendered and the box
 * is an ordinary text box.
 *
 * The transcript is shown and editable before anything is saved: speech to
 * text gets names and numbers wrong, and a wrong number in a role's
 * background is a wrong number on a resume later. Saving is the same append
 * the paste box's win makes, which is append_role_background over MCP.
 */

type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function recognitionClass(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function VoiceDump({
  role,
  className,
}: {
  /** The role it lands on. Omitted: the current role, looked up when saving. */
  role?: { id: string; title: string; company: string };
  className?: string;
}) {
  const t = useT();
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [text, setText] = useState("");
  const [interim, setInterim] = useState("");
  const [pending, start] = useTransition();
  const recognition = useRef<Recognition | null>(null);
  // What was in the box when this take started, so a second take appends.
  const before = useRef("");

  useEffect(() => {
    setSupported(recognitionClass() !== null);
    return () => recognition.current?.stop();
  }, []);

  const begin = () => {
    const Ctor = recognitionClass();
    if (!Ctor || listening) return;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || "en-US";
    before.current = text ? `${text.trimEnd()} ` : "";
    let finals = "";
    rec.onresult = (event) => {
      let live = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i]!;
        const words = result[0]?.transcript ?? "";
        if (result.isFinal) finals += words;
        else live += words;
      }
      setText(`${before.current}${finals}`.replace(/\s+/g, " ").trimStart());
      setInterim(live);
    };
    rec.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        toast.error(t("me.voice.micBlocked"));
      }
    };
    rec.onend = () => {
      setListening(false);
      setInterim("");
    };
    recognition.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  const end = () => {
    recognition.current?.stop();
  };

  const save = () => {
    const body = text.trim();
    if (!body) return;
    start(async () => {
      try {
        const target = role ?? (await currentRoleAction());
        if (!target) {
          toast.error(t("me.voice.noCurrent"));
          return;
        }
        await appendWinAction(target.id, body);
        setText("");
        toast.success(t("me.voice.added", { title: target.title, company: target.company }));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("me.couldNotSave"));
      }
    });
  };

  return (
    <div className={cn("space-y-2", className)}>
      <div className="relative">
        <Textarea
          value={interim ? `${text}${text ? " " : ""}${interim}` : text}
          onChange={(event) => setText(event.target.value)}
          readOnly={listening}
          rows={3}
          placeholder={
            supported
              ? t("me.voice.placeholderSpeech")
              : t("me.voice.placeholderText")
          }
          className="pr-12 text-[13px]"
          aria-label={t("me.voice.label")}
        />
        {supported && (
          <button
            type="button"
            // Hold to talk. Pointer events cover mouse, pen and touch; the
            // click fallback toggles for anybody who cannot hold a press.
            onPointerDown={(event) => {
              event.preventDefault();
              begin();
            }}
            onPointerUp={end}
            onPointerLeave={() => listening && end()}
            onKeyDown={(event) => {
              if ((event.key === " " || event.key === "Enter") && !listening) begin();
            }}
            onKeyUp={(event) => {
              if (event.key === " " || event.key === "Enter") end();
            }}
            className={cn(
              "absolute right-2 bottom-2 flex size-8 touch-none items-center justify-center rounded-full transition-colors select-none",
              listening ? "bg-destructive text-white" : "bg-inset text-muted-foreground hover:text-foreground",
            )}
            aria-label={listening ? t("me.voice.listeningStop") : t("me.voice.hold")}
            aria-pressed={listening}
          >
            {listening ? <SquareIcon className="size-3.5" /> : <MicIcon className="size-4" />}
          </button>
        )}
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-faint text-[11.5px]">
          {listening
            ? t("me.voice.listening")
            : role
              ? t("me.voice.landsOn", { title: role.title, company: role.company })
              : t("me.voice.landsOnCurrent")}
        </p>
        <Button size="sm" onClick={save} disabled={pending || listening || !text.trim()}>
          {pending ? t("common.saving") : t("common.save")}
        </Button>
      </div>
    </div>
  );
}
