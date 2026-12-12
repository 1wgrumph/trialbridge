"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Artwork.tsx";

interface LocalRecognition {
  processLocally?: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror: () => void;
  onend: () => void;
}
const language = { langs: ["en-US"], processLocally: true };
interface Recognizer {
  new (): LocalRecognition;
  available?(options: typeof language): Promise<string>;
  install?(options: typeof language): Promise<boolean>;
}
function deviceRecognizer() {
  const browser = window as Window & { SpeechRecognition?: Recognizer; webkitSpeechRecognition?: Recognizer };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}
const help =
  "On-device speech is unavailable here. Use the dictation key on your keyboard or type your question.";
export function Dictate({ onText, disabled }: { onText(text: string): void; disabled?: boolean }) {
  const active = useRef<LocalRecognition | null>(null);
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState("");
  const [download, setDownload] = useState(false);
  const [pending, setPending] = useState(false);
  async function install() {
    const Device = deviceRecognizer();
    if (!Device?.install) return;
    setPending(true);
    setMessage("Installing on-device English…");
    try {
      const ready = await Device.install(language);
      setDownload(!ready);
      setMessage(
        ready
          ? "English is ready. Tap the microphone to dictate."
          : "Installation did not finish. Retry or type your question.",
      );
    } catch {
      setMessage("Installation did not finish. Retry or type your question.");
    } finally {
      setPending(false);
    }
  }
  useEffect(
    () => () => {
      const recognition = active.current;
      active.current = null;
      recognition?.abort();
    },
    [],
  );
  async function toggle() {
    if (active.current) {
      active.current.stop();
      return;
    }
    const Recognizer = deviceRecognizer();
    if (!Recognizer) {
      setMessage(help);
      return;
    }
    try {
      if (Recognizer.available) {
        setPending(true);
        const availability = await Recognizer.available(language);
        setPending(false);
        if (availability === "downloadable" && Recognizer.install) {
          setDownload(true);
          setMessage("Install the English speech pack to dictate on this device.");
          return;
        }
        if (availability !== "available") {
          setMessage(
            availability === "downloading" ? "English is downloading. Tap the microphone when ready." : help,
          );
          return;
        }
      }
      setDownload(false);
      const recognition = new Recognizer();
      if (!("processLocally" in recognition)) {
        setMessage(help);
        return;
      }
      recognition.processLocally = true;
      if (!recognition.processLocally) {
        setMessage(help);
        return;
      }
      recognition.lang = "en-US";
      recognition.onresult = (event) => {
        if (active.current !== recognition) return;
        const transcript = event.results[0]?.[0]?.transcript?.trim();
        if (transcript) {
          onText(transcript);
          setMessage("Check the words before sending.");
        }
      };
      recognition.onerror = () => setMessage(help);
      recognition.onend = () => {
        if (active.current !== recognition) return;
        active.current = null;
        setListening(false);
      };
      active.current = recognition;
      setMessage("");
      setListening(true);
      recognition.start();
    } catch {
      setPending(false);
      active.current = null;
      setListening(false);
      setMessage(help);
    }
  }
  return (
    <div className="tb-dictate">
      <button
        type="button"
        className="tb-link"
        aria-label={listening ? "Stop dictation" : "Dictate your question"}
        aria-pressed={listening}
        disabled={disabled || pending}
        onClick={toggle}
      >
        <Icon name="microphone" size={22} />
      </button>
      {(listening || message) && (
        <div className="tb-dictation-status">
          <span role="status">{listening ? "Listening on this device…" : message}</span>
          {download && (
            <button type="button" onClick={install} disabled={pending || disabled}>
              Install English
            </button>
          )}
        </div>
      )}
    </div>
  );
}
